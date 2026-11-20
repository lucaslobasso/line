using System.Text.Json;
using System.Text.Json.Serialization;

namespace Shelf.Server;

public sealed record ErrorResponse(string Error);
public sealed record SuwayomiHealth(bool Reachable, [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Version);
public sealed record HealthResponse(bool Ok, string Version, SuwayomiHealth Suwayomi);
public sealed record ConfigResponse(string SuwayomiProxy, bool BooksEnabled);

public sealed record Profile(string Id, string Name, string Color);
public sealed record ProfileBody(string Name, string? Color);

public sealed record BookProgress(string Locator, double Percent, string UpdatedAt, bool Finished);
public sealed record ProgressBody(string Locator, double Percent, bool Finished);

public sealed record Book(string Id, string Title, string Format, string Folder, long SizeBytes, string AddedAt,
    int? PageCount, bool HasCover, BookProgress? Progress);

public sealed record PageInfo(int Index, string Name,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? Width,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] int? Height);
public sealed record PagesResponse(int Count, List<PageInfo> Pages);
public sealed record RescanResponse(int Count);

public sealed record ImportStarted(string JobId);
public sealed record ImportStatus(string State,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] double? Progress,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] string? Message);

[JsonSourceGenerationOptions(PropertyNamingPolicy = JsonKnownNamingPolicy.CamelCase)]
[JsonSerializable(typeof(ErrorResponse))]
[JsonSerializable(typeof(HealthResponse))]
[JsonSerializable(typeof(ConfigResponse))]
[JsonSerializable(typeof(Profile))]
[JsonSerializable(typeof(List<Profile>))]
[JsonSerializable(typeof(ProfileBody))]
[JsonSerializable(typeof(Book))]
[JsonSerializable(typeof(List<Book>))]
[JsonSerializable(typeof(List<string>))]
[JsonSerializable(typeof(BookProgress))]
[JsonSerializable(typeof(ProgressBody))]
[JsonSerializable(typeof(PagesResponse))]
[JsonSerializable(typeof(RescanResponse))]
[JsonSerializable(typeof(ImportStarted))]
[JsonSerializable(typeof(ImportStatus))]
internal sealed partial class ShelfJson : JsonSerializerContext;

public static class Iso
{
    /// <summary>UTC, second precision, e.g. 2026-11-20T10:00:00Z.</summary>
    public static string Format(DateTimeOffset t) => t.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", System.Globalization.CultureInfo.InvariantCulture);
}
