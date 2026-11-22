using System;
using System.Data.SQLite;
using System.IO;
using Xunit;

namespace VRCX.Tests;

public sealed class AccountDatabaseStorageTests : IDisposable
{
    private const string AccountA = "usr_11111111-1111-1111-1111-111111111111";
    private const string AccountB = "usr_22222222-2222-2222-2222-222222222222";
    private const string NotesA = "usr11111111111111111111111111111111_notes";
    private const string NotesB = "usr22222222222222222222222222222222_notes";
    private readonly string folder = Directory.CreateTempSubdirectory("vrcx-account-test-").FullName;

    [Fact]
    public void BacksUpWalAndMigratesOnlyProvenRowsIntoSeparateFiles()
    {
        var path = Path.Combine(folder, "old.sqlite3");
        using var legacy = Open(path);
        Execute(legacy, "PRAGMA journal_mode = WAL");
        Execute(legacy, "PRAGMA wal_autocheckpoint = 0");
        Execute(legacy, $"CREATE TABLE {NotesA} (id INTEGER PRIMARY KEY, text TEXT)");
        Execute(legacy, $"CREATE TABLE {NotesB} (id INTEGER PRIMARY KEY, text TEXT)");
        Execute(legacy, $"INSERT INTO {NotesA} VALUES (1, 'A legacy note')");
        Execute(legacy, $"INSERT INTO {NotesB} VALUES (1, 'B legacy note')");
        Execute(legacy, "CREATE TABLE memos (id INTEGER PRIMARY KEY, text TEXT)");
        Execute(legacy, "INSERT INTO memos VALUES (1, 'Unknown memo')");
        Execute(legacy, "CREATE TABLE favorite_friend (id INTEGER PRIMARY KEY, text TEXT)");
        Execute(legacy, "INSERT INTO favorite_friend VALUES (1, 'Unknown favorite')");
        Execute(legacy, "CREATE TABLE gamelog_location (id INTEGER PRIMARY KEY, text TEXT)");
        Execute(legacy, "INSERT INTO gamelog_location VALUES (1, 'Unknown room')");

        using var storage = new AccountDatabaseStorage(path, legacy);
        var keyA = storage.OpenAccount(AccountA, AccountDatabaseStorage.OfficialEndpoint);
        Assert.True(File.Exists(storage.BackupPath));
        using var archive = Open(storage.BackupPath, true);
        Assert.Equal("Unknown memo", Scalar(archive, "SELECT text FROM memos"));
        Assert.Equal("Unknown favorite", Scalar(archive, "SELECT text FROM favorite_friend"));
        Assert.Equal("Unknown room", Scalar(archive, "SELECT text FROM gamelog_location"));

        var keyB = storage.OpenAccount(AccountB, AccountDatabaseStorage.OfficialEndpoint);
        var accountA = storage.GetConnection(keyA);
        var accountB = storage.GetConnection(keyB);
        Assert.NotEqual(accountA.DataSource, accountB.DataSource);
        Assert.NotEqual(path, accountA.DataSource);
        CreateAccountTables(accountA, NotesA);
        CreateAccountTables(accountB, NotesB);
        storage.MigrateAccount(keyA);
        storage.MigrateAccount(keyA);
        storage.MigrateAccount(keyB);
        Assert.Equal("A legacy note", Scalar(accountA, $"SELECT text FROM {NotesA}"));
        Assert.Equal("B legacy note", Scalar(accountB, $"SELECT text FROM {NotesB}"));
        foreach (var table in new[] { "memos", "favorite_friend", "gamelog_location" })
        {
            Assert.Equal(0L, Scalar(accountA, $"SELECT COUNT(*) FROM {table}"));
            Execute(accountA, $"INSERT INTO {table} VALUES (1, 'A only')");
            Execute(accountB, $"INSERT INTO {table} VALUES (1, 'B only')");
            Assert.Equal("A only", Scalar(accountA, $"SELECT text FROM {table}"));
            Assert.Equal("B only", Scalar(accountB, $"SELECT text FROM {table}"));
        }
        Assert.Equal("Unknown memo", Scalar(legacy, "SELECT text FROM memos"));

        var custom = storage.OpenAccount(AccountA, "https://custom.invalid/api/1");
        CreateAccountTables(storage.GetConnection(custom), NotesA);
        storage.MigrateAccount(custom);
        Assert.NotEqual(keyA, custom);
        Assert.Equal(0L, Scalar(storage.GetConnection(custom), $"SELECT COUNT(*) FROM {NotesA}"));
    }

