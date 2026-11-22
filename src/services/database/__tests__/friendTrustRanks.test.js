import { DatabaseSync } from 'node:sqlite';
import { expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({ db: null }));
vi.mock('../index.js', () => ({ dbVars: { userPrefix: 'account' } }));
vi.mock('../../sqlite.js', () => ({
    default: {
        execute: async (callback, sql) => {
            const statement = state.db.prepare(sql);
            statement.setReturnArrays(true);
            statement.all().forEach(callback);
        }
    }
}));

import { friendLogCurrent } from '../friendLogCurrent.js';
import { friendLogHistory } from '../friendLogHistory.js';

test('uses the highest rank in the account history without updating discarded observations', async () => {
    const db = new DatabaseSync(':memory:');
    state.db = db;
    try {
        db.exec(`
            CREATE TABLE account_friend_log_current (user_id, display_name, trust_level, friend_number);
            INSERT INTO account_friend_log_current VALUES ('a', 'A', 'Visitor', 0), ('b', 'B', 'User', 0);
            CREATE TABLE account_friend_log_history (id, created_at, type, user_id, display_name,
                previous_display_name, trust_level, previous_trust_level, friend_number);
            INSERT INTO account_friend_log_history VALUES
                (1, '2026-01-01T01:00:00Z', 'TrustLevel', 'a', 'A', '', 'Known User', 'User', 0),
                (2, '2026-01-02T01:00:00Z', 'TrustLevel', 'a', 'A', '', 'Visitor', 'Known User', 0),
                (3, '2026-01-03T01:00:00Z', 'TrustLevel', 'b', 'B', '', 'User', 'Visitor', 0),
                (4, '2026-01-04T01:00:00Z', 'DisplayName', 'a', 'A', 'Old A', '', '', 0);
        `);
        const current = await friendLogCurrent.getFriendLogCurrent();
        expect(Object.fromEntries(current.map((row) => [row.userId, row.trustLevel]))).toEqual({ a: 'Known User', b: 'User' });
        expect((await friendLogHistory.getFriendLogHistory()).map((row) => row.rowId)).toEqual([4, 3, 1]);
        expect(db.prepare('SELECT count(*) AS count FROM account_friend_log_history').get().count).toBe(4);
    } finally {
        db.close();
    }
});
