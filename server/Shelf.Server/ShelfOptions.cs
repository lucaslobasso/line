namespace Shelf.Server;

public sealed record ShelfOptions(int Port, string DataDir, string[] BooksDirs, string SuwayomiUrl, string WebDir)
{
    public const string Version = "0.1.0";

    public string? SuwayomiUser { get; init; }
    public string? SuwayomiPass { get; init; }

    public string CoversDir => Path.Combine(DataDir, "covers");
    public string TempDir => Path.Combine(DataDir, "tmp");
    public bool BooksEnabled => BooksDirs.Any(Directory.Exists);

    public static ShelfOptions From(IConfiguration c)
    {
        var inDocker = Environment.GetEnvironmentVariable("DOTNET_RUNNING_IN_CONTAINER") == "true";
        var port = int.TryParse(c["SHELF_PORT"], out var p) && p is > 0 and < 65536 ? p : 7337;

        var data = c["SHELF_DATA"];
        if (string.IsNullOrWhiteSpace(data)) data = inDocker ? "/data" : "./data";

        var booksRaw = c["SHELF_BOOKS_DIRS"];
        if (string.IsNullOrWhiteSpace(booksRaw)) booksRaw = inDocker ? "/books" : "./books";
        var books = booksRaw.Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Select(Path.GetFullPath).Distinct().ToArray();

        var suwayomi = c["SUWAYOMI_URL"]?.Trim().TrimEnd('/');
        if (string.IsNullOrEmpty(suwayomi)) suwayomi = "http://localhost:4567";
        if (!Uri.TryCreate(suwayomi, UriKind.Absolute, out var u) || u.Scheme is not ("http" or "https"))
            throw new InvalidOperationException($"SUWAYOMI_URL '{suwayomi}' is not an http(s) URL, e.g. http://suwayomi:4567");

        var web = c["SHELF_WEB_ROOT"];
        if (string.IsNullOrWhiteSpace(web)) web = Path.Combine(AppContext.BaseDirectory, "wwwroot");

        return new ShelfOptions(port, Path.GetFullPath(data), books, suwayomi, Path.GetFullPath(web))
        {
            SuwayomiUser = Opt(c, "SUWAYOMI_USER"),
            SuwayomiPass = Opt(c, "SUWAYOMI_PASS"),
        };
    }

    private static string? Opt(IConfiguration c, string key) => c[key]?.Trim() is { Length: > 0 } v ? v : null;
}
