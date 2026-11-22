using System;
using System.Collections.Generic;
using System.Data.SQLite;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Security.Cryptography;
using System.Text;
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
        private bool backupReady;

        internal string BackupPath => Path.Combine(root, "legacy-before-account-isolation.sqlite3");

        internal string PrepareBackup()
        {
            EnsureBackup();
            return BackupPath;
        }

        internal AccountDatabaseStorage(string legacyPath, SQLiteConnection legacyConnection)
        {
            root = Path.GetFullPath(legacyPath) + ".accounts";
            legacy = legacyConnection;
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
            var key = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(origin + "\n" + userId))).ToLowerInvariant();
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

        internal void MigrateAccount(string key)
        {
            if (!scopes.TryGetValue(key, out var scope) || key == UnassignedScope)
                throw new ArgumentException("Unknown account database scope");
            // Noncanonical IDs and custom endpoints cannot establish ownership of
            // a legacy table because the old schema discarded punctuation and origin.
            if (scope.Endpoint != OfficialEndpoint || !OfficialAccountId.IsMatch(scope.UserId)) return;

            var connection = scope.Connection;
            var importVersion = Convert.ToInt32(Scalar(connection, "SELECT legacy_imported FROM account_storage_owner WHERE id = 1"));
            var importOwnedTables = importVersion < OwnedTableImportVersion;
            var importRoomHistory = importVersion < RoomHistoryImportVersion;
            var importSharedPlay = importVersion < SharedPlayImportVersion;
            var importAvatarCache = importVersion < AvatarCacheImportVersion;
            var importInstanceActivity = !HasTable(connection, "legacy_instance_activity_v1");
            if (!importAvatarCache && !importInstanceActivity) return;

            EnsureBackup();
            var prefix = scope.UserId.Replace("_", "").Replace("-", "");
            using var archive = OpenDatabase(BackupPath, true);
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
        }

        private static bool HasTable(SQLiteConnection connection, string name) =>
            Convert.ToInt64(Scalar(connection, "SELECT COUNT(*) FROM sqlite_schema WHERE type = 'table' AND name = @name", ("@name", name))) != 0;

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
            if (!HasTable(archive, "gamelog_join_leave")) return;

            // A player ID on a single log row only identifies an observed player.
            // Import that account's own activity interval only when the other
            // endpoint is independently recorded for the same ID and room.
            var worldName = HasTable(archive, "gamelog_location")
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
            if (!HasTable(archive, "gamelog_join_leave")) return;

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
            var temporaryPath = Path.Combine(root, $"backup-{Guid.NewGuid():N}.tmp");
            try
            {
                Execute(legacy, "VACUUM main INTO @file", ("@file", temporaryPath));
                VerifyBackup(temporaryPath);
                using (var file = new FileStream(temporaryPath, FileMode.Open, FileAccess.Write, FileShare.None))
                    file.Flush(true);
                try { File.Move(temporaryPath, BackupPath); }
                catch (IOException) when (File.Exists(BackupPath)) { VerifyBackup(BackupPath); }
                backupReady = true;
            }
            finally
            {
                if (File.Exists(temporaryPath)) File.Delete(temporaryPath);
            }
        }

        private static void VerifyBackup(string path)
        {
            using var backup = OpenDatabase(path, true);
            if (!string.Equals(Scalar(backup, "PRAGMA quick_check") as string, "ok", StringComparison.Ordinal))
                throw new InvalidOperationException("Legacy SQLite backup verification failed");
        }

        private static SQLiteConnection OpenDatabase(string path, bool readOnly)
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
                if (!readOnly)
                {
                    Execute(connection, "PRAGMA busy_timeout = 5000");
                    Execute(connection, "PRAGMA journal_mode = WAL");
                }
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
            foreach (var scope in scopes.Values) scope.Connection.Dispose();
            scopes.Clear();
        }

        private sealed record Scope(SQLiteConnection Connection, string UserId, string Endpoint);
    }
}
