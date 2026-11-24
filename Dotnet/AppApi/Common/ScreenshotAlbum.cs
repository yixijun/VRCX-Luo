using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Serialization;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.Formats;
using SixLabors.ImageSharp.Formats.Jpeg;
using SixLabors.ImageSharp.PixelFormats;
using SixLabors.ImageSharp.Processing;

namespace VRCX;

public partial class AppApi
{
    private static readonly ConcurrentDictionary<Guid, int> ScreenshotZipProgress = new();
    private static readonly JsonSerializerSettings ScreenshotAlbumJson = new()
    {
        ContractResolver = new CamelCasePropertyNamesContractResolver()
    };

    public Task<string> ListScreenshotAlbum()
    {
        var root = GetVRChatPhotosLocation();
        return Task.Run(() => JsonConvert.SerializeObject(ScreenshotAlbum.List(root), ScreenshotAlbumJson));
    }

    public Task<string> GetScreenshotAlbumDates(string photoIdsJson)
    {
        var root = GetVRChatPhotosLocation();
        return Task.Run(() =>
        {
            var result = new Dictionary<string, DateTime>();
            foreach (var id in (JsonConvert.DeserializeObject<string[]>(photoIdsJson) ?? []).Take(48))
            {
                try
                {
                    var path = ScreenshotAlbum.ResolvePhoto(root, id);
                    if (ScreenshotHelper.GetScreenshotMetadata(path)?.Timestamp is DateTime timestamp)
                        result[id] = timestamp;
                }
                catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
                {
                    // File time remains available when a screenshot cannot be opened.
                }
            }
            return JsonConvert.SerializeObject(result);
        });
    }

    public Task<string> GetScreenshotAlbumFavorites()
    {
        var root = GetVRChatPhotosLocation();
        return Task.Run(() => JsonConvert.SerializeObject(FavoriteStore().Get(root), ScreenshotAlbumJson));
    }

    public Task SetScreenshotAlbumFavorite(string photoId, bool starred)
    {
        var root = GetVRChatPhotosLocation();
        return Task.Run(() => FavoriteStore().Set(root, photoId, starred));
    }

    public Task RelinkScreenshotAlbumFavorite(string oldId, string candidateId)
    {
        var root = GetVRChatPhotosLocation();
        return Task.Run(() => FavoriteStore().Relink(root, oldId, candidateId));
    }

    private static ScreenshotAlbumFavorites FavoriteStore() =>
        new(Path.Join(Program.AppDataDirectory, "screenshot-favorites.json"));

    public Task<string> GetScreenshotAlbumPreview(string photoId, bool enlarged)
    {
        var root = GetVRChatPhotosLocation();
        return Task.Run(() =>
        {
            var path = ScreenshotAlbum.ResolvePhoto(root, photoId);
            using var image = Image.Load(PreviewOptions(enlarged), path);
            return EncodePreview(image, enlarged);
        });
    }

    public Task<string> GetScreenshotAlbumDisplay(string photoId, bool enlarged)
    {
        var root = GetVRChatPhotosLocation();
        return Task.Run(() =>
        {
            var path = ScreenshotAlbum.ResolvePhoto(root, photoId);
            using var image = Image.Load<Rgba32>(PreviewOptions(enlarged), path);
            Rectangle? photoBounds = null;
            var paper = ScreenshotPreview.PrintPaperSize;
            // Only inspect original dimensions when the decoded image has the print aspect ratio.
            if (Math.Abs(image.Height - image.Width * paper.Height / (double)paper.Width) <= 1 &&
                Image.Identify(new DecoderOptions { SkipMetadata = true }, path).Size == paper)
            {
                photoBounds = ScreenshotPreview.FindPrintPhoto(image);
            }
            if (photoBounds.HasValue)
                image.Mutate(operation => operation.Crop(photoBounds.Value));

            return JsonConvert.SerializeObject(new
            {
                url = EncodePreview(image, enlarged),
                hasPaper = photoBounds.HasValue,
                portrait = image.Height > image.Width
            });
        });
    }

    private static DecoderOptions PreviewOptions(bool enlarged)
    {
        var size = enlarged ? 1600 : 400;
        return new DecoderOptions { TargetSize = new Size(size, size), MaxFrames = 1, SkipMetadata = true };
    }

    private static string EncodePreview(Image image, bool enlarged)
    {
        using var thumbnail = new MemoryStream();
        image.Save(thumbnail, new JpegEncoder { Quality = enlarged ? 86 : 76, SkipMetadata = true });
        return "data:image/jpeg;base64," + Convert.ToBase64String(thumbnail.GetBuffer(), 0, (int)thumbnail.Length);
    }

    public Task<string> ExportScreenshotAlbum(string photoIdsJson, string destination)
    {
        var root = GetVRChatPhotosLocation();
        return Task.Run(() =>
        {
            var ids = JsonConvert.DeserializeObject<string[]>(photoIdsJson) ?? [];
            var result = ScreenshotAlbum.Export(root, ids, destination);
            return JsonConvert.SerializeObject(result, ScreenshotAlbumJson);
        });
    }

    public Task<string> ExportScreenshotAlbumZip(string photoIdsJson, string destination, string jobId)
    {
        var root = GetVRChatPhotosLocation();
        if (!Guid.TryParseExact(jobId, "D", out var job) || !ScreenshotZipProgress.TryAdd(job, 0))
            throw new ArgumentException("Invalid or active screenshot ZIP job.", nameof(jobId));

        return Task.Run(() =>
        {
            try
            {
                var ids = JsonConvert.DeserializeObject<string[]>(photoIdsJson) ?? [];
                var result = ScreenshotAlbum.ExportZip(root, ids, destination, DateTime.Now,
                    processed => ScreenshotZipProgress[job] = processed);
                return JsonConvert.SerializeObject(result, ScreenshotAlbumJson);
            }
            finally
            {
                ScreenshotZipProgress.TryRemove(job, out _);
            }
        });
    }

    public int GetScreenshotAlbumZipProgress(string jobId) =>
        Guid.TryParseExact(jobId, "D", out var job) && ScreenshotZipProgress.TryGetValue(job, out var processed)
            ? processed
            : -1;
}
