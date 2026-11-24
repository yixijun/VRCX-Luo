import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { lookupAggregatedFeed } from '../../aggregatedView.js';
import { dbVars, openAccountDatabase } from '../index.js';
import { feed } from '../feed.js';

const { execute, openAccount, forScope } = vi.hoisted(() => ({
    execute: vi.fn(),
    openAccount: vi.fn(),
    forScope: vi.fn()
}));

vi.mock('../../sqlite.js', () => ({
    default: { execute, openAccount, forScope }
}));
vi.mock('../../accountHub.js', () => ({
    accountHub: { getAccountColor: () => undefined }
}));

const files = new Map();
const range = {
    dateFrom: '2026-11-24T00:00:00.000Z',
    dateTo: '2026-11-24T23:59:59.999Z'
};
const sameDate = '2026-11-24T10:00:00.000Z';

function prepare(sqlite, sql) {
    const statement = sqlite.prepare(sql);
    statement.setReturnArrays(true);
    statement.setAllowUnknownNamedParameters(true);
    return statement;
}

function readFrom(sqlite) {
    return async (callback, sql, args = {}) => {
        prepare(sqlite, sql).all(args).forEach(callback);
    };
}

async function createAccount(userId, userPrefix) {
    const sqlite = new DatabaseSync(':memory:');
    const databaseScope = userId;
    files.set(databaseScope, sqlite);
    openAccount.mockResolvedValueOnce({
        executeNonQuery: async (sql) => sqlite.exec(sql),
        execute: readFrom(sqlite),
        migrateAccount: async () => {}
    });
    await openAccountDatabase(userId, 'https://api.vrchat.cloud/api/1');
    return { sqlite, userId, userPrefix, databaseScope };
}

function queryPlan(sqlite, read) {
    const [, sql, args] = read.mock.lastCall;
    return prepare(sqlite, `EXPLAIN QUERY PLAN ${sql}`)
        .all(args)
        .map((row) => row[3]);
}

beforeEach(() => vi.resetAllMocks());
afterEach(() => {
    dbVars.userPrefix = '';
    for (const sqlite of files.values()) sqlite.close();
    files.clear();
});

test('merges date-only primary Feed rows before applying the cap, including timestamp and id ties', async () => {
    const { sqlite, userPrefix } = await createAccount(
        'usr_primary',
        'usrprimary'
    );
    dbVars.userPrefix = userPrefix;
    execute.mockImplementation(readFrom(sqlite));
    sqlite.exec(`
        INSERT INTO usrprimary_feed_gps (id, created_at, display_name) VALUES
        (1, '${range.dateFrom}', 'earlier location'),
        (3, '${sameDate}', 'matching location'),
        (4, '${range.dateTo}', NULL);
        INSERT INTO usrprimary_feed_status (id, created_at, display_name, status) VALUES
        (2, '2026-11-25T00:00:00.000Z', 'outside range', 'join me'),
        (3, '${sameDate}', 'matching status', 'ask me');
    `);

    const rows = await feed.searchFeedDatabase(
        '',
        ['GPS', 'Status'],
        [],
        2,
        range.dateFrom,
        range.dateTo
    );

    expect(rows.map((row) => [row.type, row.rowId, row.displayName])).toEqual([
        ['GPS', 3, 'matching location'],
        ['Status', 3, 'matching status']
    ]);
    expect(queryPlan(sqlite, execute)).toContain('MERGE (UNION ALL)');
});

test('reads chronological Feed rows per physical account and caps the merged result', async () => {
    const first = await createAccount('usr_first', 'usrfirst');
    const second = await createAccount('usr_second', 'usrsecond');
    const firstRead = vi.fn(readFrom(first.sqlite));
    const secondRead = vi.fn(readFrom(second.sqlite));
    forScope.mockImplementation((scope) => ({
        execute: scope === first.databaseScope ? firstRead : secondRead
    }));
    first.sqlite.exec(`
        INSERT INTO usrfirst_feed_gps (id, created_at, display_name) VALUES
        (4, '${sameDate}', 'first GPS'), (5, '${range.dateFrom}', 'older');
        INSERT INTO usrfirst_feed_status (id, created_at, status) VALUES
        (4, '${sameDate}', 'ask me');
    `);
    second.sqlite.exec(`
        INSERT INTO usrsecond_feed_gps (id, created_at, display_name) VALUES
        (4, '${range.dateTo}', 'second GPS');
    `);

    const rows = await lookupAggregatedFeed(
        [first, second],
        ['GPS', 'Status'],
        3,
        range
    );

    expect(rows.map((row) => [row.$accountId, row.type, row.rowId])).toEqual([
        [second.userId, 'GPS', 4],
        [first.userId, 'GPS', 4],
        [first.userId, 'Status', 4]
    ]);
    expect(forScope.mock.calls).toEqual([
        [first.databaseScope],
        [second.databaseScope]
    ]);
    expect(queryPlan(first.sqlite, firstRead)).toContain('MERGE (UNION ALL)');
    expect(queryPlan(second.sqlite, secondRead)).toContain('MERGE (UNION ALL)');
});

test('keeps sparse room matches on a table scan unless a VIP index can narrow the search', async () => {
    const { sqlite, userPrefix } = await createAccount('usr_rooms', 'usrrooms');
    dbVars.userPrefix = userPrefix;
    execute.mockImplementation(readFrom(sqlite));
    sqlite.exec(`
        INSERT INTO usrrooms_feed_gps (created_at, user_id, display_name, location) VALUES
        ('${sameDate}', 'usr_vip', 'matching VIP', 'wrld_room:123'),
        ('${range.dateTo}', 'usr_other', 'another match', 'wrld_room:123'),
        ('${range.dateTo}', 'usr_vip', 'different room', 'wrld_other:123');
    `);

    const allMatches = await feed.searchFeedDatabase('wrld_room', ['GPS'], []);
    expect(allMatches.map((row) => row.displayName)).toEqual([
        'another match',
        'matching VIP'
    ]);
    expect(queryPlan(sqlite, execute)).toContain('SCAN usrrooms_feed_gps');

    const vipMatches = await feed.searchFeedDatabase(
        'wrld_room',
        ['GPS'],
        ['usr_vip']
    );
    expect(vipMatches.map((row) => row.displayName)).toEqual(['matching VIP']);
    expect(queryPlan(sqlite, execute).join('\n')).toContain(
        'usrrooms_feed_gps_user_created_idx'
    );
});
