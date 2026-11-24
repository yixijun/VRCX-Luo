import { DatabaseSync } from 'node:sqlite';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    execute: vi.fn(),
    executeNonQuery: vi.fn()
}));

vi.mock('../../sqlite.js', () => ({
    default: {
        execute: mocks.execute,
        executeNonQuery: mocks.executeNonQuery
    }
}));
vi.mock('../index.js', () => ({
    dbVars: {
        maxTableSize: 500,
        searchTableSize: 2,
        userId: 'usr_self',
        userPrefix: ''
    }
}));

import { gameLog } from '../gameLog.js';

describe('gameLog.getSelfPresenceForLocations', () => {
    beforeEach(() => {
        mocks.execute.mockReset();
    });

    test('filters out zero-duration records with AND time > 0', async () => {
        mocks.execute.mockImplementation(async (callback, sql, params) => {
            callback(['wrld_1:123~region(us)', '2024-01-15T10:00:00Z', 3600000]);
            return undefined;
        });

        const result = await gameLog.getSelfPresenceForLocations('usr_abc', [
            'wrld_1:123~region(us)'
        ]);

        expect(result.get('wrld_1:123~region(us)')).toEqual([
            { selfLeave: '2024-01-15T10:00:00Z', selfTime: 3600000 }
        ]);
        expect(mocks.execute).toHaveBeenCalledTimes(1);
        expect(mocks.execute.mock.calls[0][1]).toContain('AND time > 0');
    });

    test('returns empty map when locations array is empty', async () => {
        const result = await gameLog.getSelfPresenceForLocations('usr_abc', []);
        expect(result.size).toBe(0);
        expect(mocks.execute).not.toHaveBeenCalled();
    });
});

describe('gameLog read-query row projection', () => {
    beforeEach(() => {
        mocks.execute.mockReset();
    });

    test('lookupGameLogDatabase returns the shared projected row shape', async () => {
        mocks.execute.mockImplementation(async (callback) => {
            callback([
                12,
                '2025-01-01T12:00:00Z',
                'External',
                'Alice',
                'wrld_1:1',
                'usr_1',
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                null,
                'hello'
            ]);
            return undefined;
        });

        await expect(gameLog.lookupGameLogDatabase([], [], 5)).resolves.toEqual([
            {
                rowId: 12,
                created_at: '2025-01-01T12:00:00Z',
                type: 'External',
                message: 'hello',
                displayName: 'Alice',
                userId: 'usr_1',
                location: 'wrld_1:1'
            }
        ]);
    });
});

describe('gameLog recent history queries', () => {
    const filters = ['Location', 'OnPlayerJoined'];

    test.each([
        ['lookup', () => gameLog.lookupGameLogDatabase(filters, [], 2)],
        ['search', () => gameLog.searchGameLogDatabase('Needle', filters, ['usr_friend'], 2)],
        ['room', () => gameLog.getGameLogByLocation('wrld_room:1', filters, ['usr_friend'])]
    ])('reads %s history in merged index order with one global limit', async (_name, read) => {
        const db = new DatabaseSync(':memory:');
        try {
            db.exec(`
                CREATE TABLE gamelog_location (
                    id INTEGER PRIMARY KEY, created_at TEXT, location TEXT, world_id TEXT,
                    world_name TEXT, time INTEGER, group_name TEXT
                );
                CREATE INDEX location_date ON gamelog_location (created_at);
                CREATE TABLE gamelog_join_leave (
                    id INTEGER PRIMARY KEY, created_at TEXT, type TEXT, display_name TEXT,
                    location TEXT, user_id TEXT, time INTEGER
                );
                CREATE INDEX join_leave_date ON gamelog_join_leave (created_at);
                INSERT INTO gamelog_location VALUES
                    (3, '2026-11-23T10:00:00Z', 'wrld_room:1', 'wrld_room', 'Needle World', 2000, ''),
                    (1, '2026-11-21T10:00:00Z', 'wrld_room:1', 'wrld_room', 'Older Needle World', 1000, '');
                INSERT INTO gamelog_join_leave VALUES
                    (3, '2026-11-23T10:00:00Z', 'OnPlayerJoined', 'Needle Friend', 'wrld_room:1', 'usr_friend', 0),
                    (2, '2026-11-22T10:00:00Z', 'OnPlayerJoined', 'Needle Friend', 'wrld_room:1', 'usr_friend', 0);
            `);
            let plan;
            mocks.execute.mockImplementation(async (callback, sql, args) => {
                plan = db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(args);
                const statement = db.prepare(sql);
                statement.setReturnArrays(true);
                statement.all(args).forEach(callback);
            });

            await expect(read()).resolves.toMatchObject([
                { rowId: 3, type: 'Location', worldName: 'Needle World' },
                { rowId: 3, type: 'OnPlayerJoined', displayName: 'Needle Friend' }
            ]);
            expect(plan).toEqual(
                expect.arrayContaining([
                    expect.objectContaining({ detail: 'MERGE (UNION ALL)' })
                ])
            );
            expect(plan.map(({ detail }) => detail).join('\n')).not.toContain('USE TEMP B-TREE');
        } finally {
            db.close();
            mocks.execute.mockReset();
        }
    });
});

