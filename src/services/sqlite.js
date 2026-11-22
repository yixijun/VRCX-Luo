import { i18n } from '../plugins/i18n';
import { openExternalLink } from '../shared/utils';
import { useModalStore } from '../stores';
import { unassignedDatabaseScope } from './accountDatabaseScope.js';
// requires binding of SQLite
class SQLiteService {
    constructor(scope = unassignedDatabaseScope) {
        this.scope = scope;
    }

    get hasPrimaryScope() {
        return this.scope !== unassignedDatabaseScope;
    }

    setPrimaryScope(scope) {
        if (this.hasPrimaryScope && this.scope !== scope) {
            throw new Error('Changing the primary database requires a fresh renderer');
        }
        this.scope = scope;
    }

    async openAccount(userId, endpoint) {
        const scope = await SQLite.OpenAccount(userId, endpoint);
        if (!scope || scope === unassignedDatabaseScope) throw new Error('Invalid database scope returned by the host');
        return new SQLiteService(scope);
    }

    migrateAccount(primary = false) {
        return primary ? SQLite.MigrateAccount(this.scope, true) : SQLite.MigrateAccount(this.scope);
    }

    forScope(scope) {
        return new SQLiteService(scope);
    }

    handleSQLiteError(e) {
        if (typeof e.message === 'string') {
            const modalStore = useModalStore();
            if (e.message.includes('database disk image is malformed')) {
                modalStore
                    .confirm({
                        description:
                            'Please repair or delete your database file by following these instructions.',
                        title: 'Your database is corrupted'
                    })
                    .then(({ ok }) => {
                        if (!ok) return;
                        openExternalLink(
                            'https://github.com/yixijun/VRCX-Luo/wiki#how-to-repair-vrcx-database'
                        );
                    })
                    .catch(() => {});
            }
            if (e.message.includes('database or disk is full')) {
                modalStore.alert({
                    description: i18n.global.t('message.database.disk_space'),
                    title: 'Disk containing database is full'
                });
            }
            if (
                e.message.includes('database is locked') ||
                e.message.includes('attempt to write a readonly database')
            ) {
                modalStore.alert({
                    description:
                        'Please close other applications that might be using the database file.',
                    title: 'Database is locked'
                });
            }
            if (e.message.includes('disk I/O error')) {
                modalStore.alert({
                    description: i18n.global.t('message.database.disk_error'),
                    title: 'Disk I/O error'
                });
            }
        }
        throw e;
    }

    async execute(callback, sql, args = null) {
        try {
            if (LINUX) {
                if (args) {
                    args = new Map(Object.entries(args));
                }
                var json = await SQLite.ExecuteJson(sql, args, this.scope);
                var items = JSON.parse(json);
                items.forEach((item) => {
                    callback(item);
                });
                return;
            }
            var data = await SQLite.Execute(sql, args, this.scope);
            data.forEach((row) => {
                callback(row);
            });
        } catch (e) {
            this.handleSQLiteError(e);
        }
    }

    async executeNonQuery(sql, args = null) {
        try {
            if (LINUX && args) {
                args = new Map(Object.entries(args));
            }
            return await SQLite.ExecuteNonQuery(sql, args, this.scope);
        } catch (e) {
            this.handleSQLiteError(e);
        }
    }

    async executeInsert(sql, args = null) {
        try {
            if (LINUX && args) {
                args = new Map(Object.entries(args));
            }
            return await SQLite.ExecuteInsert(sql, args, this.scope);
        } catch (e) {
            this.handleSQLiteError(e);
        }
    }
}

var self = new SQLiteService();
window.sqliteService = self;

export { self as default, SQLiteService };
