using System.Text.Json;
using System.Text.Json.Serialization.Metadata;
using Microsoft.Extensions.FileProviders;
using Line.Server;
using Transit;

if (TransitAuth.RunCli(args)) return; // --transit-set-pin / --transit-delete-user / --transit-list-users

var builder = WebApplication.CreateSlimBuilder(args);
var opts = LineOptions.From(builder.Configuration);

// Loopback unless running in a container (or LINE_BIND / ASPNETCORE_URLS say otherwise): no LAN exposure on dev machines.
if (string.IsNullOrWhiteSpace(builder.Configuration["ASPNETCORE_URLS"]))
{
    var bind = builder.Configuration["LINE_BIND"];
    if (string.IsNullOrWhiteSpace(bind))
        bind = Environment.GetEnvironmentVariable("DOTNET_RUNNING_IN_CONTAINER") == "true" ? "0.0.0.0" : "127.0.0.1";
    builder.WebHost.UseUrls($"http://{bind}:{opts.Port}");
}
builder.WebHost.ConfigureKestrel(k => k.Limits.MaxRequestBodySize = null); // book and backup uploads can be large
builder.Logging.SetMinimumLevel(LogLevel.Warning);
builder.Services.ConfigureHttpJsonOptions(o => o.SerializerOptions.TypeInfoResolverChain.Insert(0, LineJson.Default));
builder.Services.AddCors();
// PIN gate (transit-ui section 12). Off without TRANSIT_SECRET. Settings also come from configuration (env or test settings).
void Gate(TransitAuthOptions o)
{
    o.AppName = "Line";
    o.Secret = builder.Configuration["TRANSIT_SECRET"] is { Length: > 0 } sec ? sec : o.Secret;
    o.DeviceKey = builder.Configuration["TRANSIT_DEVICE_KEY"] is { Length: > 0 } dev ? dev : o.DeviceKey;
    o.UsersPath = builder.Configuration["TRANSIT_USERS"] is { Length: > 0 } users ? users : o.UsersPath;
}
builder.Services.AddTransitAuth(o =>
{
    Gate(o);
    o.OpenPaths.Add("/api/health"); // the Docker healthcheck sends no credentials
});
// TransitAuth gates one prefix (/api). The Suwayomi proxy lives at /suwayomi/*, so a second gate instance with the same
// settings guards that prefix (same users file, secret and device key; media tokens work there too).
var suwayomiOptions = new TransitAuthOptions { ProtectPrefix = "/suwayomi" };
Gate(suwayomiOptions);
var suwayomiGate = new TransitAuth(suwayomiOptions);
builder.Services.AddSingleton(opts);
builder.Services.AddSingleton(new Store(opts.DataDir));
builder.Services.AddSingleton<Library>();
builder.Services.AddSingleton(_ => new RemoteLog());
builder.Services.AddSingleton(sp => new Suwayomi(opts, Suwayomi.DefaultHandler()));
builder.Services.AddSingleton<LinePreview>();

var app = builder.Build();
var webFound = Directory.Exists(opts.WebDir);
Console.WriteLine($"Line companion {LineOptions.Version}: port {opts.Port}, suwayomi {opts.SuwayomiUrl}, data {opts.DataDir}, " +
                  $"books {string.Join(';', opts.BooksDirs)}, web {(webFound ? opts.WebDir : "not found")}");

var store = app.Services.GetRequiredService<Store>();
var library = app.Services.GetRequiredService<Library>();
var suwayomi = app.Services.GetRequiredService<Suwayomi>();
library.StartWatching();
_ = Task.Run(() =>
{
    try { Console.WriteLine($"Initial scan: {library.Rescan()} books"); }
    catch (Exception e) { Console.WriteLine($"Initial scan failed: {e.Message}"); }
});

