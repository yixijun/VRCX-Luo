#nullable enable
using System;
using System.Collections.Generic;
using System.IO;
using System.IO.Compression;
using System.Linq;

namespace VRCX;

internal static class ScreenshotAlbum
{
    internal sealed record Photo(string Id, string FileName, DateTime ModifiedUtc, string SourceFile);
    internal sealed record ExportResult(int Exported, string[] FailedIds);
    internal sealed record ZipExportResult(int Exported, string[] FailedIds, string? ArchivePath);

    private static readonly HashSet<string> ImageExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".png", ".jpg", ".jpeg"
    };

    private static readonly HashSet<string> UgcFolders = new(StringComparer.OrdinalIgnoreCase)
    {
        "Prints", "Stickers", "Emoji"
    };

    private static readonly EnumerationOptions DirectoryOptions = new()
    {
        IgnoreInaccessible = true,
        AttributesToSkip = FileAttributes.ReparsePoint
    };
    private static readonly char[] InvalidFileNameChars = Path.GetInvalidFileNameChars();

    internal static Photo[] List(string root)
    {
        if (!Directory.Exists(root))
            return [];

        var photos = new List<Photo>();
        var folders = new Stack<string>();
        folders.Push(root);
        while (folders.TryPop(out var folder))
        {
            try
            {
                foreach (var file in Directory.EnumerateFiles(folder, "*", DirectoryOptions))
                {
                    if (ImageExtensions.Contains(Path.GetExtension(file)))
                        photos.Add(new Photo(Path.GetRelativePath(root, file), Path.GetFileName(file),
                            File.GetLastWriteTimeUtc(file), Path.GetFullPath(file)));
                }

                foreach (var child in Directory.EnumerateDirectories(folder, "*", DirectoryOptions))
                {
                    if (!UgcFolders.Contains(Path.GetFileName(child)))
                        folders.Push(child);
                }
            }
            catch (DirectoryNotFoundException)
            {
                // A folder can be removed while the library is being scanned.
            }
        }

        return photos.OrderByDescending(photo => photo.ModifiedUtc)
            .ThenBy(photo => photo.Id, StringComparer.Ordinal)
            .ToArray();
    }

    internal static string ResolvePhoto(string root, string id)
    {
        if (!Directory.Exists(root) || string.IsNullOrEmpty(id) || Path.IsPathRooted(id) ||
            !ImageExtensions.Contains(Path.GetExtension(id)))
            throw new IOException("Invalid screenshot.");

        var parts = id.Split(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
        var path = Path.GetFullPath(root);
        for (var i = 0; i < parts.Length; i++)
        {
            var segment = parts[i];
            var isDirectory = i < parts.Length - 1;
            if (segment is "" or "." or ".." || segment.IndexOfAny(InvalidFileNameChars) >= 0 ||
                (OperatingSystem.IsWindows() && (segment.EndsWith(' ') || segment.EndsWith('.'))) ||
                (isDirectory && UgcFolders.Contains(segment)))
                throw new IOException("Invalid screenshot path.");

            path = Path.Combine(path, segment);
            var attributes = File.GetAttributes(path);
            if (attributes.HasFlag(FileAttributes.ReparsePoint) ||
                attributes.HasFlag(FileAttributes.Directory) != isDirectory)
                throw new IOException("Invalid screenshot path.");
        }
        return path;
    }

    internal static ExportResult Export(string root, IEnumerable<string> ids, string destination)
    {
        ValidateDestination(destination);

        var failed = new List<string>();
        var exported = 0;
        foreach (var id in ids.Distinct(OperatingSystem.IsWindows() ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal))
        {
            try
            {
                CopyPhoto(ResolvePhoto(root, id), destination);
                exported++;
            }
            catch (Exception ex) when (IsFileError(ex))
            {
                failed.Add(id);
            }
        }
        return new ExportResult(exported, failed.ToArray());
    }

    internal static ZipExportResult ExportZip(string root, IEnumerable<string> ids, string destination,
        DateTime exportedAt, Action<int> reportProgress)
    {
        ValidateDestination(destination);
        var failed = new List<string>();
        var exported = 0;
        var processed = 0;
        var temp = Path.Combine(destination, $".vrcx-{Guid.NewGuid():N}.tmp");
        var output = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None);
        try
        {
            using (output)
            using (var archive = new ZipArchive(output, ZipArchiveMode.Create))
            {
                foreach (var id in ids.Distinct(OperatingSystem.IsWindows() ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal))
                {
                    string name;
                    FileStream input;
                    try
                    {
                        var path = ResolvePhoto(root, id);
                        name = Path.GetRelativePath(root, path).Replace(Path.DirectorySeparatorChar, '/');
                        if (name.Contains('\\') || name.Contains(':'))
                            throw new IOException("Screenshot name is not portable in a ZIP.");
                        input = File.OpenRead(path);
                    }
                    catch (Exception ex) when (IsFileError(ex))
                    {
                        failed.Add(id);
                        reportProgress(++processed);
                        continue;
                    }

                    // Once an entry starts, any read or write error invalidates this temporary archive.
                    using (input)
                    using (var entry = archive.CreateEntry(name, CompressionLevel.NoCompression).Open())
                    {
                        input.CopyTo(entry);
                    }
                    exported++;
                    reportProgress(++processed);
                }
            }

            var archivePath = exported == 0
                ? null
                : PublishUnique(temp, destination, $"VRChat-Screenshots-{exportedAt:yyyyMMdd-HHmmss}.zip");
            return new ZipExportResult(exported, failed.ToArray(), archivePath);
        }
        finally
        {
            File.Delete(temp);
        }
    }

    private static bool IsFileError(Exception exception) =>
        exception is IOException or UnauthorizedAccessException or ArgumentException or NotSupportedException;

    private static void ValidateDestination(string destination)
    {
        if (!Path.IsPathFullyQualified(destination) || !Directory.Exists(destination))
            throw new DirectoryNotFoundException("Choose an existing export directory.");
    }

    private static void CopyPhoto(string source, string destination)
    {
        var temp = Path.Combine(destination, $".vrcx-{Guid.NewGuid():N}.tmp");
        var output = new FileStream(temp, FileMode.CreateNew, FileAccess.Write, FileShare.None);
        try
        {
            using (output)
            using (var input = File.OpenRead(source))
            {
                input.CopyTo(output);
            }

            PublishUnique(temp, destination, Path.GetFileName(source));
        }
        finally
        {
            File.Delete(temp);
        }
    }

    private static string PublishUnique(string temp, string destination, string filename)
    {
        var stem = Path.GetFileNameWithoutExtension(filename);
        var extension = Path.GetExtension(filename);
        for (var suffix = 1; ; suffix++)
        {
            var target = Path.Combine(destination, suffix == 1 ? filename : $"{stem} ({suffix}){extension}");
            try
            {
                File.Move(temp, target, overwrite: false);
                return target;
            }
            catch (IOException) when (File.Exists(target) || Directory.Exists(target))
            {
                // Another export or an existing file has already claimed this name.
            }
        }
    }
}