    [Fact]
    public void AutomaticallyAddsOnlyConfirmedOwnActivityToNewAndPreviouslyMigratedAccounts()
    {
        var path = Path.Combine(folder, "old.sqlite3");
        using var legacy = Open(path);
        Execute(legacy, "CREATE TABLE gamelog_join_leave (id INTEGER PRIMARY KEY, created_at TEXT, type TEXT, display_name TEXT, location TEXT, user_id TEXT, time INTEGER)");
        Execute(legacy, "CREATE TABLE gamelog_location (location TEXT, world_name TEXT)");
        Execute(legacy, "INSERT INTO gamelog_location VALUES ('wrld_a:1', 'Room A'), ('wrld_b:2', 'Room B')");
        Execute(legacy, $"""
            INSERT INTO gamelog_join_leave VALUES
              (1, '2026-10-01T23:55:00.000Z', 'OnPlayerJoined', 'A', 'wrld_a:1', '{AccountA}', 0),
              (2, '2026-10-02T00:05:00.000Z', 'OnPlayerLeft', 'A', 'wrld_a:1', '{AccountA}', 600000),
              (3, '2026-10-01T23:55:00.000Z', 'OnPlayerJoined', 'Other', 'wrld_a:1', 'usr_other', 0),
              (4, '2026-10-02T00:05:00.000Z', 'OnPlayerLeft', 'Other', 'wrld_a:1', 'usr_other', 600000),
              (5, '2026-10-02T00:06:00.000Z', 'OnPlayerLeft', 'A', 'wrld_a:1', '{AccountA}', 600000),
              (6, '2026-10-02T00:00:00Z', 'OnPlayerJoined', 'B', 'wrld_b:2', '{AccountB}', 0),
              (7, '2026-10-02T00:10:00.000Z', 'OnPlayerLeft', 'B', 'wrld_b:2', '{AccountB}', 600000),
              (8, '2026-10-02T00:11:00.000Z', 'OnPlayerLeft', 'A', 'wrld_b:2', '{AccountA}', 660000),
              (9, '2026-10-01T23:55:00.000Z', 'OnPlayerJoined', 'A', 'wrld_a:1', '', 0),
              (10, '2026-10-02T00:05:00.000Z', 'OnPlayerLeft', 'A', 'wrld_a:1', '', 600000);
            """);
        using var storage = new AccountDatabaseStorage(path, legacy);
        var a = storage.OpenAccount(AccountA, AccountDatabaseStorage.OfficialEndpoint);
        var b = storage.OpenAccount(AccountB, AccountDatabaseStorage.OfficialEndpoint);
        var accountA = storage.GetConnection(a);
        var accountB = storage.GetConnection(b);
        Execute(accountA, "UPDATE account_storage_owner SET legacy_imported = 1");
        storage.MigrateAccount(a);
        storage.MigrateAccount(b);
        storage.MigrateAccount(a);
        storage.MigrateAccount(b);

        Assert.Equal(1L, Scalar(accountA, "SELECT COUNT(*) FROM legacy_instance_activity_v1"));
        Assert.Equal(AccountA, Scalar(accountA, "SELECT user_id FROM legacy_instance_activity_v1"));
        Assert.Equal(2L, Scalar(accountA, "SELECT source_id FROM legacy_instance_activity_v1"));
        Assert.Equal("Room A", Scalar(accountA, "SELECT world_name FROM legacy_instance_activity_v1"));
        Assert.Equal(1L, Scalar(accountB, "SELECT COUNT(*) FROM legacy_instance_activity_v1"));
        Assert.Equal(AccountB, Scalar(accountB, "SELECT user_id FROM legacy_instance_activity_v1"));
        Assert.Equal(7L, Scalar(accountB, "SELECT source_id FROM legacy_instance_activity_v1"));
        Assert.Equal(1L, Scalar(accountB, "SELECT legacy_imported FROM account_storage_owner WHERE id = 1"));
        using var backup = Open(storage.BackupPath, true);
        Assert.Equal(10L, Scalar(backup, "SELECT COUNT(*) FROM gamelog_join_leave"));
        Assert.Equal(10L, Scalar(legacy, "SELECT COUNT(*) FROM gamelog_join_leave"));
    }

