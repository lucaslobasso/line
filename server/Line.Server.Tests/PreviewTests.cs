using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using StbImageSharp;
using Transit;

namespace Line.Server.Tests;

/// <summary>Smart Hub Preview: the Continue reading rule, the poster images and /tv/preview.json as wired in Program.cs.</summary>
public class PreviewTests
{
    private static readonly PvManga Manga = new(7, "Blue Box");
    private const long Hour = 3_600_000;

    private static PvChapter Ch(int order, bool read = false, int page = 0, long readAt = 0, long fetched = 0, int manga = 7,
        string name = "", double number = -2) =>
        new(manga * 1000 + order, manga, name, number == -2 ? order : number, order, read, page, readAt, fetched,
            new PvManga(manga, "Series " + manga));

    // ---- the rule ----

    [Fact]
    public void Started_unfinished_chapter_is_continued()
    {
        var top = Ch(5, page: 3, readAt: 10 * Hour);
        var pick = ContinueReading.Resolve(top, null);
        Assert.NotNull(pick);
        Assert.Equal(top.Id, pick.Chapter.Id);
        Assert.Equal(PvKind.InProgress, pick.Kind);
    }

    [Fact]
    public void Read_chapter_continues_with_the_next_unread_one()
    {
        var chapters = new[] { Ch(4, read: true), Ch(5, read: true, readAt: 10 * Hour, fetched: Hour), Ch(6, fetched: Hour), Ch(7, fetched: Hour) };
        var pick = ContinueReading.Resolve(chapters[1], chapters);
        Assert.Equal(chapters[2].Id, pick!.Chapter.Id);
        Assert.Equal(PvKind.Next, pick.Kind);
        Assert.Equal("Ch. 6", ContinueReading.Subtitle(pick));
    }

    [Fact]
    public void Caught_up_series_with_a_new_chapter_shows_it_as_new()
    {
        var top = Ch(5, read: true, readAt: 10 * Hour, fetched: Hour);
        var chapters = new[] { Ch(4, read: true), top, Ch(6, fetched: 20 * Hour, name: "The Rival") };
        var pick = ContinueReading.Resolve(top, chapters);
        Assert.Equal(PvKind.New, pick!.Kind);
        Assert.Equal("New chapter · Ch. 6 · The Rival", ContinueReading.Subtitle(pick));
    }

    [Fact]
    public void Caught_up_without_new_chapters_shows_nothing()
    {
        var top = Ch(5, read: true, readAt: 10 * Hour);
        Assert.Null(ContinueReading.Resolve(top, [Ch(4, read: true), top]));
    }

    [Fact]
    public void New_chapter_past_unread_ones_is_not_next()
    {
        // Read up to 5, 6..8 were already there unread, 9 just came out: the tile is 6, not 9.
        var top = Ch(5, read: true, readAt: 10 * Hour);
        var chapters = new[] { top, Ch(6, fetched: Hour), Ch(7, fetched: Hour), Ch(8, fetched: Hour), Ch(9, fetched: 20 * Hour) };
        var pick = ContinueReading.Resolve(top, chapters);
        Assert.Equal(chapters[1].Id, pick!.Chapter.Id);
        Assert.Equal(PvKind.Next, pick.Kind);
    }

    [Fact]
    public void Opened_on_the_first_page_continues_after_the_last_read_one()
    {
        var top = Ch(6, page: 0, readAt: 10 * Hour, fetched: Hour);
        var chapters = new[] { Ch(5, read: true, readAt: 9 * Hour), top, Ch(7) };
        Assert.Equal(top.Id, ContinueReading.Resolve(top, chapters)!.Chapter.Id);
        // Never finished anything: not a series being read.
        Assert.Null(ContinueReading.Resolve(Ch(1, readAt: Hour), [Ch(1, readAt: Hour), Ch(2)]));
    }

    [Fact]
    public void Tops_keep_one_per_series_newest_first_and_respect_history_hidden()
    {
        var history = new[]
        {
            Ch(3, readAt: 50 * Hour, manga: 1), Ch(2, read: true, readAt: 40 * Hour, manga: 1),
            Ch(9, readAt: 30 * Hour, manga: 2), Ch(4, readAt: 20 * Hour, manga: 3), Ch(1, readAt: 5 * Hour, manga: 4),
        };
        var hidden = PvHidden.Parse("""{"before": 10800000000, "series": {"2": 108000000}}"""); // before 3000 h; series 2 at 30 h
        hidden = hidden with { Before = 10 * Hour };
        var tops = ContinueReading.Tops(history, hidden, 10);
        Assert.Equal([1, 3], tops.Select(t => t.MangaId));
        Assert.Equal(history[0].Id, tops[0].Id);
        Assert.Single(ContinueReading.Tops(history, PvHidden.None, 1));
    }

