using System;
using System.IO;
using System.IO.Pipes;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;
using Xunit;

namespace VRCX.Tests;

public class SocialAnalysisMcpTests
{
    [Fact]
    public async Task InvalidCredentialCannotQueueARequest()
    {
        using var server = new SocialMcpPipe();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        using var client = await Connect(server.Name, timeout.Token);
        await Send(client, new string('0', 64), timeout.Token);
        var bytes = new byte[1];
        Assert.Equal(0, await client.ReadAsync(bytes, timeout.Token));
        Assert.Equal("null", server.Poll());
    }

    [Fact]
    public async Task AuthenticatedPipeExchangesSingleMessages()
    {
        using var server = new SocialMcpPipe();
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(5));
        using var client = await Connect(server.Name, timeout.Token);
        await Send(client, server.Token, timeout.Token);
        var queued = "null";
        while (queued == "null")
        {
            await Task.Delay(10, timeout.Token);
            queued = server.Poll();
        }
        using var job = JsonDocument.Parse(queued);
        Assert.Equal("ping", job.RootElement.GetProperty("message").GetProperty("method").GetString());
        const string reply = """{"id":1,"jsonrpc":"2.0","result":{}}""";
        server.Reply(job.RootElement.GetProperty("id").GetString(), reply);
        using var reader = new StreamReader(client, Encoding.UTF8);
        Assert.Equal(reply, await reader.ReadLineAsync(timeout.Token));
    }

    private static async Task<NamedPipeClientStream> Connect(string name, CancellationToken token)
    {
        var client = new NamedPipeClientStream(".", name, PipeDirection.InOut, PipeOptions.Asynchronous);
        await client.ConnectAsync(token);
        return client;
    }

    private static Task Send(Stream client, string token, CancellationToken cancellation)
    {
        var message = JsonSerializer.Serialize(new { token, message = new { id = 1, jsonrpc = "2.0", method = "ping" } });
        return client.WriteAsync(Encoding.UTF8.GetBytes(message + "\n"), cancellation).AsTask();
    }
}
