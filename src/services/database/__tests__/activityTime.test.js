import { DatabaseSync } from 'node:sqlite';
import { beforeEach, afterEach, expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({ db: null }));
vi.mock('../../sqlite.js', () => ({
    default: {
        execute: async (callback, sql, args = {}) => {
            const query = state.db.prepare(sql);
            query.setAllowUnknownNamedParameters(true);
            query.setReturnArrays(true);
            query.all(args).forEach(callback);
        },
        executeNonQuery: async (sql, args = {}) => {
            const query = state.db.prepare(sql);
            query.setAllowUnknownNamedParameters(true);
            return query.run(args);
        }
    }
}));
vi.mock('../index.js', () => ({ dbVars: { userPrefix: 'test', userId: 'usr_self' } }));
import { gameLog } from '../gameLog.js';
import { activityV2 } from '../activityV2.js';

beforeEach(() => {
    state.db = new DatabaseSync(':memory:');
    state.db
        .exec(`CREATE TABLE gamelog_location (created_at TEXT, time REAL, location TEXT);
        CREATE TABLE gamelog_join_leave (created_at TEXT, type TEXT, location TEXT);
        INSERT INTO gamelog_location VALUES ('2026-11-03T15:40:48.000Z', 47072000, 'room'),
            ('2026-11-04T04:45:20.000Z', 284000, 'other');
        INSERT INTO gamelog_join_leave VALUES
            ('2026-11-03T16:14:48.888Z', 'OnPlayerLeft', 'room'),
            ('2026-11-03T16:14:48.888Z', 'OnPlayerLeft', 'room');`);
});
afterEach(() => state.db.close());

test('world history uses visit dates when an upgrade appends older rooms', async () => {
    state.db.exec(`
        DROP TABLE gamelog_location;
        CREATE TABLE gamelog_location (id INTEGER PRIMARY KEY, created_at TEXT, location TEXT,
            world_id TEXT, world_name TEXT, time INTEGER, group_name TEXT);
        INSERT INTO gamelog_location VALUES
            (1, '2026-11-20T01:00:00.000Z', 'wrld_example:1', 'wrld_example', 'Current name', 1000, 'New group'),
            (2, '2026-10-15T01:00:00.000Z', 'wrld_example:1', 'wrld_example', 'Old name', 1500, 'Old group'),
            (3, '2026-10-16T01:00:00.000Z', 'wrld_example:2', 'wrld_example', 'Old name', 2000, 'Another group');
    `);

    expect(await gameLog.getLastVisit('wrld_example', false)).toMatchObject({
        created_at: '2026-11-20T01:00:00.000Z'
    });
    expect(await gameLog.getLastVisit('wrld_example', true)).toMatchObject({
        created_at: '2026-10-16T01:00:00.000Z'
    });
    const history = await gameLog.getPreviousInstancesByWorldId({ id: 'wrld_example' });
    expect(history.size).toBe(2);
    expect(history.get('wrld_example:1')).toMatchObject({
        created_at: '2026-10-15T01:00:00.000Z',
        time: 2500
    });
    await expect(gameLog.getSessionsLocationSegments(null, 1)).resolves.toMatchObject([
        { id: 1 }
    ]);
    await expect(gameLog.getSessionsLocationSegments(1, 2)).resolves.toMatchObject([
        { id: 3 }, { id: 2 }
    ]);
});