    [Fact]
    public void Hidden_state_parses_defensively()
    {
        Assert.Equal(PvHidden.None, PvHidden.Parse(null));
        Assert.Equal(0, PvHidden.Parse("not json").Before);
        var h = PvHidden.Parse("""{"before":"x","series":{"5":12,"x":1,"6":"y"}}""");
        Assert.Equal(0, h.Before);
        Assert.Equal(12, Assert.Single(h.Series).Value);
    }

    [Theory]
    [InlineData("", 6, "Ch. 6")]
    [InlineData("Chapter 6", 6, "Ch. 6")]
    [InlineData("Ch. 6.5", 6.5, "Ch. 6.5")]
    [InlineData("Vol.2 Chapter 6: Home", 6, "Ch. 6 · Vol.2 Chapter 6: Home")]
    [InlineData("Oneshot", -1, "Oneshot")]
    public void Chapter_labels(string name, double number, string expected) =>
        Assert.Equal(expected, ContinueReading.ChapterLabel(Ch(6, name: name, number: number)));

    // ---- images ----

    private static byte[] Jpeg(int w, int h)
    {
        var rgb = new byte[w * h * 3];
        for (var i = 0; i < rgb.Length; i++) rgb[i] = (byte)(i * 31 % 251);
        using var ms = new MemoryStream();
        new StbImageWriteSharp.ImageWriter().WriteJpg(rgb, w, h, StbImageWriteSharp.ColorComponents.RedGreenBlue, ms, 95);
        return ms.ToArray();
    }

    private static (int W, int H) SizeOf(byte[] img)
    {
        using var ms = new MemoryStream(img);
        var info = ImageInfo.FromStream(ms)!.Value;
        return (info.Width, info.Height);
    }

    [Theory]
    [InlineData(800, 1200)]  // 2:3, larger
    [InlineData(1500, 1000)] // landscape: cropped
    [InlineData(100, 120)]   // smaller than the minimum: enlarged
    public void Poster_is_a_240x360_jpeg_within_the_limit(int w, int h)
    {
        var poster = PreviewImage.Poster(Jpeg(w, h));
        Assert.NotNull(poster);
        Assert.Equal((240, 360), SizeOf(poster));
        Assert.True(poster.Length <= TransitPreviewRatio.MaxBytes);
        Assert.Equal(0xFF, poster[0]);
        Assert.Equal(0xD8, poster[1]);
    }

    // A 1x1 lossy WebP.
    private static readonly byte[] TinyWebp = Convert.FromBase64String("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA");

    [Fact]
    public void Webp_is_detected_by_its_riff_magic()
    {
        Assert.True(WebpConverter.IsWebp(TinyWebp));
        Assert.True(WebpConverter.IsWebp(Encoding.ASCII.GetBytes("RIFF\0\0\0\0WEBPVP8 ")));
        Assert.False(WebpConverter.IsWebp(Encoding.ASCII.GetBytes("RIFF\0\0\0\0WAVEfmt ")));
        Assert.False(WebpConverter.IsWebp(Fixtures.Png));
        Assert.False(WebpConverter.IsWebp([]));
    }

    [Fact]
    public void A_missing_dwebp_gives_null_not_an_exception()
    {
        WebpConverter.BinaryOverride = "line-no-such-dwebp";
        try
        {
            Assert.Null(WebpConverter.ToPng(TinyWebp));
            Assert.Null(PreviewImage.Poster(TinyWebp));
        }
        finally { WebpConverter.BinaryOverride = null; }
    }

    [Fact]
    public void Webp_covers_are_converted_when_dwebp_is_installed()
    {
        var onPath = (Environment.GetEnvironmentVariable("PATH") ?? "").Split(Path.PathSeparator)
            .Any(d => d.Length > 0 && (File.Exists(Path.Combine(d, "dwebp")) || File.Exists(Path.Combine(d, "dwebp.exe"))));
        if (!onPath && string.IsNullOrEmpty(Environment.GetEnvironmentVariable("LINE_DWEBP"))) return; // skipped: no dwebp here (CI image has libwebp-tools)
        var poster = PreviewImage.Poster(TinyWebp);
        Assert.NotNull(poster);
        Assert.Equal((240, 360), SizeOf(poster));
    }