app.Use(async (ctx, next) =>
{
    try { await next(ctx); }
    catch (Exception e) when (!ctx.Response.HasStarted && !ctx.RequestAborted.IsCancellationRequested)
    {
        Console.WriteLine($"{ctx.Request.Method} {ctx.Request.Path}: {e}");
        ctx.Response.StatusCode = 500;
        await ctx.Response.WriteAsJsonAsync(new ErrorResponse("internal error"), LineJson.Default.ErrorResponse);
    }
});

// The Windows client and the Tizen app load from file:// and other local origins, so any origin may call.
app.UseCors(p => p.AllowAnyOrigin().AllowAnyMethod().AllowAnyHeader()
    .WithExposedHeaders("Content-Range", "Accept-Ranges", "Content-Length", "Content-Disposition"));
app.UseTransitAuth();
app.Use(suwayomiGate.Middleware);
app.MapTransitAuth();

if (webFound)
{
    var files = new PhysicalFileProvider(opts.WebDir);
    app.UseDefaultFiles(new DefaultFilesOptions { FileProvider = files });
    app.UseStaticFiles(new StaticFileOptions
    {
        FileProvider = files,
        OnPrepareResponse = ctx =>
        {
            var h = ctx.Context.Response.Headers;
            if (ctx.Context.Request.Path.StartsWithSegments("/assets"))
                h.CacheControl = "public, max-age=31536000, immutable";
            // /tv/: the TV app's update bundle (manifest.json, app.js, app.css). Not hashed
            // names, so revalidate every time; the TV fetches it from file:// (CORS *).
            else if (ctx.File.Name == "index.html" || ctx.Context.Request.Path.StartsWithSegments("/tv"))
                h.CacheControl = "no-cache";
            if (ctx.Context.Request.Path.StartsWithSegments("/tv"))
                h.AccessControlAllowOrigin = "*";
        },
    });
}

static IResult Err(int status, string message) => Results.Json(new ErrorResponse(message), LineJson.Default.ErrorResponse, statusCode: status);
static IResult Ok<T>(T value, JsonTypeInfo<T> type) => Results.Json(value, type);
static string ProfileOf(HttpRequest r)
{
    var p = r.Headers["X-Line-Profile"].ToString().Trim();
    return p.Length is > 0 and <= 64 ? p : Store.DefaultProfile;
}
static Book ToBook(BookRow b, BookProgress? progress) =>
    new(b.Id, b.Title, b.Format, b.Folder, b.SizeBytes, b.AddedAt, b.PageCount, b.HasCover, progress);

var api = app.MapGroup("/api");
// TV diagnostics from the Samsung app (RemoteLog.cs); open on the LAN like the rest of the API.
api.MapRemoteLog();

// ---- health / config ----
api.MapGet("/health", async Task<IResult> (HttpContext http) =>
    Ok(new HealthResponse(true, LineOptions.Version, await suwayomi.Health(http.RequestAborted)), LineJson.Default.HealthResponse));
api.MapGet("/config", () => Ok(new ConfigResponse("/suwayomi", opts.BooksEnabled), LineJson.Default.ConfigResponse));

// ---- profiles ----
api.MapGet("/profiles", () => Ok(store.Profiles(), LineJson.Default.ListProfile));
api.MapPost("/profiles", (ProfileBody body) =>
{
    var name = body.Name?.Trim() ?? "";
    if (name.Length is 0 or > 40) return Err(400, "name must be 1-40 characters");
    var color = body.Color?.Trim();
    if (string.IsNullOrEmpty(color) || color.Length > 32) color = "#888888";
    return Ok(store.AddProfile(name, color), LineJson.Default.Profile);
});
api.MapDelete("/profiles/{id}", (string id) =>
{
    if (id == Store.DefaultProfile) return Err(400, "the default profile cannot be deleted");
    return store.DeleteProfile(id) ? Results.NoContent() : Err(404, "profile not found");
});