    [Fact]
    public void FailedMigrationRollsBackAndCanBeRetried()
    {
        var path = Path.Combine(folder, "old.sqlite3");
        using var legacy = Open(path);
        var feed = NotesA.Replace("_notes", "_feed_gps");
        Execute(legacy, $"CREATE TABLE {feed} (id INTEGER PRIMARY KEY, text TEXT)");
        Execute(legacy, $"INSERT INTO {feed} VALUES (1, 'Known GPS')");
        Execute(legacy, $"CREATE TABLE {NotesA} (id INTEGER PRIMARY KEY, text TEXT)");
        Execute(legacy, $"INSERT INTO {NotesA} VALUES (1, 'Known note')");
        using var storage = new AccountDatabaseStorage(path, legacy);
        var scope = storage.OpenAccount(AccountA, AccountDatabaseStorage.OfficialEndpoint);
        var account = storage.GetConnection(scope);
        Execute(account, $"CREATE TABLE {feed} (id INTEGER PRIMARY KEY, text TEXT)");
        Assert.Throws<InvalidOperationException>(() => storage.MigrateAccount(scope));
        Assert.Equal(0L, Scalar(account, $"SELECT COUNT(*) FROM {feed}"));
        Assert.Equal(0L, Scalar(account, "SELECT legacy_imported FROM account_storage_owner"));
        CreateAccountTables(account, NotesA);
        storage.MigrateAccount(scope);
        Assert.Equal(1L, Scalar(account, $"SELECT COUNT(*) FROM {feed}"));
        Assert.Equal(1L, Scalar(account, $"SELECT COUNT(*) FROM {NotesA}"));
    }

    [Fact]
    public void JournalsExplicitOwnersSeparatelyAndKeepsUnknownEvents()
    {
        Assert.True(GameLogOwnership.TryRead($"[Behaviour] User Authenticated: Player ({AccountA})", out var owner));
        Assert.Equal(AccountA, owner);
        Assert.True(GameLogOwnership.TryRead("[Behaviour] Authenticated <Player>", out var unknown));
        Assert.Empty(unknown);
        Assert.False(GameLogOwnership.TryRead($"[Behaviour] OnPlayerJoined Player ({AccountB})", out _));
        Assert.False(GameLogOwnership.TryRead($"[Behaviour] Joining wrld_test:42~private({AccountB})", out _));

        var path = Path.Combine(folder, "old.sqlite3");
        using var legacy = Open(path);
        using var storage = new AccountDatabaseStorage(path, legacy);
        ArchivedGameLog[] rows =
        {
            new(AccountA, "log-file-1", 5, "wrld_a:1", "A record", "run"),
            new(AccountB, "log-file-1", 7, "wrld_b:2", "B record", "run"),
            new("", "log-file-2", 5, "wrld_c:3", "Unknown record", "run")
        };
        storage.ArchiveGameLogs(rows);
        storage.ArchiveGameLogs(rows);

        var accountA = storage.GetConnection(storage.OpenAccount(AccountA, AccountDatabaseStorage.OfficialEndpoint));
        var accountB = storage.GetConnection(storage.OpenAccount(AccountB, AccountDatabaseStorage.OfficialEndpoint));
        var unassigned = storage.GetConnection(AccountDatabaseStorage.UnassignedScope);
        Assert.Equal("A record", Scalar(accountA, "SELECT payload FROM game_log_ingest"));
        Assert.Equal("B record", Scalar(accountB, "SELECT payload FROM game_log_ingest"));
        Assert.Equal("Unknown record", Scalar(unassigned, "SELECT payload FROM game_log_ingest"));
        Assert.Equal(1L, Scalar(accountA, "SELECT COUNT(*) FROM game_log_ingest"));
        Assert.Equal(1L, Scalar(accountB, "SELECT COUNT(*) FROM game_log_ingest"));
        Assert.Equal(1L, Scalar(unassigned, "SELECT COUNT(*) FROM game_log_ingest"));
    }

