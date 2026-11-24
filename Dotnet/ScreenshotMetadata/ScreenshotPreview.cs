using System;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.PixelFormats;

namespace VRCX;

internal static class ScreenshotPreview
{
    internal static readonly Size PrintPaperSize = new(2048, 1440);
    internal static readonly Rectangle PrintPhotoBounds = new(64, 69, 1920, 1080);

    internal static Rectangle? FindPrintPhoto(Image<Rgba32> image)
    {
        // Thumbnails have already been scaled, so map the known frame into thumbnail pixels.
        var left = (int)Math.Round(PrintPhotoBounds.Left * image.Width / (double)PrintPaperSize.Width);
        var right = (int)Math.Round(PrintPhotoBounds.Right * image.Width / (double)PrintPaperSize.Width);
        var top = (int)Math.Round(PrintPhotoBounds.Top * image.Height / (double)PrintPaperSize.Height);
        var bottom = (int)Math.Round(PrintPhotoBounds.Bottom * image.Height / (double)PrintPaperSize.Height);
        var photo = Rectangle.FromLTRB(left, top, right, bottom);

        // A screenshot may share the size of a print. Check the paper and the inner photo edges.
        var edgeMatches = 0;
        var inset = Math.Max(1, image.Width / 160);
        for (var i = 1; i <= 7; i++)
        {
            var x = photo.Left + photo.Width * i / 8;
            var y = photo.Top + photo.Height * i / 8;
            if (!IsPaper(image[x, top / 2]) ||
                !IsPaper(image[x, bottom + (image.Height - bottom) / 3]) ||
                !IsPaper(image[left / 2, y]) ||
                !IsPaper(image[right + (image.Width - right) / 2, y]))
                return null;

            if (!IsPaper(image[x, top + inset]) ||
                !IsPaper(image[x, bottom - inset - 1]) ||
                !IsPaper(image[left + inset, y]) ||
                !IsPaper(image[right - inset - 1, y]))
                edgeMatches++;
        }

        return edgeMatches >= 3 ? photo : null;
    }

    private static bool IsPaper(Rgba32 pixel) =>
        pixel.A >= 250 && pixel.R >= 235 && pixel.G >= 235 && pixel.B >= 235;
}
