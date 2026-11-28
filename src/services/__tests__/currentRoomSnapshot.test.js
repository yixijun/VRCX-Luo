import { describe, expect, it, vi } from 'vitest';
import {
    clearCurrentRoomSnapshot,
    loadCurrentRoomSnapshot,
    normalizeSnapshot,
    saveCurrentRoomSnapshot
} from '../currentRoomSnapshot';

describe('current room snapshot', () => {
    it('normalizes persisted players and rejects incomplete snapshots', () => {
        expect(
            normalizeSnapshot({
                location: 'wrld_room:1',
                date: 1000,
                players: [
                    { userId: 'usr_a', joinTime: 2000 },
                    null,
                    { userId: '' }
                ]
            })
        ).toEqual({
            ownerUserId: '',
            location: 'wrld_room:1',
            worldName: '',
            date: 1000,
            savedAt: expect.any(Number),
            players: [{ userId: 'usr_a', joinTime: 2000 }]
        });
        expect(normalizeSnapshot({ location: '', date: 1000 })).toBeNull();
    });

    it('persists and reloads a device-level snapshot', async () => {
        const values = new Map();
        const config = {
            getObject: vi.fn(
                async (key, fallback) => values.get(key) ?? fallback
            ),
            setObject: vi.fn(async (key, value) => values.set(key, value)),
            remove: vi.fn(async (key) => values.delete(key))
        };
        await saveCurrentRoomSnapshot(config, {
            ownerUserId: 'usr_owner',
            location: 'wrld_room:1',
            worldName: 'Room',
            date: 1000,
            players: [{ userId: 'usr_friend', joinTime: 2000 }]
        });
        expect((await loadCurrentRoomSnapshot(config)).players[0].userId).toBe(
            'usr_friend'
        );
        await clearCurrentRoomSnapshot(config);
        expect(await loadCurrentRoomSnapshot(config)).toBeNull();
    });
});
