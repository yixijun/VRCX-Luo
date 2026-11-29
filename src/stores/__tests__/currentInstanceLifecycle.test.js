import { beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises } from '@vue/test-utils';

const mocks = vi.hoisted(() => ({
    locationStore: { lastLocation: { location: '', playerList: new Map() } },
    userStore: {
        currentUser: { id: 'usr_self' },
        cachedUsers: new Map(),
        cachedProfiles: new Map()
    },
    photonStore: {
        photonLobbyCurrent: new Map(),
        photonLobbyMaster: 0,
        photonLobbyJointime: new Map()
    },
    getWorld: vi.fn(),
    fetch: vi.fn(),
    getInstance: vi.fn(),
    checkVRChatCache: vi.fn()
}));

vi.mock('../../api', () => ({
    worldRequest: { getWorld: mocks.getWorld },
    instanceRequest: { getInstance: mocks.getInstance },
    queryRequest: { fetch: mocks.fetch },
    userRequest: {}
}));
vi.mock('../../services/config', () => ({
    default: {
        getBool: vi.fn().mockResolvedValue(true),
        getString: vi.fn().mockResolvedValue(null)
    }
}));
vi.mock('../../services/database', () => ({ database: {} }));
vi.mock('../../services/watchState', () => ({ watchState: { isLoggedIn: false } }));
vi.mock('../../shared/utils/resolveRef', () => ({ resolveRef: vi.fn() }));
vi.mock('../../shared/utils', () => ({
    checkVRChatCache: mocks.checkVRChatCache,
    getAvailablePlatforms: () => ({ isPC: true, isQuest: false, isIos: false }),
    getBundleDateSize: vi.fn(),
    isRealInstance: (tag) => Boolean(tag?.includes(':')),
    parseLocation: (tag) => {
        const [worldId, instanceId] = tag.split(':');
        return { tag, worldId, instanceId, isRealInstance: Boolean(instanceId) };
    }
}));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));

import { useGameStore } from '../game';

const roomTag = 'wrld_example:123';
const worldRef = { id: 'wrld_example', unityPackages: [], tags: [] };
const instanceRef = { id: roomTag };

let useInstanceStore;
let gameStore;
let instanceStore;

beforeAll(async () => {
    const dependencies = {
        'settings/appearance': 'useAppearanceSettingsStore',
        friend: 'useFriendStore',
        group: 'useGroupStore',
        location: 'useLocationStore',
        notification: 'useNotificationStore',
        photon: 'usePhotonStore',
        sharedFeed: 'useSharedFeedStore',
        ui: 'useUiStore',
        user: 'useUserStore',
        world: 'useWorldStore'
    };
    for (const [module, name] of Object.entries(dependencies)) {
        vi.doMock(`../${module}`, () => ({ [name]: () => mocks[`${module}Store`] ?? {} }));
    }
    ({ useInstanceStore } = await import('../instance'));
});

beforeEach(() => {
    vi.resetAllMocks();
    mocks.locationStore.lastLocation.location = roomTag;
    mocks.locationStore.lastLocation.playerList.clear();
    mocks.getWorld.mockResolvedValue({ ref: worldRef });
    mocks.getInstance.mockResolvedValue({ ref: instanceRef });
    mocks.checkVRChatCache.mockResolvedValue({ Item1: 0 });
    setActivePinia(createPinia());
    gameStore = useGameStore();
    gameStore.setIsGameRunning(true);
    instanceStore = useInstanceStore();
});

describe('current instance lifecycle', () => {
    test('clears the live room immediately when the game stops', async () => {
        instanceStore.updateCurrentInstanceWorld();
        await flushPromises();
        expect(instanceStore.currentInstanceWorld.ref).toEqual(worldRef);
        expect(instanceStore.currentInstanceWorld.instance).toEqual(instanceRef);
        mocks.locationStore.lastLocation.playerList.set('usr_player', {
            userId: 'usr_player',
            displayName: 'Player',
            joinTime: 1234
        });
        instanceStore.getCurrentInstanceUserList();
        expect(instanceStore.currentInstanceUsersData).toHaveLength(1);
        instanceStore.instanceJoinHistory.set(roomTag, 1234);

        gameStore.setIsGameRunning(false);

        expect(instanceStore.currentInstanceLocation).toEqual({});
        expect(instanceStore.currentInstanceWorld.ref).toEqual({});
        expect(instanceStore.currentInstanceWorld.instance).toEqual({});
        expect(instanceStore.currentInstanceUsersData).toEqual([]);
        expect(instanceStore.instanceJoinHistory.get(roomTag)).toBe(1234);

        // The location coordinator may still be persisting the previous visit.
        instanceStore.updateCurrentInstanceWorld();
        expect(mocks.getWorld).toHaveBeenCalledOnce();
        expect(instanceStore.currentInstanceLocation).toEqual({});
    });

    test('discards in-flight world and instance responses after leaving the room', async () => {
        instanceStore.updateCurrentInstanceWorld();
        mocks.locationStore.lastLocation.location = '';
        instanceStore.updateCurrentInstanceWorld();
        await flushPromises();

        expect(instanceStore.currentInstanceLocation).toEqual({});
        expect(instanceStore.currentInstanceWorld.ref).toEqual({});
        expect(instanceStore.currentInstanceWorld.instance).toEqual({});
    });

    test('discards a pending refresh and cache result after shutdown', async () => {
        const { promise: cache, resolve: finishCache } = Promise.withResolvers();
        mocks.checkVRChatCache.mockReturnValueOnce(cache);
        instanceStore.updateCurrentInstanceWorld();
        await flushPromises();
        expect(mocks.checkVRChatCache).toHaveBeenCalledOnce();

        mocks.fetch.mockResolvedValueOnce({ ref: worldRef });
        instanceStore.updateCurrentInstanceWorld();
        gameStore.setIsGameRunning(false);
        finishCache({ Item1: 2 * 1048576 });
        await flushPromises();

        expect(instanceStore.currentInstanceWorld.ref).toEqual({});
        expect(instanceStore.currentInstanceWorld.inCache).toBe(false);
        expect(instanceStore.currentInstanceWorld.cacheSize).toBe('');
    });
});
