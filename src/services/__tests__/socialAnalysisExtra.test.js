import { afterEach, expect, it, vi } from 'vitest';
import { readAnalysisExtras } from '../socialAnalysisExtraSources';
import { createSocialAnalysisSnapshot } from '../socialAnalysisSnapshot';
import { projectPlayTimeline } from '../socialAnalysisExtra';

const requests = vi.hoisted(() => ({
    events: vi.fn(),
    rooms: vi.fn(),
    worlds: vi.fn()
}));
vi.mock('../../api/group', () => ({
    default: {
        discoverCalendarEvents: requests.events,
        getUsersGroupInstances: requests.rooms
    }
}));
vi.mock('../../api/world', () => ({ default: { getWorlds: requests.worlds } }));

const from = new Date(2026, 10, 24);
const to = new Date(2026, 10, 26);
const range = { from: from.toISOString(), to: to.toISOString() };
afterEach(() => vi.unstubAllGlobals());

it('projects public results, favorites and opt-in screenshot counts without names, paths or actual room IDs', async () => {
    const event = {
        id: 'cal_public_actual',
        ownerId: 'grp_actual',
        title: 'Public title',
        startsAt: new Date(2026, 10, 24, 20).toISOString(),
        category: 'music',
        accessType: 'public'
    };
    requests.events.mockResolvedValue({
        results: [event, { ...event, id: 'cal_restricted', roleIds: ['role'] }]
    });
    const room = {
        ownerId: 'grp_actual',
        worldId: 'wrld_world',
        location: 'wrld_world:99999~group(grp_actual)~groupAccessType(public)',
        userCount: 19
    };
    requests.rooms.mockResolvedValue({
        json: {
            instances: [
                room,
                { ...room, ageGate: true },
                {
                    ...room,
                    location:
                        'wrld_world:77777~group(grp_actual)~groupAccessType(plus)'
                }
            ]
        }
    });
    requests.worlds.mockResolvedValue({
        json: [
            {
                id: 'wrld_world',
                name: 'Actual world',
                releaseStatus: 'public',
                capacity: 40,
                occupants: 60,
                tags: [
                    'author_tag_music',
                    'author_tag_unstructured_private_text'
                ],
                unityPackages: [{ platform: 'android' }]
            }
        ]
    });
    vi.stubGlobal('AppApi', {
        ListScreenshotAlbum: async () =>
            JSON.stringify([
                {
                    id: 'private-photo',
                    fileName: 'VRChat_2026-11-24_17-00-00.png'
                }
            ]),
        GetScreenshotAlbumFavorites: async () =>
            JSON.stringify({ starredIds: ['private-photo'] })
    });
    const enabled = {
        discover: true,
        groupRooms: true,
        worldDirectory: true,
        album: true
    };
    const extra = await readAnalysisExtras(
        { range, worldSearch: 'music', enabled },
        {
            getGroups: () => ({
                ready: true,
                groups: new Map([['grp_actual', {}]])
            }),
            getFavoriteWorlds: () => ({ ready: true, ids: ['wrld_world'] }),
            getKnownWorlds: () => new Map()
        },
        () => {}
    );
    const source = {
        visits: [],
        encounters: [],
        friends: [],
        favorites: [],
        truncated: [],
        extra
    };
    const options = { accountId: 'self', range, enabled, friendIds: new Set() };
    const { payload, coverage } = createSocialAnalysisSnapshot(source, {
        ...options,
        mode: 'cloud'
    });
    expect(payload.tables.public_events).toHaveLength(1);
    expect(payload.tables.live_group_rooms).toHaveLength(1);
    expect(payload.tables.live_group_rooms[0][2]).toBe(2);
    expect(payload.tables.world_directory[0].slice(1)).toEqual([
        0, 1, 0, 40, 4, 32
    ]);
    expect(payload.tables.world_collection[0][0]).toBe(
        payload.tables.world_directory[0][0]
    );
    expect(coverage.worlds.status).toBe('bounded_sample');
    expect(payload.tables).not.toHaveProperty('screenshot_activity');
    expect(JSON.stringify(payload)).not.toMatch(
        /Actual world|Public title|grp_actual|wrld_world|cal_restricted|99999|private-photo/
    );
    expect(
        createSocialAnalysisSnapshot(source, { ...options, mode: 'local' })
            .payload.tables.screenshot_activity
    ).toEqual([['2026-11-24', 1, 1]]);
});

it('splits recorded playtime across midnight and leaves unknown duration out of totals', () => {
    const rows = projectPlayTimeline(
        [
            [new Date(2026, 10, 24, 23, 30).toISOString(), 60 * 60_000],
            [new Date(2026, 10, 25, 8).toISOString(), 0]
        ],
        range
    );
    expect(rows).toEqual([
        ['2026-11-24', 3, 1, 30, 0],
        ['2026-11-25', 0, 0, 30, 0],
        ['2026-11-25', 1, 1, 0, 1]
    ]);
});
