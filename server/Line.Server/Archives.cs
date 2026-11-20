using System.IO.Compression;
using System.Xml.Linq;
using SharpCompress.Archives.Rar;

namespace Line.Server;

/// <summary>Natural ordering for archive entry names: "page2" before "page10", case-insensitive.</summary>
public sealed class NaturalComparer : IComparer<string>
{
    public static readonly NaturalComparer Instance = new();

    public int Compare(string? a, string? b)
    {
        if (ReferenceEquals(a, b)) return 0;
        if (a is null) return -1;
        if (b is null) return 1;
        int i = 0, j = 0;
        while (i < a.Length && j < b.Length)
        {
            if (char.IsAsciiDigit(a[i]) && char.IsAsciiDigit(b[j]))
            {
                var si = i; var sj = j;
                while (i < a.Length && char.IsAsciiDigit(a[i])) i++;
                while (j < b.Length && char.IsAsciiDigit(b[j])) j++;
                var na = a.AsSpan(si, i - si).TrimStart('0');
                var nb = b.AsSpan(sj, j - sj).TrimStart('0');
                if (na.Length != nb.Length) return na.Length < nb.Length ? -1 : 1;
                var c = na.CompareTo(nb, StringComparison.Ordinal);
                if (c != 0) return c;
            }
            else
            {
                var c = char.ToUpperInvariant(a[i]).CompareTo(char.ToUpperInvariant(b[j]));
                if (c != 0) return c;
                i++; j++;
            }
        }
        return (a.Length - i).CompareTo(b.Length - j);
    }
}

/// <summary>Image pages of a comic archive (CBZ via System.IO.Compression, CBR via SharpCompress).</summary>
public static class ComicArchive
{
    private static readonly HashSet<string> ImageExts = new(StringComparer.OrdinalIgnoreCase)
        { ".jpg", ".jpeg", ".png", ".gif", ".webp", ".avif", ".bmp" };
    private const long MaxEntryBytes = 64L * 1024 * 1024;

    public static bool IsImage(string name)
    {
        var file = name.Replace('\\', '/');
        var slash = file.LastIndexOf('/');
        var baseName = slash >= 0 ? file[(slash + 1)..] : file;
        if (baseName.Length == 0 || baseName[0] == '.') return false;
        if (file.StartsWith("__MACOSX/", StringComparison.OrdinalIgnoreCase)) return false;
        return ImageExts.Contains(Path.GetExtension(baseName));
    }

    public static string ContentType(string name) => Path.GetExtension(name).ToLowerInvariant() switch
    {
        ".jpg" or ".jpeg" => "image/jpeg",
        ".png" => "image/png",
        ".gif" => "image/gif",
        ".webp" => "image/webp",
        ".avif" => "image/avif",
        ".bmp" => "image/bmp",
        _ => "application/octet-stream",
    };

    public static string[] SortPages(IEnumerable<string> names) =>
        names.Where(IsImage).OrderBy(n => n, NaturalComparer.Instance).ToArray();

    /// <summary>
    /// True when the archive should be read as RAR. Decided by the file's signature, not its extension:
    /// many .cbr files in the wild are ZIPs (and some .cbz are RARs). Unknown signatures follow the extension.
    /// </summary>
    public static bool IsRar(string path, string format)
    {
        Span<byte> head = stackalloc byte[4];
        int n;
        using (var fs = File.OpenRead(path)) n = fs.Read(head);
        if (n == 4 && head[0] == 0x50 && head[1] == 0x4B) return false; // "PK"
        if (n == 4 && head[0] == 0x52 && head[1] == 0x61 && head[2] == 0x72 && head[3] == 0x21) return true; // "Rar!"
        return format == "cbr";
    }

    public static string[] ListPages(string path, string format)
    {
        if (IsRar(path, format))
        {
            try
            {
                using var rar = RarArchive.Open(path);
                return SortPages(rar.Entries.Where(e => !e.IsDirectory && e.Key is not null).Select(e => e.Key!).ToList());
            }
            catch (SharpCompress.Common.SharpCompressException e) { throw new InvalidDataException(e.Message, e); }
        }
        using var zip = ZipFile.OpenRead(path);
        return SortPages(zip.Entries.Where(e => e.Length > 0).Select(e => e.FullName));
    }

