using System;
using System.IO;
using Xunit;

namespace VRCX.Tests;

public sealed class ScreenshotAlbumFavoritesTests : IDisposable
{
    private readonly string _workspace = Directory.CreateTempSubdirectory("vrcx-stars-").FullName;
    private string Library => Directory.CreateDirectory(Path.Combine(_workspace, "library")).FullName;
    private ScreenshotAlbumFavorites Store => new(Path.Combine(_workspace, "stars.json"));

    [Fact]
    public void RestoresStarAfterRenameAndMoveByMatchingContent()
    {
        var origin = Path.Combine(Library, "original.png");
        var renamed = Path.Combine(Directory.CreateDirectory(Path.Combine(Library, "month")).FullName, "renamed.png");
        File.WriteAllText(origin, "screenshot");
        Store.Set(Library, "original.png", true);
        File.Move(origin, renamed);
        File.WriteAllText(Path.Combine(Library, "different.png"), "other bytes");

        var id = Path.GetRelativePath(Library, renamed);
        Assert.Equal(new[] { id }, Store.Get(Library).StarredIds);
        Assert.Empty(Store.Get(Library).Missing);
        Assert.Empty(Store.Get(Directory.CreateDirectory(Path.Combine(_workspace, "another-library")).FullName).StarredIds);
    }

    [Fact]
    public void KeepsDuplicateMatchesPendingUntilTheUserChoosesOne()
    {
        File.WriteAllText(Path.Combine(Library, "original.png"), "same screenshot");
        Store.Set(Library, "original.png", true);
        File.Move(Path.Combine(Library, "original.png"), Path.Combine(Library, "a.png"));
        File.Copy(Path.Combine(Library, "a.png"), Path.Combine(Library, "b.png"));
        File.WriteAllText(Path.Combine(Library, "other.png"), "different photo");

        var snapshot = Store.Get(Library);
        Assert.Empty(snapshot.StarredIds);
        Assert.Equal(new[] { "a.png", "b.png" }, Assert.Single(snapshot.Missing).Candidates);
        Assert.Throws<IOException>(() => Store.Relink(Library, "original.png", "other.png"));
        Store.Relink(Library, "original.png", "b.png");
        Assert.Equal(new[] { "b.png" }, Store.Get(Library).StarredIds);

        Store.Set(Library, "b.png", false);
        Assert.Empty(Store.Get(Library).StarredIds);
    }

    public void Dispose() => Directory.Delete(_workspace, recursive: true);
}
