import { afterEach, expect, it, vi } from 'vitest';

vi.mock('../../plugins/i18n', () => ({ i18n: {} }));
vi.mock('../../shared/utils', () => ({ openExternalLink: vi.fn() }));
vi.mock('../../stores', () => ({ useModalStore: vi.fn() }));

import sqliteService, { SQLiteService } from '../sqlite.js';
import { ConfigRepository } from '../config.js';

afterEach(() => vi.unstubAllGlobals());

it('pins the primary connection and uses the explicitly selected file for other accounts', async () => {
    const native = {
        OpenAccount: vi.fn().mockResolvedValueOnce('primary-file').mockResolvedValueOnce('secondary-file'),
        MigrateAccount: vi.fn(),
        Execute: vi.fn(async () => []),
        ExecuteNonQuery: vi.fn(async () => 1)
    };
    vi.stubGlobal('SQLite', native);
    const service = new SQLiteService();
    const endpoint = 'https://api.vrchat.cloud/api/1';
    const primary = await service.openAccount('usr_primary', endpoint);
    const secondary = await service.openAccount('usr_secondary', endpoint);
    await primary.migrateAccount();
    service.setPrimaryScope(primary.scope);

    await service.executeNonQuery('INSERT INTO memos VALUES (1)');
    await secondary.execute(() => {}, 'SELECT * FROM memos');
    await service.forScope('unassigned').executeNonQuery('INSERT INTO game_log_ingest VALUES (1)');
    expect(native.ExecuteNonQuery.mock.calls).toEqual([
        ['INSERT INTO memos VALUES (1)', null, 'primary-file'],
        ['INSERT INTO game_log_ingest VALUES (1)', null, 'unassigned']
    ]);
    expect(native.Execute).toHaveBeenCalledExactlyOnceWith('SELECT * FROM memos', null, 'secondary-file');
    expect(native.MigrateAccount).toHaveBeenCalledExactlyOnceWith('primary-file');
    expect(() => service.setPrimaryScope(secondary.scope)).toThrow('fresh renderer');
});

it('keeps saved-account settings on the original device database before and after sign-in', async () => {
    const native = {
        Execute: vi.fn(async (_sql, _args, scope) => scope === 'device-config' ? [['saved account data']] : []),
        ExecuteNonQuery: vi.fn(async () => 1)
    };
    vi.stubGlobal('SQLite', native);
    const config = new ConfigRepository();
    await config.init();
    expect(await config.getString('savedCredentials')).toBe('saved account data');
    const previousScope = sqliteService.scope;
    try {
        sqliteService.setPrimaryScope('primary-file');
        await config.setString('lastUserLoggedIn', 'usr_primary');
        expect(await config.getString('savedCredentials')).toBe('saved account data');
    } finally {
        sqliteService.scope = previousScope;
    }
    expect(native.ExecuteNonQuery.mock.calls.map(([, , scope]) => scope)).toEqual(['device-config', 'device-config']);
});
