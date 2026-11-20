using System.Net;
using System.Text;

namespace Shelf.Server.Tests;

public sealed record FakeCall(HttpMethod Method, string Url, string? Body, string? Auth, string? Range, string? ContentType, string? Accept);

/// <summary>In-memory Suwayomi. Routes match the full URL, or as a prefix with a trailing '*'. Unmatched requests answer 599.</summary>
public sealed class FakeHttp : HttpMessageHandler
{
    private readonly List<(HttpMethod Method, string Url, Func<HttpRequestMessage, HttpResponseMessage> Respond)> _routes = [];
    private readonly object _lock = new();
    public List<FakeCall> Calls { get; } = [];

    public FakeHttp On(HttpMethod method, string url, Func<HttpRequestMessage, HttpResponseMessage> respond)
    {
        lock (_lock) _routes.Insert(0, (method, url, respond));
        return this;
    }

    public FakeHttp Json(HttpMethod method, string url, string json, HttpStatusCode status = HttpStatusCode.OK) =>
        On(method, url, _ => new HttpResponseMessage(status) { Content = new StringContent(json, Encoding.UTF8, "application/json") });

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        var url = request.RequestUri!.AbsoluteUri;
        var body = request.Content is null ? null : await request.Content.ReadAsStringAsync(ct);
        string? H(string name) => request.Headers.TryGetValues(name, out var v) ? string.Join(",", v) : null;
        lock (_lock)
        {
            Calls.Add(new FakeCall(request.Method, url, body, H("Authorization"), H("Range"),
                request.Content?.Headers.ContentType?.ToString(), H("Accept")));
            foreach (var (m, u, respond) in _routes)
                if (m == request.Method && (u.EndsWith('*') ? url.StartsWith(u[..^1], StringComparison.Ordinal) : url == u))
                    return respond(request);
        }
        return new HttpResponseMessage((HttpStatusCode)599) { Content = new StringContent($"unmatched {request.Method} {url}") };
    }
}
