using System.Diagnostics;

namespace Line.Server;

/// <summary>
/// WebP to PNG through the <c>dwebp</c> command line tool (Alpine package <c>libwebp-tools</c>): Suwayomi serves covers as
/// image/webp and the managed decoder (StbImageSharp) cannot read WebP. The binary is <c>LINE_DWEBP</c> or "dwebp" on PATH.
/// Missing or failing tool: null (the caller shows the placeholder), logged once.
/// </summary>
public static class WebpConverter
{
    public static readonly TimeSpan Timeout = TimeSpan.FromSeconds(10);

    /// <summary>Overrides LINE_DWEBP (tests).</summary>
    public static string? BinaryOverride { get; set; }

    private static int warned;

    public static string Binary => BinaryOverride ?? (Environment.GetEnvironmentVariable("LINE_DWEBP") is { Length: > 0 } e ? e : "dwebp");

    /// <summary>RIFF....WEBP</summary>
    public static bool IsWebp(ReadOnlySpan<byte> b) =>
        b.Length >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F'
        && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P';

    public static byte[]? ToPng(byte[] webp)
    {
        var dir = Path.Combine(Path.GetTempPath(), "line-webp-" + Guid.NewGuid().ToString("N"));
        try
        {
            Directory.CreateDirectory(dir);
            var inp = Path.Combine(dir, "in.webp");
            var outp = Path.Combine(dir, "out.png");
            File.WriteAllBytes(inp, webp);
            var psi = new ProcessStartInfo(Binary)
            {
                UseShellExecute = false, CreateNoWindow = true,
                RedirectStandardOutput = true, RedirectStandardError = true,
            };
            psi.ArgumentList.Add(inp);
            psi.ArgumentList.Add("-o");
            psi.ArgumentList.Add(outp);
            using var p = Process.Start(psi);
            if (p is null) return Warn("could not start " + Binary);
            p.OutputDataReceived += (_, _) => { };
            p.ErrorDataReceived += (_, _) => { };
            p.BeginOutputReadLine();
            p.BeginErrorReadLine();
            if (!p.WaitForExit(Timeout))
            {
                try { p.Kill(entireProcessTree: true); } catch (InvalidOperationException) { }
                return Warn("timed out");
            }
            p.WaitForExit(); // flush the async readers
            if (p.ExitCode != 0 || !File.Exists(outp)) return Warn("exit code " + p.ExitCode);
            return File.ReadAllBytes(outp);
        }
        catch (Exception e) when (e is System.ComponentModel.Win32Exception or IOException or UnauthorizedAccessException or InvalidOperationException)
        {
            return Warn(e.Message);
        }
        finally
        {
            try { Directory.Delete(dir, recursive: true); } catch (Exception) { /* best effort */ }
        }
    }

    private static byte[]? Warn(string why)
    {
        if (Interlocked.Exchange(ref warned, 1) == 0)
            Console.Error.WriteLine($"[preview] WebP cover conversion failed ({why}); using placeholder posters. Is dwebp installed (libwebp-tools)?");
        return null;
    }
}
