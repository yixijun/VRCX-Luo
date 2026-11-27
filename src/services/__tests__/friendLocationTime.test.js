import { describe, expect, it, vi } from 'vitest';
import {
    applyRoomPlayerArrival,
    createFriendLocationTimeTracker,
    recordRoomPlayerDeparture
} from '../friendLocationTime';

describe('friend room timers', () => {
    it('preserves an earlier arrival on first sight, then resets on a same-room rejoin', () => {
        const room = { location: 'wrld_room:1' };
        const ref = {
            id: 'usr_friend',
            location: room.location,
            $location_at: 1000
        };
        applyRoomPlayerArrival(room, ref, ref.id, 2000, true);
        expect(ref.$location_at).toBe(1000);
        recordRoomPlayerDeparture(room, ref.id);
        applyRoomPlayerArrival(room, ref, ref.id, 3000, true);
        expect(ref.$location_at).toBe(3000);
        applyRoomPlayerArrival(room, ref, ref.id, 4000, true);
        expect(ref.$location_at).toBe(3000);
    });

    it('restores a persisted timer and saves it for the next restart without repeated writes', async () => {
        const save = vi.fn();
        const onRestore = vi.fn();
        const ref = {
            id: 'usr_friend',
            location: 'private',
            $location_at: 5000
        };
        const track = createFriendLocationTimeTracker({
            load: async () => 1000,
            save,
            isCurrent: () => true,
            onRestore,
            onError: vi.fn()
        });
        await track(ref, true);
        await track(ref, true);
        expect(ref.$location_at).toBe(1000);
        expect(save).toHaveBeenCalledExactlyOnceWith(ref.id, 'private', 1000);
        expect(onRestore).toHaveBeenCalledOnce();
    });

    it('does not overwrite a saved visit with a partial offline profile during startup', async () => {
        const load = vi.fn(async () => 1000);
        const save = vi.fn();
        const ref = {
            id: 'usr_friend',
            location: 'offline',
            $location_at: 5000
        };
        const track = createFriendLocationTimeTracker({
            load,
            save,
            isCurrent: () => true,
            onRestore: vi.fn(),
            onError: vi.fn()
        });
        await track(ref, true);
        expect(save).not.toHaveBeenCalled();
        ref.location = 'wrld_room:1';
        await track(ref, true);
        expect(load).toHaveBeenCalledOnce();
        expect(ref.$location_at).toBe(1000);
    });

    it.each(['rejoin', 'location', 'account'])(
        'does not let a late restore overwrite a newer %s',
        async (change) => {
            let resolve;
            let current = true;
            const load = () =>
                new Promise((done) => {
                    resolve = done;
                });
            const save = vi.fn();
            const ref = {
                id: 'usr_friend',
                location: 'wrld_room:1',
                $location_at: 5000
            };
            const track = createFriendLocationTimeTracker({
                load,
                save,
                isCurrent: () => current,
                onRestore: vi.fn(),
                onError: vi.fn()
            });
            const restoring = track(ref, true);
            if (change === 'account') current = false;
            else {
                ref.$location_at = 6000;
                if (change === 'location') ref.location = 'wrld_other:2';
                await track(ref);
            }
            resolve(1000);
            await restoring;
            expect(ref.$location_at).toBe(change === 'account' ? 5000 : 6000);
            expect(save).toHaveBeenCalledTimes(change === 'account' ? 0 : 1);
        }
    );
});
