using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Http;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace VRCX;

public partial class AppApi
{
    private static readonly object AnalysisLock = new();
    private static readonly Dictionary<string, SocialAnalysisSnapshot> AnalysisSnapshots = new();
    private static readonly ConcurrentDictionary<string, CancellationTokenSource> AnalysisRequests = new();
    private static readonly HttpClient AnalysisHttp = new(new HttpClientHandler
    {
        UseCookies = false,
        AllowAutoRedirect = false
    });
    private static readonly HttpClient LocalAnalysisHttp = new(new HttpClientHandler
    {
        UseCookies = false,
        AllowAutoRedirect = false,
        UseProxy = false
    });

    public Task<string> OpenSocialAnalysisSnapshot(string snapshot) => Task.Run(() =>
    {
        try
        {
            var database = new SocialAnalysisSnapshot(snapshot);
            var id = Guid.NewGuid().ToString("N");
            lock (AnalysisLock)
            {
                if (AnalysisSnapshots.Count >= 3)
                {
                    var oldest = AnalysisSnapshots.First();
                    oldest.Value.Dispose();
                    AnalysisSnapshots.Remove(oldest.Key);
                }
                AnalysisSnapshots.Add(id, database);
            }
            return JsonSerializer.Serialize(new { id });
        }
        catch
        {
            return AnalysisError("invalid_snapshot");
        }
    });

    public Task<string> QuerySocialAnalysisSnapshot(string id, string sql) => Task.Run(() =>
    {
        lock (AnalysisLock)
        {
            return AnalysisSnapshots.TryGetValue(id, out var snapshot)
                ? snapshot.Query(sql)
                : AnalysisError("snapshot_closed");
        }
    });

    public Task CloseSocialAnalysisSnapshot(string id) => Task.Run(() =>
    {
        lock (AnalysisLock)
        {
            if (AnalysisSnapshots.Remove(id, out var snapshot))
                snapshot.Dispose();
        }
    });

    public async Task<string> SendSocialAnalysisRequest(
        string requestId, string endpoint, string provider, string key, string body, bool local)
    {
        if (!Guid.TryParseExact(requestId, "N", out _) || body.Length > 250_000 || key.Length > 4096 ||
            provider is not ("claude" or "openai") ||
            !Uri.TryCreate(endpoint, UriKind.Absolute, out var uri) ||
            uri.UserInfo.Length != 0 || uri.Query.Length != 0 || uri.Fragment.Length != 0 ||
            (local ? !IPAddress.TryParse(uri.DnsSafeHost, out var address) || !IPAddress.IsLoopback(address) ||
                uri.Scheme is not ("http" or "https") : uri.Scheme != "https"))
            return AnalysisError("invalid_endpoint");

        var cancellation = new CancellationTokenSource(TimeSpan.FromSeconds(70));
        if (!AnalysisRequests.TryAdd(requestId, cancellation))
        {
            cancellation.Dispose();
            return AnalysisError("request_busy");
        }
        try
        {
            using var request = new HttpRequestMessage(HttpMethod.Post, uri)
            {
                Content = new StringContent(body, Encoding.UTF8, "application/json")
            };
            if (provider == "claude")
            {
                request.Headers.Add("anthropic-version", "2023-06-01");
                request.Headers.Add("x-api-key", key);
            }
            else if (key.Length != 0)
                request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", key);

            var token = cancellation.Token;
            var client = local ? LocalAnalysisHttp : AnalysisHttp;
            using var response = await client.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, token);
            if (!response.IsSuccessStatusCode)
                return JsonSerializer.Serialize(new { error = "http", status = (int)response.StatusCode });

            using var stream = await response.Content.ReadAsStreamAsync(token);
            using var result = new MemoryStream();
            var buffer = new byte[8192];
            int read;
            while ((read = await stream.ReadAsync(buffer.AsMemory(), token)) != 0)
            {
                if (result.Length + read > 1_000_000)
                    return AnalysisError("response_limit");
                result.Write(buffer, 0, read);
            }
            return JsonSerializer.Serialize(new { data = Encoding.UTF8.GetString(result.ToArray()) });
        }
        catch (OperationCanceledException)
        {
            return AnalysisError("request_cancelled");
        }
        catch
        {
            return AnalysisError("connection");
        }
        finally
        {
            AnalysisRequests.TryRemove(requestId, out _);
            cancellation.Dispose();
        }
    }

    public void CancelSocialAnalysisRequest(string requestId)
    {
        if (AnalysisRequests.TryGetValue(requestId, out var cancellation))
        {
            try { cancellation.Cancel(); }
            catch (ObjectDisposedException) { }
        }
    }

    private static string AnalysisError(string error) => JsonSerializer.Serialize(new { error });
}