    [Fact]
    public void Poster_also_reads_png_and_refuses_the_rest()
    {
        Assert.Equal((240, 360), SizeOf(PreviewImage.Poster(Fixtures.Png)!));
        Assert.Null(PreviewImage.Poster(Encoding.ASCII.GetBytes("RIFF\0\0\0\0WEBPVP8 not really")));
        Assert.Null(PreviewImage.Poster([]));
        Assert.Equal((240, 360), SizeOf(PreviewImage.Placeholder));
    }

    // ---- endpoint ----

    private const string Graphql = "http://suwa.test:4567/api/graphql";

    private static string Node(int id, int manga, int order, bool read, int page, long readAtSec, long fetchedSec, bool withManga, string name = "")
    {
        var json = "{\"id\":" + id + ",\"mangaId\":" + manga + ",\"name\":\"" + name + "\",\"chapterNumber\":" + order +
                   ",\"sourceOrder\":" + order + ",\"isRead\":" + (read ? "true" : "false") + ",\"lastPageRead\":" + page +
                   ",\"pageCount\":20,\"lastReadAt\":\"" + readAtSec + "\",\"fetchedAt\":\"" + fetchedSec + "\"";
        if (withManga) json += ",\"manga\":{\"id\":" + manga + ",\"title\":\"Series " + manga + "\",\"thumbnailUrl\":\"/api/v1/manga/" + manga + "/thumbnail\"}";
        return json + "}";
    }

    private static string Nodes(params string[] nodes) => """{"data":{"chapters":{"nodes":[""" + string.Join(',', nodes) + "]}}}";

