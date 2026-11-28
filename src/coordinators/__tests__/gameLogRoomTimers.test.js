import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

let addGameLogEntry;
let addGameLogEvent;
let tryLoadPlayerList;
let store;
const track = vi.fn();
const getCurrentRoomLogs = vi.fn();
const listPending = vi.fn();
const getGameLogDatabase = vi.fn();
const snapshotValues = new Map();

beforeAll(async () => {
    const storeModules = {
        friend: 'useFriendStore',
        game: 'useGameStore',
        gameLog: 'useGameLogStore',
        gallery: 'useGalleryStore',
        instance: 'useInstanceStore',
        location: 'useLocationStore',
        modal: 'useModalStore',
        notification: 'useNotificationStore',
        photon: 'usePhotonStore',
        sharedFeed: 'useSharedFeedStore',
        user: 'useUserStore',
        vr: 'useVrStore',
        vrcx: 'useVrcxStore',
        manualRelations: 'useManualRelationsStore',
        'settings/advanced': 'useAdvancedSettingsStore',
        'settings/general': 'useGeneralSettingsStore'
    };
    for (const [module, name] of Object.entries(storeModules)) {
        vi.doMock(`../../stores/${module}`, () => ({ [name]: () => store }));
    }
    vi.doMock('../../shared/utils', () => ({
        createJoinLeaveEntry: (
            type,
            dt,
            displayName,
            location,
            userId,
            time
        ) => ({ type, created_at: dt, displayName, location, userId, time }),
        createLocationEntry: vi.fn(),
        createPortalSpawnEntry: vi.fn(),
        createResourceLoadEntry: vi.fn(),
        findUserByDisplayName: vi.fn(),
        parseLocation: vi.fn(),
        parseInventoryFromUrl: vi.fn(),
        parsePrintFromUrl: vi.fn(),
        replaceBioSymbols: (value) => value,
        getGroupName: vi.fn()
    }));
    vi.doMock('../../services/database', () => ({
        database: {
            addGamelogJoinLeaveToDatabase: vi.fn(),
            getGamelogDatabase: (...args) => getGameLogDatabase(...args)
        }
    }));
    getGameLogDatabase.mockResolvedValue([
        {
            type: 'Location',
            created_at: new Date(500).toISOString(),
            location: 'wrld_room:1',
            worldName: 'Room'
        },
        {
            type: 'OnPlayerJoined',
            created_at: new Date(2000).toISOString(),
            userId: 'usr_friend',
            displayName: 'Friend'
        },
        {
            type: 'OnPlayerLeft',
            created_at: new Date(3000).toISOString(),
            userId: 'usr_friend',
            displayName: 'Friend'
        }
    ]);
    vi.doMock('../../services/database/gameLogArchiveProjection', () => ({
        projectArchivedGameLog: vi.fn()
    }));
    vi.doMock('../../services/accountHub.js', () => ({
        accountHub: {
            primarySession: { userId: 'usr_self', databaseScope: 'test' }
        }
    }));
    vi.doMock('../locationCoordinator', () => ({
        runLastLocationResetFlow: vi.fn(),
        runUpdateCurrentUserLocationFlow: vi.fn()
    }));
    vi.doMock('../friendLocationCoordinator', () => ({
        trackFriendLocationTime: track
    }));
    vi.doMock('../../services/gameLog.js', () => ({
        default: {
            enqueueDrain: (fn) => fn(),
            getCurrentRoomLogs,
            listPending,
            parseRawGameLog: (dt, type) => ({ dt, type }),
            markProcessed: vi.fn()
        }
    }));
    vi.doMock('../../api', () => ({
        userRequest: { getUser: vi.fn(), getPublicProfile: vi.fn() }
    }));
    vi.doMock('../../services/watchState', () => ({
        watchState: { isLoggedIn: true }
    }));
    vi.doMock('../../plugins/i18n', () => ({
        i18n: { global: { t: (key) => key } }
    }));
    vi.doMock('../../services/appConfig', () => ({
        AppDebug: {},
        logWebRequest: vi.fn()
    }));
    vi.doMock('../../services/toastAdapter', () => ({ toast: {} }));
    vi.doMock('../../services/config', () => ({
        default: {
            getObject: vi.fn(
                async (key, fallback) => snapshotValues.get(key) ?? fallback
            ),
            setObject: vi.fn(async (key, value) =>
                snapshotValues.set(key, value)
            ),
            remove: vi.fn(async (key) => snapshotValues.delete(key))
        }
    }));
    ({ addGameLogEntry, addGameLogEvent, tryLoadPlayerList } =
        await import('../gameLogCoordinator'));
});

