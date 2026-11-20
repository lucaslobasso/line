using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;

namespace Shelf.Server;

public sealed class SuwayomiException(string message, Exception? inner = null) : Exception(message, inner);

/// <summary>HTTP access to Suwayomi-Server: reverse proxy, GraphQL health, backup restore. Tests swap the handler.</summary>
public sealed class Suwayomi
{
    private const string RestoreMutation =
        "mutation($backup: Upload!){ restoreBackup(input:{backup:$backup}){ id status { mangaProgress state totalManga } } }";
    private const string RestoreStatusQuery =
        "query($id: String!){ restoreStatus(id:$id){ mangaProgress state totalManga } }";
    private const string AboutQuery = "{ aboutServer { name version } }";

    private static readonly string[] ForwardRequestHeaders =
        ["Accept", "Accept-Language", "Range", "If-Range", "If-None-Match", "If-Modified-Since"];
    private static readonly string[] PassResponseHeaders =
        ["Content-Type", "Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified", "Cache-Control", "Content-Disposition"];

    private readonly ShelfOptions _opts;
    private readonly HttpClient _http;

    public Suwayomi(ShelfOptions opts, HttpMessageHandler handler)
    {
        _opts = opts;
        // Image and GraphQL calls can be slow while Suwayomi fetches from a source; the caller's abort token ends them.
        _http = new HttpClient(handler, disposeHandler: false) { Timeout = Timeout.InfiniteTimeSpan };
    }

    public static HttpMessageHandler DefaultHandler() =>
        new SocketsHttpHandler { PooledConnectionLifetime = TimeSpan.FromMinutes(5), AllowAutoRedirect = false, AutomaticDecompression = DecompressionMethods.None };

    private Uri Url(string path, string query = "") => new($"{_opts.SuwayomiUrl}/{path.TrimStart('/')}{query}");

    private void AddAuth(HttpRequestMessage req)
    {
        if (_opts.SuwayomiUser is null) return;
        var token = Convert.ToBase64String(Encoding.UTF8.GetBytes($"{_opts.SuwayomiUser}:{_opts.SuwayomiPass ?? ""}"));
        req.Headers.Authorization = new AuthenticationHeaderValue("Basic", token);
    }

    // ---- reverse proxy ----

    public async Task Proxy(HttpContext http, string path)
    {
        var req = new HttpRequestMessage(new HttpMethod(http.Request.Method), Url(path, http.Request.QueryString.Value ?? ""));
        foreach (var name in ForwardRequestHeaders)
            if (http.Request.Headers.TryGetValue(name, out var v)) req.Headers.TryAddWithoutValidation(name, v.ToArray());
        AddAuth(req);

        var hasBody = http.Request.ContentLength > 0 || http.Request.Headers.ContainsKey("Transfer-Encoding");
        if (hasBody)
        {
            req.Content = new StreamContent(http.Request.Body);
            if (http.Request.ContentType is { } ct) req.Content.Headers.TryAddWithoutValidation("Content-Type", ct);
            if (http.Request.ContentLength is { } len) req.Content.Headers.ContentLength = len;
        }
        await Send(http, req, http.RequestAborted);
    }

    /// <summary>Fetches a Suwayomi-relative path (thumbnail, page image) and streams it back.</summary>
    public async Task Image(HttpContext http, string path)
    {
        var req = new HttpRequestMessage(HttpMethod.Get, Url(path));
        foreach (var name in ForwardRequestHeaders)
            if (http.Request.Headers.TryGetValue(name, out var v)) req.Headers.TryAddWithoutValidation(name, v.ToArray());
        AddAuth(req);
        await Send(http, req, http.RequestAborted);
    }

