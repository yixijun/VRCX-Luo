using System;
using System.Collections.Generic;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Xunit;

namespace VRCX.Tests;

public class SocialAnalysisTransportTests
{
    [Fact]
    public async Task UsesOnlyTheConfiguredHeadersAndDoesNotFollowRedirectsOrKeepCookies()
    {
        using var listener = new TcpListener(IPAddress.Loopback, 0);
        listener.Start();
        using var deadline = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        var endpoint = $"http://127.0.0.1:{((IPEndPoint)listener.LocalEndpoint).Port}/analysis";
        var app = new AppApi();
        var redirect = app.SendSocialAnalysisRequest(Guid.NewGuid().ToString("N"), endpoint, "openai", "fixture-key", "{}", true);
        using (var client = await listener.AcceptTcpClientAsync(deadline.Token))
        {
            var headers = await ReadHeaders(client, deadline.Token);
            Assert.Equal("Bearer fixture-key", headers["Authorization"]);
            Assert.False(headers.ContainsKey("Cookie"));
            await Respond(client, "302 Found", $"Location: {endpoint}\r\nSet-Cookie: fixture=123; Path=/\r\n", deadline.Token);
        }
        using var redirectResult = JsonDocument.Parse(await redirect.WaitAsync(deadline.Token));
        Assert.Equal(302, redirectResult.RootElement.GetProperty("status").GetInt32());

        var success = app.SendSocialAnalysisRequest(Guid.NewGuid().ToString("N"), endpoint, "claude", "fixture-key", "{}", true);
        using (var client = await listener.AcceptTcpClientAsync(deadline.Token))
        {
            var headers = await ReadHeaders(client, deadline.Token);
            Assert.Equal("fixture-key", headers["x-api-key"]);
            Assert.Equal("2023-06-01", headers["anthropic-version"]);
            Assert.False(headers.ContainsKey("Cookie"));
            Assert.False(headers.ContainsKey("Authorization"));
            await Respond(client, "200 OK", "", deadline.Token);
        }
        using var successResult = JsonDocument.Parse(await success.WaitAsync(deadline.Token));
        Assert.Equal("{}", successResult.RootElement.GetProperty("data").GetString());

        var id = Guid.NewGuid().ToString("N");
        var pending = app.SendSocialAnalysisRequest(id, endpoint, "openai", "", "{}", true);
        using var pendingClient = await listener.AcceptTcpClientAsync(deadline.Token);
        await ReadHeaders(pendingClient, deadline.Token);
        app.CancelSocialAnalysisRequest(id);
        using var cancelled = JsonDocument.Parse(await pending.WaitAsync(deadline.Token));
        Assert.Equal("request_cancelled", cancelled.RootElement.GetProperty("error").GetString());
    }

    private static async Task<Dictionary<string, string>> ReadHeaders(TcpClient client, CancellationToken token)
    {
        using var reader = new StreamReader(client.GetStream(), Encoding.UTF8, leaveOpen: true);
        Assert.Equal("POST /analysis HTTP/1.1", await reader.ReadLineAsync(token));
        var headers = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        while (await reader.ReadLineAsync(token) is { Length: > 0 } line)
        {
            var separator = line.IndexOf(':');
            headers.Add(line[..separator], line[(separator + 1)..].Trim());
        }
        var body = new char[2];
        Assert.Equal(2, await reader.ReadBlockAsync(body.AsMemory(), token));
        Assert.Equal("{}", new string(body));
        return headers;
    }

    private static async Task Respond(TcpClient client, string status, string headers, CancellationToken token)
    {
        var response = $"HTTP/1.1 {status}\r\nConnection: close\r\nContent-Length: 2\r\n{headers}\r\n{{}}";
        await client.GetStream().WriteAsync(Encoding.ASCII.GetBytes(response), token);
    }
}
