import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, expect, test, vi } from 'vitest';
import {
    loginAccountSelection,
    queuePrimaryAccountSwitch,
    takePrimaryAccountSwitch
} from '../../accountSelection.js';

vi.mock('../../../plugins/i18n', () => ({ i18n: {} }));
vi.mock('../../../shared/utils', () => ({ openExternalLink: vi.fn() }));
vi.mock('../../../stores', () => ({ useModalStore: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

test('switches A → B → A without mixing notes, favorites, or game history', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'vrcx-account-switch-'));
    const files = new Map();
    const endpoint = 'https://api.vrchat.cloud/api/1';
    const accountA = 'usr_account_a';
    const accountB = 'usr_account_b';
    const credentials = Object.fromEntries(
        [accountA, accountB].map((id) => [id, { user: { id } }])
    );
    const friend = 'usr_same_friend';
    const location = 'wrld_same_world:12345';
    const dt = new Date().toISOString();
    const primary = { id: '' };
    const accountHub = {
        get primarySession() { return primary.id; },
        addSession: vi.fn()
    };
    const onSecondaryFailure = vi.fn();

    function statement(scope, sql) {
        const query = files.get(scope).prepare(sql);
        query.setReturnArrays(true);
        return query;
    }
    vi.stubGlobal('SQLite', {
        OpenAccount: async (id) => {
            if (!files.has(id)) {
                files.set(id, new DatabaseSync(join(folder, id + '.sqlite3')));
            }
            return id;
        },
        MigrateAccount: async () => {},
        Execute: async (sql, args, scope) => statement(scope, sql).all(...(args ? [args] : [])),
        ExecuteNonQuery: async (sql, args, scope) => statement(scope, sql).run(...(args ? [args] : [])).changes,
        ExecuteInsert: async (sql, args, scope) => {
            const { changes, lastInsertRowid } = statement(scope, sql).run(args);
            return changes ? lastInsertRowid : 0;
        }
    });

    async function openRenderer(accountIds) {
        vi.resetModules();
        const { database } = await import('../index.js');
        const relogin = async ({ user }) => {
            await database.initUserTables(user.id, endpoint);
            primary.id = user.id;
        };
        queuePrimaryAccountSwitch(accountIds);
        expect(await loginAccountSelection(takePrimaryAccountSwitch(), credentials, {
            accountHub, relogin,
            waitForLoginComplete: async (id) => primary.id === id,
            onSecondaryFailure
        })).toBe(true);
        expect(takePrimaryAccountSwitch()).toEqual([]);
        expect(accountHub.addSession).toHaveBeenLastCalledWith(credentials[accountIds[1]], undefined);
        return database;
    }

    try {
        const { projectArchivedGameLog } = await import('../gameLogArchiveProjection.js');
        for (const [owner, other, value] of [[accountA, accountB, 'A'], [accountB, accountA, 'B']]) {
            const db = await openRenderer([owner, other]);
            expect(await db.getUserMemo(friend)).toEqual({});
            expect(await db.getAllUserNotes()).toEqual([]);
            expect(await db.getWorldFavorites()).toEqual([]);
            expect(await db.getGameLogByLocation(location, ['OnPlayerJoined'])).toEqual([]);
            await db.setUserMemo({ userId: friend, editedAt: dt, memo: value });
            await db.addUserNote({ userId: friend, displayName: 'Shared friend', note: value, createdAt: dt });
            db.addWorldToFavorites('wrld_same_world', value);
            await projectArchivedGameLog(db, {
                type: 'player-joined', dt, displayName: value, userId: friend
            }, location, { logResourceLoad: false });
        }

        for (const [owner, other, value] of [[accountA, accountB, 'A'], [accountB, accountA, 'B']]) {
            const db = await openRenderer([owner, other]);
            expect((await db.getUserMemo(friend)).memo).toBe(value);
            expect((await db.getAllUserNotes()).map((note) => note.note)).toEqual([value]);
            expect((await db.getWorldFavorites()).map((favorite) => favorite.groupName)).toEqual([value]);
            expect((await db.getGameLogByLocation(location, ['OnPlayerJoined'])).map((event) => event.displayName)).toEqual([value]);
        }
        expect(files.size).toBe(2);
        expect(onSecondaryFailure).not.toHaveBeenCalled();
    } finally {
        for (const db of files.values()) db.close();
        rmSync(folder, { recursive: true, force: true });
    }
});
