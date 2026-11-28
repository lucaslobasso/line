using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;

namespace Line.Server.Tests;

public class ApiTests
{
    private static LineApp Seeded() => new(seed: root =>
    {
        Fixtures.Pdf(Path.Combine(root, "notes.pdf"), padBytes: 5000);
        Fixtures.Cbz(Path.Combine(root, "Manga", "One Piece", "v1.cbz"), "10.png", "2.png", "1.png");
        Fixtures.Epub(Path.Combine(root, "Novels", "story.epub"));
        File.WriteAllText(Path.Combine(root, "readme.txt"), "not a book");
        File.WriteAllBytes(Path.Combine(root, "broken.cbz"), [1, 2, 3, 4]);
    });

    private static async Task<JsonElement> Json(HttpResponseMessage r)
    {
        var text = await r.Content.ReadAsStringAsync();
        return JsonDocument.Parse(text).RootElement.Clone();
    }

    private static string IdOf(JsonElement books, string title) =>
        books.EnumerateArray().First(b => b.GetProperty("title").GetString() == title).GetProperty("id").GetString()!;

    [Fact]
    public async Task ScannerIndexesBooksWithFolderFormatAndPages()
    {
        using var app = Seeded();
        var http = app.Ready();
        var books = await Json(await http.GetAsync("/api/books"));
        Assert.Equal(4, books.GetArrayLength()); // readme.txt ignored

        var cbz = books.EnumerateArray().First(b => b.GetProperty("title").GetString() == "v1");
        Assert.Equal("cbz", cbz.GetProperty("format").GetString());
        Assert.Equal("Manga/One Piece", cbz.GetProperty("folder").GetString());
        Assert.Equal(3, cbz.GetProperty("pageCount").GetInt32());
        Assert.True(cbz.GetProperty("hasCover").GetBoolean());
        Assert.Equal(JsonValueKind.Null, cbz.GetProperty("progress").ValueKind);

        var epub = books.EnumerateArray().First(b => b.GetProperty("format").GetString() == "epub");
        Assert.Equal(JsonValueKind.Null, epub.GetProperty("pageCount").ValueKind);
        Assert.True(epub.GetProperty("hasCover").GetBoolean());

        var pdf = books.EnumerateArray().First(b => b.GetProperty("format").GetString() == "pdf");
        Assert.False(pdf.GetProperty("hasCover").GetBoolean());
        Assert.Equal("", pdf.GetProperty("folder").GetString());

        var broken = books.EnumerateArray().First(b => b.GetProperty("title").GetString() == "broken");
        Assert.False(broken.GetProperty("hasCover").GetBoolean());

        var folders = await Json(await http.GetAsync("/api/books/folders"));
        Assert.Equal(["Manga", "Manga/One Piece", "Novels"], folders.EnumerateArray().Select(f => f.GetString()!).ToArray());

        var filtered = await Json(await http.GetAsync("/api/books?folder=Manga"));
        Assert.Single(filtered.EnumerateArray());
        var searched = await Json(await http.GetAsync("/api/books?q=NOTES"));
        Assert.Single(searched.EnumerateArray());
    }

    [Fact]
    public async Task RescanPicksUpNewAndDroppedFilesAndKeepsIds()
    {
        using var app = Seeded();
        var http = app.Ready();
        var before = IdOf(await Json(await http.GetAsync("/api/books")), "notes");

        Fixtures.Cbz(Path.Combine(app.BooksDir, "new.cbz"), "1.png");
        File.Delete(Path.Combine(app.BooksDir, "broken.cbz"));
        var rescan = await Json(await http.PostAsync("/api/books/rescan", null));
        Assert.Equal(4, rescan.GetProperty("count").GetInt32());

        var books = await Json(await http.GetAsync("/api/books"));
        Assert.Equal(before, IdOf(books, "notes"));
        Assert.Contains(books.EnumerateArray(), b => b.GetProperty("title").GetString() == "new");
        Assert.DoesNotContain(books.EnumerateArray(), b => b.GetProperty("title").GetString() == "broken");
    }

