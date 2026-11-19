using System;
using System.Collections.Generic;
using System.Data.SQLite;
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
            var connection = scope.Connection;
            if (Convert.ToInt64(Scalar(connection, "SELECT legacy_imported FROM account_storage_owner WHERE id = 1")) == 1)
                return;

            // Noncanonical IDs and custom endpoints cannot establish ownership of
            // a legacy table because the old schema discarded punctuation and origin.
            if (scope.Endpoint != OfficialEndpoint || !OfficialAccountId.IsMatch(scope.UserId)) return;

            EnsureBackup();
            var prefix = scope.UserId.Replace("_", "").Replace("-", "");
            using var archive = OpenDatabase(BackupPath, true);
            using var transaction = connection.BeginTransaction();
            foreach (var suffix in OwnedTables)
            {
                CopyOwnedTable(archive, connection, transaction, prefix + "_" + suffix);
            }
            using var markComplete = new SQLiteCommand("UPDATE account_storage_owner SET legacy_imported = 1 WHERE id = 1", connection) { Transaction = transaction };
            markComplete.ExecuteNonQuery();
            transaction.Commit();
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
            using var select = new SQLiteCommand($"SELECT {columnList} FROM {table}", archive);
            using var reader = select.ExecuteReader();
            var parameters = columns.Select((_, index) => $"@c{index}").ToArray();
            using var insert = new SQLiteCommand($"INSERT INTO {table} ({columnList}) VALUES ({string.Join(", ", parameters)})", connection) { Transaction = transaction };
            foreach (var parameter in parameters) insert.Parameters.Add(new SQLiteParameter { ParameterName = parameter });
            insert.Prepare();
            while (reader.Read())
            {
                for (var index = 0; index < columns.Length; index++) insert.Parameters[index].Value = reader.GetValue(index);
                insert.ExecuteNonQuery();
            }
            if (Convert.ToInt64(count.ExecuteScalar()) - before != expected)
                throw new InvalidOperationException($"Account migration count does not match for {name}");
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
