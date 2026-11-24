using System;
using System.Collections.Generic;
using System.Data.SQLite;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace VRCX
{
    // Called while SQLite holds its connection lock. Scope keys are never paths.
    internal sealed class AccountDatabaseStorage : IDisposable
    {
        internal const string OfficialEndpoint = "https://api.vrchat.cloud/api/1";
        internal const string UnassignedScope = "unassigned";
        private const int OwnedTableImportVersion = 1;
        private const int RoomHistoryImportVersion = 2;
        private const int SharedPlayImportVersion = 3;
        private const int AvatarCacheImportVersion = 4;
        private const string HasMatchingJoin = """
            EXISTS (
                SELECT 1 FROM gamelog_join_leave j
                WHERE j.user_id = e.user_id AND j.type = 'OnPlayerJoined' AND j.location = e.location
                  AND ABS(ROUND(julianday(j.created_at) * 86400000)
                          - (ROUND(julianday(e.created_at) * 86400000) - e.time)) <= 1
            )
            """;
        private static readonly Regex AccountId = new(@"\A[A-Za-z0-9_-]{1,128}\z", RegexOptions.Compiled);
        private static readonly Regex OfficialAccountId = new(@"\Ausr_[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\z", RegexOptions.Compiled);
        private static readonly Regex AccountBackupFile = new(
            @"\Aaccount-(?<date>[0-9]{8}-[0-9]{6})-(?<name>[\p{L}\p{M}\p{N} _.()-]{1,80})-[a-f0-9]{8}\.sqlite3\z",
            RegexOptions.Compiled);
        private static readonly Regex AutomaticBackupFile = new(
            @"\Aaccount-auto-[a-f0-9]{64}-(?<date>[0-9]{8}-[0-9]{6})-[a-f0-9]{8}\.sqlite3\z",
            RegexOptions.Compiled);
        private static readonly string[] OwnedTables =
        {
            "feed_gps", "feed_status", "feed_bio", "feed_avatar", "feed_online_offline",
            "activity_sync_state_v2", "activity_sessions_v2", "activity_bucket_cache_v2",
            "friend_log_current", "friend_log_history", "notifications", "notifications_v2",
            "moderation", "avatar_history", "notes", "mutual_graph_friends", "mutual_graph_links",
            "mutual_graph_links_old", "mutual_graph_friends_old", "mutual_graph_meta",
            "tracked_nonfriends", "manual_relations_MANUEL", "user_profile"
        };

        private readonly string root;
        private readonly SQLiteConnection legacy;
        private readonly Dictionary<string, Scope> scopes = new();
        private SQLiteConnection device;
        private bool backupReady;
        private static readonly string[] DeviceTables =
        [
            "configs", "cookies", "cloud_event_receipts", "cloud_sync_conflicts",
            "cloud_sync_documents", "cloud_sync_outbox", "cloud_sync_state", "legacy_archive_home"
        ];

        internal string BackupPath => Path.Combine(root, "legacy-before-account-isolation.sqlite3");

        internal string PrepareBackup()
        {
            EnsureBackup();
            return BackupPath;
        }

        internal string GetArchiveDirectory()
        {
            Directory.CreateDirectory(root);
            return root;
        }

        internal string GetAccountBackupSource(string scope)
        {
            if (scope == UnassignedScope || !scopes.ContainsKey(scope))
                throw new ArgumentException("Unknown account database scope", nameof(scope));
            return Path.Combine(root, scope + ".sqlite3");
        }

        internal (string UserId, string Endpoint) GetAccountBackupOwner(string scope)
        {
            if (scope == UnassignedScope || !scopes.TryGetValue(scope, out var owner))
                throw new ArgumentException("Unknown account database scope", nameof(scope));
            return (owner.UserId, owner.Endpoint);
        }

        internal static string CreateAccountBackup(string sourcePath, string name)
        {
            name = name?.Trim();
            if (string.IsNullOrEmpty(name) || !Regex.IsMatch(name, @"\A[\p{L}\p{M}\p{N} _.()-]{1,80}\z"))
                throw new ArgumentException("Invalid database backup name", nameof(name));

            var folder = Path.Combine(Path.GetDirectoryName(sourcePath), "backups");
            Directory.CreateDirectory(folder);
            var backupId = Guid.NewGuid().ToString("N");
            var timestamp = DateTime.UtcNow.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture);
            var path = Path.Combine(folder, $"account-{timestamp}-{name}-{backupId[..8]}.sqlite3");
            using var source = OpenDatabase(sourcePath, true);
            WriteVerifiedBackup(source, path);
            return path;
        }

        internal static AccountBackupEntry[] ListAccountBackups(string sourcePath, string userId, string endpoint)
        {
            var folder = Path.Combine(Path.GetDirectoryName(sourcePath), "backups");
            if (!Directory.Exists(folder)) return [];

            return ReadAccountBackups(folder, "account-*.sqlite3", AccountBackupFile, userId, endpoint)
                .Concat(ReadAutomaticBackups(folder, userId, endpoint))
                .OrderByDescending(entry => entry.Date).ThenBy(entry => entry.Path, StringComparer.Ordinal).ToArray();
        }

        internal static string RunAutomaticAccountBackup(string sourcePath, string userId, string endpoint, DateTime now)
        {
            var folder = Path.Combine(Path.GetDirectoryName(sourcePath), "backups");
            var previous = Directory.Exists(folder) ? ReadAutomaticBackups(folder, userId, endpoint).ToArray() : [];
            string created = null;
            if (!previous.Any(entry => entry.Date <= now && entry.Date > now.AddDays(-3)))
            {
                Directory.CreateDirectory(folder);
                var timestamp = now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture);
                var backupId = Guid.NewGuid().ToString("N")[..8];
                created = Path.Combine(folder, $"account-auto-{AccountKey(userId, endpoint)}-{timestamp}-{backupId}.sqlite3");
                using var source = OpenDatabase(sourcePath, true);
                WriteVerifiedBackup(source, created);
            }

            foreach (var entry in previous.Where(entry => entry.Date < now.AddDays(-14)))
            {
                try { File.Delete(entry.Path); }
                catch (Exception error) when (error is IOException or UnauthorizedAccessException)
                {
                    // The next scheduled pass can retry cleanup.
                }
            }
            return created;
        }

        private static IEnumerable<AccountBackupEntry> ReadAutomaticBackups(string folder, string userId, string endpoint) =>
            ReadAccountBackups(folder, $"account-auto-{AccountKey(userId, endpoint)}-*.sqlite3",
                AutomaticBackupFile, userId, endpoint, automatic: true);

        private static IEnumerable<AccountBackupEntry> ReadAccountBackups(
            string folder, string searchPattern, Regex pattern, string userId, string endpoint, bool automatic = false)
        {
            var backups = new List<AccountBackupEntry>();
            foreach (var path in Directory.EnumerateFiles(folder, searchPattern))
            {
                var match = pattern.Match(Path.GetFileName(path));
                if (!match.Success || !DateTime.TryParseExact(match.Groups["date"].Value, "yyyyMMdd-HHmmss",
                        CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal, out var date))
                    continue;

                try
                {
                    if (File.GetAttributes(path).HasFlag(FileAttributes.ReparsePoint)) continue;
                    using var backup = OpenDatabase(path, true);
                    if (Convert.ToInt64(Scalar(backup,
                            "SELECT COUNT(*) FROM account_storage_owner WHERE id = 1 AND user_id = @user AND endpoint = @endpoint",
                            ("@user", userId), ("@endpoint", endpoint))) == 1)
                        backups.Add(new AccountBackupEntry(automatic ? "Auto Backup" : match.Groups["name"].Value,
                            date, path, automatic));
                }
                catch (Exception error) when (error is SQLiteException or IOException or UnauthorizedAccessException)
                {
                    // A backup might have been moved, removed, or replaced outside the app.
                }
            }
            return backups;
        }

        internal sealed record AccountBackupEntry(string Name, DateTime Date, string Path, bool Automatic);

        private static void WriteVerifiedBackup(SQLiteConnection source, string path)
        {
            var temporaryPath = Path.Combine(Path.GetDirectoryName(path), $"backup-{Guid.NewGuid():N}.tmp");
            try
            {
                Execute(source, "VACUUM main INTO @file", ("@file", temporaryPath));
                PublishVerifiedDatabase(temporaryPath, path);
            }
            finally
            {
                if (File.Exists(temporaryPath)) File.Delete(temporaryPath);
            }
        }

        internal AccountDatabaseStorage(string legacyPath, SQLiteConnection legacyConnection)
        {
            root = Path.GetFullPath(legacyPath) + ".accounts";
            legacy = legacyConnection;
        }

        internal static SQLiteConnection OpenLegacyDatabase(string path) =>
            File.Exists(path) ? OpenDatabase(path, true) : null;

        internal SQLiteConnection GetDeviceConnection()
        {
            if (device != null) return device;
            EnsureBackup();
            var path = Path.Combine(root, "device.sqlite3");
            if (!File.Exists(path)) CreateDeviceDatabase(path);
            var connection = OpenDatabase(path, false);
            try
            {
                if (!HasTable(connection, "device_storage_initialized"))
                    throw new InvalidOperationException("Device database migration is incomplete");
                device = connection;
                return device;
            }
            catch
            {
                connection.Dispose();
                throw;
            }
        }

        private void CreateDeviceDatabase(string path)
        {
            var temporaryPath = Path.Combine(root, $"device-{Guid.NewGuid():N}.tmp");
            try
            {
                using (var connection = OpenDatabase(temporaryPath, false, useWal: false))
                {
                    using var transaction = connection.BeginTransaction();
                    // Older isolation builds may have saved newer settings in the original.
                    using var backup = legacy == null ? OpenDatabase(BackupPath, true) : null;
                    var source = legacy ?? backup;
                    Execute(source, "BEGIN");
                    try
                    {
                        foreach (var table in DeviceTables)
                            CopyDeviceTable(source, connection, transaction, table);
                        using var mark = new SQLiteCommand("CREATE TABLE device_storage_initialized (id INTEGER PRIMARY KEY)", connection)
                            { Transaction = transaction };
                        mark.ExecuteNonQuery();
                        transaction.Commit();
                    }
                    finally { Execute(source, "ROLLBACK"); }
                }
                PublishVerifiedDatabase(temporaryPath, path);
            }
            finally
            {
                if (File.Exists(temporaryPath)) File.Delete(temporaryPath);
            }
        }

        private static void CopyDeviceTable(SQLiteConnection source, SQLiteConnection destination, SQLiteTransaction transaction, string table)
        {
            var schema = Scalar(source, "SELECT sql FROM sqlite_schema WHERE type = 'table' AND name = @table", ("@table", table)) as string;
            if (schema == null) return;
            if (!schema.StartsWith("CREATE TABLE ", StringComparison.OrdinalIgnoreCase))
                throw new InvalidOperationException($"Unsupported device table schema for {table}");
            using var create = new SQLiteCommand(schema, destination) { Transaction = transaction };
            create.ExecuteNonQuery();
            CopyOwnedTable(source, destination, transaction, table);
        }

        internal string OpenAccount(string userId, string endpoint)
        {
            if (userId == null || !AccountId.IsMatch(userId) || !userId.Any(char.IsLetterOrDigit))
                throw new ArgumentException("Invalid account ID");
            if (!Uri.TryCreate(endpoint, UriKind.Absolute, out var uri) ||
                (uri.Scheme != "http" && uri.Scheme != "https") || uri.UserInfo.Length != 0 ||
                uri.Query.Length != 0 || uri.Fragment.Length != 0)
                throw new ArgumentException("Invalid account endpoint");
            var origin = uri.AbsoluteUri.TrimEnd('/');
            var key = AccountKey(userId, origin);
            if (!scopes.ContainsKey(key))
            {
                EnsureBackup();
                var connection = OpenDatabase(Path.Combine(root, key + ".sqlite3"), false);
                try
                {
                    Execute(connection, "CREATE TABLE IF NOT EXISTS account_storage_owner (id INTEGER PRIMARY KEY CHECK (id = 1), user_id TEXT NOT NULL, endpoint TEXT NOT NULL, legacy_imported INTEGER NOT NULL DEFAULT 0)");
                    Execute(connection, "INSERT OR IGNORE INTO account_storage_owner (id, user_id, endpoint) VALUES (1, @user, @endpoint)",
                        ("@user", userId), ("@endpoint", origin));
                    if (Convert.ToInt64(Scalar(connection, "SELECT COUNT(*) FROM account_storage_owner WHERE id = 1 AND user_id = @user AND endpoint = @endpoint", ("@user", userId), ("@endpoint", origin))) != 1)
                        throw new InvalidOperationException("Account database owner does not match");
                    scopes.Add(key, new Scope(connection, userId, origin));
                }
                catch
                {
                    connection.Dispose();
                    throw;
                }
            }
            return key;
        }

        private static string AccountKey(string userId, string endpoint) =>
            Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(endpoint + "\n" + userId))).ToLowerInvariant();

        internal SQLiteConnection GetConnection(string key)
        {
            if (key == UnassignedScope && !scopes.ContainsKey(key))
            {
                EnsureBackup();
                scopes.Add(key, new Scope(OpenDatabase(Path.Combine(root, "unassigned.sqlite3"), false), "", ""));
            }
            if (!scopes.TryGetValue(key, out var scope)) throw new ArgumentException("Unknown database scope");
            return scope.Connection;
        }

        internal void MigrateAccount(string key, bool primary = false)
        {
            if (!scopes.TryGetValue(key, out var scope) || key == UnassignedScope)
                throw new ArgumentException("Unknown account database scope");
            EnsureBackup();
            using var archive = OpenDatabase(BackupPath, true);
            var isLegacyHome = GetLegacyHome(archive, key, primary) == key;
            var source = legacy ?? archive;
            // Noncanonical IDs and custom endpoints cannot establish ownership of
            // a legacy table because the old schema discarded punctuation and origin.
            if (scope.Endpoint != OfficialEndpoint || !OfficialAccountId.IsMatch(scope.UserId))
            {
                if (isLegacyHome) MigrateDeviceLegacyHistory(source, scope);
                return;
            }

            var connection = scope.Connection;
            var importVersion = Convert.ToInt32(Scalar(connection, "SELECT legacy_imported FROM account_storage_owner WHERE id = 1"));
            var importOwnedTables = importVersion < OwnedTableImportVersion;
            var importRoomHistory = importVersion < RoomHistoryImportVersion;
            var importSharedPlay = importVersion < SharedPlayImportVersion;
            var importAvatarCache = importVersion < AvatarCacheImportVersion;
            var importInstanceActivity = !HasTable(connection, "legacy_instance_activity_v1");
            if (!importAvatarCache && !importInstanceActivity)
            {
                if (isLegacyHome) MigrateDeviceLegacyHistory(source, scope);
                MigrateVerifiedLegacyLogs(source, scope);
                return;
            }

            var prefix = scope.UserId.Replace("_", "").Replace("-", "");
            using var transaction = connection.BeginTransaction();
            if (importOwnedTables)
            {
                foreach (var suffix in OwnedTables)
                {
                    CopyOwnedTable(archive, connection, transaction, prefix + "_" + suffix);
                }
            }
            if (importInstanceActivity)
                ImportLegacyInstanceActivity(archive, connection, transaction, scope.UserId);
            if (importRoomHistory)
                ImportLegacyRoomHistory(archive, connection, transaction, scope.UserId);
            if (importSharedPlay)
                ImportLegacySharedPlay(archive, connection, transaction, scope.UserId);
            if (importAvatarCache)
            {
                ImportLegacyAvatarCache(archive, connection, transaction, prefix + "_avatar_history");
                using var markComplete = new SQLiteCommand("UPDATE account_storage_owner SET legacy_imported = @version WHERE id = 1", connection) { Transaction = transaction };
                markComplete.Parameters.AddWithValue("@version", AvatarCacheImportVersion);
                markComplete.ExecuteNonQuery();
            }
            transaction.Commit();
            if (isLegacyHome) MigrateDeviceLegacyHistory(source, scope);
            MigrateVerifiedLegacyLogs(source, scope);
        }

        private sealed record LegacyCategory(string Table, string[] Keys, bool HasJournalEvidence = false);

        private static readonly LegacyCategory[] LegacyCategories =
        [
            new("gamelog_location", ["created_at", "location"], true),
            new("gamelog_join_leave", ["created_at", "type", "display_name"], true),
            new("gamelog_portal_spawn", ["created_at", "display_name"]),
            new("gamelog_video_play", ["created_at", "video_url"], true),
            new("gamelog_resource_load", ["created_at", "resource_url"], true),
            new("gamelog_event", ["created_at", "data"], true),
            new("gamelog_external", ["created_at", "message"]),
            new("memos", ["user_id"]), new("world_memos", ["world_id"]), new("avatar_memos", ["avatar_id"]),
            new("favorite_friend", ["user_id", "group_name"]), new("favorite_world", ["world_id", "group_name"]),
            new("favorite_avatar", ["avatar_id", "group_name"]), new("favorite_print", ["print_id"]),
            new("avatar_tags", ["avatar_id", "tag"]), new("cache_avatar", ["id"]), new("cache_world", ["id"])
        ];

        private string GetLegacyHome(SQLiteConnection archive, string scopeKey, bool primary)
        {
            var settings = GetDeviceConnection();
            if (HasTable(settings, "legacy_archive_home"))
            {
                var saved = Scalar(settings, "SELECT scope FROM legacy_archive_home WHERE id = 1") as string;
                if (saved != null) return saved;
            }
            if (HasTable(archive, "configs"))
            {
                var owner = Scalar(archive, "SELECT value FROM configs WHERE key = 'config:lastuserloggedin'") as string;
                if (!string.IsNullOrEmpty(owner) && AccountId.IsMatch(owner) && owner.Any(char.IsLetterOrDigit))
                {
                    var savedEndpoint = Scalar(archive, """
                        SELECT CASE WHEN json_valid(value) THEN json_extract(value, @path) END
                        FROM configs WHERE key = 'config:savedcredentials'
                        """, ("@path", $"$.\"{owner}\".loginParams.endpoint")) as string;
                    var endpoint = Uri.TryCreate(savedEndpoint, UriKind.Absolute, out var parsed) &&
                        (parsed.Scheme == "http" || parsed.Scheme == "https") ? parsed.AbsoluteUri.TrimEnd('/') : OfficialEndpoint;
                    return AccountKey(owner, endpoint);
                }
            }

            // Very old databases may not identify a last user. Reserve the
            // device data for one verified primary login, never a background session.
            if (!primary) return null;
            Execute(settings, "CREATE TABLE IF NOT EXISTS legacy_archive_home (id INTEGER PRIMARY KEY CHECK (id = 1), scope TEXT NOT NULL)");
            Execute(settings, "INSERT OR IGNORE INTO legacy_archive_home VALUES (1, @scope)", ("@scope", scopeKey));
            return Scalar(settings, "SELECT scope FROM legacy_archive_home WHERE id = 1") as string;
        }

        private void MigrateDeviceLegacyHistory(SQLiteConnection archive, Scope scope)
        {
            var connection = scope.Connection;
            if (HasTable(connection, "legacy_archive_device_imported")) return;
            var owners = ReadJournalOwners();
            using var transaction = connection.BeginTransaction();
            CreateLegacyImportState(connection, transaction);
            var ownerKey = AccountKey(scope.UserId, scope.Endpoint);
            Execute(archive, "BEGIN");
            try
            {
                foreach (var category in LegacyCategories)
                    ScanLegacyCategory(archive, connection, transaction, category, owners, ownerKey, true);
            }
            finally { Execute(archive, "ROLLBACK"); }
            using var mark = new SQLiteCommand("CREATE TABLE legacy_archive_device_imported (id INTEGER PRIMARY KEY)", connection) { Transaction = transaction };
            mark.ExecuteNonQuery();
            transaction.Commit();
        }

        private void MigrateVerifiedLegacyLogs(SQLiteConnection archive, Scope scope)
        {
            var connection = scope.Connection;
            if (!HasTable(connection, "game_log_ingest")) return;
            var lastId = Convert.ToInt64(Scalar(connection, "SELECT COALESCE(MAX(id), 0) FROM game_log_ingest"));
            var previousId = HasTable(connection, "legacy_archive_verified")
                ? Convert.ToInt64(Scalar(connection, "SELECT COALESCE(MAX(journal_id), 0) FROM legacy_archive_verified")) : 0;
            if (lastId <= previousId) return;

            var owners = ReadJournalOwners();
            using var transaction = connection.BeginTransaction();
            CreateLegacyImportState(connection, transaction);
            var ownerKey = AccountKey(scope.UserId, scope.Endpoint);
            if (owners.ContainsValue(ownerKey))
            {
                foreach (var category in LegacyCategories.Where(category => category.HasJournalEvidence))
                    ScanLegacyCategory(archive, connection, transaction, category, owners, ownerKey, false);
            }
            using var mark = new SQLiteCommand("""
                CREATE TABLE IF NOT EXISTS legacy_archive_verified (id INTEGER PRIMARY KEY, journal_id INTEGER NOT NULL);
                INSERT OR REPLACE INTO legacy_archive_verified VALUES (1, @lastId);
                """, connection) { Transaction = transaction };
            mark.Parameters.AddWithValue("@lastId", lastId);
            mark.ExecuteNonQuery();
            transaction.Commit();
        }

        private static void CreateLegacyImportState(SQLiteConnection connection, SQLiteTransaction transaction)
        {
            using var command = new SQLiteCommand("""
                CREATE TABLE IF NOT EXISTS legacy_archive_receipts (
                    category TEXT NOT NULL, source_key TEXT NOT NULL, PRIMARY KEY(category, source_key)
                ) WITHOUT ROWID
                """, connection) { Transaction = transaction };
            command.ExecuteNonQuery();
        }

        private static void ScanLegacyCategory(SQLiteConnection archive, SQLiteConnection destination, SQLiteTransaction transaction,
            LegacyCategory category, Dictionary<string, string> owners, string owner, bool includeDeviceHistory)
        {
            var sourceColumns = Columns(archive, category.Table);
            var usesOldGroupName = category.Table == "gamelog_location" && sourceColumns.Contains("groupName") && !sourceColumns.Contains("group_name");
            if (usesOldGroupName) sourceColumns.Add("group_name");
            var columns = Columns(destination, category.Table).Intersect(sourceColumns, StringComparer.OrdinalIgnoreCase)
                .Where(column => column != "id" || category.Keys.Contains("id")).ToArray();
            if (!category.Keys.All(columns.Contains)) return;
            var indexes = columns.Select((name, index) => (name, index)).ToDictionary(pair => pair.name, pair => pair.index);
            var keyIndexes = category.Keys.Select(key => indexes[key]).ToArray();
            var table = Quote(category.Table);
            var fields = string.Join(", ", columns.Select(Quote));
            var keyFilter = string.Join(" AND ", category.Keys.Select(key => $"{Quote(key)} IS @c{indexes[key]}"));
            var hasReceipts = HasTable(destination, "legacy_archive_receipts");
            var previouslyImported = new HashSet<string>();
            if (hasReceipts)
            {
                using var check = Command(destination, "SELECT source_key FROM legacy_archive_receipts WHERE category = @category", [("@category", category.Table)]);
                check.Transaction = transaction;
                using var oldReceipts = check.ExecuteReader();
                while (oldReceipts.Read()) previouslyImported.Add(oldReceipts.GetString(0));
            }

            var sourceFields = string.Join(", ", columns.Select(column => Quote(usesOldGroupName && column == "group_name" ? "groupName" : column)));
            using var read = new SQLiteCommand($"SELECT {sourceFields} FROM {table}", archive);
            using var rows = read.ExecuteReader();
            var parameters = columns.Select((_, index) => $"@c{index}").ToArray();
            using var write = new SQLiteCommand(
                $"INSERT INTO {table} ({fields}) SELECT {string.Join(", ", parameters)} WHERE NOT EXISTS (SELECT 1 FROM {table} WHERE {keyFilter})",
                destination) { Transaction = transaction };
            foreach (var parameter in parameters) write.Parameters.Add(new SQLiteParameter { ParameterName = parameter });
            using var fill = CreateLegacyMetadataUpdate(destination, transaction, category, indexes, parameters, table, keyFilter);
            using var receipt = Command(destination,
                "INSERT INTO legacy_archive_receipts VALUES (@category, @key)", [("@category", category.Table), ("@key", "")]);
            receipt.Transaction = transaction;
            var values = new object[columns.Length];
            while (rows.Read())
            {
                rows.GetValues(values);
                var sourceKey = JsonSerializer.Serialize(keyIndexes.Select(index => values[index] == DBNull.Value ? null : values[index]));
                if (!previouslyImported.Add(sourceKey)) continue;
                string Field(string column) => indexes.TryGetValue(column, out var index) ? Convert.ToString(values[index], CultureInfo.InvariantCulture) ?? "" : "";
                var evidence = category.HasJournalEvidence ? LegacyEvidence(category.Table, Field) : null;
                var knownOwner = evidence == null ? null : owners.GetValueOrDefault(evidence);
                if (knownOwner != owner && !(includeDeviceHistory && string.IsNullOrEmpty(knownOwner))) continue;
                for (var index = 0; index < columns.Length; index++)
                    write.Parameters[parameters[index]].Value = values[index];
                if (write.ExecuteNonQuery() == 0 && fill != null)
                {
                    foreach (SQLiteParameter parameter in fill.Parameters)
                        parameter.Value = write.Parameters[parameter.ParameterName].Value;
                    fill.ExecuteNonQuery();
                }
                receipt.Parameters["@key"].Value = sourceKey;
                receipt.ExecuteNonQuery();
            }
        }

        private static SQLiteCommand CreateLegacyMetadataUpdate(SQLiteConnection connection, SQLiteTransaction transaction,
            LegacyCategory category, Dictionary<string, int> indexes, string[] parameters, string table, string keyFilter)
        {
            if (!category.Table.StartsWith("gamelog_", StringComparison.Ordinal)) return null;
            var fillable = new[] { "time", "world_id", "world_name", "group_name", "video_name", "video_id", "instance_id", "user_id" }
                .Where(indexes.ContainsKey).ToArray();
            if (fillable.Length == 0) return null;
            var args = category.Keys.Concat(fillable).ToHashSet();
            var updates = fillable.Select(field => field == "time"
                ? $"time = CASE WHEN COALESCE(time, 0) <= 0 AND {parameters[indexes[field]]} > 0 THEN {parameters[indexes[field]]} ELSE time END"
                : $"{Quote(field)} = COALESCE(NULLIF({Quote(field)}, ''), {parameters[indexes[field]]})");
            foreach (var context in new[] { "location", "user_id" }.Where(indexes.ContainsKey))
            {
                var column = Quote(context);
                var parameter = parameters[indexes[context]];
                keyFilter += $" AND (COALESCE({column}, '') = '' OR COALESCE({parameter}, '') = '' OR {column} IS {parameter})";
                args.Add(context);
            }
            var command = new SQLiteCommand($"UPDATE {table} SET {string.Join(", ", updates)} WHERE {keyFilter}", connection)
                { Transaction = transaction };
            foreach (var field in args) command.Parameters.Add(new SQLiteParameter { ParameterName = parameters[indexes[field]] });
            return command;
        }

        private Dictionary<string, string> ReadJournalOwners()
        {
            var owners = new Dictionary<string, string>();
            foreach (var path in Directory.EnumerateFiles(root, "*.sqlite3"))
            {
                if (!Regex.IsMatch(Path.GetFileName(path), @"\A[0-9a-f]{64}\.sqlite3\z")) continue;
                using var account = OpenDatabase(path, true);
                if (!HasTable(account, "game_log_ingest") || !HasTable(account, "account_storage_owner")) continue;
                var owner = Scalar(account, "SELECT user_id FROM account_storage_owner WHERE id = 1 AND endpoint = @endpoint", ("@endpoint", OfficialEndpoint)) as string;
                if (owner == null || !OfficialAccountId.IsMatch(owner)) continue;
                var ownerKey = AccountKey(owner, OfficialEndpoint);
                if (Path.GetFileNameWithoutExtension(path) != ownerKey) continue;
                using var command = Command(account, "SELECT location, payload FROM game_log_ingest WHERE json_valid(payload)", []);
                using var rows = command.ExecuteReader();
                while (rows.Read())
                {
                    using var payload = JsonDocument.Parse(rows.GetString(1));
                    var tuple = payload.RootElement;
                    if (tuple.ValueKind != JsonValueKind.Array) continue;
                    string Part(int index) => tuple.GetArrayLength() > index && tuple[index].ValueKind == JsonValueKind.String ? tuple[index].GetString() : "";
                    var location = rows.GetString(0);
                    var evidence = Part(2) switch
                    {
                        "location" => EvidenceKey("gamelog_location", Part(1), location),
                        "player-joined" or "player-left" when location.Length > 0 && Part(4).Length > 0 => EvidenceKey("gamelog_join_leave", Part(1), location, Part(2) == "player-joined" ? "OnPlayerJoined" : "OnPlayerLeft", Part(3), Part(4)),
                        "video-play" when location.Length > 0 => EvidenceKey("gamelog_video_play", Part(1), location, Part(3)),
                        "resource-load-string" or "resource-load-image" when location.Length > 0 => EvidenceKey("gamelog_resource_load", Part(1), location, Part(2) == "resource-load-string" ? "StringLoad" : "ImageLoad", Part(3)),
                        "event" => EvidenceKey("gamelog_event", Part(1), Part(3)),
                        _ => null
                    };
                    if (evidence == null) continue;
                    if (!owners.TryAdd(evidence, ownerKey) && owners[evidence] != ownerKey) owners[evidence] = "";
                }
            }
            return owners;
        }

        private static string LegacyEvidence(string table, Func<string, string> field) => table switch
        {
            "gamelog_location" => EvidenceKey(table, field("created_at"), field("location")),
            "gamelog_join_leave" => EvidenceKey(table, field("created_at"), field("location"), field("type"), field("display_name"), field("user_id")),
            "gamelog_video_play" => EvidenceKey(table, field("created_at"), field("location"), field("video_url")),
            "gamelog_resource_load" => EvidenceKey(table, field("created_at"), field("location"), field("resource_type"), field("resource_url")),
            "gamelog_event" => EvidenceKey(table, field("created_at"), field("data")),
            _ => null
        };

        private static string EvidenceKey(string table, string date, params string[] fields)
        {
            if (fields.Any(string.IsNullOrEmpty) || !DateTimeOffset.TryParse(date, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var timestamp))
                return null;
            return JsonSerializer.Serialize(new[] { table, timestamp.ToUnixTimeMilliseconds().ToString(CultureInfo.InvariantCulture) }.Concat(fields));
        }

        private static bool HasTable(SQLiteConnection connection, string name) =>
            Convert.ToInt64(Scalar(connection, "SELECT COUNT(*) FROM sqlite_schema WHERE type = 'table' AND name = @name", ("@name", name))) != 0;

        private static bool HasLegacyPresenceColumns(SQLiteConnection archive) =>
            new[] { "id", "created_at", "type", "display_name", "location", "user_id", "time" }
                .All(Columns(archive, "gamelog_join_leave").Contains);

        private static void ImportLegacyAvatarCache(SQLiteConnection archive, SQLiteConnection connection,
            SQLiteTransaction transaction, string historyName)
        {
            if (!HasTable(archive, "cache_avatar") || !HasTable(archive, historyName)) return;
            var columns = Columns(archive, "cache_avatar")
                .Intersect(Columns(connection, "cache_avatar"), StringComparer.OrdinalIgnoreCase)
                .ToArray();
            var idIndex = Array.FindIndex(columns, column => string.Equals(column, "id", StringComparison.OrdinalIgnoreCase));
            if (idIndex < 0) throw new InvalidOperationException("Missing account avatar cache schema");

            var history = Quote(historyName);
            var columnList = string.Join(", ", columns.Select(Quote));
            var sourceColumns = string.Join(", ", columns.Select(column => "c." + Quote(column)));
            var parameters = columns.Select((_, index) => $"@c{index}").ToArray();
            CopyRows(archive, connection, transaction, parameters,
                $"SELECT {sourceColumns} FROM cache_avatar c JOIN {history} h ON h.avatar_id = c.id",
                $"INSERT OR IGNORE INTO cache_avatar ({columnList}) SELECT {string.Join(", ", parameters)} " +
                $"WHERE EXISTS (SELECT 1 FROM {history} WHERE avatar_id = {parameters[idIndex]})");
        }

        private static void ImportLegacyInstanceActivity(SQLiteConnection archive, SQLiteConnection connection, SQLiteTransaction transaction, string userId)
        {
            // Creating the versioned table and inserting its rows commit together.
            // Its presence also marks an empty import as complete.
            using var schema = new SQLiteCommand("""
                CREATE TABLE legacy_instance_activity_v1 (
                    source_id INTEGER PRIMARY KEY,
                    created_at TEXT NOT NULL,
                    display_name TEXT NOT NULL,
                    location TEXT NOT NULL,
                    user_id TEXT NOT NULL,
                    time INTEGER NOT NULL,
                    world_name TEXT NOT NULL
                );
                CREATE INDEX legacy_instance_activity_v1_date ON legacy_instance_activity_v1 (user_id, created_at);
                """, connection) { Transaction = transaction };
            schema.ExecuteNonQuery();
            if (!HasLegacyPresenceColumns(archive)) return;

            // A player ID on a single log row only identifies an observed player.
            // Import that account's own activity interval only when the other
            // endpoint is independently recorded for the same ID and room.
            var worldColumns = Columns(archive, "gamelog_location");
            var worldName = worldColumns.Contains("world_name") && worldColumns.Contains("location")
                ? "COALESCE((SELECT MAX(l.world_name) FROM gamelog_location l WHERE l.location = e.location), '')"
                : "''";
            using var read = Command(archive, $"""
                SELECT e.id, e.created_at, COALESCE(e.display_name, ''), e.location, e.user_id, e.time, {worldName}
                FROM gamelog_join_leave e
                WHERE e.user_id = @user AND e.type = 'OnPlayerLeft'
                  AND typeof(e.time) = 'integer' AND e.time > 0
                  AND substr(e.location, 1, 5) = 'wrld_' AND instr(e.location, ':') > 5
                  AND trim(substr(e.location, instr(e.location, ':') + 1)) <> ''
                  AND {HasMatchingJoin}
                ORDER BY e.id
                """, [("@user", userId)]);
            using var reader = read.ExecuteReader();
            using var insert = new SQLiteCommand("""
                INSERT INTO legacy_instance_activity_v1 (source_id, created_at, display_name, location, user_id, time, world_name)
                VALUES (@id, @date, @name, @location, @user, @time, @world)
                """, connection) { Transaction = transaction };
            foreach (var parameter in new[] { "@id", "@date", "@name", "@location", "@user", "@time", "@world" })
                insert.Parameters.Add(new SQLiteParameter { ParameterName = parameter });
            insert.Prepare();
            while (reader.Read())
            {
                for (var index = 0; index < insert.Parameters.Count; index++)
                    insert.Parameters[index].Value = reader.GetValue(index);
                insert.ExecuteNonQuery();
            }
        }

        private static void ImportLegacySharedPlay(SQLiteConnection archive, SQLiteConnection connection,
            SQLiteTransaction transaction, string userId)
        {
            using var schema = new SQLiteCommand("""
                CREATE TABLE legacy_shared_play_v1 (
                    user_id TEXT NOT NULL,
                    location TEXT NOT NULL,
                    started_at INTEGER NOT NULL,
                    ended_at INTEGER NOT NULL,
                    display_name TEXT NOT NULL,
                    PRIMARY KEY (user_id, location, started_at, ended_at, display_name)
                ) WITHOUT ROWID;
                """, connection) { Transaction = transaction };
            schema.ExecuteNonQuery();
            if (!HasLegacyPresenceColumns(archive)) return;

            // The legacy log could have been written by any local account. Only
            // the observed overlap between two identified players is attributable.
            using var read = Command(archive, $"""
                WITH owner_visits AS MATERIALIZED (
                    SELECT e.location,
                           CAST(ROUND((julianday(e.created_at) - 2440587.5) * 86400000) AS INTEGER) AS ended_at,
                           e.time
                    FROM gamelog_join_leave e
                    WHERE e.user_id = @user AND e.type = 'OnPlayerLeft'
                      AND typeof(e.time) = 'integer' AND e.time > 0
                      AND substr(e.location, 1, 5) = 'wrld_' AND instr(e.location, ':') > 5
                      AND trim(substr(e.location, instr(e.location, ':') + 1)) <> ''
                      AND {HasMatchingJoin}
                ), peers AS MATERIALIZED (
                    SELECT e.*, CAST(ROUND((julianday(e.created_at) - 2440587.5) * 86400000) AS INTEGER) AS ended_at
                    FROM gamelog_join_leave e
                    WHERE e.location IN (SELECT location FROM owner_visits)
                      AND e.user_id <> '' AND e.user_id <> @user
                      AND (e.type = 'OnPlayerJoined' OR
                          (e.type = 'OnPlayerLeft' AND typeof(e.time) = 'integer' AND e.time > 0 AND {HasMatchingJoin}))
                ), overlaps AS (
                    SELECT p.user_id, p.location,
                           MAX(o.ended_at - o.time, p.ended_at - CASE WHEN p.type = 'OnPlayerLeft' THEN p.time ELSE 0 END) AS start,
                           MIN(o.ended_at, p.ended_at) AS end,
                           COALESCE(p.display_name, '') AS display_name
                    FROM owner_visits o JOIN peers p ON p.location = o.location
                )
                SELECT DISTINCT user_id, location, start, end, display_name
                FROM overlaps WHERE start <= end
                """, [("@user", userId)]);
            using var reader = read.ExecuteReader();
            using var insert = new SQLiteCommand("""
                INSERT INTO legacy_shared_play_v1 (user_id, location, started_at, ended_at, display_name)
                VALUES (@user, @location, @start, @end, @name)
                """, connection) { Transaction = transaction };
            foreach (var name in new[] { "@user", "@location", "@start", "@end", "@name" })
                insert.Parameters.Add(new SQLiteParameter { ParameterName = name });
            insert.Prepare();
            while (reader.Read())
            {
                for (var index = 0; index < insert.Parameters.Count; index++)
                    insert.Parameters[index].Value = reader.GetValue(index);
                insert.ExecuteNonQuery();
            }
        }

        private static void ImportLegacyRoomHistory(SQLiteConnection archive, SQLiteConnection connection,
            SQLiteTransaction transaction, string userId)
        {
            using var select = new SQLiteCommand("""
                SELECT strftime('%Y-%m-%dT%H:%M:%fZ', julianday(created_at) - time / 86400000.0),
                       location, time, world_name
                FROM legacy_instance_activity_v1
                WHERE user_id = @user AND time > 0
                ORDER BY time DESC, source_id
                """, connection) { Transaction = transaction };
            select.Parameters.AddWithValue("@user", userId);
            using var visits = select.ExecuteReader();
            if (!visits.Read()) return;

            var roomColumns = Columns(archive, "gamelog_location");
            var groupColumn = roomColumns.Contains("group_name") ? "COALESCE(group_name, '')" : "''";
            using var findSourceRoom = new[] { "id", "created_at", "location", "time" }.All(roomColumns.Contains)
                ? Command(archive, $"""
                    SELECT created_at, location, CAST(time AS INTEGER), {groupColumn}
                    FROM gamelog_location WHERE created_at <= @joined
                    ORDER BY created_at DESC, id DESC LIMIT 1
                    """, [("@joined", "")])
                : null;
            using var insert = new SQLiteCommand("""
                INSERT INTO gamelog_location (created_at, location, world_id, world_name, time, group_name)
                VALUES (@joined, @location, @worldId, @worldName, @time, @groupName)
                ON CONFLICT(created_at, location) DO UPDATE SET
                    time = CASE WHEN COALESCE(gamelog_location.time, 0) > 0 THEN gamelog_location.time ELSE excluded.time END,
                    group_name = COALESCE(NULLIF(gamelog_location.group_name, ''), excluded.group_name)
                """, connection) { Transaction = transaction };
            foreach (var name in new[] { "@joined", "@location", "@worldId", "@worldName", "@time", "@groupName" })
                insert.Parameters.Add(new SQLiteParameter { ParameterName = name });
            insert.Prepare();

            do
            {
                if (visits.IsDBNull(0)) continue;
                var joinedAt = visits.GetString(0);
                var location = visits.GetString(1);
                var separator = location.IndexOf(':');
                if (!location.StartsWith("wrld_", StringComparison.Ordinal) || separator <= 5 || separator == location.Length - 1) continue;
                var (createdAt, groupName) = FindOriginalRoomEntry(findSourceRoom, location, joinedAt);
                insert.Parameters[0].Value = createdAt;
                insert.Parameters[1].Value = location;
                insert.Parameters[2].Value = location[..separator];
                insert.Parameters[3].Value = visits.GetString(3);
                insert.Parameters[4].Value = visits.GetInt64(2);
                insert.Parameters[5].Value = groupName;
                insert.ExecuteNonQuery();
            } while (visits.Read());
        }

        private static (string CreatedAt, string GroupName) FindOriginalRoomEntry(SQLiteCommand lookup, string location, string joinedAt)
        {
            if (lookup == null) return (joinedAt, "");
            lookup.Parameters[0].Value = joinedAt;
            using var room = lookup.ExecuteReader();
            if (!room.Read() || room.IsDBNull(1) || room.GetString(1) != location) return (joinedAt, "");
            var createdAt = room.GetString(0);
            // Keep the original room-entry key for idempotency with log replay.
            // It must still be the active room at the verified join time.
            if (createdAt == joinedAt ||
                (!room.IsDBNull(2) &&
                 DateTimeOffset.TryParse(createdAt, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var entered) &&
                 DateTimeOffset.TryParse(joinedAt, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var joined) &&
                 joined >= entered && (joined - entered).TotalMilliseconds <= room.GetInt64(2)))
                return (createdAt, room.GetString(3));
            return (joinedAt, "");
        }

        private static void CopyOwnedTable(SQLiteConnection archive, SQLiteConnection connection, SQLiteTransaction transaction, string name)
        {
            if (Convert.ToInt64(Scalar(archive, "SELECT COUNT(*) FROM sqlite_schema WHERE type = 'table' AND name = @name", ("@name", name))) == 0)
                return;
            var columns = Columns(archive, name).Intersect(Columns(connection, name), StringComparer.OrdinalIgnoreCase).ToArray();
            if (columns.Length == 0) throw new InvalidOperationException($"Missing account schema for {name}");

            var table = Quote(name);
            var columnList = string.Join(", ", columns.Select(Quote));
            var expected = Convert.ToInt64(Scalar(archive, $"SELECT COUNT(*) FROM {table}"));
            using var count = new SQLiteCommand($"SELECT COUNT(*) FROM {table}", connection) { Transaction = transaction };
            var before = Convert.ToInt64(count.ExecuteScalar());
            var parameters = columns.Select((_, index) => $"@c{index}").ToArray();
            CopyRows(archive, connection, transaction, parameters, $"SELECT {columnList} FROM {table}",
                $"INSERT INTO {table} ({columnList}) VALUES ({string.Join(", ", parameters)})");
            if (Convert.ToInt64(count.ExecuteScalar()) - before != expected)
                throw new InvalidOperationException($"Account migration count does not match for {name}");
        }

        private static void CopyRows(SQLiteConnection archive, SQLiteConnection connection, SQLiteTransaction transaction,
            string[] parameters, string selectSql, string insertSql)
        {
            using var select = new SQLiteCommand(selectSql, archive);
            using var reader = select.ExecuteReader();
            using var insert = new SQLiteCommand(insertSql, connection) { Transaction = transaction };
            foreach (var parameter in parameters) insert.Parameters.Add(new SQLiteParameter { ParameterName = parameter });
            insert.Prepare();
            while (reader.Read())
            {
                for (var index = 0; index < parameters.Length; index++) insert.Parameters[index].Value = reader.GetValue(index);
                insert.ExecuteNonQuery();
            }
        }

        internal void ArchiveGameLogs(IEnumerable<ArchivedGameLog> entries)
        {
            foreach (var batch in entries.GroupBy(entry => entry.Owner))
            {
                var key = batch.Key.Length == 0 ? UnassignedScope : OpenAccount(batch.Key, OfficialEndpoint);
                var connection = GetConnection(key);
                Execute(connection, "CREATE TABLE IF NOT EXISTS game_log_ingest (id INTEGER PRIMARY KEY, source TEXT NOT NULL, line_number INTEGER NOT NULL, location TEXT NOT NULL, payload TEXT NOT NULL, live_run TEXT NOT NULL, processed INTEGER NOT NULL DEFAULT 0, UNIQUE(source, line_number, payload))");
                Execute(connection, "CREATE INDEX IF NOT EXISTS game_log_ingest_pending ON game_log_ingest (id) WHERE processed = 0");
                using var transaction = connection.BeginTransaction();
                using var insert = new SQLiteCommand("INSERT OR IGNORE INTO game_log_ingest (source, line_number, location, payload, live_run) VALUES (@source, @line, @location, @payload, @run)", connection);
                insert.Transaction = transaction;
                foreach (var name in new[] { "@source", "@line", "@location", "@payload", "@run" })
                    insert.Parameters.Add(new SQLiteParameter { ParameterName = name });
                foreach (var item in batch)
                {
                    insert.Parameters[0].Value = item.Source;
                    insert.Parameters[1].Value = item.Line;
                    insert.Parameters[2].Value = item.Location;
                    insert.Parameters[3].Value = item.Payload;
                    insert.Parameters[4].Value = item.LiveRun;
                    insert.ExecuteNonQuery();
                }
                transaction.Commit();
            }
        }

        private void EnsureBackup()
        {
            if (backupReady) return;
            if (File.Exists(BackupPath))
            {
                VerifyBackup(BackupPath);
                backupReady = true;
                return;
            }
            Directory.CreateDirectory(root);
            using var empty = legacy == null ? new SQLiteConnection("Data Source=:memory:", true) : null;
            empty?.Open();
            WriteVerifiedBackup(legacy ?? empty, BackupPath);
            backupReady = true;
        }

        private static void PublishVerifiedDatabase(string temporaryPath, string path)
        {
            VerifyBackup(temporaryPath);
            using (var file = new FileStream(temporaryPath, FileMode.Open, FileAccess.Write, FileShare.None))
                file.Flush(true);
            try { File.Move(temporaryPath, path); }
            catch (IOException) when (File.Exists(path)) { VerifyBackup(path); }
        }

        private static void VerifyBackup(string path)
        {
            using var backup = OpenDatabase(path, true);
            if (!string.Equals(Scalar(backup, "PRAGMA quick_check") as string, "ok", StringComparison.Ordinal))
                throw new InvalidOperationException("SQLite backup verification failed");
        }

        private static SQLiteConnection OpenDatabase(string path, bool readOnly, bool useWal = true)
        {
            var connection = new SQLiteConnection(new SQLiteConnectionStringBuilder
            {
                DataSource = path,
                ReadOnly = readOnly,
                Pooling = false
            }.ToString(), true);
            try
            {
                connection.Open();
                Execute(connection, "PRAGMA busy_timeout = 5000");
                if (!readOnly && useWal) Execute(connection, "PRAGMA journal_mode = WAL");
                return connection;
            }
            catch
            {
                connection.Dispose();
                throw;
            }
        }

        private static string Quote(string identifier) => "\"" + identifier.Replace("\"", "\"\"") + "\"";

        private static List<string> Columns(SQLiteConnection connection, string table)
        {
            using var cmd = new SQLiteCommand($"PRAGMA main.table_info({Quote(table)})", connection);
            using var reader = cmd.ExecuteReader();
            var columns = new List<string>();
            while (reader.Read()) columns.Add(reader.GetString(1));
            return columns;
        }

        private static SQLiteCommand Command(SQLiteConnection connection, string sql, (string Name, object Value)[] parameters)
        {
            var command = new SQLiteCommand(sql, connection);
            foreach (var value in parameters) command.Parameters.Add(new SQLiteParameter(value.Name, value.Value));
            return command;
        }

        private static void Execute(SQLiteConnection connection, string sql, params (string Name, object Value)[] parameters)
        {
            using var command = Command(connection, sql, parameters);
            command.ExecuteNonQuery();
        }

        private static object Scalar(SQLiteConnection connection, string sql, params (string Name, object Value)[] parameters)
        {
            using var command = Command(connection, sql, parameters);
            return command.ExecuteScalar();
        }

        public void Dispose()
        {
            device?.Dispose();
            foreach (var scope in scopes.Values) scope.Connection.Dispose();
            scopes.Clear();
        }

        private sealed record Scope(SQLiteConnection Connection, string UserId, string Endpoint);
    }
}