    private async Task Send(HttpContext http, HttpRequestMessage req, CancellationToken ct)
    {
        HttpResponseMessage res;
        try { res = await _http.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct); }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException && !ct.IsCancellationRequested)
        {
            http.Response.StatusCode = StatusCodes.Status502BadGateway;
            await http.Response.WriteAsJsonAsync(new ErrorResponse("suwayomi unreachable"), ShelfJson.Default.ErrorResponse, cancellationToken: ct);
            return;
        }
        using (res)
        {
            http.Response.StatusCode = (int)res.StatusCode;
            foreach (var name in PassResponseHeaders)
                if (res.Headers.TryGetValues(name, out var v) || res.Content.Headers.TryGetValues(name, out v))
                    http.Response.Headers[name] = v.ToArray();
            try
            {
                await using var body = await res.Content.ReadAsStreamAsync(ct);
                await body.CopyToAsync(http.Response.Body, 64 * 1024, ct);
            }
            catch (Exception e) when (e is OperationCanceledException or IOException or HttpRequestException)
            {
                http.Abort(); // viewer navigated away, or Suwayomi dropped mid-stream
            }
        }
    }

    // ---- GraphQL ----

    private async Task<JsonDocument> GraphQl(HttpContent content, CancellationToken ct)
    {
        using var req = new HttpRequestMessage(HttpMethod.Post, Url("api/graphql")) { Content = content };
        AddAuth(req);
        try
        {
            using var res = await _http.SendAsync(req, ct);
            var text = await res.Content.ReadAsStringAsync(ct);
            if (!res.IsSuccessStatusCode) throw new SuwayomiException($"Suwayomi answered {(int)res.StatusCode}");
            var doc = JsonDocument.Parse(text);
            if (doc.RootElement.TryGetProperty("errors", out var errors) && errors.ValueKind == JsonValueKind.Array && errors.GetArrayLength() > 0)
            {
                var msg = errors[0].TryGetProperty("message", out var m) ? m.GetString() : null;
                doc.Dispose();
                throw new SuwayomiException(msg ?? "Suwayomi GraphQL error");
            }
            return doc;
        }
        catch (Exception e) when (e is HttpRequestException or JsonException or TaskCanceledException && !ct.IsCancellationRequested)
        {
            throw new SuwayomiException("Suwayomi unreachable or invalid answer", e);
        }
    }

    private static StringContent Json(string query, Action<Utf8JsonWriter>? variables = null)
    {
        using var ms = new MemoryStream();
        using (var w = new Utf8JsonWriter(ms))
        {
            w.WriteStartObject();
            w.WriteString("query", query);
            if (variables is not null)
            {
                w.WriteStartObject("variables");
                variables(w);
                w.WriteEndObject();
            }
            w.WriteEndObject();
        }
        return new StringContent(Encoding.UTF8.GetString(ms.ToArray()), Encoding.UTF8, "application/json");
    }

    public async Task<SuwayomiHealth> Health(CancellationToken ct)
    {
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(TimeSpan.FromSeconds(3));
        try
        {
            using var doc = await GraphQl(Json(AboutQuery), cts.Token);
            var version = doc.RootElement.GetProperty("data").GetProperty("aboutServer").GetProperty("version").GetString();
            return new SuwayomiHealth(true, version);
        }
        catch (Exception e) when (e is SuwayomiException or KeyNotFoundException or InvalidOperationException or OperationCanceledException)
        {
            return new SuwayomiHealth(false, null);
        }
    }

    /// <summary>Starts a restore of a .tachibk/.proto.gz file via the GraphQL multipart request spec. Returns Suwayomi's job id.</summary>
    public async Task<string> RestoreBackup(string filePath, string fileName, CancellationToken ct)
    {
        await using var file = File.OpenRead(filePath);
        using var form = new MultipartFormDataContent();
        form.Add(new StringContent("""{"query":"%Q%","variables":{"backup":null}}""".Replace("%Q%", RestoreMutation), Encoding.UTF8, "application/json"), "operations");
        form.Add(new StringContent("""{"0":["variables.backup"]}""", Encoding.UTF8, "application/json"), "map");
        var part = new StreamContent(file);
        part.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
        form.Add(part, "0", fileName);

        using var doc = await GraphQl(form, ct);
        try
        {
            var id = doc.RootElement.GetProperty("data").GetProperty("restoreBackup").GetProperty("id").GetString();
            return string.IsNullOrEmpty(id) ? throw new SuwayomiException("Suwayomi returned no restore id") : id;
        }
        catch (Exception e) when (e is KeyNotFoundException or InvalidOperationException)
        {
            throw new SuwayomiException("Suwayomi returned an unexpected restore answer", e);
        }
    }

    public async Task<ImportStatus> RestoreStatus(string jobId, CancellationToken ct)
    {
        using var doc = await GraphQl(Json(RestoreStatusQuery, w => w.WriteString("id", jobId)), ct);
        var data = doc.RootElement.GetProperty("data");
        if (!data.TryGetProperty("restoreStatus", out var s) || s.ValueKind != JsonValueKind.Object)
            return new ImportStatus("failure", null, "unknown import job");
        return MapRestoreStatus(s.GetProperty("state").GetString(),
            s.TryGetProperty("mangaProgress", out var p) ? p.GetInt32() : 0,
            s.TryGetProperty("totalManga", out var t) ? t.GetInt32() : 0);
    }

    /// <summary>
    /// Suwayomi BackupRestoreState (IDLE, SUCCESS, FAILURE, RESTORING_CATEGORIES, RESTORING_MANGA, RESTORING_META, ...)
    /// plus mangaProgress/totalManga to the Shelf import status.
    /// </summary>
    public static ImportStatus MapRestoreStatus(string? state, int mangaProgress, int totalManga)
    {
        var s = (state ?? "").ToUpperInvariant();
        double? progress = totalManga > 0 ? Math.Clamp((double)mangaProgress / totalManga, 0, 1) : null;
        return s switch
        {
            "SUCCESS" => new ImportStatus("success", 1, null),
            "FAILURE" => new ImportStatus("failure", progress, "Suwayomi could not restore the backup"),
            "IDLE" or "" => new ImportStatus("pending", progress, null),
            _ => new ImportStatus("running", progress, totalManga > 0 ? $"{s.ToLowerInvariant().Replace('_', ' ')} ({mangaProgress}/{totalManga})" : s.ToLowerInvariant().Replace('_', ' ')),
        };
    }
}
