using System.IO.Compression;
using System.Text;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;

namespace Shelf.Server.Tests;

public static class Fixtures
{
    // 1x1 PNG
    public static readonly byte[] Png = Convert.FromBase64String(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==");

    /// <summary>A PNG-signed blob whose tail identifies it, so tests can tell pages apart.</summary>
    public static byte[] Page(string tag) => [.. Png, .. Encoding.ASCII.GetBytes(tag)];

    public static void Zip(string path, params (string Name, byte[] Data)[] entries)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        using var fs = File.Create(path);
        using var zip = new ZipArchive(fs, ZipArchiveMode.Create);
        foreach (var (name, data) in entries)
        {
            using var s = zip.CreateEntry(name).Open();
            s.Write(data);
        }
    }

    public static void Cbz(string path, params string[] pageNames) =>
        Zip(path, pageNames.Select(n => (n, Page(n))).ToArray());

    public static void Pdf(string path, int padBytes = 0)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        var body = "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
                   "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 10 10]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n";
        File.WriteAllText(path, body + new string('x', padBytes));
    }

    public const string OpfWithMeta = """
        <?xml version="1.0"?>
        <package xmlns="http://www.idpf.org/2007/opf" version="2.0">
          <metadata xmlns:opf="http://www.idpf.org/2007/opf"><meta name="cover" content="cov"/></metadata>
          <manifest><item id="cov" href="images/cover.png" media-type="image/png"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest>
        </package>
        """;

    public const string OpfWithProperty = """
        <?xml version="1.0"?>
        <package xmlns="http://www.idpf.org/2007/opf" version="3.0">
          <manifest><item id="a" href="a.xhtml" media-type="application/xhtml+xml"/>
            <item id="img" href="../art/front%20cover.png" media-type="image/png" properties="cover-image"/></manifest>
        </package>
        """;

    public static void Epub(string path, string opf = OpfWithMeta, string opfPath = "OEBPS/content.opf", string? coverEntry = "OEBPS/images/cover.png")
    {
        var container = $"""<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="{opfPath}" media-type="application/oebps-package+xml"/></rootfiles></container>""";
        var entries = new List<(string, byte[])>
        {
            ("mimetype", Encoding.ASCII.GetBytes("application/epub+zip")),
            ("META-INF/container.xml", Encoding.UTF8.GetBytes(container)),
            (opfPath, Encoding.UTF8.GetBytes(opf)),
        };
        if (coverEntry is not null) entries.Add((coverEntry, Page("epub-cover")));
        Zip(path, entries.ToArray());
    }
}

public sealed class ShelfApp : WebApplicationFactory<Program>
{
    public string DataDir { get; } = Directory.CreateTempSubdirectory("shelf-data-").FullName;
    public string BooksDir { get; } = Directory.CreateTempSubdirectory("shelf-books-").FullName;
    public string WebDir { get; } = Directory.CreateTempSubdirectory("shelf-web-").FullName;
    public FakeHttp Upstream { get; } = new();
    private readonly Dictionary<string, string?> _settings;

    public ShelfApp(Dictionary<string, string?>? settings = null, Action<string>? seed = null)
    {
        _settings = settings ?? [];
        File.WriteAllText(Path.Combine(WebDir, "index.html"), "<html>shelf-index</html>");
        seed?.Invoke(BooksDir);
    }

    /// <summary>Indexes the books dir now (the host also scans in the background; scans are serialized).</summary>
    public HttpClient Ready()
    {
        var c = CreateClient();
        Services.GetRequiredService<Library>().Rescan();
        return c;
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseSetting("SHELF_DATA", DataDir);
        builder.UseSetting("SHELF_BOOKS_DIRS", BooksDir);
        builder.UseSetting("SHELF_WEB_ROOT", WebDir);
        builder.UseSetting("SUWAYOMI_URL", "http://suwa.test:4567/");
        foreach (var (k, v) in _settings) builder.UseSetting(k, v);
        builder.ConfigureServices(s =>
        {
            s.RemoveAll<Suwayomi>();
            s.AddSingleton(sp => new Suwayomi(sp.GetRequiredService<ShelfOptions>(), Upstream));
        });
    }

    protected override void Dispose(bool disposing)
    {
        base.Dispose(disposing);
        foreach (var d in new[] { DataDir, BooksDir, WebDir })
            try { Directory.Delete(d, true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }
}
