using Microsoft.Data.Sqlite;

namespace Line.Server;

/// <summary>A scanned book as stored. Path is absolute; everything else is what the API shows.</summary>
public sealed record BookRow(string Id, string Path, string Title, string Format, string Folder, long SizeBytes,
    long MtimeTicks, string AddedAt, int? PageCount, bool HasCover);

/// <summary>SQLite storage. One pooled connection per operation; every statement is parameterised.</summary>
public sealed class Store
{
    public const string DefaultProfile = "default";
    private readonly string _connectionString;

    public Store(string dataDir)
    {
        Directory.CreateDirectory(dataDir);
        _connectionString = new SqliteConnectionStringBuilder
        {
            DataSource = Path.Combine(dataDir, "line.db"),
            Pooling = true,
        }.ToString();

        using var c = Open();
        Exec(c, "PRAGMA journal_mode=WAL");
        Exec(c, "CREATE TABLE IF NOT EXISTS profiles(id TEXT PRIMARY KEY, name TEXT NOT NULL, color TEXT NOT NULL)");
        Exec(c, "CREATE TABLE IF NOT EXISTS books(id TEXT PRIMARY KEY, path TEXT NOT NULL, title TEXT NOT NULL, format TEXT NOT NULL, folder TEXT NOT NULL, size_bytes INTEGER NOT NULL, mtime_ticks INTEGER NOT NULL, added_at TEXT NOT NULL, page_count INTEGER, has_cover INTEGER NOT NULL)");
        Exec(c, "CREATE TABLE IF NOT EXISTS progress(profile_id TEXT NOT NULL, book_id TEXT NOT NULL, locator TEXT NOT NULL, percent REAL NOT NULL, finished INTEGER NOT NULL, updated_at TEXT NOT NULL, PRIMARY KEY(profile_id, book_id))");
        Exec(c, "CREATE TABLE IF NOT EXISTS state(key TEXT PRIMARY KEY, json TEXT NOT NULL, updated_at TEXT NOT NULL)");
        Exec(c, "INSERT OR IGNORE INTO profiles(id, name, color) VALUES($id, 'Default', '#7c8cff')", ("$id", DefaultProfile));
    }

    private SqliteConnection Open()
    {
        var c = new SqliteConnection(_connectionString);
        c.Open();
        return c;
    }

    private static void Exec(SqliteConnection c, string sql, params (string, object?)[] args)
    {
        using var cmd = c.CreateCommand();
        cmd.CommandText = sql;
        foreach (var (k, v) in args) cmd.Parameters.AddWithValue(k, v ?? DBNull.Value);
        cmd.ExecuteNonQuery();
    }

    // ---- profiles ----

    public List<Profile> Profiles()
    {
        using var c = Open();
        using var cmd = c.CreateCommand();
        cmd.CommandText = "SELECT id, name, color FROM profiles ORDER BY rowid";
        using var r = cmd.ExecuteReader();
        var list = new List<Profile>();
        while (r.Read()) list.Add(new Profile(r.GetString(0), r.GetString(1), r.GetString(2)));
        return list;
    }

    public Profile AddProfile(string name, string color)
    {
        var p = new Profile(Guid.NewGuid().ToString("N")[..8], name, color);
        using var c = Open();
        Exec(c, "INSERT INTO profiles(id, name, color) VALUES($id, $n, $c)", ("$id", p.Id), ("$n", p.Name), ("$c", p.Color));
        return p;
    }

    public bool DeleteProfile(string id)
    {
        using var c = Open();
        Exec(c, "DELETE FROM progress WHERE profile_id = $id", ("$id", id));
        using var cmd = c.CreateCommand();
        cmd.CommandText = "DELETE FROM profiles WHERE id = $id";
        cmd.Parameters.AddWithValue("$id", id);
        return cmd.ExecuteNonQuery() > 0;
    }

    // ---- synced state (global key -> JSON, shared by every device) ----

    public string? GetState(string key)
    {
        using var c = Open();
        using var cmd = c.CreateCommand();
        cmd.CommandText = "SELECT json FROM state WHERE key = $k";
        cmd.Parameters.AddWithValue("$k", key);
        return cmd.ExecuteScalar() as string;
    }

    public void PutState(string key, string json)
    {
        using var c = Open();
        Exec(c, "INSERT INTO state(key, json, updated_at) VALUES($k, $j, $t) ON CONFLICT(key) DO UPDATE SET json = $j, updated_at = $t",
            ("$k", key), ("$j", json), ("$t", DateTime.UtcNow.ToString("O")));
    }