beforeEach(() => {
    vi.clearAllMocks();
    snapshotValues.clear();
    getGameLogDatabase.mockResolvedValue([]);
    store = {
        currentUser: { id: 'usr_self' },
        cachedUsers: new Map(),
        cachedProfiles: new Map(),
        friends: new Map([['usr_friend', {}]]),
        lastLocation: {
            location: 'wrld_room:1',
            date: 500,
            playerList: new Map(),
            friendList: new Map()
        },
        state: { lastLocationAvatarList: new Map() },
        photonLobbyAvatars: new Map(),
        isGameRunning: true,
        gameLogDisabled: false,
        updateFriendLastSeen: vi.fn(),
        updateVRLastLocation: vi.fn(),
        getCurrentInstanceUserList: vi.fn(),
        addEntry: vi.fn(),
        queueGameLogNoty: vi.fn(),
        addGameLog: vi.fn(),
        setLastLocation: (value) => {
            store.lastLocation = value;
        },
        setIsLeavingInstance: vi.fn(),
        updateCurrentInstanceWorld: vi.fn(),
        applyUserDialogLocation: vi.fn(),
        applyWorldDialogInstances: vi.fn(),
        applyGroupDialogInstances: vi.fn()
    };
    store.cachedUsers.set('usr_friend', {
        id: 'usr_friend',
        location: 'wrld_room:1',
        $location_at: 1000,
        displayName: 'Friend'
    });
});

const event = (type, time) => ({
    type,
    dt: new Date(time).toISOString(),
    userId: 'usr_friend',
    displayName: 'Friend'
});

describe('room timer event integration', () => {
    it('resets the cached friend timer after an observed leave and rejoin of the same room', async () => {
        await addGameLogEntry(event('player-joined', 2000), 'wrld_room:1');
        expect(store.cachedUsers.get('usr_friend').$location_at).toBe(1000);
        await addGameLogEntry(event('player-left', 3000), 'wrld_room:1');
        await addGameLogEntry(event('player-joined', 4000), 'wrld_room:1');
        expect(store.cachedUsers.get('usr_friend').$location_at).toBe(4000);
        expect(store.lastLocation.playerList.get('usr_friend').joinTime).toBe(
            4000
        );
        expect(track).toHaveBeenLastCalledWith(
            store.cachedUsers.get('usr_friend')
        );
    });

    it('replays rejoining and keeps departed players known when restoring the current room', async () => {
        const dt = new Date().toISOString();
        listPending
            .mockResolvedValueOnce([
                {
                    source: 'log',
                    liveRun: 'run',
                    payload: JSON.stringify([1, dt, 'noop'])
                }
            ])
            .mockResolvedValue([]);
        await addGameLogEvent(
            JSON.stringify({
                live: true,
                owner: 'usr_self',
                source: 'log',
                run: 'run'
            })
        );
        getCurrentRoomLogs.mockResolvedValue({
            source: 'log',
            logs: [
                {
                    type: 'location',
                    dt: new Date(500).toISOString(),
                    location: 'wrld_room:1',
                    worldName: 'Room'
                },
                event('player-joined', 2000),
                event('player-left', 3000)
            ]
        });
        await tryLoadPlayerList();
        await addGameLogEntry(event('player-joined', 4000), 'wrld_room:1');
        expect(store.cachedUsers.get('usr_friend').$location_at).toBe(4000);
    });

    it('restores the device snapshot when the switched account has no journal rows', async () => {
        snapshotValues.set('VRCX_currentRoomSnapshot', {
            ownerUserId: 'usr_old_account',
            location: 'wrld_room:1',
            worldName: 'Room',
            date: 500,
            savedAt: 500,
            players: [
                { userId: 'usr_friend', displayName: 'Friend', joinTime: 2000 }
            ]
        });
        getCurrentRoomLogs.mockResolvedValue(null);
        await tryLoadPlayerList();
        expect(store.lastLocation.location).toBe('wrld_room:1');
        expect(store.lastLocation.playerList.has('usr_friend')).toBe(true);
        expect(store.lastLocation.playerList.has('usr_self')).toBe(true);
        expect(store.cachedUsers.get('usr_friend').$location_at).toBe(2000);
    });
});
