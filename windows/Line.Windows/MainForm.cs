using System.Net;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

namespace Line.Windows;

/// <summary>
/// The window: a WebView2 showing the Line web client served by a Line server elsewhere
/// (Docker, the NAS). It never starts a server. When the server does not answer, a small page
/// explains it and offers Retry.
/// </summary>
public sealed class MainForm : Form
{
    public const string WindowTitle = "Line";

    // transit-ui tokens: --bg, --text, --muted, Line's --accent / --on-accent.
    static readonly Color Bg = Color.FromArgb(0x0f, 0x0f, 0x0d);

    readonly Settings settings;
    readonly WebView2 web = new() { Dock = DockStyle.Fill, DefaultBackgroundColor = Bg };
    readonly WindowChrome chrome;
    static readonly HttpClient Probe = new() { Timeout = TimeSpan.FromSeconds(5) };

    readonly EventHandler displayChanged;
    readonly RegisteredWaitHandle? showWait;

    public MainForm(Settings settings, EventWaitHandle? showEvent = null)
    {
        this.settings = settings;
        // A display going away leaves hidden / minimized / maximized windows at its old coordinates.
        displayChanged = (_, _) => { if (IsHandleCreated) BeginInvoke(EnsureOnScreen); };
        Microsoft.Win32.SystemEvents.DisplaySettingsChanged += displayChanged;
        // A second launch sets this event instead of finding the window by its (changing) title.
        if (showEvent is not null)
            showWait = ThreadPool.RegisterWaitForSingleObject(showEvent, (_, _) => { if (IsHandleCreated) BeginInvoke(ShowFromSignal); }, null, -1, false);
        chrome = new WindowChrome(this, () => web.CoreWebView2);
        Text = WindowTitle;
        BackColor = Bg;
        MinimumSize = new Size(640, 480);
        using (var s = typeof(MainForm).Assembly.GetManifestResourceStream("line.ico"))
            if (s is not null) Icon = new Icon(s);
        RestorePlacement();
        Controls.Add(web);
        Load += async (_, _) => await Start();
    }

