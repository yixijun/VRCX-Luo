import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({ db: null, scope: null }));
vi.mock('../../sqlite.js', () => {
    const connection = {
        get scope() {
            return state.scope;
        },
        forScope() {
            return connection;
        },
        async execute(callback, sql, args = {}) {
            const query = state.db.prepare(sql);
            query.setReturnArrays(true);
            query.all(args).forEach(callback);
        },
        async executeInsert(sql, args) {
            const result = state.db.prepare(sql).run(args);
            return result.changes ? result.lastInsertRowid : 0;
        },
        async executeNonQuery(sql, args = {}) {
            return state.db.prepare(sql).run(args);
        }
    };
    return { default: connection };
});
vi.mock('../index.js', () => ({ dbVars: { userId: 'usr_self' } }));

import { gameLog } from '../gameLog.js';
import { projectArchivedGameLog } from '../gameLogArchiveProjection.js';

const friend = { id: 'usr_friend', displayName: 'Friend' };
const firstRoom = 'wrld_first:1';
const secondRoom = 'wrld_second:2';

function createDatabase() {
    const db = new DatabaseSync(':memory:');
    db.exec(`
        CREATE TABLE game_log_ingest (id INTEGER PRIMARY KEY, source TEXT, line_number INTEGER, location TEXT, payload TEXT);
        CREATE TABLE gamelog_location (id INTEGER PRIMARY KEY, created_at TEXT, location TEXT,
            world_id TEXT, world_name TEXT, time INTEGER, group_name TEXT, UNIQUE(created_at, location));
        CREATE TABLE gamelog_join_leave (id INTEGER PRIMARY KEY, created_at TEXT, type TEXT, display_name TEXT,
            location TEXT, user_id TEXT, time INTEGER, UNIQUE(created_at, type, display_name));
    `);
    return db;
}

beforeEach(() => {
    state.db = createDatabase();
    state.scope = null;
});
afterEach(() => state.db.close());

async function archive(source, line, clock, type, location, player = friend) {
    const dt = `2026-10-22T${clock}:00.000Z`;
    const log = { type, dt };
    const args = [];
    if (type === 'location') {
        Object.assign(log, { location, worldName: location });
        args.push(location, location);
    } else if (type.startsWith('player-')) {
        Object.assign(log, {
            userId: player.id,
            displayName: player.displayName
        });
        args.push(player.displayName, player.id);
    }
    state.db
        .prepare(
            'INSERT INTO game_log_ingest (source, line_number, location, payload) VALUES (?, ?, ?, ?)'
        )
        .run(
            source,
            line,
            location,
            JSON.stringify([source, dt, type, ...args])
        );
    await projectArchivedGameLog(gameLog, log, location, {});
}

test('profile and friend list count time from both an archived player departure and a room exit', async () => {
    await archive('a', 1, '10:00', 'location', firstRoom);
    await archive('a', 2, '10:01', 'player-joined', firstRoom);
    await archive('a', 3, '10:05', 'player-left', firstRoom);
    await archive('a', 4, '10:06', 'location-destination', firstRoom);
    await archive('a', 5, '10:07', 'location', secondRoom);
    await archive('a', 6, '10:08', 'player-joined', secondRoom);
    await archive('a', 7, '10:15', 'vrc-quit', secondRoom);

    expect(await gameLog.getUserStats(friend, false)).toMatchObject({
        joinCount: 2,
        timeSpent: 660000
    });
    expect(
        await gameLog.getAllUserStats([friend.id], [friend.displayName])
    ).toMatchObject([{ userId: friend.id, joinCount: 2, timeSpent: 660000 }]);
});

test('keeps live-only time and does not add a duplicate archived or renamed visit', async () => {
    const oldName = { ...friend, displayName: 'Former name' };
    await archive('a', 1, '10:00', 'location', firstRoom);
    await archive('a', 2, '10:01', 'player-joined', firstRoom, oldName);
    await archive('a', 3, '10:02', 'player-joined', firstRoom, oldName);
    await archive('a', 4, '10:05', 'location-destination', firstRoom);
    const add = state.db.prepare(`INSERT INTO gamelog_join_leave
        (created_at, type, display_name, location, user_id, time) VALUES (?, ?, ?, ?, ?, ?)`);
    add.run(
        '2026-10-22T10:06:00.000Z',
        'OnPlayerLeft',
        oldName.displayName,
        firstRoom,
        friend.id,
        300000
    );
    add.run(
        '2026-10-22T11:05:00.000Z',
        'OnPlayerLeft',
        friend.displayName,
        firstRoom,
        friend.id,
        120000
    );
    add.run(
        '2026-10-22T12:05:00.000Z',
        'OnPlayerLeft',
        friend.displayName,
        secondRoom,
        'usr_same_name',
        600000
    );

    expect(await gameLog.getUserStats(friend, false)).toMatchObject({
        joinCount: 1,
        timeSpent: 360000
    });
    expect(
        await gameLog.getAllUserStats([friend.id], [friend.displayName])
    ).toMatchObject([{ userId: friend.id, joinCount: 1, timeSpent: 360000 }]);
});

