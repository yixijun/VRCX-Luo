using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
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

    [Fact]
    public void ZipPreservesOriginalBytesAndRelativePathsAndReportsSkippedFiles()
    {
        var first = WritePhoto("2026-10", "相册.png", "first\0original metadata");
        var second = WritePhoto("2026-11", "相册.png", "second");
        var destination = Directory.CreateDirectory(Path.Combine(_workspace, "zip")).FullName;
        var existing = Path.Combine(destination, "VRChat-Screenshots-20261124-120000.zip");
        File.WriteAllText(existing, "existing");
        var missing = "missing.png";
        var escaped = Path.Combine("..", "outside.png");
        var progress = new List<int>();
        var result = ScreenshotAlbum.ExportZip(Source,
            [Path.GetRelativePath(Source, first), missing, Path.GetRelativePath(Source, second), escaped],
            destination, new DateTime(2026, 11, 24, 12, 0, 0), progress.Add);

        Assert.Equal(2, result.Exported);
        Assert.Equal(new[] { missing, escaped }, result.FailedIds);
        Assert.Equal(new[] { 1, 2, 3, 4 }, progress);
        Assert.Equal("existing", File.ReadAllText(existing));
        Assert.EndsWith(" (2).zip", result.ArchivePath);
        using var archive = ZipFile.OpenRead(result.ArchivePath!);
        Assert.Collection(archive.Entries,
            entry => AssertArchivedPhoto(entry, "2026-10/相册.png", first),
            entry => AssertArchivedPhoto(entry, "2026-11/相册.png", second));
        Assert.Empty(Directory.GetFiles(destination, "*.tmp"));
    }

    [Fact]
    public void ZipIsNotPublishedWhenNoFilesCanBePackedOrExportIsInterrupted()
    {
        WritePhoto("", "photo.png", "photo");
        var destination = Directory.CreateDirectory(Path.Combine(_workspace, "zip")).FullName;
        var now = new DateTime(2026, 11, 24, 12, 0, 0);
        var empty = ScreenshotAlbum.ExportZip(Source, ["missing.png"], destination, now, _ => { });
        Assert.Null(empty.ArchivePath);
        Assert.Equal(new[] { "missing.png" }, empty.FailedIds);
        Assert.Throws<IOException>(() => ScreenshotAlbum.ExportZip(Source, ["photo.png"], destination, now,
            _ => throw new IOException("Interrupted")));
        Assert.Empty(Directory.GetFiles(destination));
    }

    private static void AssertArchivedPhoto(ZipArchiveEntry entry, string name, string source)
    {
        Assert.Equal(name, entry.FullName);
        using var input = entry.Open();
        using var contents = new MemoryStream();
        input.CopyTo(contents);
        Assert.Equal(File.ReadAllBytes(source), contents.ToArray());
    }

    private string WritePhoto(string folder, string name, string contents)
    {
        var path = Path.Combine(Directory.CreateDirectory(Path.Combine(Source, folder)).FullName, name);
        File.WriteAllText(path, contents);
        return path;
    }

    public void Dispose() => Directory.Delete(_workspace, recursive: true);
}
