using SixLabors.ImageSharp;
using SixLabors.ImageSharp.PixelFormats;
using Xunit;

namespace VRCX.Tests;

public sealed class ScreenshotPreviewTests
{
    [Fact]
    public void FindsThePhotoOnScaledPrintPaper()
    {
        using var image = new Image<Rgba32>(400, 281, Color.White);
        var expected = new Rectangle(12, 13, 376, 211);
        Fill(image, expected);
        Fill(image, new Rectangle(250, 269, 104, 5)); // Printed footer.

        Assert.Equal(expected, ScreenshotPreview.FindPrintPhoto(image));
    }

    [Fact]
    public void RejectsAnOrdinaryImageOrABlankMarginMuchWiderThanThePrintTemplate()
    {
        using var edgeToEdge = new Image<Rgba32>(400, 281, Color.DarkBlue);
        using var wideMargins = new Image<Rgba32>(400, 281, Color.White);
        Fill(wideMargins, new Rectangle(100, 90, 200, 64));

        Assert.Null(ScreenshotPreview.FindPrintPhoto(edgeToEdge));
        Assert.Null(ScreenshotPreview.FindPrintPhoto(wideMargins));
    }

    private static void Fill(Image<Rgba32> image, Rectangle bounds)
    {
        for (var y = bounds.Top; y < bounds.Bottom; y++)
        for (var x = bounds.Left; x < bounds.Right; x++)
            image[x, y] = new Rgba32(25, 62, 130);
    }
}