test('leaves an incomplete room open and never pairs events from different sources', async () => {
    await archive('a', 1, '10:00', 'location', firstRoom);
    await archive('a', 2, '10:01', 'player-joined', firstRoom);
    await archive('b', 1, '10:10', 'player-left', firstRoom);
    await archive('a', 3, '10:15', 'location', secondRoom);
    await archive('a', 4, '10:16', 'player-joined', secondRoom);

    expect(await gameLog.getUserStats(friend, false)).toMatchObject({
        joinCount: 2,
        timeSpent: 0
    });
    await archive('a', 5, '10:20', 'player-left', secondRoom, {
        id: 'usr_self',
        displayName: 'Self'
    });
    expect(await gameLog.getUserStats(friend, false)).toMatchObject({
        joinCount: 2,
        timeSpent: 240000
    });
});

test('reads existing account rows even when the local journal is unavailable', async () => {
    state.db.exec(`
        DROP TABLE game_log_ingest;
        INSERT INTO gamelog_join_leave VALUES
            (1, '2026-10-22T10:01:00.000Z', 'OnPlayerJoined', 'Friend', 'wrld_first:1', 'usr_friend', 0),
            (2, '2026-10-22T10:05:00.000Z', 'OnPlayerLeft', 'Friend', 'wrld_first:1', 'usr_friend', 240000),
            (3, '2026-10-22T10:06:00.000Z', 'OnPlayerJoined', 'Friend', 'traveling', 'usr_friend', 0);
    `);
    expect(await gameLog.getUserStats(friend, false)).toMatchObject({
        joinCount: 1,
        timeSpent: 240000
    });
});

test('combines partially overlapping legacy and journal visits without counting the same time twice', async () => {
    await archive('a', 1, '10:00', 'location', firstRoom);
    await archive('a', 2, '10:02', 'player-joined', firstRoom);
    await archive('a', 3, '10:06', 'player-left', firstRoom);
    const ms = (clock) => Date.parse(`2026-10-22T${clock}:00.000Z`);
    state.db.exec(`CREATE TABLE legacy_shared_play_v1
        (user_id TEXT, location TEXT, started_at INTEGER, ended_at INTEGER, display_name TEXT)`);
    const insert = state.db.prepare(
        'INSERT INTO legacy_shared_play_v1 VALUES (?, ?, ?, ?, ?)'
    );
    insert.run(
        friend.id,
        firstRoom,
        ms('10:01'),
        ms('10:05'),
        friend.displayName
    );
    insert.run(
        friend.id,
        secondRoom,
        ms('11:00'),
        ms('11:03'),
        friend.displayName
    );
    insert.run(
        'usr_other',
        'wrld_elsewhere:3',
        ms('11:00'),
        ms('11:03'),
        friend.displayName
    );

    expect(await gameLog.getUserStats(friend, false)).toMatchObject({
        joinCount: 2,
        timeSpent: 480000
    });
    expect(
        await gameLog.getAllUserStats([friend.id], [friend.displayName])
    ).toMatchObject([{ userId: friend.id, joinCount: 2, timeSpent: 480000 }]);
    expect(await gameLog.getJoinCount(friend)).toEqual({
        userId: friend.id,
        joinCount: 2
    });
});

test('does not share journal results between accounts with the same event IDs', async () => {
    const firstDb = state.db;
    const secondDb = createDatabase();
    try {
        for (const [scope, db, end, time] of [
            ['a', firstDb, '10:05', 240000],
            ['b', secondDb, '10:08', 420000]
        ]) {
            state.scope = scope;
            state.db = db;
            await archive('source', 1, '10:00', 'location', firstRoom);
            await archive('source', 2, '10:01', 'player-joined', firstRoom);
            await archive('source', 3, end, 'player-left', firstRoom);
            expect(await gameLog.getUserStats(friend, false)).toMatchObject({
                joinCount: 1,
                timeSpent: time
            });
        }
    } finally {
        state.db = firstDb;
        secondDb.close();
    }
});

