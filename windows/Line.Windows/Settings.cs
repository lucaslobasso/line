using System.Text.Json;
using System.Text.Json.Serialization;

namespace Line.Windows;

/// <summary>
/// line.json: next to Line.exe (the install folder, %LOCALAPPDATA%\Programs\Line), falling
/// back to %LOCALAPPDATA%\Line. Every field is optional.
/// </summary>
public sealed class Settings
{
    /// <summary>The Line server to show, e.g. "http://localhost:7337" or "http://192.168.1.20:7337".</summary>
    public string Server { get; set; } = "http://localhost:7337";

    /// <summary>
    /// The transit PIN gate's device key (the server's TRANSIT_DEVICE_KEY). When set, the app sends it as X-Transit-Device
    /// on every request to the server, so it skips the PIN. Keep line.json private; install.ps1 -DeviceKey writes it.
    /// </summary>
    public string? DeviceKey { get; set; }

    /// <summary>Server URL without a trailing slash; a bare host:port gets http://.</summary>
    [JsonIgnore]
    public string ServerUrl => NormalizeServer(Server);

    /// <summary>The file these settings came from (or would be written to).</summary>
    [JsonIgnore]
    public string Path { get; set; } = "";

    public static string NormalizeServer(string? s)
    {
        var v = (s ?? "").Trim().TrimEnd('/');
        if (v.Length == 0) return "http://localhost:7337";
        return v.Contains("://", StringComparison.Ordinal) ? v : "http://" + v;
    }

    public static Settings Load()
    {
        string[] candidates =
        [
            System.IO.Path.Combine(AppContext.BaseDirectory, "line.json"),
            System.IO.Path.Combine(Program.DataDir, "line.json"),
        ];
        foreach (var path in candidates)
        {
            try
            {
                if (!File.Exists(path)) continue;
                var s = JsonSerializer.Deserialize(File.ReadAllText(path), AppJson.Default.Settings) ?? new Settings();
                s.Path = path;
                return s;
            }
            catch (JsonException e)
            {
                MessageBox.Show($"{path} could not be read, using defaults.\n\n{e.Message}", "Line", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        }
        return new Settings { Path = candidates[0] };
    }
}

/// <summary>Window placement, remembered per user.</summary>
public sealed class Placement
{
    public int X { get; set; }
    public int Y { get; set; }
    public int Width { get; set; }
    public int Height { get; set; }
    public bool Maximized { get; set; }

    static string File => System.IO.Path.Combine(Program.DataDir, "window.json");

    public static Placement? Load()
    {
        try { return System.IO.File.Exists(File) ? JsonSerializer.Deserialize(System.IO.File.ReadAllText(File), AppJson.Default.Placement) : null; }
        catch { return null; }
    }

    public void Save()
    {
        try { System.IO.File.WriteAllText(File, JsonSerializer.Serialize(this, AppJson.Default.Placement)); }
        catch { /* not fatal */ }
    }
}

[JsonSourceGenerationOptions(PropertyNameCaseInsensitive = true, PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase, WriteIndented = true, ReadCommentHandling = JsonCommentHandling.Skip, AllowTrailingCommas = true)]
[JsonSerializable(typeof(Settings))]
[JsonSerializable(typeof(Placement))]
internal partial class AppJson : JsonSerializerContext;