    public static byte[] ReadPage(string path, string format, string name)
    {
        if (IsRar(path, format))
        {
            try
            {
                using var rar = RarArchive.Open(path);
                var entry = rar.Entries.FirstOrDefault(e => e.Key == name) ?? throw new FileNotFoundException(name);
                using var rs = entry.OpenEntryStream();
                return ReadCapped(rs);
            }
            catch (SharpCompress.Common.SharpCompressException e) { throw new InvalidDataException(e.Message, e); }
        }
        using var zip = ZipFile.OpenRead(path);
        var ze = zip.GetEntry(name) ?? throw new FileNotFoundException(name);
        if (ze.Length > MaxEntryBytes) throw new InvalidDataException("page too large");
        using var s = ze.Open();
        return ReadCapped(s);
    }

    private static byte[] ReadCapped(Stream s)
    {
        using var ms = new MemoryStream();
        var buf = new byte[81920];
        int n;
        while ((n = s.Read(buf)) > 0)
        {
            if (ms.Length + n > MaxEntryBytes) throw new InvalidDataException("page too large");
            ms.Write(buf, 0, n);
        }
        return ms.ToArray();
    }
}

/// <summary>Reads the cover image out of an EPUB (zip) using its OPF package document.</summary>
public static class EpubCover
{
    public static byte[]? Extract(string path)
    {
        using var zip = ZipFile.OpenRead(path);
        var container = zip.GetEntry("META-INF/container.xml");
        if (container is null) return null;
        string? opfPath;
        using (var s = container.Open())
        {
            var doc = XDocument.Load(s);
            opfPath = doc.Descendants().FirstOrDefault(e => e.Name.LocalName == "rootfile")?.Attribute("full-path")?.Value;
        }
        if (opfPath is null) return null;
        var opf = zip.GetEntry(opfPath);
        if (opf is null) return null;
        using var os = opf.Open();
        var href = FindCoverHref(XDocument.Load(os));
        if (href is null) return null;
        var entry = zip.GetEntry(ResolveHref(opfPath, href));
        if (entry is null || entry.Length > 32 * 1024 * 1024) return null;
        using var es = entry.Open();
        using var ms = new MemoryStream();
        es.CopyTo(ms);
        return ms.ToArray();
    }

    /// <summary>Cover href (relative to the OPF) from properties="cover-image", else the EPUB 2 meta name="cover".</summary>
    public static string? FindCoverHref(XDocument opf)
    {
        var items = opf.Descendants().Where(e => e.Name.LocalName == "item").ToList();
        var byProp = items.FirstOrDefault(i => (i.Attribute("properties")?.Value ?? "")
            .Split(' ', StringSplitOptions.RemoveEmptyEntries).Contains("cover-image"));
        if (byProp is not null) return byProp.Attribute("href")?.Value;

        var coverId = opf.Descendants().FirstOrDefault(e => e.Name.LocalName == "meta" && e.Attribute("name")?.Value == "cover")
            ?.Attribute("content")?.Value;
        if (coverId is null) return null;
        return items.FirstOrDefault(i => i.Attribute("id")?.Value == coverId)?.Attribute("href")?.Value;
    }

    /// <summary>Resolves an OPF-relative href to a zip entry name ("OEBPS/content.opf" + "../img/c.jpg" = "img/c.jpg").</summary>
    public static string ResolveHref(string opfPath, string href)
    {
        var hashAt = href.IndexOf('#');
        if (hashAt >= 0) href = href[..hashAt];
        href = Uri.UnescapeDataString(href);
        var slash = opfPath.LastIndexOf('/');
        var parts = new List<string>();
        if (!href.StartsWith('/') && slash >= 0) parts.AddRange(opfPath[..slash].Split('/', StringSplitOptions.RemoveEmptyEntries));
        foreach (var seg in href.Split('/', StringSplitOptions.RemoveEmptyEntries))
        {
            if (seg == ".") continue;
            if (seg == "..") { if (parts.Count > 0) parts.RemoveAt(parts.Count - 1); }
            else parts.Add(seg);
        }
        return string.Join('/', parts);
    }
}
