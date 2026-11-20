using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Net.Http.Headers;

namespace Shelf.Server;

public static class Uploads
{
    /// <summary>Streams the multipart part named "file" to a temp file. Null when the request has no such part.</summary>
    public static async Task<(string TempPath, string FileName)?> ReceiveFile(HttpRequest request, string tempDir, CancellationToken ct)
    {
        if (!MediaTypeHeaderValue.TryParse(request.ContentType, out var mt) ||
            !mt.MediaType.Equals("multipart/form-data", StringComparison.OrdinalIgnoreCase) ||
            HeaderUtilities.RemoveQuotes(mt.Boundary).Value is not { Length: > 0 } boundary)
            return null;

        Directory.CreateDirectory(tempDir);
        var reader = new MultipartReader(boundary, request.Body);
        while (await reader.ReadNextSectionAsync(ct) is { } section)
        {
            if (!ContentDispositionHeaderValue.TryParse(section.ContentDisposition, out var cd) ||
                cd.Name.Value != "file" || cd.FileName.Value is null && cd.FileNameStar.Value is null) continue;
            var name = (cd.FileNameStar.HasValue ? cd.FileNameStar.Value : cd.FileName.Value)!;
            var temp = Path.Combine(tempDir, Guid.NewGuid().ToString("N") + ".upload");
            try
            {
                await using (var fs = File.Create(temp)) await section.Body.CopyToAsync(fs, ct);
            }
            catch
            {
                File.Delete(temp);
                throw;
            }
            return (temp, HeaderUtilities.RemoveQuotes(name).Value ?? "");
        }
        return null;
    }
}
