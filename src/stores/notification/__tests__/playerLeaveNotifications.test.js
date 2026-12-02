import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import {
    createPlayerLeaveNotifications,
    PLAYER_LEAVE_TYPES
} from '../playerLeaveNotifications';

describe('player leave notifications', () => {
    let room, notify, queue;
    const entry = {
        type: 'OnPlayerLeft',
        userId: 'usr_friend',
        location: 'wrld_room:1'
    };
    beforeEach(() => {
        vi.useFakeTimers();
        room = {
            location: entry.location,
            date: 1000,
            leaving: false,
            running: true,
            userId: 'usr_self'
        };
        notify = vi.fn();
        queue = createPlayerLeaveNotifications({
            getContext: () => ({ ...room }),
            notify
        });
    });
    afterEach(() => vi.useRealTimers());

    test('reports a friend leaving while we stay in the room', () => {
        queue(entry);
        expect(notify).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1500);
        expect(notify).toHaveBeenCalledExactlyOnceWith(
            entry,
            expect.any(Function)
        );
    });

    test('rechecks room identity after an asynchronous notification image download', () => {
        queue(entry);
        vi.advanceTimersByTime(1500);
        const shouldDisplay = notify.mock.calls[0][1];
        expect(shouldDisplay()).toBe(true);
        room.leaving = true;
        expect(shouldDisplay()).toBe(false);
    });

    test.each(['OnPlayerLeft', 'BlockedOnPlayerLeft', 'MutedOnPlayerLeft'])(
        'drops %s when our own departure follows remote leave events',
        (type) => {
            expect(PLAYER_LEAVE_TYPES.has(type)).toBe(true);
            queue({ ...entry, type });
            room.leaving = true;
            vi.advanceTimersByTime(1500);
            expect(notify).not.toHaveBeenCalled();
        }
    );

    test.each([
        { running: false },
        { location: 'traveling' },
        { date: 2000 },
        { userId: 'usr_otherAccount' }
    ])(
        'drops pending notifications when room/session changes: %o',
        (change) => {
            queue(entry);
            Object.assign(room, change);
            vi.advanceTimersByTime(1500);
            expect(notify).not.toHaveBeenCalled();
        }
    );

    test('never reports ourselves or an event from a different room', () => {
        queue({ ...entry, userId: room.userId });
        queue({ ...entry, location: 'wrld_old:2' });
        room.leaving = true;
        queue(entry);
        vi.advanceTimersByTime(3000);
        expect(notify).not.toHaveBeenCalled();
    });
});
