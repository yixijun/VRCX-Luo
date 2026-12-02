import { describe, expect, test } from 'vitest';
import {
    isTrackedNonFriendRoomEvent,
    selectGameLogNotification
} from '../trackedNonFriendNotifications';

const entry = {
    type: 'OnPlayerJoined',
    userId: 'usr_tracked',
    location: 'wrld_room:12'
};
const room = {
    enabled: true,
    running: true,
    leaving: false,
    userId: 'usr_me',
    location: entry.location,
    friends: new Set(),
    tracked: new Set([entry.userId])
};

describe('tracked non-friend room alerts', () => {
    test.each(['OnPlayerJoined', 'OnPlayerLeft'])(
        'routes %s to VR when the standard filter would skip it',
        (type) => {
            const event = { ...entry, type };
            const tracked = isTrackedNonFriendRoomEvent(event, event.userId, room);
            expect(selectGameLogNotification(event, 'Friends', tracked)).toBe('tracked-vr');
            expect(selectGameLogNotification(event, 'Everyone', tracked)).toBe('standard');
        }
    );

    test.each([
        { enabled: false },
        { running: false },
        { leaving: true },
        { location: 'wrld_other:42' },
        { userId: entry.userId },
        { tracked: new Set() },
        { friends: new Set([entry.userId]) }
    ])('ignores ineligible room events: %o', (change) => {
        expect(isTrackedNonFriendRoomEvent(entry, entry.userId, { ...room, ...change })).toBe(false);
    });

    test('requires a player ID from the live log and ignores status changes', () => {
        expect(isTrackedNonFriendRoomEvent(entry, '', room)).toBe(false);
        expect(isTrackedNonFriendRoomEvent(entry, 'usr_someone_else', room)).toBe(false);
        expect(isTrackedNonFriendRoomEvent({ ...entry, type: 'Status' }, entry.userId, room)).toBe(false);
    });
});