    /// <summary>Series 1: reading ch 3 (page 4). Series 2: read ch 5, ch 6 new. Series 3: caught up. Series 4: hidden.</summary>
    private static void Library(FakeHttp up)
    {
        up.On(HttpMethod.Post, Graphql, req =>
        {
            var body = req.Content!.ReadAsStringAsync().Result;
            string json;
            if (body.Contains("LAST_READ_AT"))
                json = Nodes(Node(13, 1, 3, false, 4, 5000, 100, true), Node(25, 2, 5, true, 19, 4000, 100, true),
                    Node(24, 2, 4, true, 19, 3900, 100, true), Node(35, 3, 5, true, 19, 3000, 100, true), Node(41, 4, 1, false, 2, 2000, 100, true));
            else if (body.Contains("\"id\":2"))
                json = Nodes(Node(26, 2, 6, false, 0, 0, 4500, false, "The Rival"), Node(25, 2, 5, true, 19, 4000, 100, false));
            else if (body.Contains("\"id\":3"))
                json = Nodes(Node(35, 3, 5, true, 19, 3000, 100, false));
            else json = Nodes();
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(json, Encoding.UTF8, "application/json") };
        });
    }

    [Fact]
    public async Task Preview_json_lists_continue_reading()
    {
        using var app = new LineApp();
        Library(app.Upstream);
        var http = app.CreateClient();
        Assert.Equal(HttpStatusCode.NoContent, (await http.PutAsync("/api/state/history.hidden",
            new StringContent("""{"before":0,"series":{"4":2000000}}""", Encoding.UTF8, "application/json"))).StatusCode);

        var res = await http.GetAsync("/tv/preview.json");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal("no-store", res.Headers.CacheControl?.ToString());
        var preview = TransitPreview.FromJson(await res.Content.ReadAsByteArrayAsync())!;
        var section = Assert.Single(preview.Sections); // no books dir content: no books section
        Assert.Equal("Continue reading", section.Title);
        Assert.Equal(2, section.Tiles.Count);

        var a = section.Tiles[0];
        Assert.Equal("Series 1", a.Title);
        Assert.Equal("Ch. 3", a.Subtitle);
        Assert.Equal("2by3", a.ImageRatio);
        Assert.False(a.IsPlayable);
        Assert.Equal("""{"a":"read","id":"13","series":"1"}""", a.ActionData);
        Assert.Equal("http://localhost/tv/preview/img/m/1.jpg", a.ImageUrl);

        var b = section.Tiles[1];
        Assert.Equal("New chapter · Ch. 6 · The Rival", b.Subtitle);
        Assert.Equal("""{"a":"read","id":"26","series":"2"}""", b.ActionData);
    }

    [Fact]
    public async Task Preview_is_empty_when_suwayomi_is_down()
    {
        using var app = new LineApp(); // FakeHttp answers 599 to everything
        var res = await app.CreateClient().GetAsync("/tv/preview.json");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var preview = TransitPreview.FromJson(await res.Content.ReadAsByteArrayAsync())!;
        Assert.Empty(preview.Sections);
        Assert.True(preview.Expires > DateTimeOffset.UtcNow.ToUnixTimeSeconds());
    }

    [Fact]
    public async Task Books_in_progress_get_their_own_section()
    {
        using var app = new LineApp(seed: dir => Fixtures.Cbz(Path.Combine(dir, "Akira 01.cbz"), "001.png", "002.png"));
        var http = app.Ready();
        var books = JsonDocument.Parse(await http.GetStringAsync("/api/books")).RootElement;
        var id = books[0].GetProperty("id").GetString()!;
        await http.PutAsync($"/api/books/{id}/progress", new StringContent("""{"locator":"1","percent":0.5,"finished":false}""", Encoding.UTF8, "application/json"));

        var preview = TransitPreview.FromJson(await http.GetByteArrayAsync("/tv/preview.json"))!;
        var tile = Assert.Single(Assert.Single(preview.Sections, s => s.Title == "Books in progress").Tiles);
        Assert.Equal("Akira 01", tile.Title);
        Assert.Equal("50% read", tile.Subtitle);
        Assert.Equal($$"""{"a":"book","id":"{{id}}"}""", tile.ActionData);

        var img = await http.GetAsync($"/tv/preview/img/b/{id}.jpg");
        Assert.Equal(HttpStatusCode.OK, img.StatusCode);
        Assert.Equal("image/jpeg", img.Content.Headers.ContentType?.MediaType);
        Assert.Equal((240, 360), SizeOf(await img.Content.ReadAsByteArrayAsync()));
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync("/tv/preview/img/b/nope.jpg")).StatusCode);
    }

    [Fact]
    public async Task Manga_image_is_resized_and_falls_back_to_the_placeholder()
    {
        using var app = new LineApp();
        app.Upstream.On(HttpMethod.Get, "http://suwa.test:4567/api/v1/manga/1/thumbnail", _ =>
            new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(Jpeg(600, 900)) });
        var http = app.CreateClient();
        var res = await http.GetAsync("/tv/preview/img/m/1.jpg");
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        Assert.Equal("image/jpeg", res.Content.Headers.ContentType?.MediaType);
        var bytes = await res.Content.ReadAsByteArrayAsync();
        Assert.Equal((240, 360), SizeOf(bytes));
        // Unreachable cover: the placeholder, still a valid poster.
        Assert.Equal(PreviewImage.Placeholder, await http.GetByteArrayAsync("/tv/preview/img/m/2.jpg"));
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync("/tv/preview/img/m/x.jpg")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await http.GetAsync("/tv/preview/img/m/1.png")).StatusCode);
    }

    [Fact]
    public async Task Gate_on_preview_takes_the_device_key_in_the_url()
    {
        const string secret = "test-secret-0123456789", device = "test-device-key";
        var users = Path.Combine(Directory.CreateTempSubdirectory("line-users-").FullName, "users.json");
        var u = new TransitUser { Name = "kai" };
        TransitAuth.SetPin(u, "1234", 1000);
        new TransitAuth(new TransitAuthOptions { Secret = secret, UsersPath = users }).Users.Change(l => { l.Add(u); return 0; });
        using var app = new LineApp(new() { ["TRANSIT_SECRET"] = secret, ["TRANSIT_DEVICE_KEY"] = device, ["TRANSIT_USERS"] = users });
        Library(app.Upstream);
        var http = app.CreateClient();

        Assert.Equal(HttpStatusCode.Unauthorized, (await http.GetAsync("/tv/preview.json")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.GetAsync("/tv/preview/img/m/1.jpg")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.GetAsync("/tv/preview.json?k=wrong")).StatusCode);

        var res = await http.GetAsync("/tv/preview.json?k=" + device);
        Assert.Equal(HttpStatusCode.OK, res.StatusCode);
        var tile = TransitPreview.FromJson(await res.Content.ReadAsByteArrayAsync())!.Sections[0].Tiles[0];
        Assert.Equal("http://localhost/tv/preview/img/m/1.jpg?k=" + device, tile.ImageUrl);
        Assert.Equal(HttpStatusCode.OK, (await http.GetAsync(new Uri(tile.ImageUrl).PathAndQuery)).StatusCode);
    }
}