test('previous rooms include verified legacy visits and show recovered durations without room metadata', async () => {
    await archive('a', 1, '10:00', 'location', firstRoom);
    await archive('a', 2, '10:01', 'player-joined', firstRoom);
    await archive('a', 3, '10:05', 'vrc-quit', firstRoom);
    state.db.exec(`
        DELETE FROM gamelog_location;
        CREATE TABLE legacy_shared_play_v1
            (user_id TEXT, location TEXT, started_at INTEGER, ended_at INTEGER, display_name TEXT);
    `);
    const ms = (clock) => Date.parse(`2026-10-22T${clock}:00.000Z`);
    const insert = state.db.prepare(
        'INSERT INTO legacy_shared_play_v1 VALUES (?, ?, ?, ?, ?)'
    );
    insert.run(
        friend.id,
        firstRoom,
        ms('10:01'),
        ms('10:05'),
        friend.displayName
    );
    insert.run(
        friend.id,
        secondRoom,
        ms('11:00'),
        ms('11:03'),
        friend.displayName
    );
    insert.run(
        'usr_other',
        'wrld_elsewhere:3',
        ms('11:00'),
        ms('11:03'),
        friend.displayName
    );

    const rows = [...(await gameLog.getPreviousInstancesByUserId(friend))];
    expect(rows).toMatchObject([
        { location: firstRoom, time: 240000 },
        { location: secondRoom, time: 180000 }
    ]);

    expect([
        ...(await gameLog.getPlayersFromInstance(secondRoom)).values()
    ]).toMatchObject([{ userId: friend.id, time: 180000, count: 1 }]);
    expect(await gameLog.getPlayerDetailFromInstance(secondRoom)).toMatchObject(
        [
            {
                user_id: friend.id,
                time: 180000,
                created_at: '2026-10-22T11:03:00.000Z'
            }
        ]
    );

    await gameLog.deleteGameLogInstance({ ...friend, ...rows[0] });
    expect([
        ...(await gameLog.getPreviousInstancesByUserId(friend))
    ]).toMatchObject([{ location: secondRoom, time: 180000 }]);
});

test('the relationship timeline includes verified old and replayed room time once per player', async () => {
    await archive('a', 1, '10:00', 'location', firstRoom);
    await archive('a', 2, '10:01', 'player-joined', firstRoom);
    await archive('a', 3, '10:05', 'location-destination', firstRoom);
    state.db.exec(`CREATE TABLE legacy_shared_play_v1
        (user_id TEXT, location TEXT, started_at INTEGER, ended_at INTEGER, display_name TEXT)`);
    const ms = (clock) => Date.parse(`2026-10-22T${clock}:00.000Z`);
    const insert = state.db.prepare(
        'INSERT INTO legacy_shared_play_v1 VALUES (?, ?, ?, ?, ?)'
    );
    insert.run(
        friend.id,
        firstRoom,
        ms('10:01'),
        ms('10:05'),
        friend.displayName
    );
    insert.run(
        friend.id,
        secondRoom,
        ms('11:00'),
        ms('11:03'),
        friend.displayName
    );

    const report = await gameLog.getRelationshipTimelineReport();
    expect(report.rows).toEqual([
        {
            userId: friend.id,
            displayName: friend.displayName,
            day: '2026-10-22',
            totalTime: 420000,
            joinCount: 2
        }
    ]);
    expect(await gameLog.getRelationshipTimelineData()).toEqual(report.rows);
    expect(report.periodsByUser.get(friend.id)).toMatchObject([
        { start: ms('11:00'), end: ms('11:03') },
        { start: ms('10:01'), end: ms('10:05') }
    ]);
});

test('the playtime report uses verified joins, legacy stays and the location fallback', async () => {
    const self = { id: 'usr_self', displayName: 'Self' };
    await archive('a', 1, '10:00', 'location', firstRoom);
    await archive('a', 2, '10:02', 'player-joined', firstRoom, self);
    await archive('a', 3, '10:10', 'location-destination', firstRoom);
    state.db.exec(`
        UPDATE gamelog_location SET time = 600000;
        INSERT INTO gamelog_location (created_at, location, time) VALUES
            ('2026-10-22T11:00:00.000Z', 'wrld_second:2', 300000),
            ('2026-10-22T11:06:00.000Z', 'traveling', 900000);
        CREATE TABLE legacy_instance_activity_v1 (created_at TEXT, user_id TEXT, location TEXT, time INTEGER);
        INSERT INTO legacy_instance_activity_v1 VALUES
            ('2026-10-22T12:10:00.000Z', 'usr_self', 'wrld_third:3', 600000),
            ('2026-10-22T13:10:00.000Z', 'usr_other', 'wrld_third:3', 600000);
    `);
    const ms = (clock) => Date.parse(`2026-10-22T${clock}:00.000Z`);

    expect(await gameLog.getRelationshipOwnPlayPeriods()).toEqual([
        { start: ms('10:02'), end: ms('10:10') },
        { start: ms('12:00'), end: ms('12:10') },
        { start: ms('11:00'), end: ms('11:05') }
    ]);
});
