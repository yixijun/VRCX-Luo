using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text.Json;

namespace VRCX;

internal sealed class ScreenshotAlbumFavorites(string storagePath)
{
    private sealed record Favorite(string Id, long Size, string Hash);
    internal sealed record MissingPhoto(string Id, string[] Candidates);
    internal sealed record Snapshot(string[] StarredIds, MissingPhoto[] Missing);

    private static readonly object Gate = new();
    private static readonly StringComparer PathComparer =
        OperatingSystem.IsWindows() ? StringComparer.OrdinalIgnoreCase : StringComparer.Ordinal;

    internal Snapshot Get(string root)
    {
        lock (Gate)
        {
            root = NormalizeRoot(root);
            var libraries = Read();
            if (!libraries.TryGetValue(root, out var favorites) || favorites.Count == 0)
                return new Snapshot([], []);

            var photos = ScreenshotAlbum.List(root).ToDictionary(photo => photo.Id, PathComparer);
            var assigned = new HashSet<string>(PathComparer);
            foreach (var item in favorites)
            {
                if (photos.TryGetValue(item.Id, out var photo))
                    assigned.Add(photo.Id);
            }

            var missing = favorites.Where(item => !assigned.Contains(item.Id)).ToArray();
            if (missing.Length == 0)
                return new Snapshot(assigned.ToArray(), []);

            var sizes = missing.Select(item => item.Size).ToHashSet();
            var candidates = new Dictionary<(long, string), List<string>>();
            foreach (var photo in photos.Values)
            {
                if (assigned.Contains(photo.Id))
                    continue;

                try
                {
                    var size = new FileInfo(photo.SourceFile).Length;
                    if (sizes.Contains(size))
                    {
                        var path = ScreenshotAlbum.ResolvePhoto(root, photo.Id);
                        var key = (size, Fingerprint(path).Hash);
                        if (!candidates.TryGetValue(key, out var matches))
                            candidates[key] = matches = [];
                        matches.Add(photo.Id);
                    }
                }
                catch (Exception exception) when (exception is IOException or UnauthorizedAccessException)
                {
                    // An unavailable file is not a candidate for relinking.
                }
            }

            var unresolved = new List<MissingPhoto>();
            var changed = false;
            foreach (var group in missing.GroupBy(item => (item.Size, item.Hash)))
            {
                var matches = candidates.TryGetValue(group.Key, out var items) ? items.ToArray() : [];
                var records = group.ToArray();
                if (records.Length == 1 && matches.Length == 1)
                {
                    favorites[favorites.IndexOf(records[0])] = records[0] with { Id = matches[0] };
                    assigned.Add(matches[0]);
                    changed = true;
                }
                else
                {
                    unresolved.AddRange(records.Select(record => new MissingPhoto(record.Id, matches)));
                }
            }

            if (changed)
                Write(libraries);
            return new Snapshot(assigned.ToArray(), unresolved.ToArray());
        }
    }

    internal void Set(string root, string id, bool starred)
    {
        lock (Gate)
        {
            root = NormalizeRoot(root);
            var libraries = Read();
            if (!libraries.TryGetValue(root, out var favorites))
                libraries[root] = favorites = [];
            var existing = favorites.FindIndex(item => PathComparer.Equals(item.Id, id));

            if (starred)
            {
                var path = ScreenshotAlbum.ResolvePhoto(root, id);
                var (size, hash) = Fingerprint(path);
                var item = new Favorite(Path.GetRelativePath(root, path), size, hash);
                if (existing == -1)
                    favorites.Add(item);
                else if (favorites[existing] != item)
                    favorites[existing] = item;
                else
                    return;
            }
            else if (!starred && existing >= 0)
            {
                favorites.RemoveAt(existing);
            }
            else
            {
                return;
            }

            Write(libraries);
        }
    }

    internal void Relink(string root, string oldId, string candidateId)
    {
        lock (Gate)
        {
            root = NormalizeRoot(root);
            var libraries = Read();
            if (!libraries.TryGetValue(root, out var favorites))
                throw new IOException("Screenshot favorite is missing.");
            var index = favorites.FindIndex(item => PathComparer.Equals(item.Id, oldId));
            if (index < 0 || File.Exists(Path.Combine(root, favorites[index].Id)))
                throw new IOException("Screenshot favorite is no longer missing.");

            var path = ScreenshotAlbum.ResolvePhoto(root, candidateId);
            var id = Path.GetRelativePath(root, path);
            var item = favorites[index];
            var (size, hash) = Fingerprint(path);
            if (size != item.Size || hash != item.Hash || favorites.Any(favorite => PathComparer.Equals(favorite.Id, id)))
                throw new IOException("The selected screenshot no longer matches the favorite.");

            favorites[index] = item with { Id = id };
            Write(libraries);
        }
    }

    private static (long Size, string Hash) Fingerprint(string photo)
    {
        using var stream = File.OpenRead(photo);
        return (stream.Length, Convert.ToHexString(SHA256.HashData(stream)));
    }

    private static string NormalizeRoot(string root) => Path.TrimEndingDirectorySeparator(Path.GetFullPath(root));

    private Dictionary<string, List<Favorite>> Read()
    {
        if (!File.Exists(storagePath))
            return new(PathComparer);
        var saved = JsonSerializer.Deserialize<Dictionary<string, List<Favorite>>>(File.ReadAllText(storagePath))
            ?? throw new IOException("Invalid screenshot favorites file.");
        return new(saved, PathComparer);
    }

    private void Write(Dictionary<string, List<Favorite>> libraries)
    {
        var temp = storagePath + $".{Guid.NewGuid():N}.tmp";
        try
        {
            File.WriteAllText(temp, JsonSerializer.Serialize(libraries));
            File.Move(temp, storagePath, overwrite: true);
        }
        finally
        {
            File.Delete(temp);
        }
    }
}
