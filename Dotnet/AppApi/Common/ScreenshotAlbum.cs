using System;
using System.IO;
using System.Threading.Tasks;
using Newtonsoft.Json;
using Newtonsoft.Json.Serialization;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.Formats;
using SixLabors.ImageSharp.Formats.Jpeg;

namespace VRCX;

public partial class AppApi
{
    private static readonly JsonSerializerSettings ScreenshotAlbumJson = new()
    {
        ContractResolver = new CamelCasePropertyNamesContractResolver()
    };

    public Task<string> ListScreenshotAlbum()
    {
        var root = GetVRChatPhotosLocation();
        return Task.Run(() => JsonConvert.SerializeObject(ScreenshotAlbum.List(root), ScreenshotAlbumJson));
    }

    public Task<string> GetScreenshotAlbumPreview(string photoId, bool enlarged)
    {
        var root = GetVRChatPhotosLocation();
        return Task.Run(() =>
        {
            var size = enlarged ? 1600 : 400;
            var options = new DecoderOptions
            {
                TargetSize = new Size(size, size),
                MaxFrames = 1,
                SkipMetadata = true
            };
            var path = ScreenshotAlbum.ResolvePhoto(root, photoId);
            using var image = Image.Load(options, path);
            using var thumbnail = new MemoryStream();
            image.Save(thumbnail, new JpegEncoder { Quality = enlarged ? 86 : 76, SkipMetadata = true });
            return "data:image/jpeg;base64," + Convert.ToBase64String(thumbnail.GetBuffer(), 0, (int)thumbnail.Length);
        });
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
}
