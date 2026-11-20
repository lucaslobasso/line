using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text;

namespace Line.Server;

public static class BookFormats
{
    public static readonly string[] Extensions = [".pdf", ".epub", ".cbz", ".cbr"];

    public static string? FromPath(string path) => Path.GetExtension(path).ToLowerInvariant() switch
    {
        ".pdf" => "pdf",
        ".epub" => "epub",
        ".cbz" => "cbz",
        ".cbr" => "cbr",
        _ => null,
    };

    public static string ContentType(string format) => format switch
    {
        "pdf" => "application/pdf",
        "epub" => "application/epub+zip",
        "cbz" => "application/vnd.comicbook+zip",
        "cbr" => "application/vnd.comicbook-rar",
        _ => "application/octet-stream",
    };
}

/// <summary>Sniffs image types from magic bytes; null when it is not an image we accept.</summary>
public static class ImageSniff
{
    public static string? ContentType(ReadOnlySpan<byte> b)
    {
        if (b.Length >= 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF) return "image/jpeg";
        if (b.Length >= 8 && b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47) return "image/png";
        if (b.Length >= 12 && b[..4].SequenceEqual("RIFF"u8) && b.Slice(8, 4).SequenceEqual("WEBP"u8)) return "image/webp";
        if (b.Length >= 6 && b[..4].SequenceEqual("GIF8"u8)) return "image/gif";
        if (b.Length >= 12 && b.Slice(4, 4).SequenceEqual("ftyp"u8) && (b.Slice(8, 4).SequenceEqual("avif"u8) || b.Slice(8, 4).SequenceEqual("avis"u8))) return "image/avif";
        if (b.Length >= 2 && b[0] == 0x42 && b[1] == 0x4D) return "image/bmp";
        return null;
    }
}

/// <summary>Resolves user-supplied folder/file names to paths that cannot leave the books root.</summary>
public static class SafePath
{
    /// <summary>A relative folder like "Manga/One Piece": no rooted paths, no "..", no invalid characters. Null when unsafe.</summary>
    public static string? Folder(string? folder)
    {
        if (string.IsNullOrWhiteSpace(folder)) return "";
        var parts = new List<string>();
        foreach (var raw in folder.Split('/', '\\'))
        {
            var seg = raw.Trim();
            if (seg.Length == 0 || seg == ".") continue;
            if (seg == ".." || seg.Contains(':') || seg.IndexOfAny(Path.GetInvalidFileNameChars()) >= 0 || seg.EndsWith('.')) return null;
            parts.Add(seg);
        }
        return string.Join('/', parts);
    }

    /// <summary>The bare file name; null when it is empty or its extension is not a book format.</summary>
    public static string? BookFileName(string? name)
    {
        if (string.IsNullOrWhiteSpace(name)) return null;
        var file = name.Replace('\\', '/');
        file = file[(file.LastIndexOf('/') + 1)..].Trim();
        foreach (var ch in Path.GetInvalidFileNameChars()) file = file.Replace(ch, '_');
        if (file.Length == 0 || file.StartsWith('.') || file.Contains("..")) return null;
        return BookFormats.FromPath(file) is null ? null : file;
    }

    /// <summary>Full path of root/folder/name, verified to stay inside root. Null when unsafe.</summary>
    public static string? Combine(string root, string? folder, string? name)
    {
        var f = Folder(folder);
        var n = BookFileName(name);
        if (f is null || n is null) return null;
        var rootFull = Path.GetFullPath(root);
        var full = Path.GetFullPath(Path.Combine(rootFull, f, n));
        var prefix = rootFull.EndsWith(Path.DirectorySeparatorChar) ? rootFull : rootFull + Path.DirectorySeparatorChar;
        return full.StartsWith(prefix, StringComparison.Ordinal) ? full : null;
    }
}

/// <summary>Scans the books dirs into the store, keeps covers, watches the dirs for changes.</summary>
public sealed class Library : IDisposable
{
    private readonly LineOptions _opts;
    private readonly Store _store;
    private readonly SemaphoreSlim _scanLock = new(1, 1);
    private readonly List<FileSystemWatcher> _watchers = [];
    private readonly Timer _debounce;
    private readonly ConcurrentDictionary<string, (long Mtime, string[] Pages)> _pages = new();

    public Library(LineOptions opts, Store store)
    {
        _opts = opts;
        _store = store;
        Directory.CreateDirectory(opts.CoversDir);
        Directory.CreateDirectory(opts.TempDir);
        _debounce = new Timer(_ => _ = Task.Run(() => RescanQuietly()), null, Timeout.Infinite, Timeout.Infinite);
    }

