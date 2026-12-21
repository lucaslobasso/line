using StbImageSharp;
using WriteComponents = StbImageWriteSharp.ColorComponents;
using ReadComponents = StbImageSharp.ColorComponents;

namespace Line.Server;

/// <summary>
/// Smart Hub Preview poster images: any cover Line gets (JPEG, PNG, GIF, BMP) cropped to 2:3 and scaled to exactly
/// 240x360, encoded as a JPEG of at most 360 KB (Samsung's limits for image_ratio "2by3"). Pure managed code
/// (StbImageSharp / StbImageWriteSharp, ports of stb_image), so it is Native AOT and trimming safe; ImageSharp 3.2+
/// needs a license key at build time and older 3.x has open advisories, SkiaSharp needs native libraries.
/// WebP is first converted to PNG with the external dwebp tool (<see cref="WebpConverter"/>). Anything undecodable gets <see cref="Placeholder"/>.
/// </summary>
public static class PreviewImage
{
    public const int Width = 240, Height = 360;
    public const int MaxBytes = 360 * 1024;
    /// <summary>Larger sources are refused before decoding (a decoded 6000x9000 RGB cover is ~160 MB).</summary>
    public const int MaxSourceBytes = 12 * 1024 * 1024;
    public const long MaxSourcePixels = 30_000_000;

    private static readonly Lazy<byte[]> placeholder = new(() => Solid(0x20, 0x1f, 0x1c, 0x2c, 0x6e, 0x49));

    /// <summary>A plain poster (Line's Onyx with a Turf Green band) for covers that cannot be decoded.</summary>
    public static byte[] Placeholder => placeholder.Value;

    /// <summary>The 240x360 JPEG for a cover, or null when the bytes are not an image stb can decode (WebP, broken).</summary>
    public static byte[]? Poster(byte[] source)
    {
        if (source.Length == 0 || source.Length > MaxSourceBytes) return null;
        if (WebpConverter.IsWebp(source) && WebpConverter.ToPng(source) is { } png) source = png;
        try
        {
            using (var ms = new MemoryStream(source, writable: false))
            {
                var info = ImageInfo.FromStream(ms);
                if (info is not { } i || i.Width <= 0 || i.Height <= 0 || (long)i.Width * i.Height > MaxSourcePixels) return null;
            }
            var img = ImageResult.FromMemory(source, ReadComponents.RedGreenBlue);
            if (img.Width <= 0 || img.Height <= 0 || img.Data.Length < img.Width * img.Height * 3) return null;
            var rgb = CoverCrop(img.Data, img.Width, img.Height, Width, Height);
            return Encode(rgb, Width, Height);
        }
        catch (Exception e) when (e is InvalidOperationException or ArgumentException or IndexOutOfRangeException
                                      or NotSupportedException or OverflowException or EndOfStreamException)
        {
            return null; // stb throws InvalidOperationException ("unknown image type", corrupt data) and friends
        }
    }

    /// <summary>
    /// Crops the centre of an RGB image to the target aspect ratio and resamples it to tw x th: each target pixel is the
    /// average of the source pixels under it (box filter: smooth when shrinking, nearest when enlarging).
    /// </summary>
    public static byte[] CoverCrop(byte[] src, int sw, int sh, int tw, int th)
    {
        // The crop rectangle (cx, cy, cw, ch) with the target's aspect ratio.
        double cw = sw, ch = sh;
        if ((double)sw / sh > (double)tw / th) cw = (double)sh * tw / th; // too wide: trim the sides
        else ch = (double)sw * th / tw;                                    // too tall: trim top and bottom
        double cx = (sw - cw) / 2, cy = (sh - ch) / 2;
        double sx = cw / tw, sy = ch / th;

        var dst = new byte[tw * th * 3];
        for (var y = 0; y < th; y++)
        {
            var y0 = (int)(cy + y * sy);
            var y1 = Math.Max(y0 + 1, (int)(cy + (y + 1) * sy));
            y0 = Math.Clamp(y0, 0, sh - 1);
            y1 = Math.Clamp(y1, y0 + 1, sh);
            for (var x = 0; x < tw; x++)
            {
                var x0 = (int)(cx + x * sx);
                var x1 = Math.Max(x0 + 1, (int)(cx + (x + 1) * sx));
                x0 = Math.Clamp(x0, 0, sw - 1);
                x1 = Math.Clamp(x1, x0 + 1, sw);
                long r = 0, g = 0, b = 0;
                for (var yy = y0; yy < y1; yy++)
                {
                    var row = yy * sw * 3;
                    for (var xx = x0; xx < x1; xx++)
                    {
                        var p = row + xx * 3;
                        r += src[p]; g += src[p + 1]; b += src[p + 2];
                    }
                }
                var n = (long)(y1 - y0) * (x1 - x0);
                var o = (y * tw + x) * 3;
                dst[o] = (byte)(r / n); dst[o + 1] = (byte)(g / n); dst[o + 2] = (byte)(b / n);
            }
        }
        return dst;
    }

    /// <summary>JPEG at quality 85, stepping down until it fits MaxBytes (a 240x360 JPEG is ~20-60 KB, so it always does).</summary>
    public static byte[] Encode(byte[] rgb, int w, int h)
    {
        var writer = new StbImageWriteSharp.ImageWriter();
        byte[] best = [];
        foreach (var q in new[] { 85, 70, 50, 30 })
        {
            using var ms = new MemoryStream();
            writer.WriteJpg(rgb, w, h, WriteComponents.RedGreenBlue, ms, q);
            best = ms.ToArray();
            if (best.Length <= MaxBytes) break;
        }
        return best;
    }

    private static byte[] Solid(byte r, byte g, byte b, byte br, byte bg, byte bb)
    {
        var rgb = new byte[Width * Height * 3];
        for (var y = 0; y < Height; y++)
        {
            var band = y >= Height - 24; // a thin brand band at the bottom
            for (var x = 0; x < Width; x++)
            {
                var o = (y * Width + x) * 3;
                rgb[o] = band ? br : r; rgb[o + 1] = band ? bg : g; rgb[o + 2] = band ? bb : b;
            }
        }
        return Encode(rgb, Width, Height);
    }
}