describe('gameLog.getCoInstanceHistoryBetweenFriends', () => {
    beforeEach(() => {
        mocks.execute.mockReset();
    });

    test('includes inferred co-instance sessions from feed GPS/offline history', async () => {
        mocks.execute.mockImplementation(async (callback, sql, params) => {
            if (sql.includes('FROM gamelog_join_leave a')) {
                callback([
                    'wrld_logged:123~region(us)',
                    '2025-01-01T12:00:00Z',
                    3600000,
                    '2025-01-01T12:30:00Z',
                    3600000
                ]);
                return undefined;
            }
            if (sql.includes('FROM _feed_gps') || sql.includes('FROM _feed_online_offline')) {
                if (params['@userId'] === 'usr_a') {
                    callback(['wrld_inferred:55~region(us)', '2025-01-01T10:00:00Z', 3600000]);
                } else if (params['@userId'] === 'usr_b') {
                    callback(['wrld_inferred:55~region(us)', '2025-01-01T10:20:00Z', 3600000]);
                }
            }
            return undefined;
        });

        const result = await gameLog.getCoInstanceHistoryBetweenFriends(
            'usr_a',
            'usr_b'
        );

        expect(result).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    location: 'wrld_logged:123~region(us)'
                }),
                expect.objectContaining({
                    location: 'wrld_inferred:55~region(us)'
                })
            ])
        );
    });

    test('deduplicates duplicate rows coming from multiple sources', async () => {
        mocks.execute.mockImplementation(async (callback, sql, params) => {
            if (sql.includes('FROM gamelog_join_leave a')) {
                callback([
                    'wrld_same:1~region(us)',
                    '2025-01-01T10:00:00Z',
                    3600000,
                    '2025-01-01T10:20:00Z',
                    3600000
                ]);
                return undefined;
            }
            if (sql.includes('FROM _feed_gps') || sql.includes('FROM _feed_online_offline')) {
                if (params['@userId'] === 'usr_a') {
                    callback(['wrld_same:1~region(us)', '2025-01-01T10:00:00Z', 3600000]);
                } else if (params['@userId'] === 'usr_b') {
                    callback(['wrld_same:1~region(us)', '2025-01-01T10:20:00Z', 3600000]);
                }
            }
            return undefined;
        });

        const result = await gameLog.getCoInstanceHistoryBetweenFriends(
            'usr_a',
            'usr_b'
        );

        const duplicates = result.filter(
            (item) =>
                item.location === 'wrld_same:1~region(us)' &&
                item.friendALeave === '2025-01-01T10:00:00Z' &&
                item.friendBLeave === '2025-01-01T10:20:00Z'
        );
        expect(duplicates).toHaveLength(1);
    });
});