    /// <summary>Stable id: first 16 hex chars of SHA-256 over the relative path with '/' separators.</summary>
    public static string IdFor(string relativePath)
    {
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(relativePath.Replace('\\', '/')));
        return Convert.ToHexString(hash, 0, 8).ToLowerInvariant();
    }

    public string CoverPath(string id) => Path.Combine(_opts.CoversDir, id + ".cover");

    public void StartWatching()
    {
        foreach (var dir in _opts.BooksDirs.Where(Directory.Exists))
        {
            try
            {
                var w = new FileSystemWatcher(dir) { IncludeSubdirectories = true, EnableRaisingEvents = true };
                FileSystemEventHandler h = (_, _) => _debounce.Change(2000, Timeout.Infinite);
                w.Created += h; w.Changed += h; w.Deleted += h;
                w.Renamed += (_, _) => _debounce.Change(2000, Timeout.Infinite);
                _watchers.Add(w);
            }
            catch (Exception e) when (e is IOException or ArgumentException or PlatformNotSupportedException)
            {
                Console.WriteLine($"Watching {dir} failed ({e.Message}); use /api/books/rescan");
            }
        }
    }

    private void RescanQuietly()
    {
        try { Rescan(); }
        catch (Exception e) { Console.WriteLine($"Rescan failed: {e.Message}"); }
    }

    /// <summary>Walks every books dir, (re)indexes changed files and drops missing ones. Returns the book count.</summary>
    public int Rescan()
    {
        _scanLock.Wait();
        try
        {
            var existing = _store.Books().ToDictionary(b => b.Id);
            var seen = new HashSet<string>();
            var opts = new EnumerationOptions { RecurseSubdirectories = true, IgnoreInaccessible = true, AttributesToSkip = FileAttributes.Hidden | FileAttributes.System };
            foreach (var dir in _opts.BooksDirs)
            {
                if (!Directory.Exists(dir)) continue;
                foreach (var file in Directory.EnumerateFiles(dir, "*", opts))
                {
                    if (BookFormats.FromPath(file) is null || Path.GetFileName(file).StartsWith('.')) continue;
                    var id = IdFor(Path.GetRelativePath(dir, file));
                    if (!seen.Add(id)) continue; // same relative path under two dirs: first one wins
                    existing.TryGetValue(id, out var old);
                    var row = IndexFile(dir, file, old);
                    if (row is not null && row != old) _store.UpsertBook(row);
                }
            }
            _store.RemoveBooks(existing.Keys.Where(id => !seen.Contains(id)).ToList());
            foreach (var id in existing.Keys.Where(id => !seen.Contains(id)))
            {
                TryDelete(CoverPath(id));
                _pages.TryRemove(id, out _);
            }
            return seen.Count;
        }
        finally { _scanLock.Release(); }
    }

    /// <summary>Indexes one file that was just written (upload) and returns its row.</summary>
    public BookRow? AddFile(string root, string file)
    {
        _scanLock.Wait();
        try
        {
            var id = IdFor(Path.GetRelativePath(root, file));
            var row = IndexFile(root, file, _store.Book(id));
            if (row is not null) _store.UpsertBook(row);
            return row;
        }
        finally { _scanLock.Release(); }
    }

    private BookRow? IndexFile(string root, string file, BookRow? old)
    {
        var info = new FileInfo(file);
        var rel = Path.GetRelativePath(root, file).Replace('\\', '/');
        var id = IdFor(rel);
        var format = BookFormats.FromPath(file)!;
        var mtime = info.LastWriteTimeUtc.Ticks;
        // Unchanged files keep their row, except comics that could not be read last time (retried: the reader may have improved).
        if (old is not null && old.Path == file && old.SizeBytes == info.Length && old.MtimeTicks == mtime
            && !(old.PageCount is null && format is "cbz" or "cbr"))
            return old with { HasCover = File.Exists(CoverPath(id)) };

        int? pages = null;
        var cover = CoverPath(id);
        try
        {
            switch (format)
            {
                case "cbz" or "cbr":
                    var names = ComicArchive.ListPages(file, format);
                    pages = names.Length;
                    if (names.Length > 0) File.WriteAllBytes(cover, ComicArchive.ReadPage(file, format, names[0]));
                    else TryDelete(cover);
                    break;
                case "epub":
                    var bytes = EpubCover.Extract(file);
                    if (bytes is not null && ImageSniff.ContentType(bytes) is not null) File.WriteAllBytes(cover, bytes);
                    else TryDelete(cover);
                    break;
            }
        }
        catch (Exception e) when (e is IOException or InvalidDataException or System.Xml.XmlException or FileNotFoundException
                                      or UnauthorizedAccessException or NotSupportedException or InvalidOperationException)
        {
            Console.WriteLine($"Could not read {rel}: {e.Message}");
        }
        _pages.TryRemove(id, out _);

        var slash = rel.LastIndexOf('/');
        return new BookRow(id, file, Path.GetFileNameWithoutExtension(file), format, slash >= 0 ? rel[..slash] : "",
            info.Length, mtime, old?.AddedAt ?? Iso.Format(info.LastWriteTimeUtc), pages, File.Exists(cover));
    }

    /// <summary>Sorted image entry names of a CBZ/CBR, cached until the file changes.</summary>
    public string[] Pages(BookRow book)
    {
        var mtime = File.GetLastWriteTimeUtc(book.Path).Ticks;
        if (_pages.TryGetValue(book.Id, out var hit) && hit.Mtime == mtime) return hit.Pages;
        var names = ComicArchive.ListPages(book.Path, book.Format);
        _pages[book.Id] = (mtime, names);
        return names;
    }

    public void SaveCover(string id, byte[] image)
    {
        File.WriteAllBytes(CoverPath(id), image);
        _store.SetHasCover(id, true);
    }

    private static void TryDelete(string path)
    {
        try { File.Delete(path); } catch (IOException) { }
    }

    public void Dispose()
    {
        foreach (var w in _watchers) w.Dispose();
        _debounce.Dispose();
    }
}
