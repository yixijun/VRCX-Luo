import { DatabaseSync } from 'node:sqlite';
import { expect, test, vi } from 'vitest';

import { openAccountDatabase } from '../index';

const { openAccount } = vi.hoisted(() => ({ openAccount: vi.fn() }));

vi.mock('../../sqlite.js', () => ({ default: { openAccount } }));

test('indexes chronological Feed queries when reopening an account database', async () => {
    const sqlite = new DatabaseSync(':memory:');
    const accountId = 'usr_feed_owner';
    const prefix = 'usrfeedowner';
    const existingTable = `${prefix}_feed_gps`;
    const connection = {
        executeNonQuery: async (sql) => sqlite.exec(sql),
        execute: async (callback, sql) => {
            const statement = sqlite.prepare(sql);
            statement.setReturnArrays(true);
            statement.all().forEach(callback);
        },
        migrateAccount: vi.fn()
    };
    openAccount.mockResolvedValue(connection);

    try {
        sqlite.exec(`CREATE TABLE ${existingTable} (
            id INTEGER PRIMARY KEY,
            created_at TEXT,
            user_id TEXT
        )`);
        sqlite.exec(`INSERT INTO ${existingTable} (created_at, user_id)
            VALUES ('2026-11-24T10:00:00.000Z', 'usr_existing')`);

        await openAccountDatabase(accountId, 'https://api.vrchat.cloud/api/1');
        await openAccountDatabase(accountId, 'https://api.vrchat.cloud/api/1');

        const columns = sqlite.prepare(
            'SELECT name FROM pragma_index_info(?) ORDER BY seqno'
        );
        for (const category of [
            'gps',
            'status',
            'bio',
            'avatar',
            'online_offline'
        ]) {
            expect(
                columns.all(`${prefix}_feed_${category}_created_at_idx`)
            ).toEqual([{ name: 'created_at' }]);
        }
        expect(
            sqlite.prepare(`SELECT user_id FROM ${existingTable}`).all()
        ).toEqual([{ user_id: 'usr_existing' }]);
    } finally {
        sqlite.close();
    }
});