test('normal activity includes confirmed migrated visits without counting a live visit twice', async () => {
    state.db.exec(`
        DROP TABLE gamelog_join_leave;
        CREATE TABLE gamelog_join_leave (id INTEGER, created_at TEXT, type TEXT, display_name TEXT, location TEXT, user_id TEXT, time INTEGER);
        CREATE TABLE legacy_instance_activity_v1 (source_id INTEGER, created_at TEXT, display_name TEXT, location TEXT, user_id TEXT, time INTEGER, world_name TEXT);
        INSERT INTO gamelog_join_leave VALUES
            (1, '2026-10-15T01:00:00.000Z', 'OnPlayerLeft', 'Self', 'wrld_live:1', 'usr_self', 300000),
            (2, '2026-10-15T02:00:00.000Z', 'OnPlayerLeft', 'Self', 'wrld_saved:2', 'usr_self', 0);
        INSERT INTO legacy_instance_activity_v1 VALUES
            (11, '2026-10-15T01:00:00Z', 'Self', 'wrld_live:1', 'usr_self', 420000, 'Live'),
            (12, '2026-10-15T02:00:00Z', 'Self', 'wrld_saved:2', 'usr_self', 600000, 'Saved'),
            (13, '2026-10-15T02:00:00Z', 'Other', 'wrld_private:3', 'usr_other', 600000, 'Other'),
            (14, '2026-10-15T03:00:00Z', 'Self', 'wrld_old:4', 'usr_self', 600000, 'Old');
    `);
    const result = await gameLog.getInstanceActivity('2026-10-15T00:00:00.000Z', '2026-10-15T23:59:59.999Z');
    expect(result.currentUserData.map(({ location, time, migrated }) => [location, time, migrated])).toEqual([
        ['wrld_live:1', 300000, false],
        ['wrld_saved:2', 600000, true],
        ['wrld_old:4', 600000, true]
    ]);
    expect(result.detailData.has('wrld_private:3')).toBe(false);
    expect(result.detailData.get('wrld_saved:2')).toHaveLength(1);
    expect(await gameLog.getDateOfInstanceActivity()).toHaveLength(4);
});

