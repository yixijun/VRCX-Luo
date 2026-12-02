import { afterEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ execute: vi.fn(), forScope: vi.fn() }));

vi.mock('../accountSession.js', () => ({
    AccountSession: class AccountSession {}
}));
vi.mock('../sqlite.js', () => ({
    default: { forScope: mocks.forScope }
}));

import { accountHub } from '../accountHub.js';
import { lookupAggregatedFeed, mergeFriends } from '../aggregatedView.js';

const secondaryAccount = {
    userId: 'usr-secondary',
    userPrefix: 'usrsecondary',
    databaseScope: 'secondary-file'
};

describe('aggregated view account metadata', () => {
    afterEach(() => {
        vi.resetAllMocks();
        accountHub.reset();
    });

    it('merges each friend once and uses the account with the more useful presence', () => {
        accountHub.setPrimary('usr-primary', 'usrprimary', 'primary-file');
        const primaryFriends = [
            { id: 'active-friend', state: 'offline' },
            { id: 'visible-friend', state: 'online', ref: { location: 'private' } },
            { id: 'primary-only', state: 'online' }
        ];
        const secondaryFriends = [
            { id: 'active-friend', state: 'active' },
            { id: 'visible-friend', state: 'online', ref: { location: 'wrld_lobby:42' } },
            { id: 'secondary-only', state: 'online' }
        ];
        accountHub.sessions.set(secondaryAccount.userId, {
            ...secondaryAccount,
            friendsCache: new Map(secondaryFriends.map((friend) => [friend.id, friend]))
        });

        const merged = mergeFriends(primaryFriends);
        expect(merged.size).toBe(4);
        expect(merged.get('active-friend')).toMatchObject({
            state: 'active',
            $accountId: secondaryAccount.userId
        });
        expect(merged.get('visible-friend')).toMatchObject({
            $accountId: secondaryAccount.userId,
            $accountIds: ['usr-primary', secondaryAccount.userId],
            ref: { location: 'wrld_lobby:42' }
        });
    });

    it('maps feed rows to the primary and secondary session metadata', async () => {
        accountHub.setPrimary('usr-primary', 'usrprimary', 'primary-file');
        accountHub.sessions.set('usr-secondary', {
            ...secondaryAccount,
            label: 'Secondary',
            userInfo: { id: 'usr-secondary', displayName: 'Secondary' },
            friendsCache: new Map()
        });

        mocks.forScope.mockReturnValue({ execute: mocks.execute });
        mocks.execute.mockImplementation(async (callback) => {
            const row = Array(24).fill(null);
            row[0] = 'usrsecondary';
            row[1] = 7;
            row[2] = '2026-09-04T00:00:00.000Z';
            row[3] = 'usr-friend';
            row[4] = 'Friend';
            row[5] = 'GPS';
            row[6] = 'wrld_world:instance';
            callback(row);
        });

        const [row] = await lookupAggregatedFeed(
            accountHub.secondarySessions,
            [],
            1
        );

        expect(accountHub.allSessions).toHaveLength(2);
        expect(accountHub.primaryPrefix).toBe('usrprimary');
        expect(row).toMatchObject({
            $accountId: 'usr-secondary',
            $accountLabel: 'Secondary'
        });
    });

    it('binds scoped filters and only reads the requested account tables', async () => {
        mocks.forScope.mockReturnValue({ execute: mocks.execute });
        mocks.execute.mockResolvedValue(undefined);
        await lookupAggregatedFeed([secondaryAccount], ['GPS'], 10, {
            search: 'wrld_example',
            dateFrom: '2026-11-01'
        });

        expect(mocks.forScope).toHaveBeenCalledExactlyOnceWith(
            'secondary-file'
        );
        const [, sql, params] = mocks.execute.mock.lastCall;
        expect(sql).toContain('FROM usrsecondary_feed_gps');
        expect(sql).toContain('location LIKE @search');
        expect(sql).toContain('created_at >= @dateFrom');
        expect(sql).not.toContain('usrprimary');
        expect(sql).not.toContain('wrld_example');
        expect(params).toMatchObject({
            '@search': '%wrld_example%',
            '@dateFrom': '2026-11-01'
        });
        await expect(
            lookupAggregatedFeed(
                [{ ...secondaryAccount, userPrefix: 'bad-prefix' }],
                [],
                10
            )
        ).rejects.toThrow('Invalid account database prefix');
    });

    it('reads merged Feed rows from each physical file independently', async () => {
        const accounts = [
            secondaryAccount,
            {
                userId: 'different',
                userPrefix: 'usrsecondary',
                databaseScope: 'different-file'
            }
        ];
        mocks.forScope.mockImplementation((scope) => ({
            async execute(callback) {
                const row = Array(23).fill(null);
                row[0] = 'usrsecondary';
                row[1] = 1;
                row[2] =
                    scope === 'different-file'
                        ? '2026-11-17T00:00:00Z'
                        : '2026-11-15T00:00:00Z';
                row[5] = 'GPS';
                callback(row);
            }
        }));
        const rows = await lookupAggregatedFeed(accounts, ['GPS'], 2);
        expect(rows.map((row) => row.$accountId)).toEqual([
            'different',
            'usr-secondary'
        ]);
        expect(mocks.forScope.mock.calls).toEqual([
            ['secondary-file'],
            ['different-file']
        ]);
    });
});