    // ---- books ----

    private const string BookCols = "id, path, title, format, folder, size_bytes, mtime_ticks, added_at, page_count, has_cover";

    private static BookRow ReadBook(SqliteDataReader r) => new(r.GetString(0), r.GetString(1), r.GetString(2), r.GetString(3),
        r.GetString(4), r.GetInt64(5), r.GetInt64(6), r.GetString(7), r.IsDBNull(8) ? null : r.GetInt32(8), r.GetInt32(9) != 0);

    public List<BookRow> Books()
    {
        using var c = Open();
        using var cmd = c.CreateCommand();
        cmd.CommandText = $"SELECT {BookCols} FROM books";
        using var r = cmd.ExecuteReader();
        var list = new List<BookRow>();
        while (r.Read()) list.Add(ReadBook(r));
        return list;
    }

    public BookRow? Book(string id)
    {
        using var c = Open();
        using var cmd = c.CreateCommand();
        cmd.CommandText = $"SELECT {BookCols} FROM books WHERE id = $id";
        cmd.Parameters.AddWithValue("$id", id);
        using var r = cmd.ExecuteReader();
        return r.Read() ? ReadBook(r) : null;
    }

    public void UpsertBook(BookRow b)
    {
        using var c = Open();
        Exec(c, $"INSERT OR REPLACE INTO books({BookCols}) VALUES($id, $p, $t, $f, $fo, $s, $m, $a, $pc, $hc)",
            ("$id", b.Id), ("$p", b.Path), ("$t", b.Title), ("$f", b.Format), ("$fo", b.Folder), ("$s", b.SizeBytes),
            ("$m", b.MtimeTicks), ("$a", b.AddedAt), ("$pc", b.PageCount), ("$hc", b.HasCover ? 1 : 0));
    }

    public void RemoveBooks(IEnumerable<string> ids)
    {
        using var c = Open();
        foreach (var id in ids)
        {
            Exec(c, "DELETE FROM books WHERE id = $id", ("$id", id));
            Exec(c, "DELETE FROM progress WHERE book_id = $id", ("$id", id));
        }
    }

    public void SetHasCover(string id, bool has)
    {
        using var c = Open();
        Exec(c, "UPDATE books SET has_cover = $h WHERE id = $id", ("$h", has ? 1 : 0), ("$id", id));
    }

    // ---- progress ----

    public Dictionary<string, BookProgress> AllProgress(string profile)
    {
        using var c = Open();
        using var cmd = c.CreateCommand();
        cmd.CommandText = "SELECT book_id, locator, percent, updated_at, finished FROM progress WHERE profile_id = $p";
        cmd.Parameters.AddWithValue("$p", profile);
        using var r = cmd.ExecuteReader();
        var map = new Dictionary<string, BookProgress>();
        while (r.Read()) map[r.GetString(0)] = new BookProgress(r.GetString(1), r.GetDouble(2), r.GetString(3), r.GetInt32(4) != 0);
        return map;
    }

    public BookProgress? Progress(string profile, string bookId)
    {
        using var c = Open();
        using var cmd = c.CreateCommand();
        cmd.CommandText = "SELECT locator, percent, updated_at, finished FROM progress WHERE profile_id = $p AND book_id = $b";
        cmd.Parameters.AddWithValue("$p", profile);
        cmd.Parameters.AddWithValue("$b", bookId);
        using var r = cmd.ExecuteReader();
        return r.Read() ? new BookProgress(r.GetString(0), r.GetDouble(1), r.GetString(2), r.GetInt32(3) != 0) : null;
    }

    public BookProgress PutProgress(string profile, string bookId, string locator, double percent, bool finished)
    {
        var p = new BookProgress(locator, Math.Clamp(double.IsNaN(percent) ? 0 : percent, 0, 1), Iso.Format(DateTimeOffset.UtcNow), finished);
        using var c = Open();
        Exec(c, "INSERT OR REPLACE INTO progress(profile_id, book_id, locator, percent, finished, updated_at) VALUES($p, $b, $l, $pc, $f, $u)",
            ("$p", profile), ("$b", bookId), ("$l", p.Locator), ("$pc", p.Percent), ("$f", p.Finished ? 1 : 0), ("$u", p.UpdatedAt));
        return p;
    }
}
