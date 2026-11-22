import { ref } from 'vue';
import { beforeEach, describe, expect, test, vi } from 'vitest';

const { addFriendLogHistory, setFriendLogCurrent, queueFriendLogNoty } = vi.hoisted(() => ({
    addFriendLogHistory: vi.fn(), setFriendLogCurrent: vi.fn(), queueFriendLogNoty: vi.fn()
}));
const friendLog = new Map();
const friendLogTable = ref({ data: [] });

vi.mock('pinia', () => ({ storeToRefs: (store) => store }));
vi.mock('../../plugins/i18n', () => ({}));
vi.mock('../../services/database', () => ({ database: { addFriendLogHistory, setFriendLogCurrent } }));
vi.mock('../../api', () => ({}));
vi.mock('../../shared/utils', () => ({}));
vi.mock('../favoriteCoordinator', () => ({}));
vi.mock('../../stores/settings/appearance', () => ({}));
vi.mock('../../stores/friend', () => ({ useFriendStore: () => ({ friendLog, friendLogTable }) }));
vi.mock('../../stores/modal', () => ({}));
vi.mock('../../stores/notification', () => ({
    useNotificationStore: () => ({ queueFriendLogNoty, appendTrayNotificationEntry: vi.fn() })
}));
vi.mock('../../stores/sharedFeed', () => ({ useSharedFeedStore: () => ({ addEntry: vi.fn() }) }));
vi.mock('../../stores/ui', () => ({ useUiStore: () => ({ notifyMenu: vi.fn() }) }));
vi.mock('../../stores/user', () => ({}));
vi.mock('../searchIndexCoordinator', () => ({}));
vi.mock('../../services/config', () => ({ default: {} }));
vi.mock('../../services/watchState', () => ({ watchState: { isFriendsLoaded: true } }));

import { updateFriendship } from '../friendRelationshipCoordinator';

describe('friend trust history observations', () => {
    const id = 'usr_friend';

    beforeEach(() => {
        vi.clearAllMocks();
        friendLog.clear();
        friendLogTable.value.data = [];
        friendLog.set(id, { userId: id, displayName: 'Friend', trustLevel: 'Trusted User' });
    });

    test('keeps the verified rank when a partial cache entry only has the Visitor default', () => {
        updateFriendship({ id, displayName: 'New name', $trustLevel: 'Visitor', $trustLevelKnown: false });

        expect(friendLog.get(id).trustLevel).toBe('Trusted User');
        expect(setFriendLogCurrent).toHaveBeenCalledWith(expect.objectContaining({ trustLevel: 'Trusted User' }));
        expect(addFriendLogHistory.mock.calls.map(([entry]) => entry.type)).toEqual(['DisplayName']);
        expect(queueFriendLogNoty).toHaveBeenCalledTimes(1);
    });

    test('ignores lower observations and only records a new highest rank', () => {
        friendLog.get(id).trustLevel = 'Known User';
        updateFriendship({ id, displayName: 'Friend', $trustLevel: 'Visitor', $trustLevelKnown: true });
        updateFriendship({ id, displayName: 'Friend', $trustLevel: 'Known User', $trustLevelKnown: true });
        expect(friendLog.get(id).trustLevel).toBe('Known User');
        expect(addFriendLogHistory).not.toHaveBeenCalled();
        expect(queueFriendLogNoty).not.toHaveBeenCalled();
        expect(setFriendLogCurrent).not.toHaveBeenCalled();

        updateFriendship({ id, displayName: 'Friend', $trustLevel: 'Trusted User', $trustLevelKnown: true });
        expect(addFriendLogHistory).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
            type: 'TrustLevel', previousTrustLevel: 'Known User', trustLevel: 'Trusted User'
        }));
        expect(friendLog.get(id).trustLevel).toBe('Trusted User');
    });

    test('quietly establishes a previously unknown rank', () => {
        friendLog.get(id).trustLevel = '';

        updateFriendship({ id, displayName: 'Friend', $trustLevel: 'Known User', $trustLevelKnown: true });
        expect(addFriendLogHistory).not.toHaveBeenCalled();
        expect(setFriendLogCurrent).toHaveBeenCalledWith(expect.objectContaining({ trustLevel: 'Known User' }));
    });
});