    [Fact]
    public async Task FileSupportsRangeRequests()
    {
        using var app = Seeded();
        var http = app.Ready();
        var id = IdOf(await Json(await http.GetAsync("/api/books")), "notes");

        var req = new HttpRequestMessage(HttpMethod.Get, $"/api/books/{id}/file");
        req.Headers.Range = new RangeHeaderValue(0, 9);
        var res = await http.SendAsync(req);
        Assert.Equal(HttpStatusCode.PartialContent, res.StatusCode);
        Assert.Equal("%PDF-1.4\n1", await res.Content.ReadAsStringAsync());
        Assert.Equal("bytes", res.Headers.AcceptRanges.ToString());
        Assert.Equal(0, res.Content.Headers.ContentRange!.From);
        Assert.Equal(9, res.Content.Headers.ContentRange.To);

        var tail = new HttpRequestMessage(HttpMethod.Get, $"/api/books/{id}/file");
        tail.Headers.Range = new RangeHeaderValue(null, 4); // last 4 bytes
        var tailRes = await http.SendAsync(tail);
        Assert.Equal(HttpStatusCode.PartialContent, tailRes.StatusCode);
        Assert.Equal(4, (await tailRes.Content.ReadAsByteArrayAsync()).Length);

        var full = await http.GetAsync($"/api/books/{id}/file");
        Assert.Equal(HttpStatusCode.OK, full.StatusCode);
        Assert.Equal("application/pdf", full.Content.Headers.ContentType!.MediaType);
    }

