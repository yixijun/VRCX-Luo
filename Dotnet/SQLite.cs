using System;
using System.Collections.Generic;
using System.Data.SQLite;
using System.Text.Json;
using System.Threading;
using System.Threading.Tasks;

namespace VRCX
{
    public class SQLite
    {
        public static SQLite Instance;
        private readonly ReaderWriterLockSlim m_ConnectionLock;
        private readonly object m_AutomaticBackupLock = new();
        private SQLiteConnection m_LegacyConnection;
        private AccountDatabaseStorage m_Accounts;

        static SQLite()
        {
            Instance = new SQLite();
        }

        public SQLite()
        {
            m_ConnectionLock = new ReaderWriterLockSlim();
        }

        public void Init()
        {
#if LINUX
            Instance = this;
#endif
            var dataSource = Program.ConfigLocation;
            var jsonDataSource = VRCXStorage.Instance.Get("VRCX_DatabaseLocation");
            if (!string.IsNullOrEmpty(jsonDataSource))
                dataSource = jsonDataSource;

            m_LegacyConnection = AccountDatabaseStorage.OpenLegacyDatabase(dataSource);
            m_Accounts = new AccountDatabaseStorage(dataSource, m_LegacyConnection);
            try { m_Accounts.GetDeviceConnection(); }
            catch
            {
                m_Accounts.Dispose();
                m_LegacyConnection?.Dispose();
                throw;
            }
        }

        public void Exit()
        {
            m_Accounts.Dispose();
            m_LegacyConnection?.Dispose();
        }

        // for Electron
        public string OpenAccount(string userId, string endpoint)
        {
            m_ConnectionLock.EnterWriteLock();
            try { return m_Accounts.OpenAccount(userId, endpoint); }
            finally { m_ConnectionLock.ExitWriteLock(); }
        }

        public void MigrateAccount(string scope, bool primary = false)
        {
            m_ConnectionLock.EnterWriteLock();
            try { m_Accounts.MigrateAccount(scope, primary); }
            finally { m_ConnectionLock.ExitWriteLock(); }
        }

        public string GetLegacyBackupPath()
        {
            m_ConnectionLock.EnterWriteLock();
            try { return m_Accounts.PrepareBackup(); }
            finally { m_ConnectionLock.ExitWriteLock(); }
        }

        public string GetAccountArchiveDirectory()
        {
            m_ConnectionLock.EnterReadLock();
            try { return m_Accounts.GetArchiveDirectory(); }
            finally { m_ConnectionLock.ExitReadLock(); }
        }

        public Task<string> BackupAccountDatabase(string scope, string name) => Task.Run(() =>
        {
            string sourcePath;
            m_ConnectionLock.EnterReadLock();
            try { sourcePath = m_Accounts.GetAccountBackupSource(scope); }
            finally { m_ConnectionLock.ExitReadLock(); }

            return AccountDatabaseStorage.CreateAccountBackup(sourcePath, name);
        });

        public Task<string> ListAccountDatabaseBackups(string scope) => Task.Run(() =>
        {
            string sourcePath;
            (string UserId, string Endpoint) owner;
            m_ConnectionLock.EnterReadLock();
            try
            {
                sourcePath = m_Accounts.GetAccountBackupSource(scope);
                owner = m_Accounts.GetAccountBackupOwner(scope);
            }
            finally { m_ConnectionLock.ExitReadLock(); }

            return JsonSerializer.Serialize(AccountDatabaseStorage.ListAccountBackups(sourcePath, owner.UserId, owner.Endpoint));
        });

        public Task<string?> RunAutomaticAccountDatabaseBackup(string scope) => Task.Run(() =>
        {
            lock (m_AutomaticBackupLock)
            {
                string sourcePath;
                (string UserId, string Endpoint) owner;
                m_ConnectionLock.EnterReadLock();
                try
                {
                    sourcePath = m_Accounts.GetAccountBackupSource(scope);
                    owner = m_Accounts.GetAccountBackupOwner(scope);
                }
                finally { m_ConnectionLock.ExitReadLock(); }

                return AccountDatabaseStorage.RunAutomaticAccountBackup(sourcePath, owner.UserId, owner.Endpoint, DateTime.UtcNow);
            }
        });

        internal void ArchiveGameLogs(IEnumerable<ArchivedGameLog> entries)
        {
            m_ConnectionLock.EnterWriteLock();
            try { m_Accounts.ArchiveGameLogs(entries); }
            finally { m_ConnectionLock.ExitWriteLock(); }
        }

        private SQLiteConnection ConnectionFor(string? scope) =>
            scope is null or "device-config" ? m_Accounts.GetDeviceConnection() : m_Accounts.GetConnection(scope);

        public string ExecuteJson(string sql, IDictionary<string, object>? args = null, string? scope = null)
        {
            var result = Execute(sql, args, scope);
            return JsonSerializer.Serialize(result);
        }

        public object[][] Execute(string sql, IDictionary<string, object>? args = null, string? scope = null)
        {
            m_ConnectionLock.EnterWriteLock();
            try
            {
                using var command = new SQLiteCommand(sql, ConnectionFor(scope));
                if (args != null)
                {
                    foreach (var arg in args)
                    {
                        command.Parameters.Add(new SQLiteParameter(arg.Key, arg.Value));
                    }
                }

                using var reader = command.ExecuteReader();
                var result = new List<object[]>();
                while (reader.Read())
                {
                    var values = new object[reader.FieldCount];
                    for (var i = 0; i < reader.FieldCount; i++)
                    {
                        values[i] = reader.GetValue(i);
                    }
                    result.Add(values);
                }
                return result.ToArray();
            }
            finally
            {
                m_ConnectionLock.ExitWriteLock();
            }
        }

        public int ExecuteNonQuery(string sql, IDictionary<string, object>? args = null, string? scope = null)
        {
            var result = -1;
            m_ConnectionLock.EnterWriteLock();
            try
            {
                using var command = new SQLiteCommand(sql, ConnectionFor(scope));
                if (args != null)
                {
                    foreach (var arg in args)
                    {
                        command.Parameters.Add(new SQLiteParameter(arg.Key, arg.Value));
                    }
                }
                result = command.ExecuteNonQuery();
            }
            finally
            {
                m_ConnectionLock.ExitWriteLock();
            }

            return result;
        }

        public long ExecuteInsert(string sql, IDictionary<string, object>? args = null, string? scope = null)
        {
            m_ConnectionLock.EnterWriteLock();
            try
            {
                var connection = ConnectionFor(scope);
                using var command = new SQLiteCommand(sql, connection);
                if (args != null)
                {
                    foreach (var arg in args)
                    {
                        command.Parameters.Add(new SQLiteParameter(arg.Key, arg.Value));
                    }
                }

                return command.ExecuteNonQuery() > 0 ? connection.LastInsertRowId : 0;
            }
            finally
            {
                m_ConnectionLock.ExitWriteLock();
            }
        }
    }
}