    [Fact]
    public void ModernLogRequiresARecentAccountIdAndSuccessInTheSameSource()
    {
        var trackerA = new GameLogOwnership();
        var trackerB = new GameLogOwnership();
        var time = DateTime.UnixEpoch.AddHours(1);
        Assert.True(trackerA.Observe($"[Authentication - Module] Preforming post login checks for Player ({AccountA})", time, 100));
        Assert.Empty(trackerA.Owner);
        trackerB.Observe("[Behaviour] Authenticated <provider>", time, 109);
        Assert.Empty(trackerB.Owner);
        trackerA.Observe("[Behaviour] Authenticated <provider>", time.AddSeconds(1), 109);
        Assert.Equal(AccountA, trackerA.Owner);
        trackerA.Observe($"[Authentication - Module] Preforming post login checks for Player ({AccountB})", time.AddSeconds(2), 110);
        Assert.Empty(trackerA.Owner);
        trackerA.Observe("[Behaviour] Authenticated <provider>", time.AddSeconds(45), 119);
        Assert.Empty(trackerA.Owner);
    }

    [Theory]
    [InlineData("[Behaviour] Authenticated via steam")]
    [InlineData("[Behaviour] Authenticated <provider>")]
    public void LoginConfirmationAttributesOnlyTheRecentVerifiedAccount(string confirmation)
    {
        var tracker = new GameLogOwnership();
        var time = DateTime.UnixEpoch.AddHours(1);
        Assert.True(tracker.Observe(confirmation, time, 99));
        Assert.Empty(tracker.Owner);
        tracker.Observe($"[Authentication - Module] Preforming post login checks for Player ({AccountA})", time, 100);
        Assert.True(tracker.Observe(confirmation, time.AddSeconds(1), 109));
        Assert.Equal(AccountA, tracker.Owner);
        tracker.Observe("[Authentication - Module] Initializing authentication...", time.AddSeconds(2), 110);
        Assert.True(tracker.Observe(confirmation, time.AddSeconds(3), 111));
        Assert.Empty(tracker.Owner);
    }

    private static void CreateAccountTables(SQLiteConnection connection, string notes)
    {
        foreach (var table in new[] { notes, "memos", "favorite_friend", "gamelog_location" })
            Execute(connection, $"CREATE TABLE {table} (id INTEGER PRIMARY KEY, text TEXT)");
    }

    private static SQLiteConnection Open(string path, bool readOnly = false)
    {
        var connection = new SQLiteConnection(new SQLiteConnectionStringBuilder { DataSource = path, ReadOnly = readOnly }.ToString(), true);
        connection.Open();
        return connection;
    }

    private static void Execute(SQLiteConnection connection, string sql)
    {
        using var command = new SQLiteCommand(sql, connection);
        command.ExecuteNonQuery();
    }

    private static object Scalar(SQLiteConnection connection, string sql)
    {
        using var command = new SQLiteCommand(sql, connection);
        return command.ExecuteScalar();
    }

    public void Dispose() => Directory.Delete(folder, true);
}
