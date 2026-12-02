import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    createSecondaryClient: vi.fn(),
    destroySecondaryClient: vi.fn(),
    setSecondaryCookies: vi.fn(),
    executeAs: vi.fn(),
    write: vi.fn()
}));
vi.mock('../webapi.js', () => ({ default: mocks }));
vi.mock('../database/index.js', () => ({
    openAccountDatabase: vi.fn(async (userId) => ({
        scope: `scope:${userId}`,
        executeNonQuery: mocks.write
    }))
}));
vi.mock(
    '../../shared/utils',
    async () => await import('../../shared/utils/locationParser.js')
);
vi.mock('../../stores/modal', () => ({ useModalStore: vi.fn() }));
vi.mock('../appConfig', () => ({
    AppDebug: {
        endpointDomainVrchat: 'https://test.invalid/api/1',
        websocketDomainVrchat: 'wss://test.invalid'
    }
}));
vi.mock('worker-timers', () => ({
    setInterval: vi.fn(() => 1),
    clearInterval: vi.fn(),
    setTimeout: vi.fn(() => 2),
    clearTimeout: vi.fn()
}));

import { accountHub } from '../accountHub.js';

const credentials = {
    user: { id: 'usr_secondary' },
    loginParams: { username: 'secondary', password: 'encrypted' },
    cookies: 'saved-cookie'
};
const response = (payload, status = 200) => ({
    status,
    data: JSON.stringify(payload)
});

function respondTo(endpoint, payload) {
    return (_client, options) => {
        const url = new URL(options.url);
        if (url.pathname.endsWith(`/${endpoint}`)) return payload(url, options);
        return response(url.pathname.endsWith('/friends') ? [] : {});
    };
}

describe('secondary account lifecycle', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.write.mockResolvedValue(1);
        accountHub.setPrimary('usr_primary', 'usrprimary');
    });

    afterEach(() => accountHub.reset());

    it('publishes a verified account only when ready and writes its events to its own prefix', async () => {
        const auth = Promise.withResolvers();
        mocks.executeAs.mockImplementation(
            respondTo('auth/user', () => auth.promise)
        );
        const opening = accountHub.addSession(credentials);
        const duplicate = accountHub.addSession(credentials);
        expect(accountHub.hasSecondarySessions).toBe(false);
        accountHub.switchToAccount('usr_secondary');
        expect(accountHub.viewMode).toBe('primary');

        auth.resolve(
            response({ id: 'usr_secondary', displayName: 'Secondary' })
        );
        await Promise.all([opening, duplicate]);
        expect(mocks.createSecondaryClient).toHaveBeenCalledTimes(1);
        accountHub.switchToAccount('usr_secondary');
        const selected = accountHub.selectedSecondary;
        const event = {
            type: 'friend-online',
            content: { userId: 'usr_friend' }
        };
        const primary = accountHub.primarySession;
        mocks.write.mockClear();
        selected._handleWsMessage(event);
        await Promise.resolve();
        expect(mocks.write.mock.calls[0][0]).toContain(
            'usrsecondary_feed_online_offline'
        );
        expect(accountHub.selectedFeedRevision).toBe(1);
        expect(accountHub.primarySession).toBe(primary);
        expect(primary.friendsCache.size).toBe(0);

        accountHub.removeSession('usr_secondary');
        selected._handleWsMessage(event);
        expect(mocks.write).toHaveBeenCalledTimes(1);
        expect(accountHub.viewMode).toBe('primary');
        expect(accountHub.hasSecondarySessions).toBe(false);
    });

    it('decrypts only after cookie failure and rejects an unexpected identity before writing', async () => {
        const unlock = vi.fn(async () => 'decoded');
        mocks.executeAs.mockImplementation(
            respondTo('auth/user', (_url, options) => {
                if (!options.headers?.Authorization) return response({}, 401);
                expect(options.headers.Authorization).toBe(
                    `Basic ${btoa('secondary:decoded')}`
                );
                return response({ id: 'usr_someone_else' });
            })
        );

        await expect(
            accountHub.addSession(credentials, unlock)
        ).rejects.toThrow('login failed');
        expect(unlock).toHaveBeenCalledWith(credentials.loginParams);
        expect(mocks.createSecondaryClient).toHaveBeenCalledTimes(2);
        expect(mocks.destroySecondaryClient).toHaveBeenCalledTimes(2);
        expect(mocks.write).not.toHaveBeenCalled();
        expect(accountHub.hasSecondarySessions).toBe(false);
    });

    it('uses the current presence event instead of stale location and state in its profile', async () => {
        mocks.executeAs.mockImplementation(
            respondTo('auth/user', () => response({ id: 'usr_secondary' }))
        );
        await accountHub.addSession(credentials);
        const session = accountHub.sessions.get('usr_secondary');

        session._handleWsMessage({
            type: 'friend-location',
            content: {
                userId: 'usr_friend',
                location: 'wrld_current:24',
                user: { id: 'usr_friend', state: 'offline', location: 'offline' }
            }
        });
        const friend = session.friendsCache.get('usr_friend');
        expect(friend.state).toBe('online');
        expect(friend.ref.location).toBe('wrld_current:24');
        expect(mocks.write.mock.lastCall[1]['@loc']).toBe('wrld_current:24');

        session._handleWsMessage({
            type: 'friend-active',
            content: { userId: 'usr_friend', user: { state: 'online', location: 'wrld_current:24' } }
        });
        expect(friend.state).toBe('active');
        expect(friend.ref.location).toBe('offline');
    });

    it('discards a late login after reset without tearing down the replacement client', async () => {
        const firstAuth = Promise.withResolvers();
        const firstRequestStarted = Promise.withResolvers();
        let firstClient;
        mocks.executeAs.mockImplementation((client, options) => {
            if (!options.url.endsWith('/auth/user')) return response([]);
            if (!firstClient) {
                firstClient = client;
                firstRequestStarted.resolve();
                return firstAuth.promise;
            }
            return response({ id: 'usr_secondary' });
        });
        const oldLogin = accountHub.addSession(credentials);
        const rejected = expect(oldLogin).rejects.toThrow(
            'Account session closed'
        );
        await firstRequestStarted.promise;
        accountHub.reset();
        accountHub.setPrimary('usr_primary', 'usrprimary');
        await accountHub.addSession(credentials);
        firstAuth.resolve(response({ id: 'usr_secondary' }));
        await rejected;

        const newClient = mocks.createSecondaryClient.mock.calls[1][0];
        expect(newClient).not.toBe(firstClient);
        expect(mocks.destroySecondaryClient).toHaveBeenCalledExactlyOnceWith(
            firstClient
        );
        expect(
            accountHub.secondarySessions.map(({ userId }) => userId)
        ).toEqual(['usr_secondary']);
    });
});
