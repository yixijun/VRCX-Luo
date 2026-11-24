using System;
using System.IO;
using Xunit;

namespace VRCX.Tests;

public sealed class ScreenshotAlbumTests : IDisposable
{
    private readonly string _workspace = Directory.CreateTempSubdirectory("vrcx-screenshot-album-").FullName;
    private string Source => Path.Combine(_workspace, "source");

    [Fact]
    public void ListFindsLocalPhotosInNewestFirstOrder()
    {
        var older = WritePhoto("2026-10", "older.PNG", "older");
        var newer = WritePhoto("2026-11", "newer.jpg", "newer");
        WritePhoto("Prints", "print.png", "ugc");
        WritePhoto(Path.Combine("2026-11", "Stickers"), "sticker.png", "ugc");
        WritePhoto("2026-11", "info.txt", "other");
        File.SetLastWriteTimeUtc(older, new DateTime(2026, 10, 1, 0, 0, 0, DateTimeKind.Utc));
        File.SetLastWriteTimeUtc(newer, new DateTime(2026, 11, 1, 0, 0, 0, DateTimeKind.Utc));

        var photos = ScreenshotAlbum.List(Source);

        Assert.Collection(photos,
            photo =>
            {
                Assert.Equal(Path.Combine("2026-11", "newer.jpg"), photo.Id);
                Assert.Equal(newer, photo.SourceFile);
            },
            photo => Assert.Equal(Path.Combine("2026-10", "older.PNG"), photo.Id));
    }

    [Fact]
    public void ExportPreservesOriginalBytesAndExistingFilesAndReportsMissingSelections()
    {
        var first = WritePhoto("2026-10", "photo.png", "first");
        var second = WritePhoto("2026-11", "photo.png", "second");
        var destination = Directory.CreateDirectory(Path.Combine(_workspace, "export")).FullName;
        File.WriteAllText(Path.Combine(destination, "photo.png"), "existing");
        File.WriteAllText(Path.Combine(_workspace, "outside.png"), "outside");
        var missing = Path.Combine("2026-11", "missing.png");
        var escaped = Path.Combine("..", "outside.png");
        var ids = new[] { Path.GetRelativePath(Source, first), Path.GetRelativePath(Source, second), missing, escaped };

        var result = ScreenshotAlbum.Export(Source, ids, destination);

        Assert.Equal(2, result.Exported);
        Assert.Equal(new[] { missing, escaped }, result.FailedIds);
        Assert.Equal("existing", File.ReadAllText(Path.Combine(destination, "photo.png")));
        Assert.Equal("first", File.ReadAllText(Path.Combine(destination, "photo (2).png")));
        Assert.Equal("second", File.ReadAllText(Path.Combine(destination, "photo (3).png")));
        Assert.Equal("first", File.ReadAllText(first));
        Assert.Empty(Directory.GetFiles(destination, "*.tmp"));
    }

    private string WritePhoto(string folder, string name, string contents)
    {
        var path = Path.Combine(Directory.CreateDirectory(Path.Combine(Source, folder)).FullName, name);
        File.WriteAllText(path, contents);
        return path;
    }

    public void Dispose() => Directory.Delete(_workspace, recursive: true);
}