    async Task Start()
    {
        var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(Program.DataDir, "WebView2"));
        await web.EnsureCoreWebView2Async(env);
        chrome.BringOverlayToTop();
        var core = web.CoreWebView2;
        core.Settings.AreDevToolsEnabled = false;
        core.Settings.IsStatusBarEnabled = false;
        core.Settings.AreDefaultContextMenusEnabled = false;
        core.Settings.IsZoomControlEnabled = true;
        core.WebMessageReceived += OnMessage;
        // PIN gate: trusted like the TV. The device key goes on every request to the server origin only (fetch, media,
        // workers; all resource contexts and source kinds), so the page needs no PIN and no media token.
        if (!string.IsNullOrEmpty(settings.DeviceKey))
        {
            core.AddWebResourceRequestedFilter(settings.ServerUrl + "/*", CoreWebView2WebResourceContext.All, CoreWebView2WebResourceRequestSourceKinds.All);
            core.WebResourceRequested += (_, e) => e.Request.Headers.SetHeader("X-Transit-Device", settings.DeviceKey);
        }
        // The web Fullscreen API (element.requestFullscreen) goes through the same window toggle.
        core.ContainsFullScreenElementChanged += (_, _) => SetFullscreen(core.ContainsFullScreenElement);
        core.NewWindowRequested += (_, e) => e.Handled = true;
        // A new page reports its own caption rects; the old ones are stale.
        core.NavigationStarting += (_, _) => chrome.Reset();
        core.DocumentTitleChanged += (_, _) =>
        {
            var t = core.DocumentTitle;
            Text = string.IsNullOrWhiteSpace(t) || t.StartsWith("data:", StringComparison.Ordinal) ? WindowTitle : t;
        };
        await Connect();
    }

    async Task Connect()
    {
        var url = settings.ServerUrl;
        web.CoreWebView2.NavigateToString(Page("Connecting to " + url + " ...", null));
        string? error = null;
        try
        {
            using var res = await Probe.GetAsync(url + "/api/health");
            if (!res.IsSuccessStatusCode) error = $"The server answered {(int)res.StatusCode}.";
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or InvalidOperationException)
        {
            error = e.Message;
        }
        if (error is null) web.CoreWebView2.Navigate(url + "/");
        else web.CoreWebView2.NavigateToString(Page("Line could not reach its server",
            $"{error}\n\nServer: {url}\nChange it in {settings.Path} (\"server\"), or start the Line server (Docker) and retry."));
    }

    void OnMessage(object? sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        string json;
        try { json = e.WebMessageAsJson; } catch { return; }
        if (chrome.OnWebMessage(json)) return; // window:min|max|close|hello, {type:'chrome'}
        if (json == "\"retry\"") _ = Connect();
        else if (json == "\"fullscreen:1\"") SetFullscreen(true);
        else if (json == "\"fullscreen:0\"") SetFullscreen(false);
        else if (json == "\"fullscreen:toggle\"") SetFullscreen(!fullscreen); // F11 pressed inside the page
    }

    bool fullscreen;
    FormBorderStyle prevBorder;
    FormWindowState prevState;
    Rectangle prevBounds;

    protected override bool ProcessCmdKey(ref Message msg, Keys keyData)
    {
        if (keyData == Keys.F11)
        {
            SetFullscreen(!fullscreen);
            return true;
        }
        return base.ProcessCmdKey(ref msg, keyData);
    }

    /// <summary>Borderless over the whole current screen (taskbar included); leaving restores border, state and bounds.</summary>
    void SetFullscreen(bool on)
    {
        if (on != fullscreen)
        {
            if (on)
            {
                prevBorder = FormBorderStyle;
                prevState = WindowState;
                prevBounds = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                SavePlacement();
                var screen = Screen.FromControl(this).Bounds;
                // Maximized with a border would stop at the work area; drop to Normal, remove the border, then cover the screen.
                WindowState = FormWindowState.Normal;
                FormBorderStyle = FormBorderStyle.None;
                Bounds = screen;
            }
            else
            {
                FormBorderStyle = prevBorder;
                WindowState = FormWindowState.Normal;
                Bounds = prevBounds;
                if (prevState == FormWindowState.Maximized) WindowState = FormWindowState.Maximized;
            }
            fullscreen = on;
            chrome.Fullscreen = on;
        }
        try { web.CoreWebView2?.PostWebMessageAsString("fullscreen-changed:" + (fullscreen ? "1" : "0")); } catch { }
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        chrome.HandleCreated(); // frameless: see WindowChrome.cs
    }

    protected override void WndProc(ref Message m)
    {
        if (chrome.WndProc(ref m, base.WndProc)) return;
        base.WndProc(ref m);
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            Microsoft.Win32.SystemEvents.DisplaySettingsChanged -= displayChanged;
            showWait?.Unregister(null);
        }
        base.Dispose(disposing);
    }

    /// <summary>Second launch: bring the window back (restoring it from minimized) on a visible screen.</summary>
    void ShowFromSignal()
    {
        EnsureOnScreen();
        if (WindowState == FormWindowState.Minimized)
        {
            WindowState = FormWindowState.Normal;
            EnsureOnScreen(); // RestoreBounds are only reliable before the restore
        }
        Show();
        Activate();
    }

    /// <summary>True when the top strip (caption area) of the rectangle is clearly on some screen.</summary>
    static bool OnScreen(Rectangle r)
    {
        var strip = new Rectangle(r.X, r.Y, r.Width, 48);
        return Screen.AllScreens.Any(s => Rectangle.Intersect(s.WorkingArea, strip) is { Width: >= 120, Height: >= 24 });
    }

    /// <summary>Moves the window to the screen under the cursor when it is off every screen (a monitor was switched off).</summary>
    void EnsureOnScreen()
    {
        if (fullscreen) return;
        var b = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
        if (OnScreen(b)) return;
        var area = Screen.FromPoint(Cursor.Position).WorkingArea;
        var w = Math.Max(MinimumSize.Width, Math.Min(b.Width, area.Width * 9 / 10));
        var h = Math.Max(MinimumSize.Height, Math.Min(b.Height, area.Height * 9 / 10));
        var r = new Rectangle(area.X + (area.Width - w) / 2, area.Y + (area.Height - h) / 2, w, h);
        if (WindowState == FormWindowState.Maximized)
        {
            WindowState = FormWindowState.Normal;
            Bounds = r;
            WindowState = FormWindowState.Maximized;
        }
        else Bounds = r; // minimized: the caller restores
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        SavePlacement();
        base.OnFormClosing(e);
    }

    void RestorePlacement()
    {
        var p = Placement.Load();
        var rect = p is null ? Rectangle.Empty : new Rectangle(p.X, p.Y, p.Width, p.Height);
        if (p is null || rect.Width < 640 || rect.Height < 480 || !OnScreen(rect))
        {
            var area = Screen.FromPoint(Cursor.Position).WorkingArea;
            var w = Math.Min(1280, area.Width * 9 / 10);
            var h = Math.Min(800, area.Height * 9 / 10);
            StartPosition = FormStartPosition.Manual;
            Bounds = new Rectangle(area.X + (area.Width - w) / 2, area.Y + (area.Height - h) / 2, w, h);
            return;
        }
        StartPosition = FormStartPosition.Manual;
        Bounds = rect;
        if (p.Maximized) WindowState = FormWindowState.Maximized;
    }

    void SavePlacement()
    {
        if (fullscreen)
        {
            // Closing while fullscreen: keep the windowed placement from before.
            new Placement { X = prevBounds.X, Y = prevBounds.Y, Width = prevBounds.Width, Height = prevBounds.Height, Maximized = prevState == FormWindowState.Maximized }.Save();
            return;
        }
        var b = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
        new Placement { X = b.X, Y = b.Y, Width = b.Width, Height = b.Height, Maximized = WindowState == FormWindowState.Maximized }.Save();
    }

    /// <summary>A small page for "connecting" and errors, with a Retry button when something failed.</summary>
    static string Page(string title, string? detail)
    {
        var body = detail is null
            ? ""
            : $"<pre>{WebUtility.HtmlEncode(detail)}</pre><button onclick=\"chrome.webview.postMessage('retry')\">Retry</button>";
        return "<!doctype html><html><head><meta charset=utf-8><title>Line</title><style>"
            + "body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;background:#201f1c;color:#f5f4dc;font:15px 'Segoe UI',sans-serif}"
            + "div{max-width:640px;padding:24px}h1{font-size:22px;margin:0 0 12px}pre{white-space:pre-wrap;color:#918f7d;font:13px Consolas,monospace;max-height:50vh;overflow:auto}"
            + "button{margin-top:12px;padding:8px 20px;border:0;border-radius:18px;background:#3ea36a;color:#060e0a;font:600 14px 'Segoe UI';cursor:pointer}"
            + "</style></head><body>" + WindowChrome.PageCaption(WindowTitle, "#f5f4dc", "#918f7d", "#d9534f") + $"<div><h1>{WebUtility.HtmlEncode(title)}</h1>{body}</div></body></html>";
    }
}
