import { beforeEach, describe, expect, test, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    userStore: {
        currentUser: {
            id: 'usr_self',
            $locationTag: 'wrld_test:instance_1',
            $travelingToLocation: '',
            $online_for: 1000,
            $offline_for: null
        },
        cachedUsers: new Map(),
        setCurrentUserLocationAt: vi.fn(),
        setCurrentUserTravelingToTime: vi.fn(),
        applyUserDialogLocation: vi.fn()
    },
    gameStore: { isGameRunning: true },
    advancedSettingsStore: { gameLogDisabled: false },
    locationStore: {
        isLeavingInstance: false,
        setIsLeavingInstance: vi.fn(),
        setLastLocation: vi.fn(),
        setLastLocationDestination: vi.fn(),
        setLastLocationDestinationTime: vi.fn(),
        lastLocation: {
            date: 2000,
            location: 'wrld_test:instance_1',
            playerList: new Map()
        },
        lastLocationDestination: '',
        lastLocationDestinationTime: 0
    },
    instanceStore: {
        updateCurrentInstanceWorld: vi.fn(),
        getCurrentInstanceUserList: vi.fn(),
        applyWorldDialogInstances: vi.fn(),
        applyGroupDialogInstances: vi.fn()
    }
}));

vi.mock('../../shared/utils', () => ({
    getGroupName: vi.fn(),
    getWorldName: vi.fn(),
    isRealInstance: vi.fn(() => true),
    parseLocation: (tag) => ({ tag, isTraveling: false })
}));

vi.mock('../../services/database', () => ({
    database: {
        addGamelogJoinLeaveBulk: vi.fn().mockResolvedValue([]),
        updateGamelogLocationTimeToDatabase: vi.fn()
    }
}));
vi.mock('../../stores/settings/advanced', () => ({
    useAdvancedSettingsStore: () => mocks.advancedSettingsStore
}));
vi.mock('../../stores/gameLog', () => ({
    useGameLogStore: () => ({
        addGameLog: vi.fn(),
        resetLastMediaUrls: vi.fn()
    })
}));
vi.mock('../../stores/game', () => ({
    useGameStore: () => mocks.gameStore
}));
vi.mock('../../stores/friend', () => ({
    useFriendStore: () => ({ updateFriendLastSeen: vi.fn() })
}));
vi.mock('../../stores/instance', () => ({
    useInstanceStore: () => mocks.instanceStore
}));
vi.mock('../../stores/location', () => ({
    useLocationStore: () => mocks.locationStore
}));
vi.mock('../../stores/notification', () => ({
    useNotificationStore: () => ({})
}));
vi.mock('../../stores/photon', () => ({
    usePhotonStore: () => ({ resetLocationPhotonState: vi.fn() })
}));
vi.mock('../../stores/user', () => ({
    useUserStore: () => mocks.userStore
}));
vi.mock('../../stores/vr', () => ({
    useVrStore: () => ({ updateVRLastLocation: vi.fn() })
}));

import {
    runLastLocationResetFlow,
    runUpdateCurrentUserLocationFlow
} from '../locationCoordinator';
import { database } from '../../services/database';

describe('runUpdateCurrentUserLocationFlow', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.userStore.cachedUsers = new Map([
            ['usr_self', { id: 'usr_self' }]
        ]);
    });

    test('keeps the restored room arrival time on the current user', () => {
        runUpdateCurrentUserLocationFlow();

        expect(mocks.userStore.setCurrentUserLocationAt).toHaveBeenCalledWith(
            2000
        );
    });

    test('invalidates leave notifications before a slow room-history write completes', async () => {
        let finishWrite;
        vi.mocked(database.addGamelogJoinLeaveBulk).mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    finishWrite = resolve;
                })
        );
        const reset = runLastLocationResetFlow('2026-11-15T08:00:00Z');
        expect(mocks.locationStore.setIsLeavingInstance).toHaveBeenCalledWith(
            true
        );
        expect(mocks.locationStore.setLastLocation).not.toHaveBeenCalled();
        finishWrite([]);
        await reset;
        expect(mocks.locationStore.setLastLocation).toHaveBeenCalledWith(
            expect.objectContaining({ location: '' })
        );
    });
});
