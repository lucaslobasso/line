using System.Collections.Concurrent;
using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using Transit;

namespace Line.Server;

/// <summary>A chapter as the preview needs it. Times are in milliseconds (Suwayomi sends seconds).</summary>
public sealed record PvChapter(int Id, int MangaId, string Name, double ChapterNumber, int SourceOrder, bool IsRead,
    int LastPageRead, long LastReadAt, long FetchedAt, PvManga? Manga = null);

public sealed record PvManga(int Id, string Title);

public enum PvKind { InProgress, Next, New }

/// <summary>One "Continue reading" tile: the chapter a click opens.</summary>
public sealed record PvPick(PvManga Manga, PvChapter Chapter, PvKind Kind);

/// <summary>What History's Clear / Remove hid (the synced `history.hidden` state, docs/api.md): times in ms.</summary>
public sealed record PvHidden(long Before, Dictionary<int, long> Series)
{
    public static readonly PvHidden None = new(0, []);

    public bool Hides(PvChapter top) =>
        top.LastReadAt <= Before || (Series.TryGetValue(top.MangaId, out var at) && top.LastReadAt <= at);

    /// <summary>Reads the stored JSON defensively (like the client's sanitizeHistory).</summary>
    public static PvHidden Parse(string? json)
    {
        if (string.IsNullOrWhiteSpace(json)) return None;
        try
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return None;
            long before = root.TryGetProperty("before", out var b) && b.ValueKind == JsonValueKind.Number && b.TryGetInt64(out var bv) ? bv : 0;
            var series = new Dictionary<int, long>();
            if (root.TryGetProperty("series", out var s) && s.ValueKind == JsonValueKind.Object)
                foreach (var p in s.EnumerateObject())
                    if (int.TryParse(p.Name, NumberStyles.Integer, CultureInfo.InvariantCulture, out var id) &&
                        p.Value.ValueKind == JsonValueKind.Number && p.Value.TryGetInt64(out var at))
                        series[id] = at;
            return new PvHidden(before, series);
        }
        catch (JsonException) { return None; }
    }
}

/// <summary>
/// The "Continue reading" rule (TV "continue watching"), pure so it is unit-tested. Input: History (chapters with a read
/// time, newest first). Per series, its newest history entry decides:
/// (a) unfinished (not read, past the first page) -> that chapter;
/// (b) otherwise the first unread chapter right after the furthest read one, if any: the next chapter of a series being
///     read, or a new chapter of a series the reader had caught up on (fetched after they last read it -> "New").
/// Series removed or cleared from History (history.hidden) are skipped; series never read are not in History at all, and
/// new chapters further down a series than the reader got never come up (only the one right after their place does).
/// </summary>
public static partial class ContinueReading
{
    /// <summary>The newest history entry of each series, newest first, without what history.hidden hides.</summary>
    public static List<PvChapter> Tops(IEnumerable<PvChapter> history, PvHidden hidden, int max)
    {
        var seen = new HashSet<int>();
        var tops = new List<PvChapter>();
        foreach (var c in history)
        {
            if (c.Manga is null || !seen.Add(c.MangaId)) continue;
            if (hidden.Hides(c)) continue;
            tops.Add(c);
            if (tops.Count >= max) break;
        }
        return tops;
    }

    /// <summary>Case (a) needs no chapter list.</summary>
    public static bool InProgress(PvChapter top) => !top.IsRead && top.LastPageRead > 0;

    /// <summary>The tile for a series (null: nothing to continue). <paramref name="chapters"/> = all its chapters (case b).</summary>
    public static PvPick? Resolve(PvChapter top, IReadOnlyList<PvChapter>? chapters)
    {
        var manga = top.Manga!;
        if (InProgress(top)) return new PvPick(manga, top, PvKind.InProgress);
        if (chapters is null || chapters.Count == 0) return null;
        PvChapter? furthest = null;
        foreach (var c in chapters)
            if (c.IsRead && (furthest is null || c.SourceOrder > furthest.SourceOrder)) furthest = c;
        if (furthest is null) return null; // nothing finished yet and the opened chapter is still on its first page
        PvChapter? next = null;
        foreach (var c in chapters)
            if (!c.IsRead && c.SourceOrder > furthest.SourceOrder && (next is null || c.SourceOrder < next.SourceOrder)) next = c;
        if (next is null) return null; // caught up, nothing new
        var kind = next.FetchedAt > top.LastReadAt ? PvKind.New : PvKind.Next;
        return new PvPick(manga, next, kind);
    }

    /// <summary>"Ch. 6" for a number, "Ch. 6 · Name" when the name says more than the number.</summary>
    public static string ChapterLabel(PvChapter c)
    {
        var name = (c.Name ?? "").Trim();
        if (c.ChapterNumber < 0) return name.Length > 0 ? name : "Chapter";
        var num = "Ch. " + c.ChapterNumber.ToString("0.##", CultureInfo.InvariantCulture);
        if (name.Length == 0 || RedundantName(name, c.ChapterNumber)) return num;
        return num + " · " + name;
    }

