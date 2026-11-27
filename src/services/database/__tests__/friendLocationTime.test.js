import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFriendLocationTimeTracker } from '../../friendLocationTime';

const state = vi.hoisted(() => ({ db: null }));
vi.mock('../index', () => ({ dbVars: { userPrefix: 'test' } }));
vi.mock('../../sqlite', () => ({
    default: {
        async execute(callback, sql, args) {
            const statement = state.db.prepare(sql);
            statement.setReturnArrays(true);
            statement.all(args).forEach(callback);
        },
        async executeNonQuery(sql, args) {
            state.db.prepare(sql).run(args);
        }
    }
}));

import { friendLocationTime as db } from '../friendLocationTime';

const room = 'wrld_room:1';
const iso = (time) => new Date(time).toISOString();
const getTime = () => db.getFriendLocationTime('usr_friend', room, 'Friend');

describe('persisted friend arrival times', () => {
    beforeEach(() => {
        state.db = new DatabaseSync(':memory:');
        state.db.exec(`
            CREATE TABLE test_friend_location_time (user_id TEXT PRIMARY KEY, location TEXT, arrival_at INTEGER);
            CREATE TABLE test_feed_gps (created_at TEXT, user_id TEXT, location TEXT);
            CREATE TABLE test_feed_online_offline (created_at TEXT, user_id TEXT, location TEXT, type TEXT);
            CREATE TABLE gamelog_join_leave (id INTEGER PRIMARY KEY, created_at TEXT, user_id TEXT, display_name TEXT, location TEXT, type TEXT);
        `);
    });
    afterEach(() => state.db.close());

    it('recovers an online arrival even with no GPS record', async () => {
        state.db
            .prepare('INSERT INTO test_feed_online_offline VALUES (?, ?, ?, ?)')
            .run(iso(2000), 'usr_friend', room, 'Online');
        expect(await getTime()).toBe(2000);
    });

    it('uses the newer online event instead of a previous visit in GPS history', async () => {
        state.db
            .prepare('INSERT INTO test_feed_gps VALUES (?, ?, ?)')
            .run(iso(1000), 'usr_friend', room);
        state.db
            .prepare('INSERT INTO test_feed_online_offline VALUES (?, ?, ?, ?)')
            .run(iso(3000), 'usr_friend', room, 'Online');
        expect(await getTime()).toBe(3000);
    });

    it('does not use a departed visit or another user with the same name', async () => {
        const insert = state.db.prepare(
            'INSERT INTO gamelog_join_leave VALUES (?, ?, ?, ?, ?, ?)'
        );
        insert.run(
            1,
            iso(1000),
            'usr_friend',
            'Friend',
            room,
            'OnPlayerJoined'
        );
        insert.run(2, iso(2000), 'usr_friend', 'Friend', room, 'OnPlayerLeft');
        insert.run(3, iso(3000), 'usr_other', 'Friend', room, 'OnPlayerJoined');
        expect(await getTime()).toBeNull();
    });

    it('persists a baseline with no feed history and restores it after a restart', async () => {
        const options = {
            load: (...args) => db.getFriendLocationTime(...args),
            save: (...args) => db.saveFriendLocationTime(...args),
            isCurrent: () => true,
            onRestore: vi.fn(),
            onError: (error) => {
                throw error;
            }
        };
        const first = {
            id: 'usr_friend',
            location: room,
            displayName: 'Friend',
            $location_at: 1000
        };
        await createFriendLocationTimeTracker(options)(first, true);
        const restarted = { ...first, $location_at: 5000 };
        await createFriendLocationTimeTracker(options)(restarted, true);
        expect(restarted.$location_at).toBe(1000);

        restarted.$location_at = 6000;
        await createFriendLocationTimeTracker(options)(restarted, false);
        expect(await getTime()).toBe(6000);
    });

    it('does not restore a snapshot for a different room', async () => {
        await db.saveFriendLocationTime('usr_friend', 'wrld_other:2', 1000);
        state.db.prepare('INSERT INTO test_feed_gps VALUES (?, ?, ?)')
            .run(iso(500), 'usr_friend', room);
        expect(await getTime()).toBeNull();
    });

    it('uses a confirmed local rejoin after the saved arrival', async () => {
        await db.saveFriendLocationTime('usr_friend', room, 1000);
        const insert = state.db.prepare(
            'INSERT INTO gamelog_join_leave VALUES (?, ?, ?, ?, ?, ?)'
        );
        insert.run(1, iso(2000), 'usr_friend', 'Friend', room, 'OnPlayerLeft');
        insert.run(
            2,
            iso(3000),
            'usr_friend',
            'Friend',
            room,
            'OnPlayerJoined'
        );
        expect(await getTime()).toBe(3000);
    });

    it('does not shorten the timer when locally seeing a friend for the first time', async () => {
        await db.saveFriendLocationTime('usr_friend', room, 1000);
        state.db
            .prepare('INSERT INTO gamelog_join_leave VALUES (?, ?, ?, ?, ?, ?)')
            .run(1, iso(3000), 'usr_friend', 'Friend', room, 'OnPlayerJoined');
        expect(await getTime()).toBe(1000);
    });
});