// ---- synced state (docs/api.md): small JSON values shared by every device ----
string[] stateKeys = ["history.hidden", "updates.hidden", "nightlight"];
api.MapGet("/state/{key}", (string key) =>
{
    if (Array.IndexOf(stateKeys, key) < 0) return Err(400, "unknown state key");
    return store.GetState(key) is { } json ? Results.Content(json, "application/json") : Err(404, "not set");
});
api.MapPut("/state/{key}", async (HttpContext http, string key) =>
{
    const int max = 256 * 1024;
    if (Array.IndexOf(stateKeys, key) < 0) return Err(400, "unknown state key");
    if (http.Request.ContentLength > max) return Err(400, "body too large (256 KB max)");
    using var ms = new MemoryStream();
    var buf = new byte[8192];
    int n;
    while ((n = await http.Request.Body.ReadAsync(buf, http.RequestAborted)) > 0)
    {
        ms.Write(buf, 0, n);
        if (ms.Length > max) return Err(400, "body too large (256 KB max)");
    }
    string text;
    try
    {
        using var doc = JsonDocument.Parse(ms.ToArray());
        text = doc.RootElement.GetRawText();
    }
    catch (JsonException) { return Err(400, "body must be valid JSON"); }
    store.PutState(key, text);
    return Results.NoContent();
});

// ---- books ----
var books = api.MapGroup("/books");

books.MapGet("", (HttpContext http, string? q, string? folder, string? sort) =>
{
    var progress = store.AllProgress(ProfileOf(http.Request));
    IEnumerable<BookRow> rows = store.Books();
    if (!string.IsNullOrWhiteSpace(q))
        rows = rows.Where(b => b.Title.Contains(q, StringComparison.OrdinalIgnoreCase) || b.Folder.Contains(q, StringComparison.OrdinalIgnoreCase));
    if (folder is not null)
    {
        var f = (SafePath.Folder(folder) ?? "").Trim('/');
        if (f.Length > 0) rows = rows.Where(b => b.Folder.Equals(f, StringComparison.OrdinalIgnoreCase) || b.Folder.StartsWith(f + "/", StringComparison.OrdinalIgnoreCase));
    }
    var list = rows.Select(b => ToBook(b, progress.GetValueOrDefault(b.Id)));
    list = sort switch
    {
        "added" => list.OrderByDescending(b => b.AddedAt, StringComparer.Ordinal).ThenBy(b => b.Title, NaturalComparer.Instance),
        "recent" => list.Where(b => b.Progress is not null).OrderByDescending(b => b.Progress!.UpdatedAt, StringComparer.Ordinal),
        _ => list.OrderBy(b => b.Title, NaturalComparer.Instance),
    };
    return Ok(list.ToList(), LineJson.Default.ListBook);
});

books.MapGet("/folders", () =>
{
    var set = new SortedSet<string>(StringComparer.OrdinalIgnoreCase);
    foreach (var b in store.Books())
    {
        if (b.Folder.Length == 0) continue;
        var parts = b.Folder.Split('/');
        for (var i = 1; i <= parts.Length; i++) set.Add(string.Join('/', parts.Take(i)));
    }
    return Ok(set.ToList(), LineJson.Default.ListString);
});

books.MapPost("/rescan", () => Ok(new RescanResponse(library.Rescan()), LineJson.Default.RescanResponse));

books.MapPost("/upload", async (HttpContext http, string? folder) =>
{
    var root = opts.BooksDirs[0];
    if (SafePath.Folder(folder) is null) return Err(400, "invalid folder");
    var received = await Uploads.ReceiveFile(http.Request, opts.TempDir, http.RequestAborted);
    if (received is not { } up) return Err(400, "multipart upload with a 'file' part is required");
    try
    {
        var target = SafePath.Combine(root, folder, up.FileName);
        if (target is null) return Err(400, "invalid file name or type (pdf, epub, cbz, cbr only)");
        if (File.Exists(target)) return Err(409, "a book with that name already exists in that folder");
        Directory.CreateDirectory(Path.GetDirectoryName(target)!);
        File.Move(up.TempPath, target);
        var row = library.AddFile(root, target);
        return row is null ? Err(500, "could not index the uploaded book") : Ok(ToBook(row, null), LineJson.Default.Book);
    }
    finally { File.Delete(up.TempPath); }
});

