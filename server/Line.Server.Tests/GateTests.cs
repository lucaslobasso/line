using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Transit;

namespace Line.Server.Tests;

/// <summary>The transit PIN gate (TransitAuth.cs) as wired in Program.cs: /api and the /suwayomi proxy.</summary>
public class GateTests
{
    private const string Secret = "test-secret-0123456789";
    private const string Device = "test-device-key";

    private static (LineApp App, string Users) Gated(bool withUser = true)
    {
        var users = Path.Combine(Directory.CreateTempSubdirectory("line-users-").FullName, "users.json");
        if (withUser)
        {
            var o = new TransitAuthOptions { Secret = Secret, UsersPath = users };
            var store = new TransitAuth(o).Users;
            var u = new TransitUser { Name = "kai" };
            TransitAuth.SetPin(u, "1234", 1000);
            store.Change(l => { l.Add(u); return 0; });
        }
        var app = new LineApp(new()
        {
            ["TRANSIT_SECRET"] = Secret, ["TRANSIT_DEVICE_KEY"] = Device, ["TRANSIT_USERS"] = users,
        });
        app.Upstream.On(HttpMethod.Get, "http://suwa.test:4567/api/v1/manga/1/thumbnail*", _ =>
            new HttpResponseMessage(HttpStatusCode.OK) { Content = new ByteArrayContent(Fixtures.Png) });
        return (app, users);
    }

    private static HttpRequestMessage Get(string url, string? device = null)
    {
        var r = new HttpRequestMessage(HttpMethod.Get, url);
        if (device is not null) r.Headers.Add("X-Transit-Device", device);
        return r;
    }

    [Fact]
    public async Task GateOff_everything_passes()
    {
        using var app = new LineApp();
        var http = app.CreateClient();
        Assert.Equal(HttpStatusCode.OK, (await http.GetAsync("/api/profiles")).StatusCode);
        Assert.NotEqual(HttpStatusCode.Unauthorized, (await http.GetAsync("/suwayomi/api/v1/x")).StatusCode);
        var state = JsonDocument.Parse(await http.GetStringAsync("/api/auth/state")).RootElement;
        Assert.False(state.GetProperty("required").GetBoolean());
    }

    [Fact]
    public async Task GateOn_without_users_is_not_required()
    {
        var (app, _) = Gated(withUser: false);
        using var _a = app;
        Assert.Equal(HttpStatusCode.OK, (await app.CreateClient().GetAsync("/api/profiles")).StatusCode);
    }

    [Fact]
    public async Task GateOn_api_and_suwayomi_proxy_need_sign_in_but_static_health_and_log_do_not()
    {
        var (app, _) = Gated();
        using var _a = app;
        var http = app.CreateClient();
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.GetAsync("/api/profiles")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.GetAsync("/api/books")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.GetAsync("/suwayomi/api/v1/manga/1/thumbnail")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.PostAsync("/suwayomi/api/graphql", new StringContent("{}"))).StatusCode);
        Assert.Empty(app.Upstream.Calls); // nothing reached Suwayomi
        Assert.Equal(HttpStatusCode.OK, (await http.GetAsync("/")).StatusCode); // the SPA draws the gate
        Assert.NotEqual(HttpStatusCode.Unauthorized, (await http.GetAsync("/api/health")).StatusCode);
        Assert.NotEqual(HttpStatusCode.Unauthorized, (await http.GetAsync("/api/auth/state")).StatusCode);
        var state = JsonDocument.Parse(await http.GetStringAsync("/api/auth/state")).RootElement;
        Assert.True(state.GetProperty("required").GetBoolean());
        Assert.False(state.GetProperty("signedIn").GetBoolean());
    }

    [Fact]
    public async Task Login_cookie_opens_api_and_suwayomi()
    {
        var (app, _) = Gated();
        using var _a = app;
        var http = app.CreateClient();
        var bad = await http.PostAsJsonAsync("/api/auth/login", new { name = "kai", pin = "9999" });
        Assert.Equal(HttpStatusCode.Unauthorized, bad.StatusCode);
        var ok = await http.PostAsJsonAsync("/api/auth/login", new { name = "kai", pin = "1234" });
        Assert.Equal(HttpStatusCode.NoContent, ok.StatusCode);
        var cookie = ok.Headers.GetValues("Set-Cookie").First().Split(';')[0];

        var api = Get("/api/profiles");
        api.Headers.Add("Cookie", cookie);
        Assert.Equal(HttpStatusCode.OK, (await http.SendAsync(api)).StatusCode);
        var proxy = Get("/suwayomi/api/v1/manga/1/thumbnail");
        proxy.Headers.Add("Cookie", cookie);
        Assert.Equal(HttpStatusCode.OK, (await http.SendAsync(proxy)).StatusCode);
    }

    [Fact]
    public async Task Device_key_opens_api_and_suwayomi_and_a_wrong_key_does_not()
    {
        var (app, _) = Gated();
        using var _a = app;
        var http = app.CreateClient();
        Assert.Equal(HttpStatusCode.OK, (await http.SendAsync(Get("/api/profiles", Device))).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await http.SendAsync(Get("/suwayomi/api/v1/manga/1/thumbnail", Device))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.SendAsync(Get("/api/profiles", "nope"))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.SendAsync(Get("/suwayomi/api/v1/manga/1/thumbnail", "nope"))).StatusCode);
    }

    [Fact]
    public async Task Media_token_works_on_api_and_suwayomi_images_for_get_only()
    {
        var (app, _) = Gated();
        using var _a = app;
        var http = app.CreateClient();
        var tok = JsonDocument.Parse(await (await http.SendAsync(Get("/api/auth/token", Device))).Content.ReadAsStringAsync())
            .RootElement.GetProperty("token").GetString()!;
        Assert.Equal(HttpStatusCode.OK, (await http.GetAsync("/suwayomi/api/v1/manga/1/thumbnail?tt=" + tok)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await http.GetAsync("/api/profiles?tt=" + tok)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.GetAsync("/suwayomi/api/v1/manga/1/thumbnail?tt=bad")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.PostAsync("/suwayomi/api/graphql?tt=" + tok, new StringContent("{}", Encoding.UTF8, "application/json"))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await http.GetAsync("/api/auth/token?tt=" + tok)).StatusCode);
    }
}
