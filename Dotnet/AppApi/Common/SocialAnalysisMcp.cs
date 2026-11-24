#nullable enable

using System;
using System.Collections.Concurrent;
using System.IO;
using System.IO.Pipes;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace VRCX;

public partial class AppApi
{
    private readonly object socialMcpGate = new();
    private SocialMcpPipe? socialMcp;

    public Task<string> StartSocialAnalysisMcp() => Task.Run(() =>
    {
        lock (socialMcpGate)
        {
            socialMcp?.Dispose();
            socialMcp = new SocialMcpPipe();
            return JsonSerializer.Serialize(new { pipe = socialMcp.Name, token = socialMcp.Token });
        }
    });

    public Task<string> PollSocialAnalysisMcp(string pipe) => Task.Run(() =>
    {
        lock (socialMcpGate)
            return socialMcp?.Name == pipe ? socialMcp.Poll() : "null";
    });

    public Task ReplySocialAnalysisMcp(string pipe, string id, string data) => Task.Run(() =>
    {
        lock (socialMcpGate)
            if (socialMcp?.Name == pipe) socialMcp.Reply(id, data);
    });

    public Task StopSocialAnalysisMcp(string pipe) => Task.Run(() =>
    {
        lock (socialMcpGate)
        {
            if (socialMcp?.Name != pipe) return;
            socialMcp.Dispose();
            socialMcp = null;
        }
    });
}

internal sealed class SocialMcpPipe : IDisposable
{
    private const int MaxMessage = 32_768;
    private const int Workers = 4;
    private readonly CancellationTokenSource stop = new();
    private readonly ConcurrentDictionary<string, TaskCompletionSource<string>> requests = new();
    private readonly ConcurrentQueue<(string Id, JsonElement Message)> queue = new();
    private readonly UTF8Encoding utf8 = new(false, true);
    private readonly byte[] secret = RandomNumberGenerator.GetBytes(32);

    internal string Name { get; } = "vrcx-ai-" + Guid.NewGuid().ToString("N");
    internal string Token => Convert.ToHexString(secret);

    internal SocialMcpPipe()
    {
        var token = stop.Token;
        for (var worker = 0; worker < Workers; worker++)
            _ = Listen(token);
    }

    private async Task Listen(CancellationToken stopping)
    {
        while (!stopping.IsCancellationRequested)
        {
            try
            {
                using var stream = new NamedPipeServerStream(Name, PipeDirection.InOut, Workers,
                    PipeTransmissionMode.Byte, PipeOptions.Asynchronous | PipeOptions.CurrentUserOnly);
                await stream.WaitForConnectionAsync(stopping).ConfigureAwait(false);
                await Exchange(stream, stopping).ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (stopping.IsCancellationRequested) { return; }
            catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
            {
                if (stopping.IsCancellationRequested) return;
                try { await Task.Delay(200, stopping).ConfigureAwait(false); }
                catch (OperationCanceledException) { return; }
            }
        }
    }

    private async Task Exchange(Stream stream, CancellationToken stopping)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(stopping);
        timeout.CancelAfter(TimeSpan.FromSeconds(5));
        var token = timeout.Token;
        string? id = null;
        try
        {
            var line = await ReadLine(stream, token).ConfigureAwait(false);
            using var document = JsonDocument.Parse(line, new JsonDocumentOptions { MaxDepth = 24 });
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object ||
                !root.TryGetProperty("token", out var provided) || provided.ValueKind != JsonValueKind.String ||
                provided.GetString() is not { Length: 64 } value ||
                !CryptographicOperations.FixedTimeEquals(Encoding.ASCII.GetBytes(Token), Encoding.ASCII.GetBytes(value)) ||
                !root.TryGetProperty("message", out var message) || message.ValueKind != JsonValueKind.Object)
                return;
            id = Guid.NewGuid().ToString("N");
            var completion = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
            requests[id] = completion;
            while (queue.Count >= Workers * 2 && queue.TryDequeue(out var stale))
                if (requests.TryGetValue(stale.Id, out var skipped)) skipped.TrySetResult("null");
            queue.Enqueue((id, message.Clone()));
            timeout.CancelAfter(TimeSpan.FromSeconds(30));
            var reply = await completion.Task.WaitAsync(token).ConfigureAwait(false);
            await stream.WriteAsync(utf8.GetBytes(reply + "\n"), token).ConfigureAwait(false);
        }
        catch (Exception exception) when (exception is OperationCanceledException or IOException or JsonException) { }
        finally
        {
            if (id is not null) requests.TryRemove(id, out _);
        }
    }

    private static async Task<byte[]> ReadLine(Stream stream, CancellationToken token)
    {
        using var line = new MemoryStream();
        var buffer = new byte[4096];
        while (line.Length < MaxMessage)
        {
            var read = await stream.ReadAsync(buffer, token).ConfigureAwait(false);
            if (read == 0) break;
            var newline = Array.IndexOf(buffer, (byte)'\n', 0, read);
            line.Write(buffer, 0, newline >= 0 ? newline : read);
            if (newline >= 0 && line.Length <= MaxMessage) return line.ToArray();
        }
        throw new IOException("MCP request size");
    }

    internal string Poll()
    {
        while (queue.TryDequeue(out var job))
            if (requests.ContainsKey(job.Id)) return JsonSerializer.Serialize(new { id = job.Id, message = job.Message });
        return "null";
    }

    internal void Reply(string id, string data)
    {
        if (data.Length <= 65_536 && requests.TryGetValue(id, out var completion)) completion.TrySetResult(data);
    }

    public void Dispose()
    {
        stop.Cancel();
        stop.Dispose();
    }
}
