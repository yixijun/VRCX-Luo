import { DatabaseSync } from 'node:sqlite';
import { expect, test, vi } from 'vitest';
import { readSocialAnalysisSource } from '../socialAnalysisSource.js';

const { execute } = vi.hoisted(() => ({ execute: vi.fn() }));

vi.mock('../../sqlite.js', () => ({
    default: {
        hasPrimaryScope: true,
        scope: 'account-scope',
        forScope: () => ({ execute })
    }
}));

vi.mock('../../watchState.js', () => ({ watchState: { isLoggedIn: true } }));
vi.mock('../index.js', () => ({ dbVars: { userId: 'usr_owner' } }));

test('reads only selected friends within the social analysis date range', async () => {
    const sqlite = new DatabaseSync(':memory:');
    try {
        sqlite.exec(`
            CREATE TABLE usrowner_feed_online_offline (
                id INTEGER PRIMARY KEY, created_at TEXT, user_id TEXT, display_name TEXT, type TEXT
            );
            INSERT INTO usrowner_feed_online_offline (created_at, user_id, display_name, type) VALUES
                ('2026-11-29T12:00:00Z', 'usr_friend', 'Friend', 'Online'),
                ('2026-11-30T12:00:00Z', 'usr_friend', 'Friend', 'Offline'),
                ('2026-11-30T13:00:00Z', 'usr_other', 'Other', 'Online');
        `);
        execute.mockImplementation(async (callback, sql, params) => {
            const query = sqlite.prepare(sql);
            query.setReturnArrays(true);
            query.all(params).forEach(callback);
        });

        const result = await readSocialAnalysisSource(
            { userId: 'usr_owner', scope: 'account-scope' },
            { from: '2026-11-30T00:00:00Z', to: '2026-12-01T00:00:00Z' },
            { friends: true },
            new Set(['usr_friend']),
            new AbortController().signal
        );

        expect(result.friends).toEqual([
            ['2026-11-30T12:00:00Z', 'usr_friend', 'Friend', 'Offline']
        ]);
    } finally {
        sqlite.close();
    }
});