describe('gameLog.getCoInstanceWorldRankingPageBetweenFriends', () => {
    beforeEach(() => {
        mocks.execute.mockReset();
    });

    test('returns one database-ranked page and pagination metadata', async () => {
        mocks.execute.mockImplementation(async (callback, sql, params) => {
            callback(['wrld_top', 'wrld_top:123~region(us)', 12, 540000, 42]);
            callback(['wrld_next', 'wrld_next:456~region(us)', 8, 360000, 42]);
            expect(sql).toContain('LIMIT @limit OFFSET @offset');
            expect(sql).toContain('COUNT(*) OVER () AS total_count');
            expect(params).toMatchObject({
                '@friendAUserId': 'usr_a',
                '@friendBUserId': 'usr_b',
                '@limit': 30,
                '@offset': 30
            });
        });

        await expect(
            gameLog.getCoInstanceWorldRankingPageBetweenFriends(
                'usr_a',
                'usr_b',
                30,
                30
            )
        ).resolves.toEqual({
            items: [
                {
                    worldId: 'wrld_top',
                    latestLocation: 'wrld_top:123~region(us)',
                    visitCount: 12,
                    totalCoexistenceTime: 540000
                },
                {
                    worldId: 'wrld_next',
                    latestLocation: 'wrld_next:456~region(us)',
                    visitCount: 8,
                    totalCoexistenceTime: 360000
                }
            ],
            total: 42,
            hasMore: true
        });
    });

    test('normalizes unsafe page sizes and offsets', async () => {
        mocks.execute.mockResolvedValue(undefined);

        await gameLog.getCoInstanceWorldRankingPageBetweenFriends(
            'usr_a',
            'usr_b',
            0,
            -20
        );

        expect(mocks.execute.mock.calls[0][2]).toMatchObject({
            '@limit': 30,
            '@offset': 0
        });
    });
});

describe('gameLog.getMyTopWorlds', () => {
    beforeEach(() => {
        mocks.execute.mockReset();
    });

    test('adds an exclude clause when a home world id is provided', async () => {
        mocks.execute.mockImplementation(async (callback, sql, params) => {
            callback(['wrld_1', 'World One', 3, 9000]);
            return undefined;
        });

        const result = await gameLog.getMyTopWorlds(30, 5, 'time', 'wrld_home');

        expect(result).toEqual([
            {
                worldId: 'wrld_1',
                worldName: 'World One',
                visitCount: 3,
                totalTime: 9000
            }
        ]);
        expect(mocks.execute).toHaveBeenCalledTimes(1);
        expect(mocks.execute.mock.calls[0][1]).toContain(
            'AND world_id != @excludeWorldId'
        );
        expect(mocks.execute.mock.calls[0][2]).toMatchObject({
            '@limit': 5,
            '@daysOffset': '-30 days',
            '@excludeWorldId': 'wrld_home'
        });
    });
});

describe('gameLog.getInstancesCreatedByUser', () => {
    beforeEach(() => {
        mocks.execute.mockReset();
    });

    test('returns only logged instances from worlds authored by the target user', async () => {
        mocks.execute.mockImplementation(async (callback, sql, params) => {
            callback([
                '2025-01-01T12:00:00Z',
                'wrld_target:123~region(us)',
                3600000,
                'Target World',
                ''
            ]);
            return undefined;
        });

        const result = await gameLog.getInstancesCreatedByUser({ id: 'usr_target' });

        expect([...result]).toEqual([
            {
                created_at: '2025-01-01T12:00:00Z',
                location: 'wrld_target:123~region(us)',
                time: 3600000,
                worldName: 'Target World',
                groupName: '',
                events: []
            }
        ]);
        expect(mocks.execute).toHaveBeenCalledTimes(1);
        expect(mocks.execute.mock.calls[0][1]).toContain(
            'INNER JOIN cache_world cw ON gl.world_id = cw.id'
        );
        expect(mocks.execute.mock.calls[0][1]).toContain('WHERE cw.author_id = @authorId');
        expect(mocks.execute.mock.calls[0][2]).toEqual({ '@authorId': 'usr_target' });
    });

    test('matches historical instances by fetched world IDs when the world is not cached', async () => {
        mocks.execute.mockImplementation(async (callback) => {
            callback([
                '2025-01-02T12:00:00Z',
                'wrld_uncached:123~region(us)',
                120000,
                'Uncached World',
                ''
            ]);
            return undefined;
        });

        await gameLog.getInstancesCreatedByUser(
            { id: 'usr_target' },
            ['wrld_uncached', 'wrld_uncached']
        );

        const [sql, params] = [
            mocks.execute.mock.calls[0][1],
            mocks.execute.mock.calls[0][2]
        ];
        expect(sql).toContain('gl.world_id IN (@worldId0)');
        expect(sql).not.toContain('INNER JOIN cache_world');
        expect(params).toEqual({
            '@worldId0': 'wrld_uncached',
            '@authorId': 'usr_target'
        });
    });
});
