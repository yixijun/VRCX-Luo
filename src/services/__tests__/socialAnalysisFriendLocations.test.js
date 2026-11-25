import { expect, it } from 'vitest';
import { readCurrentFriendLocation } from '../socialAnalysisFriendLocations';
import {
    createAnalysisEntities,
    createSocialAnalysisSnapshot
} from '../socialAnalysisSnapshot';

const room =
    'wrld_lobby:86753~hidden(usr_room_owner)~region(jp)&shortName=private-code';

it('distinguishes visible, hidden, traveling and web activity without using stale or destination data', () => {
    expect(
        readCurrentFriendLocation({ state: 'online', ref: { location: room } })
    ).toEqual({ state: 0, worldId: 'wrld_lobby', roomType: 1 });
    expect(
        readCurrentFriendLocation({
            state: 'online',
            ref: { location: 'private:private' }
        })
    ).toEqual({ state: 1 });
    expect(
        readCurrentFriendLocation({
            state: 'online',
            ref: { location: 'traveling', travelingToLocation: room }
        })
    ).toEqual({ state: 2 });
    expect(
        readCurrentFriendLocation({
            state: 'online',
            ref: { location: 'wrld_lobby' }
        })
    ).toEqual({ state: 3 });
    expect(
        readCurrentFriendLocation({ state: 'active', ref: { location: room } })
    ).toEqual({ state: 4 });
    expect(
        readCurrentFriendLocation({ state: 'offline', ref: { location: room } })
    ).toBeNull();
});

it('uses separate cloud keys and keeps the local labels out of the snapshot', () => {
    const registry = createAnalysisEntities((kind) =>
        kind === 'world' ? 'Local world name' : ''
    );
    const historyKey = registry.entity('world', 'wrld_lobby');
    const visible = readCurrentFriendLocation({
        state: 'online',
        ref: { location: room }
    });
    const source = {
        visits: [],
        encounters: [],
        friends: [],
        favorites: [],
        truncated: [],
        locations: {
            ready: true,
            rows: [
                ['usr_one', visible],
                ['usr_two', visible],
                ['usr_hidden', { state: 1 }]
            ]
        }
    };
    const options = {
        registry,
        range: { from: '2026-11-25T00:00:00Z', to: '2026-11-26T00:00:00Z' },
        enabled: { locations: true },
        friendIds: new Set(['usr_one', 'usr_two', 'usr_hidden'])
    };
    const cloud = createSocialAnalysisSnapshot(source, {
        ...options,
        mode: 'cloud'
    }).payload;
    const [[, first], [, second], hidden] = cloud.tables.friend_locations;
    expect(first).toMatch(/^world_[a-f0-9]{12}$/);
    expect(first).not.toBe(historyKey);
    expect(first).not.toBe(second);
    expect(hidden.slice(1)).toEqual([null, 1, null]);
    expect(registry.locationWorlds.get(first)).toMatchObject({
        label: 'Local world name'
    });
    expect(JSON.stringify(cloud)).not.toMatch(
        /wrld_lobby|Local world name|private-code|usr_room_owner|86753/
    );

    const local = createSocialAnalysisSnapshot(source, {
        ...options,
        mode: 'local'
    }).payload;
    expect(local.tables.friend_locations[0][1]).toBe(
        local.tables.friend_locations[1][1]
    );
});