    [GeneratedRegex(@"^(?:ch(?:apter|\.)?\s*)?(?<n>\d+(?:\.\d+)?)\s*[:.\-]?$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant)]
    private static partial Regex OnlyNumber();

    private static bool RedundantName(string name, double number)
    {
        var m = OnlyNumber().Match(name);
        return m.Success && double.TryParse(m.Groups["n"].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var n) && Math.Abs(n - number) < 0.001;
    }

    public static string Subtitle(PvPick p) =>
        p.Kind == PvKind.New ? "New chapter · " + ChapterLabel(p.Chapter) : ChapterLabel(p.Chapter);
}

/// <summary>
/// Samsung Smart Hub Preview for Line (transit-ui docs/integration.md section 14): GET /tv/preview.json with "Continue
/// reading" from Suwayomi plus "Books in progress", and the 240x360 poster JPEGs under /tv/preview/img/.
/// </summary>
public sealed class LinePreview(Suwayomi suwayomi, Store store, Library library, LineOptions opts)
{
    public const int MaxManga = 20;
    public const int MaxBooks = 10;
    private const string HistoryKey = "history.hidden";
    // The client's fragments (client/src/api/suwayomi.ts): CHAPTER_FIELDS and MANGA_CARD.
    private const string ChapterFields = "id mangaId name chapterNumber scanlator uploadDate sourceOrder isRead isBookmarked" +
                                         " isDownloaded lastPageRead pageCount lastReadAt fetchedAt";
    private const string MangaCard = "id sourceId title thumbnailUrl inLibrary initialized";
    // Like the client's history(): chapters with a read time, newest first.
    private const string HistoryQuery =
        "query($first: Int) { chapters(filter: { lastReadAt: { greaterThan: \"0\" } }, order: [{ by: LAST_READ_AT, byType: DESC }], first: $first)" +
        " { nodes { " + ChapterFields + " manga { " + MangaCard + " } } } }";
    // Like the client's chapters(seriesId).
    private const string ChaptersQuery =
        "query($id: Int!) { chapters(condition: { mangaId: $id }, order: [{ by: SOURCE_ORDER, byType: DESC }]) { nodes { " + ChapterFields + " } } }";

    private readonly ConcurrentDictionary<string, (byte[] Jpg, DateTimeOffset At)> images = new();
    private static readonly TimeSpan ImageTtl = TimeSpan.FromHours(6);

    public async Task<TransitPreview> Build(HttpContext ctx)
    {
        var now = DateTimeOffset.UtcNow;
        var p = new TransitPreviewBuilder();
        // The TV refetches about every 10 minutes and keeps the last tiles on an error: answer within a few seconds.
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ctx.RequestAborted);
        cts.CancelAfter(TimeSpan.FromSeconds(8));
        p.Section("Continue reading");
        try
        {
            foreach (var pick in await Picks(cts.Token))
                p.Tile(pick.Manga.Title, TransitPreview.Url(ctx, "/tv/preview/img/m/" + pick.Manga.Id + ".jpg"),
                    TransitPreviewBuilder.Action("read", pick.Chapter.Id.ToString(CultureInfo.InvariantCulture),
                        ("series", pick.Manga.Id.ToString(CultureInfo.InvariantCulture))),
                    subtitle: ContinueReading.Subtitle(pick), ratio: TransitPreviewRatio.Poster);
        }
        catch (Exception e) when (e is SuwayomiException or OperationCanceledException or KeyNotFoundException or InvalidOperationException)
        {
            if (ctx.RequestAborted.IsCancellationRequested) throw;
            Console.WriteLine($"preview: manga skipped ({e.Message})"); // Suwayomi down or slow: books only
        }
        if (opts.BooksEnabled)
        {
            p.Section("Books in progress");
            foreach (var b in BooksInProgress())
                p.Tile(b.Title, TransitPreview.Url(ctx, "/tv/preview/img/b/" + b.Id + ".jpg"),
                    TransitPreviewBuilder.Action("book", b.Id), subtitle: Percent(b.Progress!), ratio: TransitPreviewRatio.Poster);
        }
        return p.Build(now, TimeSpan.FromHours(12));
    }

    private static string? Percent(BookProgress pr) =>
        pr.Percent > 0 ? ((int)Math.Round(pr.Percent * 100)).ToString(CultureInfo.InvariantCulture) + "% read" : null;

    /// <summary>The default profile's started, unfinished books, most recently read first (the TV fetcher has no profile).</summary>
    public List<Book> BooksInProgress()
    {
        var progress = store.AllProgress(Store.DefaultProfile);
        return store.Books()
            .Where(b => progress.TryGetValue(b.Id, out var pr) && !pr.Finished)
            .Select(b => new Book(b.Id, b.Title, b.Format, b.Folder, b.SizeBytes, b.AddedAt, b.PageCount, b.HasCover, progress[b.Id]))
            .OrderByDescending(b => b.Progress!.UpdatedAt, StringComparer.Ordinal)
            .Take(MaxBooks).ToList();
    }

    public async Task<List<PvPick>> Picks(CancellationToken ct)
    {
        List<PvChapter> history;
        using (var doc = await suwayomi.Query(HistoryQuery, w => w.WriteNumber("first", MaxManga * 15), ct))
            history = Chapters(doc);
        var tops = ContinueReading.Tops(history, PvHidden.Parse(store.GetState(HistoryKey)), MaxManga);
        // Case (b) needs each series' chapter list: a few at a time.
        var lists = new IReadOnlyList<PvChapter>?[tops.Count];
        using var gate = new SemaphoreSlim(4);
        await Task.WhenAll(tops.Select(async (top, i) =>
        {
            if (ContinueReading.InProgress(top)) return;
            await gate.WaitAsync(ct);
            try
            {
                using var doc = await suwayomi.Query(ChaptersQuery, w => w.WriteNumber("id", top.MangaId), ct);
                lists[i] = Chapters(doc);
            }
            catch (SuwayomiException) { } // that series only
            finally { gate.Release(); }
        }));
        var picks = new List<PvPick>();
        for (var i = 0; i < tops.Count; i++)
            if (ContinueReading.Resolve(tops[i], lists[i]) is { } pick) picks.Add(pick);
        return picks;
    }

    /// <summary>data.chapters.nodes as PvChapter (with the manga when the query asked for it).</summary>
    public static List<PvChapter> Chapters(JsonDocument doc)
    {
        var list = new List<PvChapter>();
        foreach (var n in doc.RootElement.GetProperty("data").GetProperty("chapters").GetProperty("nodes").EnumerateArray())
        {
            PvManga? manga = null;
            if (n.TryGetProperty("manga", out var m) && m.ValueKind == JsonValueKind.Object)
                manga = new PvManga((int)Long(m, "id"), Str(m, "title"));
            list.Add(new PvChapter((int)Long(n, "id"), (int)Long(n, "mangaId"), Str(n, "name"),
                n.TryGetProperty("chapterNumber", out var cn) && cn.ValueKind == JsonValueKind.Number ? cn.GetDouble() : -1,
                (int)Long(n, "sourceOrder"), Bool(n, "isRead"), (int)Long(n, "lastPageRead"),
                Long(n, "lastReadAt") * 1000, Long(n, "fetchedAt") * 1000, manga));
        }
        return list;
    }

    // Suwayomi sends Long scalars as strings, Int as numbers.
    private static long Long(JsonElement e, string name)
    {
        if (!e.TryGetProperty(name, out var v)) return 0;
        if (v.ValueKind == JsonValueKind.Number && v.TryGetInt64(out var n)) return n;
        return v.ValueKind == JsonValueKind.String && long.TryParse(v.GetString(), NumberStyles.Integer, CultureInfo.InvariantCulture, out var s) ? s : 0;
    }

    private static string Str(JsonElement e, string name) =>
        e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";

    private static bool Bool(JsonElement e, string name) => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.True;

    // ---- images ----

    /// <summary>A manga cover as a preview poster (Suwayomi's thumbnail endpoint); the placeholder when it cannot be had.</summary>
    public async Task<byte[]> MangaImage(int id, CancellationToken ct)
    {
        var key = "m" + id;
        if (Cached(key) is { } hit) return hit;
        var src = await suwayomi.Bytes($"api/v1/manga/{id}/thumbnail", PreviewImage.MaxSourceBytes, ct);
        if (src is null) return PreviewImage.Placeholder; // not cached: Suwayomi may be back next time
        return Keep(key, PreviewImage.Poster(src) ?? PreviewImage.Placeholder);
    }

    /// <summary>A book's cover as a preview poster, or the placeholder (no cover, or a format stb cannot read).</summary>
    public byte[]? BookImage(string id)
    {
        if (store.Book(id) is null) return null;
        var path = library.CoverPath(id);
        if (!File.Exists(path)) return PreviewImage.Placeholder;
        var key = "b" + id + ":" + File.GetLastWriteTimeUtc(path).Ticks.ToString(CultureInfo.InvariantCulture);
        if (Cached(key) is { } hit) return hit;
        var info = new FileInfo(path);
        var poster = info.Length <= PreviewImage.MaxSourceBytes ? PreviewImage.Poster(File.ReadAllBytes(path)) : null;
        return Keep(key, poster ?? PreviewImage.Placeholder);
    }

    private byte[]? Cached(string key) =>
        images.TryGetValue(key, out var e) && DateTimeOffset.UtcNow - e.At < ImageTtl ? e.Jpg : null;

    private byte[] Keep(string key, byte[] jpg)
    {
        if (images.Count >= 128) images.Clear(); // ~40 tiles at most; a crude bound is enough
        images[key] = (jpg, DateTimeOffset.UtcNow);
        return jpg;
    }
}
