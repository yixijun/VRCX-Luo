using System;
using System.Data.SQLite;
using System.IO;
using System.Linq;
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
    public void MovesCurrentSettingsAndCookiesIntoADedicatedDatabaseBeforeLogin()
    {
        var path = Path.Combine(folder, "old.sqlite3");
        string snapshot;
        using (var legacy = Open(path))
        {
            Execute(legacy, """
                CREATE TABLE configs (key TEXT PRIMARY KEY, value TEXT);
                CREATE TABLE cookies (key TEXT PRIMARY KEY, value TEXT);
                CREATE TABLE cloud_sync_state (id TEXT PRIMARY KEY, value TEXT);
                CREATE TABLE memos (user_id TEXT PRIMARY KEY, memo TEXT);
                INSERT INTO configs VALUES ('config:savedcredentials', 'saved accounts'), ('config:theme', 'old theme');
                INSERT INTO cookies VALUES ('default', 'saved session'), ('secondary:account', 'secondary session');
                INSERT INTO cloud_sync_state VALUES ('profile', 'device sync state');
                INSERT INTO memos VALUES ('usr_example', 'old memo');
                """);
            using var storage = new AccountDatabaseStorage(path, legacy);
            snapshot = storage.PrepareBackup();
            Execute(legacy, "UPDATE configs SET value = 'latest legacy theme' WHERE key = 'config:theme'");
        }

        using (var original = AccountDatabaseStorage.OpenLegacyDatabase(path))
        using (var storage = new AccountDatabaseStorage(path, original))
        {
            var device = storage.GetDeviceConnection();
            Assert.NotEqual(original.DataSource, device.DataSource);
            Assert.Equal("saved accounts", Scalar(device, "SELECT value FROM configs WHERE key = 'config:savedcredentials'"));
            Assert.Equal("latest legacy theme", Scalar(device, "SELECT value FROM configs WHERE key = 'config:theme'"));
            Assert.Equal("saved session", Scalar(device, "SELECT value FROM cookies WHERE key = 'default'"));
            Assert.Equal("secondary session", Scalar(device, "SELECT value FROM cookies WHERE key = 'secondary:account'"));
            Assert.Equal("device sync state", Scalar(device, "SELECT value FROM cloud_sync_state"));
            Assert.Equal(0L, Scalar(device, "SELECT COUNT(*) FROM sqlite_schema WHERE name = 'memos'"));
            Execute(device, "UPDATE configs SET value = 'new theme' WHERE key = 'config:theme'");
            Assert.Equal("latest legacy theme", Scalar(original, "SELECT value FROM configs WHERE key = 'config:theme'"));
        }

        using var archived = Open(snapshot, true);
        Assert.Equal("old theme", Scalar(archived, "SELECT value FROM configs WHERE key = 'config:theme'"));
        using var reopenedOriginal = AccountDatabaseStorage.OpenLegacyDatabase(path);
        using var reopened = new AccountDatabaseStorage(path, reopenedOriginal);
        Assert.Equal("new theme", Scalar(reopened.GetDeviceConnection(), "SELECT value FROM configs WHERE key = 'config:theme'"));
    }

    [Fact]
    public void FreshInstallDoesNotRequireOrCreateAnOriginalFile()
    {
        var path = Path.Combine(folder, "missing.sqlite3");
        using var storage = new AccountDatabaseStorage(path, AccountDatabaseStorage.OpenLegacyDatabase(path));
        var device = storage.GetDeviceConnection();
        Assert.Equal(1L, Scalar(device, "SELECT COUNT(*) FROM sqlite_schema WHERE name = 'device_storage_initialized'"));
        Assert.False(File.Exists(path));
        Assert.True(File.Exists(storage.BackupPath));
    }

    [Fact]
    public void UserBackupsCaptureLiveWalAndOnlyTheSelectedAccount()
    {
        using var storage = new AccountDatabaseStorage(Path.Combine(folder, "missing.sqlite3"), null);
        var a = storage.OpenAccount(AccountA, AccountDatabaseStorage.OfficialEndpoint);
        var b = storage.OpenAccount(AccountB, AccountDatabaseStorage.OfficialEndpoint);
        var source = storage.GetConnection(a);
        Execute(source, "PRAGMA wal_autocheckpoint = 0; CREATE TABLE entries (name TEXT); INSERT INTO entries VALUES ('A first')");
        Execute(storage.GetConnection(b), "CREATE TABLE other_account (name TEXT)");
        Execute(storage.GetDeviceConnection(), "CREATE TABLE device_secret (name TEXT)");
        var sourcePath = storage.GetAccountBackupSource(a);
        Assert.True(File.Exists(sourcePath + "-wal"));

        var first = AccountDatabaseStorage.CreateAccountBackup(sourcePath, "资料备份");
        Execute(source, "INSERT INTO entries VALUES ('A later')");
        var second = AccountDatabaseStorage.CreateAccountBackup(sourcePath, "资料备份");
        Assert.NotEqual(first, second);
        Assert.Equal(Path.Combine(Path.GetDirectoryName(storage.BackupPath)!, "backups"), Path.GetDirectoryName(first));
        using var firstCopy = Open(first, true);
        using var secondCopy = Open(second, true);
        Assert.Equal(1L, Scalar(firstCopy, "SELECT COUNT(*) FROM entries"));
        Assert.Equal(2L, Scalar(secondCopy, "SELECT COUNT(*) FROM entries"));
        Assert.Equal(AccountA, Scalar(secondCopy, "SELECT user_id FROM account_storage_owner"));
        Assert.Equal(0L, Scalar(secondCopy, "SELECT COUNT(*) FROM sqlite_schema WHERE name IN ('other_account', 'device_secret')"));
        Assert.Throws<ArgumentException>(() => storage.GetAccountBackupSource(AccountDatabaseStorage.UnassignedScope));
        Assert.Throws<ArgumentException>(() => AccountDatabaseStorage.CreateAccountBackup(sourcePath, "../unsafe"));

        var bPath = storage.GetAccountBackupSource(b);
        var bBackup = AccountDatabaseStorage.CreateAccountBackup(bPath, "其他账号");
        File.WriteAllText(Path.Combine(Path.GetDirectoryName(first)!, "account-20261124-210000-Invalid-00000000.sqlite3"), "not a database");
        var ownerA = storage.GetAccountBackupOwner(a);
        var entries = AccountDatabaseStorage.ListAccountBackups(sourcePath, ownerA.UserId, ownerA.Endpoint);
        Assert.Equal(new[] { first, second }.OrderBy(path => path), entries.Select(entry => entry.Path).OrderBy(path => path));
        Assert.All(entries, entry =>
        {
            Assert.Equal("资料备份", entry.Name);
            Assert.Equal(DateTimeKind.Utc, entry.Date.Kind);
        });
        var ownerB = storage.GetAccountBackupOwner(b);
        Assert.Equal(bBackup, Assert.Single(AccountDatabaseStorage.ListAccountBackups(bPath, ownerB.UserId, ownerB.Endpoint)).Path);
    }

    [Fact]
    public void AutomaticBackupsRunEveryThreeDaysAndOnlyExpireTheCurrentAccountsAutomaticBackups()
    {
        using var storage = new AccountDatabaseStorage(Path.Combine(folder, "missing.sqlite3"), null);
        var endpoint = AccountDatabaseStorage.OfficialEndpoint;
        var a = storage.GetAccountBackupSource(storage.OpenAccount(AccountA, endpoint));
        var b = storage.GetAccountBackupSource(storage.OpenAccount(AccountB, endpoint));
        var now = new DateTime(2026, 11, 24, 12, 0, 0, DateTimeKind.Utc);

        var expired = AccountDatabaseStorage.RunAutomaticAccountBackup(a, AccountA, endpoint, now.AddDays(-15));
        var otherAccount = AccountDatabaseStorage.RunAutomaticAccountBackup(b, AccountB, endpoint, now.AddDays(-15));
        var manualBackup = AccountDatabaseStorage.CreateAccountBackup(a, "Auto Backup");
        Assert.Null(AccountDatabaseStorage.RunAutomaticAccountBackup(a, AccountA, endpoint, now.AddDays(-14)));

        var retained = AccountDatabaseStorage.RunAutomaticAccountBackup(a, AccountA, endpoint, now.AddDays(-12));
        var latest = AccountDatabaseStorage.RunAutomaticAccountBackup(a, AccountA, endpoint, now);
        Assert.False(File.Exists(expired));
        Assert.True(File.Exists(retained));
        Assert.True(File.Exists(otherAccount));
        Assert.Null(AccountDatabaseStorage.RunAutomaticAccountBackup(a, AccountA, endpoint, now.AddDays(2)));
        Assert.True(File.Exists(retained));

        var backups = AccountDatabaseStorage.ListAccountBackups(a, AccountA, endpoint);
        Assert.Equal(new[] { latest, retained }, backups.Where(backup => backup.Automatic).Select(backup => backup.Path));
        Assert.Equal(manualBackup, Assert.Single(backups, backup => !backup.Automatic).Path);
        Assert.Null(AccountDatabaseStorage.RunAutomaticAccountBackup(a, AccountA, endpoint, now.AddDays(3).AddSeconds(-1)));
        Assert.False(File.Exists(retained));
        Assert.NotNull(AccountDatabaseStorage.RunAutomaticAccountBackup(a, AccountA, endpoint, now.AddDays(3)));
        Assert.True(File.Exists(manualBackup));
        Assert.Equal(Path.GetDirectoryName(storage.BackupPath), storage.GetArchiveDirectory());
    }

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
        CreateLocationTable(legacy);
        Execute(legacy, """
            INSERT INTO gamelog_location (created_at, location, world_id, world_name, time, group_name) VALUES
                ('2026-10-01T23:54:55.000Z', 'wrld_a:1', 'wrld_a', 'Room A', 605000, 'Group A'),
                ('2026-10-01T23:59:55.000Z', 'wrld_b:2', 'wrld_b', 'Room B', 605000, 'Group B');
            """);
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
        CreateLocationTable(accountA);
        CreateLocationTable(accountB);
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
        Assert.Equal("wrld_a:1", Scalar(accountA, "SELECT location FROM gamelog_location"));
        Assert.Equal("wrld_b:2", Scalar(accountB, "SELECT location FROM gamelog_location"));
        using var backup = Open(storage.BackupPath, true);
        Assert.Equal(10L, Scalar(backup, "SELECT COUNT(*) FROM gamelog_join_leave"));
        Assert.Equal(10L, Scalar(legacy, "SELECT COUNT(*) FROM gamelog_join_leave"));
    }

    [Fact]
    public void UpgradesExistingActivityMigrationsWithoutDuplicatingOrReassigningRoomHistory()
    {
        var path = Path.Combine(folder, "old.sqlite3");
        using var legacy = Open(path);
        CreateLocationTable(legacy);
        Execute(legacy, """
            INSERT INTO gamelog_location (created_at, location, world_id, world_name, time, group_name) VALUES
                ('2026-10-01T01:00:00.000Z', 'wrld_a:1', 'wrld_a', 'Room A', 611000, 'Group A'),
                ('2026-10-02T01:00:00.000Z', 'wrld_a:2', 'wrld_a', 'Unverified', 600000, 'Group B');
            """);
        using var storage = new AccountDatabaseStorage(path, legacy);
        var key = storage.OpenAccount(AccountA, AccountDatabaseStorage.OfficialEndpoint);
        var account = storage.GetConnection(key);
        CreateLocationTable(account);
        Execute(account, $"""
            UPDATE account_storage_owner SET legacy_imported = 1;
            CREATE TABLE legacy_instance_activity_v1 (source_id INTEGER PRIMARY KEY, created_at TEXT, display_name TEXT, location TEXT, user_id TEXT, time INTEGER, world_name TEXT);
            INSERT INTO legacy_instance_activity_v1 VALUES
                (1, '2026-10-01T01:10:11.000Z', 'A', 'wrld_a:1', '{AccountA}', 600000, 'Room A'),
                (2, '2026-10-02T01:10:00.000Z', 'B', 'wrld_a:2', '{AccountB}', 600000, 'Unverified'),
                (3, '2026-10-03T01:10:00.000Z', 'A', 'wrld_a:3', '{AccountA}', 600000, 'Room A');
            INSERT INTO gamelog_location (created_at, location, world_id, world_name, time, group_name) VALUES
                ('2026-10-01T01:00:00.000Z', 'wrld_a:1', 'wrld_a', 'Replay', 0, ''),
                ('2026-10-04T01:00:00.000Z', 'wrld_a:1', 'wrld_a', 'New visit', 120000, 'New metadata');
            CREATE TRIGGER reject_room BEFORE INSERT ON gamelog_location WHEN NEW.location = 'wrld_a:3'
                BEGIN SELECT RAISE(ABORT, 'Migration interrupted'); END;
            """);

        Assert.Throws<SQLiteException>(() => storage.MigrateAccount(key));
        Assert.Equal(1L, Scalar(account, "SELECT legacy_imported FROM account_storage_owner"));
        Assert.Equal(0L, Scalar(account, "SELECT time FROM gamelog_location WHERE created_at = '2026-10-01T01:00:00.000Z'"));
        Execute(account, "DROP TRIGGER reject_room");
        storage.MigrateAccount(key);
        storage.MigrateAccount(key);

        Assert.Equal(3L, Scalar(account, "SELECT COUNT(*) FROM gamelog_location WHERE world_id = 'wrld_a'"));
        Assert.Equal(0L, Scalar(account, "SELECT COUNT(*) FROM gamelog_location WHERE location = 'wrld_a:2'"));
        Assert.Equal(600000L, Scalar(account, "SELECT time FROM gamelog_location WHERE created_at = '2026-10-01T01:00:00.000Z'"));
        Assert.Equal("Group A", Scalar(account, "SELECT group_name FROM gamelog_location WHERE created_at = '2026-10-01T01:00:00.000Z'"));
        Assert.Equal("Replay", Scalar(account, "SELECT world_name FROM gamelog_location WHERE created_at = '2026-10-01T01:00:00.000Z'"));
        Assert.Equal(120000L, Scalar(account, "SELECT time FROM gamelog_location WHERE created_at = '2026-10-04T01:00:00.000Z'"));
        Assert.Equal("2026-10-03T01:00:00.000Z", Scalar(account, "SELECT created_at FROM gamelog_location WHERE location = 'wrld_a:3'"));
        Execute(account, "DELETE FROM gamelog_location WHERE location = 'wrld_a:3'");
        storage.MigrateAccount(key);
        Assert.Equal(0L, Scalar(account, "SELECT COUNT(*) FROM gamelog_location WHERE location = 'wrld_a:3'"));
        Assert.Equal(3L, Scalar(account, "SELECT COUNT(*) FROM legacy_instance_activity_v1"));
        Assert.Equal(2L, Scalar(legacy, "SELECT COUNT(*) FROM gamelog_location"));
    }

    [Fact]
    public void UpgradesSharedPlayUsingOnlyVerifiedCoPresenceInTheSameRoom()
    {
        var path = Path.Combine(folder, "old.sqlite3");
        using var legacy = Open(path);
        Execute(legacy, "CREATE TABLE gamelog_join_leave (id INTEGER PRIMARY KEY, created_at TEXT, type TEXT, display_name TEXT, location TEXT, user_id TEXT, time INTEGER)");
        Execute(legacy, $"""
            INSERT INTO gamelog_join_leave VALUES
              (1, '2026-10-22T10:00:00.000Z', 'OnPlayerJoined', 'A', 'wrld_a:1', '{AccountA}', 0),
              (2, '2026-10-22T10:10:00.000Z', 'OnPlayerLeft', 'A', 'wrld_a:1', '{AccountA}', 600000),
              (3, '2026-10-22T10:05:00.000Z', 'OnPlayerJoined', 'B', 'wrld_a:1', '{AccountB}', 0),
              (4, '2026-10-22T10:20:00.000Z', 'OnPlayerLeft', 'B', 'wrld_a:1', '{AccountB}', 900000),
              (5, '2026-10-22T10:06:00.000Z', 'OnPlayerJoined', 'Join only', 'wrld_a:1', 'usr_join_only', 0),
              (6, '2026-10-22T10:12:00.000Z', 'OnPlayerLeft', 'Inconsistent exit', 'wrld_a:1', 'usr_join_only', 365000),
              (7, '2026-10-22T10:07:00.000Z', 'OnPlayerJoined', 'Unknown ID', 'wrld_a:1', '', 0),
              (8, '2026-10-22T10:07:00.000Z', 'OnPlayerJoined', 'Other room', 'wrld_a:2', 'usr_other_room', 0),
              (9, '2026-10-22T10:11:00.000Z', 'OnPlayerJoined', 'Later', 'wrld_a:1', 'usr_later', 0);
            """);
        using var storage = new AccountDatabaseStorage(path, legacy);
        var key = storage.OpenAccount(AccountA, AccountDatabaseStorage.OfficialEndpoint);
        var account = storage.GetConnection(key);
        Execute(account, "UPDATE account_storage_owner SET legacy_imported = 2");
        storage.MigrateAccount(key);
        storage.MigrateAccount(key);

        Assert.Equal(4L, Scalar(account, "SELECT legacy_imported FROM account_storage_owner"));
        Assert.Equal(2L, Scalar(account, "SELECT COUNT(DISTINCT user_id) FROM legacy_shared_play_v1"));
        Assert.Equal(300000L, Scalar(account, $"SELECT SUM(ended_at - started_at) FROM legacy_shared_play_v1 WHERE user_id = '{AccountB}'"));
        Assert.Equal(0L, Scalar(account, "SELECT SUM(ended_at - started_at) FROM legacy_shared_play_v1 WHERE user_id = 'usr_join_only'"));
        Assert.Equal(9L, Scalar(legacy, "SELECT COUNT(*) FROM gamelog_join_leave"));
    }

    [Fact]
    public void RestoresCachedAvatarsReferencedByTheAccountHistory()
    {
        var path = Path.Combine(folder, "old.sqlite3");
        using var legacy = Open(path);
        var historyA = NotesA.Replace("_notes", "_avatar_history");
        var historyB = NotesB.Replace("_notes", "_avatar_history");
        Execute(legacy, $"""
            CREATE TABLE {historyA} (avatar_id TEXT PRIMARY KEY);
            CREATE TABLE {historyB} (avatar_id TEXT PRIMARY KEY);
            CREATE TABLE cache_avatar (id TEXT PRIMARY KEY, name TEXT);
            INSERT INTO {historyA} VALUES ('avtr_own'), ('avtr_shared');
            INSERT INTO {historyB} VALUES ('avtr_other'), ('avtr_shared');
            INSERT INTO cache_avatar VALUES ('avtr_own', 'Own'), ('avtr_shared', 'Stale'), ('avtr_other', 'Other');
            """);
        using var storage = new AccountDatabaseStorage(path, legacy);
        var key = storage.OpenAccount(AccountA, AccountDatabaseStorage.OfficialEndpoint);
        var account = storage.GetConnection(key);
        Execute(account, $"""
            UPDATE account_storage_owner SET legacy_imported = 3;
            CREATE TABLE cache_avatar (id TEXT PRIMARY KEY, name TEXT);
            INSERT INTO cache_avatar VALUES ('avtr_shared', 'Fresh');
            CREATE TABLE {historyA} (avatar_id TEXT PRIMARY KEY);
            INSERT INTO {historyA} VALUES ('avtr_own'), ('avtr_shared');
            """);
        storage.MigrateAccount(key);
        storage.MigrateAccount(key);

        Assert.Equal(2L, Scalar(account, "SELECT COUNT(*) FROM cache_avatar"));
        Assert.Equal("Own", Scalar(account, "SELECT name FROM cache_avatar WHERE id = 'avtr_own'"));
        Assert.Equal("Fresh", Scalar(account, "SELECT name FROM cache_avatar WHERE id = 'avtr_shared'"));
        Assert.Equal(3L, Scalar(legacy, "SELECT COUNT(*) FROM cache_avatar"));
    }

    [Fact]
    public void UpgradesAllDeviceHistoryIntoTheSavedAccountAndRoutesVerifiedEvents()
    {
        var path = Path.Combine(folder, "old.sqlite3");
        using var legacy = Open(path);
        CreateDeviceHistoryTables(legacy);
        Execute(legacy, $"""
            CREATE TABLE configs (key TEXT PRIMARY KEY, value TEXT);
            INSERT INTO configs VALUES ('config:lastuserloggedin', '{AccountA}');
            INSERT INTO gamelog_location VALUES (1, '2026-11-01T00:00:00.000Z', 'wrld_test:1', 'Old world name');
            INSERT INTO gamelog_join_leave VALUES (1, '2026-11-01T00:00:01.000Z', 'OnPlayerJoined', 'Guest', 'wrld_test:1', '{AccountB}', 0);
            INSERT INTO gamelog_portal_spawn VALUES (1, '2026-11-01T00:00:02.000Z', 'Guest');
            INSERT INTO gamelog_video_play VALUES (1, '2026-11-01T00:00:03.000Z', 'video', 'wrld_test:1');
            INSERT INTO gamelog_resource_load VALUES (1, '2026-11-01T00:00:04.000Z', 'resource', 'StringLoad', 'wrld_test:1');
            INSERT INTO gamelog_event VALUES (1, '2026-11-01T00:00:05.000Z', 'owned by B'), (2, '2026-11-01T00:00:06.000Z', 'device event');
            INSERT INTO gamelog_external VALUES (1, '2026-11-01T00:00:07.000Z', 'external event');
            INSERT INTO memos VALUES ('usr_friend', 'old');
            INSERT INTO world_memos VALUES ('wrld_test');
            INSERT INTO avatar_memos VALUES ('avtr_test');
            INSERT INTO favorite_friend VALUES (1, 'usr_friend', 'group');
            INSERT INTO favorite_world VALUES (1, 'wrld_test', 'group');
            INSERT INTO favorite_avatar VALUES (1, 'avtr_test', 'group');
            INSERT INTO favorite_print VALUES (1, 'print_test');
            INSERT INTO avatar_tags VALUES ('avtr_test', 'tag');
            INSERT INTO cache_avatar VALUES ('avtr_test');
            INSERT INTO cache_world VALUES ('wrld_test');
            """);
        using var storage = new AccountDatabaseStorage(path, legacy);
        var a = storage.OpenAccount(AccountA, AccountDatabaseStorage.OfficialEndpoint);
        var b = storage.OpenAccount(AccountB, AccountDatabaseStorage.OfficialEndpoint);
        var accountA = storage.GetConnection(a);
        var accountB = storage.GetConnection(b);
        CreateDeviceHistoryTables(accountA);
        CreateDeviceHistoryTables(accountB);
        Execute(accountA, "INSERT INTO gamelog_location VALUES (5, '2026-11-01T00:00:00.000Z', 'wrld_test:1', '')");
        Execute(accountA, "INSERT INTO gamelog_event VALUES (2, '2026-11-02T00:00:00.000Z', 'current event')");
        Execute(accountA, "INSERT INTO memos VALUES ('usr_friend', 'new')");
        storage.ArchiveGameLogs([new(AccountB, "authenticated-log", 1, "wrld_test:1",
            """["log","2026-11-01T00:00:05.000Z","event","owned by B"]""", "")]);
        storage.MigrateAccount(b, primary: true);
        storage.MigrateAccount(a, primary: true);
        storage.MigrateAccount(a, primary: true);
        storage.MigrateAccount(b, primary: true);

        foreach (var table in new[] { "gamelog_location", "gamelog_join_leave", "gamelog_portal_spawn", "gamelog_video_play",
                     "gamelog_resource_load", "gamelog_external", "memos", "world_memos", "avatar_memos", "favorite_friend",
                     "favorite_world", "favorite_avatar", "favorite_print", "avatar_tags", "cache_avatar", "cache_world" })
        {
            Assert.Equal(1L, Scalar(accountA, $"SELECT COUNT(*) FROM {table}"));
            Assert.Equal(0L, Scalar(accountB, $"SELECT COUNT(*) FROM {table}"));
        }
        Assert.Equal("new", Scalar(accountA, "SELECT memo FROM memos"));
        Assert.Equal("Old world name", Scalar(accountA, "SELECT world_name FROM gamelog_location"));
        Assert.Equal(2L, Scalar(accountA, "SELECT COUNT(*) FROM gamelog_event"));
        Assert.Equal("owned by B", Scalar(accountB, "SELECT data FROM gamelog_event"));
        Assert.Equal(2L, Scalar(legacy, "SELECT COUNT(*) FROM gamelog_event"));
    }

    [Fact]
    public void UnidentifiedDeviceHistoryWaitsForPrimaryAndRetriesWithoutPartialWrites()
    {
        var path = Path.Combine(folder, "old.sqlite3");
        using var legacy = Open(path);
        Execute(legacy, "CREATE TABLE memos (user_id TEXT PRIMARY KEY, memo TEXT); INSERT INTO memos VALUES ('usr_1', 'one'), ('usr_2', 'two')");
        using var storage = new AccountDatabaseStorage(path, legacy);
        var a = storage.OpenAccount(AccountA, AccountDatabaseStorage.OfficialEndpoint);
        var b = storage.OpenAccount(AccountB, AccountDatabaseStorage.OfficialEndpoint);
        var accountA = storage.GetConnection(a);
        var accountB = storage.GetConnection(b);
        Execute(accountA, "CREATE TABLE memos (user_id TEXT PRIMARY KEY, memo TEXT)");
        Execute(accountB, "CREATE TABLE memos (user_id TEXT PRIMARY KEY, memo TEXT)");
        storage.MigrateAccount(b);
        Assert.Equal(0L, Scalar(accountB, "SELECT COUNT(*) FROM memos"));
        Execute(accountA, "CREATE TRIGGER interrupt_import BEFORE INSERT ON memos WHEN NEW.user_id = 'usr_2' BEGIN SELECT RAISE(ABORT, 'interrupted'); END");
        Assert.Throws<SQLiteException>(() => storage.MigrateAccount(a, primary: true));
        Assert.Equal(0L, Scalar(accountA, "SELECT COUNT(*) FROM memos"));
        Execute(accountA, "DROP TRIGGER interrupt_import");
        storage.MigrateAccount(a, primary: true);
        storage.MigrateAccount(b, primary: true);
        Assert.Equal(2L, Scalar(accountA, "SELECT COUNT(*) FROM memos"));
        Assert.Equal(0L, Scalar(accountB, "SELECT COUNT(*) FROM memos"));
        Execute(accountA, "DELETE FROM memos WHERE user_id = 'usr_1'");
        storage.MigrateAccount(a, primary: true);
        Assert.Equal(1L, Scalar(accountA, "SELECT COUNT(*) FROM memos"));
    }

    [Fact]
    public void ReadsEarlyRoomSchemasAndHistoryAddedAfterTheInitialBackup()
    {
        var path = Path.Combine(folder, "old.sqlite3");
        using var legacy = Open(path);
        Execute(legacy, """
            CREATE TABLE gamelog_location (id INTEGER PRIMARY KEY, created_at TEXT, location TEXT, groupName TEXT);
            CREATE TABLE gamelog_join_leave (id INTEGER PRIMARY KEY, created_at TEXT, type TEXT, display_name TEXT, location TEXT);
            INSERT INTO gamelog_location VALUES (1, '2026-11-01T00:00:00.000Z', 'wrld_test:1', 'Old group');
            """);
        using var storage = new AccountDatabaseStorage(path, legacy);
        var scope = storage.OpenAccount(AccountA, AccountDatabaseStorage.OfficialEndpoint);
        var account = storage.GetConnection(scope);
        CreateLocationTable(account);
        Execute(account, "CREATE TABLE gamelog_join_leave (id INTEGER PRIMARY KEY, created_at TEXT, type TEXT, display_name TEXT, location TEXT, user_id TEXT, time INTEGER)");
        Execute(legacy, "INSERT INTO gamelog_join_leave VALUES (1, '2026-11-01T00:00:01.000Z', 'OnPlayerJoined', 'Old player', 'wrld_test:1')");

        storage.MigrateAccount(scope, primary: true);

        Assert.Equal("Old group", Scalar(account, "SELECT group_name FROM gamelog_location"));
        Assert.Equal("Old player", Scalar(account, "SELECT display_name FROM gamelog_join_leave"));
        using var backup = Open(storage.BackupPath, true);
        Assert.Equal(0L, Scalar(backup, "SELECT COUNT(*) FROM gamelog_join_leave"));
    }

    private static void CreateDeviceHistoryTables(SQLiteConnection connection) => Execute(connection, """
        CREATE TABLE gamelog_location (id INTEGER PRIMARY KEY, created_at TEXT, location TEXT, world_name TEXT DEFAULT '');
        CREATE TABLE gamelog_join_leave (id INTEGER PRIMARY KEY, created_at TEXT, type TEXT, display_name TEXT, location TEXT, user_id TEXT, time INTEGER);
        CREATE TABLE gamelog_portal_spawn (id INTEGER PRIMARY KEY, created_at TEXT, display_name TEXT);
        CREATE TABLE gamelog_video_play (id INTEGER PRIMARY KEY, created_at TEXT, video_url TEXT, location TEXT);
        CREATE TABLE gamelog_resource_load (id INTEGER PRIMARY KEY, created_at TEXT, resource_url TEXT, resource_type TEXT, location TEXT);
        CREATE TABLE gamelog_event (id INTEGER PRIMARY KEY, created_at TEXT, data TEXT);
        CREATE TABLE gamelog_external (id INTEGER PRIMARY KEY, created_at TEXT, message TEXT);
        CREATE TABLE memos (user_id TEXT PRIMARY KEY, memo TEXT);
        CREATE TABLE world_memos (world_id TEXT PRIMARY KEY);
        CREATE TABLE avatar_memos (avatar_id TEXT PRIMARY KEY);
        CREATE TABLE favorite_friend (id INTEGER PRIMARY KEY, user_id TEXT, group_name TEXT);
        CREATE TABLE favorite_world (id INTEGER PRIMARY KEY, world_id TEXT, group_name TEXT);
        CREATE TABLE favorite_avatar (id INTEGER PRIMARY KEY, avatar_id TEXT, group_name TEXT);
        CREATE TABLE favorite_print (id INTEGER PRIMARY KEY, print_id TEXT);
        CREATE TABLE avatar_tags (avatar_id TEXT, tag TEXT);
        CREATE TABLE cache_avatar (id TEXT PRIMARY KEY);
        CREATE TABLE cache_world (id TEXT PRIMARY KEY);
        """);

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

    [Fact]
    public void VerboseLogLinesBetweenLoginChecksAndSuccessDoNotLoseTheAccount()
    {
        var tracker = new GameLogOwnership();
        var time = DateTime.UnixEpoch.AddHours(1);
        Assert.True(tracker.Observe($"[Authentication - Module] Preforming post login checks for Player ({AccountA})", time, 118));

        for (var line = 119; line < 221; line++)
            Assert.False(tracker.Observe("[Network Processing] Unrelated diagnostic output", time, line));

        Assert.True(tracker.Observe("[Behaviour] Authenticated via steam", time, 221));
        Assert.Equal(AccountA, tracker.Owner);
    }

    [Theory]
    [InlineData("[Behaviour] Authenticated via steam")]
    [InlineData("[Behaviour] Authenticated via vrchat")]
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

    private static void CreateLocationTable(SQLiteConnection connection) => Execute(connection, """
        CREATE TABLE gamelog_location (id INTEGER PRIMARY KEY, created_at TEXT, location TEXT, world_id TEXT,
            world_name TEXT, time INTEGER, group_name TEXT, UNIQUE (created_at, location));
        CREATE INDEX gamelog_location_created_at_idx ON gamelog_location (created_at);
        """);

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