books.MapGet("/{id}", (HttpContext http, string id) =>
    store.Book(id) is { } b ? Ok(ToBook(b, store.Progress(ProfileOf(http.Request), id)), LineJson.Default.Book) : Err(404, "book not found"));

books.MapGet("/{id}/file", (string id) =>
{
    if (store.Book(id) is not { } b || !File.Exists(b.Path)) return Err(404, "book not found");
    return Results.File(b.Path, BookFormats.ContentType(b.Format), enableRangeProcessing: true,
        lastModified: File.GetLastWriteTimeUtc(b.Path));
});

books.MapGet("/{id}/pages", (string id) =>
{
    if (store.Book(id) is not { } b || !File.Exists(b.Path)) return Err(404, "book not found");
    if (b.Format is not ("cbz" or "cbr")) return Err(400, "only cbz and cbr books have pages");
    try
    {
        var names = library.Pages(b);
        var pages = names.Select((n, i) => new PageInfo(i, n, null, null)).ToList();
        return Ok(new PagesResponse(pages.Count, pages), LineJson.Default.PagesResponse);
    }
    catch (Exception e) when (e is InvalidDataException or IOException or NotSupportedException or InvalidOperationException)
    {
        return Err(422, $"could not read the archive: {e.Message}");
    }
});

books.MapGet("/{id}/pages/{n:int}", (string id, int n) =>
{
    if (store.Book(id) is not { } b || !File.Exists(b.Path)) return Err(404, "book not found");
    if (b.Format is not ("cbz" or "cbr")) return Err(400, "only cbz and cbr books have pages");
    try
    {
        var names = library.Pages(b);
        if (n < 0 || n >= names.Length) return Err(404, "page not found");
        var bytes = ComicArchive.ReadPage(b.Path, b.Format, names[n]);
        // maxWidth is accepted but not applied: no AOT-safe image resizer is bundled, pages go out as stored.
        return Results.Bytes(bytes, ComicArchive.ContentType(names[n]));
    }
    catch (Exception e) when (e is InvalidDataException or IOException or NotSupportedException or InvalidOperationException)
    {
        return Err(422, $"could not read the archive: {e.Message}");
    }
});

books.MapGet("/{id}/cover", (HttpContext http, string id) =>
{
    var path = library.CoverPath(id);
    if (store.Book(id) is null || !File.Exists(path)) return Err(404, "no cover");
    Span<byte> head = stackalloc byte[16];
    using (var fs = File.OpenRead(path)) head = head[..fs.Read(head)];
    http.Response.Headers.CacheControl = "private, max-age=3600";
    return Results.File(path, ImageSniff.ContentType(head) ?? "application/octet-stream", lastModified: File.GetLastWriteTimeUtc(path));
});

books.MapPut("/{id}/cover", async (HttpContext http, string id) =>
{
    if (store.Book(id) is null) return Err(404, "book not found");
    using var ms = new MemoryStream();
    var buf = new byte[64 * 1024];
    int read;
    while ((read = await http.Request.Body.ReadAsync(buf, http.RequestAborted)) > 0)
    {
        if (ms.Length + read > 10 * 1024 * 1024) return Err(413, "cover too large (10 MB max)");
        ms.Write(buf, 0, read);
    }
    var bytes = ms.ToArray();
    if (ImageSniff.ContentType(bytes) is null) return Err(400, "body must be a JPEG, PNG or WebP image");
    library.SaveCover(id, bytes);
    return Results.NoContent();
});

books.MapPut("/{id}/progress", (HttpContext http, string id, ProgressBody body) =>
{
    if (store.Book(id) is null) return Err(404, "book not found");
    if (body.Locator is null || body.Locator.Length > 4096) return Err(400, "locator is required (4096 characters max)");
    return Ok(store.PutProgress(ProfileOf(http.Request), id, body.Locator, body.Percent, body.Finished), LineJson.Default.BookProgress);
});