test('recreates a completed activity from the journal even when its projected durations are zero', async () => {
    state.db.exec(`
        DROP TABLE gamelog_join_leave;
        CREATE TABLE gamelog_join_leave (id INTEGER, created_at TEXT, type TEXT, display_name TEXT, location TEXT, user_id TEXT, time INTEGER);
        CREATE TABLE game_log_ingest (id INTEGER PRIMARY KEY, source TEXT, line_number INTEGER, location TEXT, payload TEXT);
        INSERT INTO gamelog_join_leave VALUES
            (1, '2026-11-21T01:00:03.000Z', 'OnPlayerJoined', 'Self', 'wrld_vrc:1', 'usr_self', 0),
            (2, '2026-11-21T02:00:03.000Z', 'OnPlayerLeft', 'Self', 'wrld_vrc:1', 'usr_self', 0),
            (3, '2026-11-22T08:00:03.000Z', 'OnPlayerJoined', 'Self', 'wrld_vrc:1', 'usr_self', 0);
    `);
    const add = state.db.prepare('INSERT INTO game_log_ingest VALUES (?, ?, ?, ?, ?)');
    const visit = 'wrld_vrc:1';
    const record = (line, dt, type, location, args) => {
        add.run(line, 'one-log-file', line, location, JSON.stringify(['log', dt, type, ...args]));
    };
    record(1, '2026-11-21T01:00:00.000Z', 'location', visit, [visit, 'Night room']);
    record(2, '2026-11-21T01:00:03.000Z', 'player-joined', visit, ['Self', 'usr_self']);
    record(3, '2026-11-21T01:30:00.000Z', 'player-left', visit, ['Other', 'usr_other']);
    record(4, '2026-11-21T02:00:03.000Z', 'location-destination', visit, []);
    record(5, '2026-11-22T08:00:00.000Z', 'location', visit, [visit, 'Night room']);
    record(6, '2026-11-22T08:00:03.000Z', 'player-joined', visit, ['Self', 'usr_self']);

    expect(await gameLog.getDateOfInstanceActivity()).toEqual([['2026-11-21T02:00:03.000Z', 3600000]]);
    const result = await gameLog.getInstanceActivity('2026-11-21T00:00:00.000Z', '2026-11-21T23:59:59.999Z');
    expect(result.currentUserData).toMatchObject([
        { location: visit, time: 3600000, world_name: 'Night room', user_id: 'usr_self' }
    ]);
    expect(result.detailData.get(visit)).toHaveLength(1);
    expect(state.db.prepare('SELECT MAX(time) time FROM gamelog_join_leave').get().time).toBe(0);

    state.db.prepare('INSERT INTO gamelog_location VALUES (?, 0, ?)')
        .run('2026-11-21T01:00:00.000Z', visit);
    const activity = await activityV2.getCurrentUserLocationSliceV2('2026-11-21T00:00:00.000Z');
    expect(activity.find(({ location }) => location === visit)?.time).toBe(3603000);
    expect(await activityV2.getCurrentUserLocationAfterV2('2026-11-21T00:00:00.000Z')).toEqual([
        { created_at: '2026-11-21T01:00:00.000Z', location: visit, time: 3603000 }
    ]);
    expect(state.db.prepare('SELECT time FROM gamelog_location WHERE location = ?').get(visit).time).toBe(0);

    state.db.prepare('INSERT INTO gamelog_join_leave VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(4, '2026-11-21T02:02:03.000Z', 'OnPlayerLeft', 'Self', visit, 'usr_self', 3720000);
    const afterPolling = await gameLog.getInstanceActivity('2026-11-21T00:00:00.000Z', '2026-11-21T23:59:59.999Z');
    expect(afterPolling.currentUserData.map((row) => [row.created_at, row.time]))
        .toEqual([['2026-11-21T02:00:03.000Z', 3600000]]);
});

test('does not extend a completed visit when restoring it on the next launch', async () => {
    await gameLog.updateGamelogLocationTimeToDatabase({
        created_at: '2026-11-04T04:45:20.000Z',
        time: 86400000
    });
    expect(
        state.db
            .prepare("SELECT time FROM gamelog_location WHERE location='other'")
            .get().time
    ).toBe(284000);
});

test('can shorten a visit when an earlier logged quit arrives after process polling', async () => {
    await gameLog.updateGamelogLocationTimeToDatabase({
        created_at: '2026-11-04T04:45:20.000Z',
        time: 280000
    });
    expect(
        state.db
            .prepare("SELECT time FROM gamelog_location WHERE location='other'")
            .get().time
    ).toBe(280000);
});

test('finalizes a missing duration and ignores invalid and repeated resets', async () => {
    state.db.exec("UPDATE gamelog_location SET time=0 WHERE location='other'");
    const created_at = '2026-11-04T04:45:20.000Z';
    await gameLog.updateGamelogLocationTimeToDatabase({
        created_at,
        time: -1000
    });
    await gameLog.updateGamelogLocationTimeToDatabase({
        created_at,
        time: 60000
    });
    await gameLog.updateGamelogLocationTimeToDatabase({
        created_at,
        time: 86400000
    });
    expect(
        state.db
            .prepare("SELECT time FROM gamelog_location WHERE location='other'")
            .get().time
    ).toBe(60000);
});

test('recovers an overwritten visit from its final recorded room reset without altering raw logs', async () => {
    const rows = await activityV2.getCurrentUserLocationSliceV2(
        '2026-11-03T00:00:00.000Z'
    );
    expect(rows[0].time).toBe(2040888);
    expect(
        state.db
            .prepare("SELECT time FROM gamelog_location WHERE location='room'")
            .get().time
    ).toBe(47072000);
});

test('recovers incremental reads and includes boundary context for slices', async () => {
    const rows = await activityV2.getCurrentUserLocationAfterV2(
        '2026-11-03T15:40:48.000Z',
        true
    );
    expect(rows[0].time).toBe(2040888);
    const slice = await activityV2.getCurrentUserLocationSliceV2(
        '2026-11-03T16:00:00.000Z',
        '2026-11-03T17:00:00.000Z'
    );
    expect(slice.map((row) => row.created_at)).toEqual(
        rows.map((row) => row.created_at)
    );
    expect(slice[0].time).toBe(2040888);
});

test('does not interpret an individual player departure as a local game exit', async () => {
    state.db.exec(
        "DELETE FROM gamelog_join_leave; INSERT INTO gamelog_join_leave VALUES ('2026-11-03T15:50:00.123Z', 'OnPlayerLeft', 'room')"
    );
    const rows = await activityV2.getCurrentUserLocationSliceV2(
        '2026-11-03T00:00:00.000Z'
    );
    expect(rows[0].time).toBe(47072000);
});

test('ignores a reset followed by further activity in the same visit', async () => {
    state.db.exec(
        "INSERT INTO gamelog_join_leave VALUES ('2026-11-03T16:20:00.000Z', 'OnPlayerJoined', 'room')"
    );
    const rows = await activityV2.getCurrentUserLocationSliceV2(
        '2026-11-03T00:00:00.000Z'
    );
    expect(rows[0].time).toBe(47072000);
});
