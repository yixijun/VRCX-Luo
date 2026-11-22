import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({ db: null, sqlite: {} }));
vi.mock('../index.js', () => ({ dbVars: { userPrefix: 'account' } }));
vi.mock('../../sqlite.js', () => ({ default: state.sqlite }));

import { initMutualGraphHistory, mutualGraph } from '../mutualGraph.js';

const first = '2026-11-21T10:00:00.000Z';
const second = '2026-11-21T10:05:00.000Z';
const third = '2026-11-21T10:06:00.000Z';

beforeEach(() => {
    state.db = new DatabaseSync(':memory:');
    state.sqlite.executeNonQuery = async (sql, args = {}) => state.db.prepare(sql).run(args);
    state.sqlite.execute = async (callback, sql, args = {}) => {
        const statement = state.db.prepare(sql);
        statement.setReturnArrays(true);
        statement.all(args).forEach(callback);
    };
    state.db.exec(`
        CREATE TABLE account_mutual_graph_links (friend_id TEXT, mutual_id TEXT);
        CREATE TABLE account_mutual_graph_friends (friend_id TEXT PRIMARY KEY);
    `);
});

afterEach(() => state.db.close());

test('preserves the first date, marks omissions immediately, and restores friends when found again', async () => {
    await initMutualGraphHistory(state.sqlite, 'account');
    await mutualGraph.updateMutualsForFriendInOld('target', ['a', 'b'], first);
    await mutualGraph.updateMutualsForFriendInOld('other-target', ['a'], first);
    await mutualGraph.updateMutualsForFriendInOld('target', ['b', 'c', 'c'], second);

    const getTarget = () => mutualGraph.getMutualsForFriendWithDateFromOld('target');
    expect(await getTarget()).toEqual([
        { id: 'a', date: first, firstSeenAt: first, isCurrent: false },
        { id: 'b', date: second, firstSeenAt: first, isCurrent: true },
        { id: 'c', date: second, firstSeenAt: second, isCurrent: true }
    ]);
    expect(await mutualGraph.getMutualsForFriendWithDateFromOld('other-target')).toEqual([
        { id: 'a', date: first, firstSeenAt: first, isCurrent: true }
    ]);

    await mutualGraph.updateMutualsForFriendInOld('target', [], third);
    expect((await getTarget()).map(({ isCurrent }) => isCurrent)).toEqual([false, false, false]);

    await mutualGraph.mergeMutualLinksToOld(new Map([['target', ['a']]]), new Map([['target', second]]));
    expect((await getTarget()).map(({ isCurrent }) => isCurrent)).toEqual([false, false, false]);

    await mutualGraph.updateMutualsForFriendInOld('target', ['a'], '2026-11-21T10:07:00.000Z');
    expect(await getTarget()).toEqual(expect.arrayContaining([
        expect.objectContaining({ id: 'a', firstSeenAt: first, isCurrent: true })
    ]));
});

test('upgrades legacy account tables in place using their stored dates until a refresh', async () => {
    state.db.exec(`
        CREATE TABLE account_mutual_graph_links_old (
            friend_id TEXT NOT NULL, mutual_id TEXT NOT NULL, date TEXT NOT NULL, PRIMARY KEY(friend_id, mutual_id)
        );
        CREATE TABLE account_mutual_graph_friends_old (friend_id TEXT PRIMARY KEY, last_updated TEXT NOT NULL);
        INSERT INTO account_mutual_graph_links_old VALUES ('target', 'a', '${first}'), ('target', 'b', '${second}');
        INSERT INTO account_mutual_graph_friends_old VALUES ('target', '${second}');
        INSERT INTO account_mutual_graph_friends VALUES ('target');
        INSERT INTO account_mutual_graph_links VALUES ('target', 'b');
    `);
    await initMutualGraphHistory(state.sqlite, 'account');
    await initMutualGraphHistory(state.sqlite, 'account');

    expect(await mutualGraph.getMutualsForFriendWithDateFromOld('target')).toEqual([
        { id: 'a', date: first, firstSeenAt: first, isCurrent: false },
        { id: 'b', date: second, firstSeenAt: second, isCurrent: true }
    ]);
    await mutualGraph.updateMutualsForFriendInOld('target', ['a'], third);
    expect(await mutualGraph.getMutualsForFriendWithDateFromOld('target')).toEqual([
        { id: 'a', date: third, firstSeenAt: first, isCurrent: true },
        { id: 'b', date: second, firstSeenAt: second, isCurrent: false }
    ]);
});