// ---- Suwayomi ----
app.MapMethods("/suwayomi/{**path}", ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"],
    (HttpContext http, string? path) => suwayomi.Proxy(http, path ?? ""));

api.MapGet("/img", IResult (HttpContext http, string? u, int? w) =>
{
    // w (maxWidth) is accepted but images pass through unscaled: no AOT-safe resizer is bundled.
    if (string.IsNullOrWhiteSpace(u) || u.Contains("..") || u.Contains('\\') || u.Contains("://") || u.StartsWith("//"))
        return Err(400, "u must be a Suwayomi-relative path");
    return new DelegateResult(h => suwayomi.Image(h, u));
});

// ---- Samsung Smart Hub Preview (transit-ui section 14; Preview.cs) ----
// /tv/preview.json and /tv/preview/... are gated (device key as ?k=) although /tv is open. Never an error for the TV:
// Suwayomi down = no manga tiles.
var preview = app.Services.GetRequiredService<LinePreview>();
app.MapTransitPreview(preview.Build);
app.MapGet("/tv/preview/img/m/{file}", async Task<IResult> (HttpContext http, string file) =>
{
    if (!file.EndsWith(".jpg", StringComparison.Ordinal) || !int.TryParse(file[..^4], System.Globalization.NumberStyles.None,
            System.Globalization.CultureInfo.InvariantCulture, out var id))
        return Err(404, "not found");
    var jpg = await preview.MangaImage(id, http.RequestAborted);
    http.Response.Headers.CacheControl = "public, max-age=3600";
    return Results.Bytes(jpg, "image/jpeg");
});
app.MapGet("/tv/preview/img/b/{file}", IResult (HttpContext http, string file) =>
{
    if (!file.EndsWith(".jpg", StringComparison.Ordinal) || preview.BookImage(file[..^4]) is not { } jpg) return Err(404, "not found");
    http.Response.Headers.CacheControl = "public, max-age=3600";
    return Results.Bytes(jpg, "image/jpeg");
});

// ---- backup import ----
api.MapPost("/import/tachibk", async (HttpContext http) =>
{
    var received = await Uploads.ReceiveFile(http.Request, opts.TempDir, http.RequestAborted);
    if (received is not { } up) return Err(400, "multipart upload with a 'file' part is required");
    try
    {
        var name = Path.GetFileName(up.FileName.Replace('\\', '/'));
        var jobId = await suwayomi.RestoreBackup(up.TempPath, name.Length > 0 ? name : "backup.tachibk", http.RequestAborted);
        return Ok(new ImportStarted(jobId), LineJson.Default.ImportStarted);
    }
    catch (SuwayomiException e) { return Err(502, e.Message); }
    finally { File.Delete(up.TempPath); }
});
api.MapGet("/import/{jobId}", async (HttpContext http, string jobId) =>
{
    try { return Ok(await suwayomi.RestoreStatus(jobId, http.RequestAborted), LineJson.Default.ImportStatus); }
    catch (SuwayomiException e) { return Err(502, e.Message); }
});

// Unknown API paths are JSON 404s; anything else is a client route and gets the SPA shell.
app.MapFallback(IResult (HttpContext http) =>
{
    var path = http.Request.Path;
    var index = Path.Combine(opts.WebDir, "index.html");
    if (path.StartsWithSegments("/api") || path.StartsWithSegments("/suwayomi") || path.StartsWithSegments("/tv") || !HttpMethods.IsGet(http.Request.Method) || !File.Exists(index))
    {
        return Err(404, "not found");
    }
    http.Response.Headers.CacheControl = "no-cache";
    return Results.File(index, "text/html; charset=utf-8");
});

app.Run();

/// <summary>Result that runs a delegate against the HttpContext (used to stream proxied bodies).</summary>
sealed class DelegateResult(Func<HttpContext, Task> run) : IResult
{
    public Task ExecuteAsync(HttpContext httpContext) => run(httpContext);
}

public partial class Program;