    [Fact]
    public async Task CbzPagesListAndExtractInNaturalOrder()
    {
        using var app = Seeded();
        var http = app.Ready();
        var id = IdOf(await Json(await http.GetAsync("/api/books")), "v1");

        var pages = await Json(await http.GetAsync($"/api/books/{id}/pages"));
        Assert.Equal(3, pages.GetProperty("count").GetInt32());
        Assert.Equal(["1.png", "2.png", "10.png"], pages.GetProperty("pages").EnumerateArray().Select(p => p.GetProperty("name").GetString()!).ToArray());
        Assert.Equal(2, pages.GetProperty("pages")[2].GetProperty("index").GetInt32());

        var page = await http.GetAsync($"/api/books/{id}/pages/1");
        Assert.Equal("image/png", page.Content.Headers.ContentType!.MediaType);
        Assert.Equal(Fixtures.Page("2.png"), await page.Content.ReadAsByteArrayAsync());
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync($"/api/books/{id}/pages/3")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync($"/api/books/{id}/pages/-1")).StatusCode);

        var pdfId = IdOf(await Json(await http.GetAsync("/api/books")), "notes");
        Assert.Equal(HttpStatusCode.BadRequest, (await http.GetAsync($"/api/books/{pdfId}/pages")).StatusCode);
    }

    [Fact]
    public async Task CoversServedForCbzAndEpubAndUploadableForPdf()
    {
        using var app = Seeded();
        var http = app.Ready();
        var books = await Json(await http.GetAsync("/api/books"));

        var cbzCover = await http.GetAsync($"/api/books/{IdOf(books, "v1")}/cover");
        Assert.Equal("image/png", cbzCover.Content.Headers.ContentType!.MediaType);
        Assert.Equal(Fixtures.Page("1.png"), await cbzCover.Content.ReadAsByteArrayAsync());

        var epubCover = await http.GetAsync($"/api/books/{IdOf(books, "story")}/cover");
        Assert.Equal(Fixtures.Page("epub-cover"), await epubCover.Content.ReadAsByteArrayAsync());

        var pdfId = IdOf(books, "notes");
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync($"/api/books/{pdfId}/cover")).StatusCode);
        var bad = await http.PutAsync($"/api/books/{pdfId}/cover", new ByteArrayContent("<html>"u8.ToArray()));
        Assert.Equal(HttpStatusCode.BadRequest, bad.StatusCode);
        var put = await http.PutAsync($"/api/books/{pdfId}/cover", new ByteArrayContent(Fixtures.Png));
        Assert.Equal(HttpStatusCode.NoContent, put.StatusCode);
        Assert.Equal(Fixtures.Png, await (await http.GetAsync($"/api/books/{pdfId}/cover")).Content.ReadAsByteArrayAsync());
        Assert.True((await Json(await http.GetAsync($"/api/books/{pdfId}"))).GetProperty("hasCover").GetBoolean());
    }

    [Fact]
    public async Task ProgressIsStoredPerProfile()
    {
        using var app = Seeded();
        var http = app.Ready();
        var id = IdOf(await Json(await http.GetAsync("/api/books")), "v1");

        var created = await Json(await http.PostAsJsonAsync("/api/profiles", new { name = "Ana", color = "#ff0000" }));
        var ana = created.GetProperty("id").GetString()!;
        Assert.Equal("Ana", created.GetProperty("name").GetString());

        HttpRequestMessage Put(string profile, string locator, double pct, bool done)
        {
            var r = new HttpRequestMessage(HttpMethod.Put, $"/api/books/{id}/progress")
            { Content = JsonContent.Create(new { locator, percent = pct, finished = done }) };
            if (profile.Length > 0) r.Headers.Add("X-Line-Profile", profile);
            return r;
        }
        HttpRequestMessage Get(string profile)
        {
            var r = new HttpRequestMessage(HttpMethod.Get, "/api/books");
            if (profile.Length > 0) r.Headers.Add("X-Line-Profile", profile);
            return r;
        }

        var saved = await Json(await http.SendAsync(Put(ana, "1", 0.5, false)));
        Assert.Equal("1", saved.GetProperty("locator").GetString());
        Assert.Equal(0.5, saved.GetProperty("percent").GetDouble());
        await http.SendAsync(Put("", "2", 1.5, true)); // default profile, percent clamped

        var anaBooks = await Json(await http.SendAsync(Get(ana)));
        var defBooks = await Json(await http.SendAsync(Get("")));
        var a = anaBooks.EnumerateArray().First(b => b.GetProperty("id").GetString() == id).GetProperty("progress");
        var d = defBooks.EnumerateArray().First(b => b.GetProperty("id").GetString() == id).GetProperty("progress");
        Assert.Equal("1", a.GetProperty("locator").GetString());
        Assert.False(a.GetProperty("finished").GetBoolean());
        Assert.Equal("2", d.GetProperty("locator").GetString());
        Assert.Equal(1.0, d.GetProperty("percent").GetDouble());
        Assert.True(d.GetProperty("finished").GetBoolean());

        // "recent" lists only books with progress for that profile.
        var recent = await Json(await http.SendAsync(new HttpRequestMessage(HttpMethod.Get, "/api/books?sort=recent") { Headers = { { "X-Line-Profile", "nobody" } } }));
        Assert.Equal(0, recent.GetArrayLength());

        Assert.Equal(HttpStatusCode.NoContent, (await http.DeleteAsync($"/api/profiles/{ana}")).StatusCode);
        var afterDelete = await Json(await http.SendAsync(Get(ana)));
        Assert.Equal(JsonValueKind.Null, afterDelete.EnumerateArray().First(b => b.GetProperty("id").GetString() == id).GetProperty("progress").ValueKind);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.DeleteAsync("/api/profiles/default")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await http.PutAsJsonAsync("/api/books/nope/progress", new { locator = "0", percent = 0, finished = false })).StatusCode);
    }

    private static MultipartFormDataContent FileForm(string fileName, byte[] data)
    {
        var form = new MultipartFormDataContent();
        form.Add(new ByteArrayContent(data), "file", fileName);
        return form;
    }

    [Fact]
    public async Task UploadSavesIntoFolderAndRejectsTraversalAndWrongTypes()
    {
        using var app = Seeded();
        var http = app.Ready();

        var ok = await http.PostAsync("/api/books/upload?folder=Inbox/New", FileForm("fresh.cbz", File.ReadAllBytes(Path.Combine(app.BooksDir, "Manga", "One Piece", "v1.cbz"))));
        Assert.Equal(HttpStatusCode.OK, ok.StatusCode);
        var book = await Json(ok);
        Assert.Equal("Inbox/New", book.GetProperty("folder").GetString());
        Assert.Equal(3, book.GetProperty("pageCount").GetInt32());
        Assert.True(File.Exists(Path.Combine(app.BooksDir, "Inbox", "New", "fresh.cbz")));

        Assert.Equal(HttpStatusCode.Conflict, (await http.PostAsync("/api/books/upload?folder=Inbox/New", FileForm("fresh.cbz", Fixtures.Png))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PostAsync("/api/books/upload", FileForm("malware.exe", [1]))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PostAsync("/api/books/upload?folder=../../outside", FileForm("a.pdf", [1]))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PostAsync("/api/books/upload?folder=a/../../x", FileForm("a.pdf", [1]))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PostAsync("/api/books/upload", new StringContent("nope"))).StatusCode);

        // A name carrying directories is reduced to its file name and stays in the books dir.
        var sneaky = await http.PostAsync("/api/books/upload", FileForm("../../escape.pdf", [1, 2, 3]));
        Assert.Equal(HttpStatusCode.OK, sneaky.StatusCode);
        Assert.True(File.Exists(Path.Combine(app.BooksDir, "escape.pdf")));
        Assert.False(File.Exists(Path.Combine(Path.GetDirectoryName(app.BooksDir)!, "escape.pdf")));
        Assert.Empty(Directory.GetFiles(Path.Combine(app.DataDir, "tmp"))); // temp files cleaned up
    }

    [Fact]
    public async Task UnknownBooksAndBadRoutesGiveJsonErrors()
    {
        using var app = Seeded();
        var http = app.Ready();
        var res = await http.GetAsync("/api/books/nope");
        Assert.Equal(HttpStatusCode.NotFound, res.StatusCode);
        Assert.Equal("book not found", (await Json(res)).GetProperty("error").GetString());
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync("/api/books/nope/file")).StatusCode);
        var unknown = await http.GetAsync("/api/does-not-exist");
        Assert.Equal(HttpStatusCode.NotFound, unknown.StatusCode);
        Assert.Equal("application/json", unknown.Content.Headers.ContentType!.MediaType);
    }

    [Fact]
    public async Task ServesSpaShellAndCors()
    {
        using var app = Seeded();
        var http = app.Ready();
        Assert.Contains("line-index", await http.GetStringAsync("/"));
        Assert.Contains("line-index", await http.GetStringAsync("/reader/some/client/route"));

        var req = new HttpRequestMessage(HttpMethod.Get, "/api/config");
        req.Headers.Add("Origin", "file://");
        var res = await http.SendAsync(req);
        Assert.Equal("*", res.Headers.GetValues("Access-Control-Allow-Origin").Single());
        var cfg = await Json(res);
        Assert.Equal("/suwayomi", cfg.GetProperty("suwayomiProxy").GetString());
        Assert.True(cfg.GetProperty("booksEnabled").GetBoolean());

        var pre = new HttpRequestMessage(HttpMethod.Options, "/api/books/x/progress");
        pre.Headers.Add("Origin", "http://tv.local");
        pre.Headers.Add("Access-Control-Request-Method", "PUT");
        pre.Headers.Add("Access-Control-Request-Headers", "x-line-profile,content-type");
        var preRes = await http.SendAsync(pre);
        Assert.True(preRes.IsSuccessStatusCode);
        Assert.Contains("PUT", string.Join(",", preRes.Headers.GetValues("Access-Control-Allow-Methods")));
    }

    [Fact]
    public async Task HealthReportsSuwayomiReachability()
    {
        using var app = Seeded();
        var http = app.Ready();

        var down = await Json(await http.GetAsync("/api/health"));
        Assert.True(down.GetProperty("ok").GetBoolean());
        Assert.False(down.GetProperty("suwayomi").GetProperty("reachable").GetBoolean());
        Assert.False(down.GetProperty("suwayomi").TryGetProperty("version", out _));

        app.Upstream.Json(HttpMethod.Post, "http://suwa.test:4567/api/graphql", """{"data":{"aboutServer":{"name":"Suwayomi-Server","version":"v2.1.1"}}}""");
        var up = await Json(await http.GetAsync("/api/health"));
        Assert.True(up.GetProperty("suwayomi").GetProperty("reachable").GetBoolean());
        Assert.Equal("v2.1.1", up.GetProperty("suwayomi").GetProperty("version").GetString());
        Assert.Contains("aboutServer", app.Upstream.Calls.Last().Body);
    }

    [Fact]
    public async Task ProxyForwardsMethodQueryBodyAndHeadersAndCopiesResponse()
    {
        using var app = new LineApp(new() { ["SUWAYOMI_USER"] = "u", ["SUWAYOMI_PASS"] = "p" });
        var http = app.Ready();
        app.Upstream.On(HttpMethod.Post, "http://suwa.test:4567/api/graphql?x=1", _ =>
        {
            var r = new HttpResponseMessage(HttpStatusCode.Created) { Content = new StringContent("""{"ok":1}""", Encoding.UTF8, "application/json") };
            r.Headers.ETag = new EntityTagHeaderValue("\"abc\"");
            return r;
        });
        var res = await http.PostAsync("/suwayomi/api/graphql?x=1", new StringContent("""{"query":"{a}"}""", Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.Created, res.StatusCode);
        Assert.Equal("""{"ok":1}""", await res.Content.ReadAsStringAsync());
        Assert.Equal("application/json", res.Content.Headers.ContentType!.MediaType);
        Assert.Equal("\"abc\"", res.Headers.ETag!.Tag);

        var call = app.Upstream.Calls.Last();
        Assert.Equal("""{"query":"{a}"}""", call.Body);
        Assert.StartsWith("application/json", call.ContentType);
        Assert.Equal("Basic " + Convert.ToBase64String("u:p"u8.ToArray()), call.Auth);
    }

    [Fact]
    public async Task ProxyPassesRangeAndStatusForImages()
    {
        using var app = new LineApp();
        var http = app.Ready();
        app.Upstream.On(HttpMethod.Get, "http://suwa.test:4567/api/v1/manga/1/thumbnail", req =>
        {
            Assert.Equal("bytes=0-3", req.Headers.Range!.ToString());
            var r = new HttpResponseMessage(HttpStatusCode.PartialContent) { Content = new ByteArrayContent(Fixtures.Png[..4]) };
            r.Content.Headers.ContentType = new MediaTypeHeaderValue("image/png");
            r.Content.Headers.ContentRange = new ContentRangeHeaderValue(0, 3, Fixtures.Png.Length);
            return r;
        });
        var rq = new HttpRequestMessage(HttpMethod.Get, "/suwayomi/api/v1/manga/1/thumbnail");
        rq.Headers.Range = new RangeHeaderValue(0, 3);
        var res = await http.SendAsync(rq);
        Assert.Equal(HttpStatusCode.PartialContent, res.StatusCode);
        Assert.Equal(Fixtures.Png[..4], await res.Content.ReadAsByteArrayAsync());
        Assert.Equal(Fixtures.Png.Length, res.Content.Headers.ContentRange!.Length);
        Assert.Null(app.Upstream.Calls.Last().Auth);

        app.Upstream.Json(HttpMethod.Get, "http://suwa.test:4567/api/v1/gone", """{"e":1}""", HttpStatusCode.NotFound);
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync("/suwayomi/api/v1/gone")).StatusCode);
    }

    [Fact]
    public async Task ProxyAnswers502WhenSuwayomiIsDown()
    {
        using var app = new LineApp();
        var http = app.Ready();
        app.Upstream.On(HttpMethod.Get, "http://suwa.test:4567/api/x", _ => throw new HttpRequestException("refused"));
        var res = await http.GetAsync("/suwayomi/api/x");
        Assert.Equal(HttpStatusCode.BadGateway, res.StatusCode);
        Assert.Equal("suwayomi unreachable", (await Json(res)).GetProperty("error").GetString());
    }

    [Fact]
    public async Task ImgPassesThroughAndRejectsBadPaths()
    {
        using var app = new LineApp();
        var http = app.Ready();
        app.Upstream.On(HttpMethod.Get, "http://suwa.test:4567/api/v1/manga/9/thumbnail", _ =>
        {
            var r = new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(Fixtures.Png) };
            r.Content.Headers.ContentType = new MediaTypeHeaderValue("image/png");
            return r;
        });
        var ok = await http.GetAsync("/api/img?u=/api/v1/manga/9/thumbnail&w=200");
        Assert.Equal(Fixtures.Png, await ok.Content.ReadAsByteArrayAsync());
        Assert.Equal(HttpStatusCode.BadRequest, (await http.GetAsync("/api/img?u=http://evil.test/x")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.GetAsync("/api/img?u=//evil.test/x")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.GetAsync("/api/img?u=/a/../b")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.GetAsync("/api/img")).StatusCode);
    }

    [Fact]
    public async Task ImportForwardsBackupAsGraphQlMultipartAndMapsStatus()
    {
        using var app = new LineApp();
        var http = app.Ready();
        app.Upstream.Json(HttpMethod.Post, "http://suwa.test:4567/api/graphql",
            """{"data":{"restoreBackup":{"id":"job-42","status":{"mangaProgress":0,"state":"IDLE","totalManga":0}}}}""");

        var res = await http.PostAsync("/api/import/tachibk", FileForm("my.tachibk", [9, 8, 7]));
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal("job-42", (await Json(res)).GetProperty("jobId").GetString());

        var call = app.Upstream.Calls.Single(c => c.Method == HttpMethod.Post);
        Assert.StartsWith("multipart/form-data", call.ContentType);
        Assert.Contains("name=operations", call.Body);
        Assert.Contains("restoreBackup(input:{backup:$backup})", call.Body);
        Assert.Contains("\"variables\":{\"backup\":null}", call.Body);
        Assert.Contains("""{"0":["variables.backup"]}""", call.Body);
        Assert.Contains("name=0; filename=my.tachibk", call.Body);

        app.Upstream.Json(HttpMethod.Post, "http://suwa.test:4567/api/graphql",
            """{"data":{"restoreStatus":{"mangaProgress":1,"state":"RESTORING_MANGA","totalManga":4}}}""");
        var status = await Json(await http.GetAsync("/api/import/job-42"));
        Assert.Equal("running", status.GetProperty("state").GetString());
        Assert.Equal(0.25, status.GetProperty("progress").GetDouble());
        Assert.Contains("job-42", app.Upstream.Calls.Last().Body);

        app.Upstream.Json(HttpMethod.Post, "http://suwa.test:4567/api/graphql", """{"data":{"restoreStatus":null}}""");
        Assert.Equal("failure", (await Json(await http.GetAsync("/api/import/gone"))).GetProperty("state").GetString());

        app.Upstream.Json(HttpMethod.Post, "http://suwa.test:4567/api/graphql", """{"errors":[{"message":"bad backup"}],"data":null}""");
        var failed = await http.PostAsync("/api/import/tachibk", FileForm("x.tachibk", [1]));
        Assert.Equal(HttpStatusCode.BadGateway, failed.StatusCode);
        Assert.Equal("bad backup", (await Json(failed)).GetProperty("error").GetString());

        Assert.Equal(HttpStatusCode.BadRequest, (await http.PostAsync("/api/import/tachibk", new StringContent("x"))).StatusCode);
    }

    private static HttpResponseMessage GqlJson(string json) =>
        new(HttpStatusCode.OK) { Content = new StringContent(json, Encoding.UTF8, "application/json") };

    private static void RestoreFlow(LineApp app, Func<string, string?> extra)
    {
        app.Upstream.On(HttpMethod.Post, "http://suwa.test:4567/api/graphql", r =>
        {
            var body = r.Content!.ReadAsStringAsync().Result;
            if (extra(body) is { } custom) return GqlJson(custom);
            if (body.Contains("restoreStatus"))
                return GqlJson("""{"data":{"restoreStatus":{"mangaProgress":3,"state":"SUCCESS","totalManga":3}}}""");
            if (body.Contains("mangas(condition"))
                return GqlJson("""{"data":{"mangas":{"nodes":[{"sourceId":"100","source":null},{"sourceId":"100","source":null},{"sourceId":"200","source":null},{"sourceId":"300","source":null},{"sourceId":"400","source":{"id":"400"}}]}}}""");
            if (body.Contains("fetchExtensions"))
                return GqlJson("""{"data":{"fetchExtensions":{"extensions":[{"pkgName":"pkg.a","name":"Alpha","isInstalled":false,"source":{"nodes":[{"id":"100"},{"id":"101"}]}},{"pkgName":"pkg.b","name":"Beta","isInstalled":true,"source":{"nodes":[{"id":"200"}]}},{"pkgName":"pkg.c","name":"Gamma","isInstalled":false,"source":{"nodes":[{"id":"999"}]}}]}}}""");
            return GqlJson("""{"data":{"updateExtension":{"extension":{"pkgName":"x"}}}}""");
        });
    }

    [Fact]
    public async Task SuccessfulRestoreInstallsOnlyMissingExtensionsOnceAndReportsThem()
    {
        using var app = new LineApp();
        var http = app.Ready();
        RestoreFlow(app, _ => null);

        var status = await Json(await http.GetAsync("/api/import/job-1"));
        Assert.Equal("success", status.GetProperty("state").GetString());
        var ext = status.GetProperty("extensions");
        Assert.Equal(["Alpha"], ext.GetProperty("installed").EnumerateArray().Select(e => e.GetString()!).ToArray());
        Assert.Equal(["300"], ext.GetProperty("unmatched").EnumerateArray().Select(e => e.GetString()!).ToArray());
        Assert.Equal(0, ext.GetProperty("failed").GetArrayLength());

        var installs = app.Upstream.Calls.Where(c => c.Body!.Contains("updateExtension")).ToList();
        var only = Assert.Single(installs);
        Assert.Contains("pkg.a", only.Body);
        Assert.Single(app.Upstream.Calls, c => c.Body!.Contains("fetchExtensions"));

        // A second poll of the same job reuses the result: no new fetch or install.
        var again = await Json(await http.GetAsync("/api/import/job-1"));
        Assert.Equal("Alpha", again.GetProperty("extensions").GetProperty("installed")[0].GetString());
        Assert.Single(app.Upstream.Calls, c => c.Body!.Contains("fetchExtensions"));
        Assert.Single(app.Upstream.Calls, c => c.Body!.Contains("updateExtension"));
    }

    [Fact]
    public async Task ExtensionInstallErrorsAreReportedAndDoNotFailTheRestore()
    {
        using var app = new LineApp();
        var http = app.Ready();
        RestoreFlow(app, b => b.Contains("updateExtension") ? """{"errors":[{"message":"download failed"}],"data":null}""" : null);
        var status = await Json(await http.GetAsync("/api/import/job-2"));
        Assert.Equal("success", status.GetProperty("state").GetString());
        var ext = status.GetProperty("extensions");
        Assert.Equal(0, ext.GetProperty("installed").GetArrayLength());
        Assert.Contains("download failed", ext.GetProperty("failed")[0].GetString());

        using var app2 = new LineApp();
        var http2 = app2.Ready();
        RestoreFlow(app2, b => b.Contains("fetchExtensions") ? """{"errors":[{"message":"repo unreachable"}],"data":null}""" : null);
        var s2 = await Json(await http2.GetAsync("/api/import/job-3"));
        Assert.Equal("success", s2.GetProperty("state").GetString());
        Assert.Equal("repo unreachable", s2.GetProperty("extensions").GetProperty("error").GetString());
    }

    [Fact]
    public async Task CbrWithUnreadableArchiveIsIndexedWithoutPagesAndPageCallFails()
    {
        using var app = new LineApp(seed: root => File.WriteAllBytes(Path.Combine(root, "fake.cbr"), [0x52, 0x61, 0x72, 0x21, 0, 0]));
        var http = app.Ready();
        var books = await Json(await http.GetAsync("/api/books"));
        Assert.Equal(1, books.GetArrayLength());
        Assert.Equal("cbr", books[0].GetProperty("format").GetString());
        Assert.False(books[0].GetProperty("hasCover").GetBoolean());
        var id = books[0].GetProperty("id").GetString();
        Assert.True((int)(await http.GetAsync($"/api/books/{id}/pages")).StatusCode is 422 or 415);
    }

    [Fact]
    public async Task CbrThatIsReallyAZipIsReadAsZip()
    {
        using var app = new LineApp(seed: root => Fixtures.Cbz(Path.Combine(root, "zipped.cbr"), "p1.png", "p2.png"));
        var http = app.Ready();
        var books = await Json(await http.GetAsync("/api/books"));
        Assert.Equal("cbr", books[0].GetProperty("format").GetString());
        Assert.Equal(2, books[0].GetProperty("pageCount").GetInt32());
        Assert.True(books[0].GetProperty("hasCover").GetBoolean());
        var id = books[0].GetProperty("id").GetString();
        Assert.Equal(2, (await Json(await http.GetAsync($"/api/books/{id}/pages"))).GetProperty("count").GetInt32());
        Assert.Equal(HttpStatusCode.OK, (await http.GetAsync($"/api/books/{id}/pages/1")).StatusCode);
    }

    [Fact]
    public async Task SyncedStateRoundTripsAndValidates()
    {
        using var app = Seeded();
        var http = app.Ready();
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync("/api/state/history.hidden")).StatusCode);

        var put = await http.PutAsync("/api/state/history.hidden", new StringContent("{\"before\":5,\"series\":{\"1\":9}}", Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.NoContent, put.StatusCode);
        var got = await http.GetAsync("/api/state/history.hidden");
        Assert.Equal(HttpStatusCode.OK, got.StatusCode);
        Assert.Equal("application/json", got.Content.Headers.ContentType?.MediaType);
        var json = await Json(got);
        Assert.Equal(5, json.GetProperty("before").GetInt32());
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync("/api/state/updates.hidden")).StatusCode);

        Assert.Equal(HttpStatusCode.BadRequest, (await http.GetAsync("/api/state/other")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PutAsync("/api/state/other", new StringContent("{}", Encoding.UTF8, "application/json"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PutAsync("/api/state/updates.hidden", new StringContent("{nope", Encoding.UTF8, "application/json"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await http.PutAsync("/api/state/updates.hidden", new StringContent("\"" + new string('x', 300 * 1024) + "\"", Encoding.UTF8, "application/json"))).StatusCode);
    }
}
