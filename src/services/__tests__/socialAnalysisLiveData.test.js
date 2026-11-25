import { expect, it, vi } from 'vitest';
import { readGroupAnnouncements, readPublicWorldRooms } from '../socialAnalysisLiveData';
import { projectAnalysisAccountData, readAnalysisCurrentRoom } from '../socialAnalysisAccountData';
import { createAnalysisEntities, redactAnalysisQuestion } from '../socialAnalysisSnapshot';
import { analysisDay } from '../socialAnalysisDates';

const { getWorld, getGroupPosts } = vi.hoisted(() => ({
    getWorld: vi.fn(),
    getGroupPosts: vi.fn()
}));
vi.mock('../../api/world', () => ({ default: { getWorld } }));
vi.mock('../../api/group', () => ({ default: { getGroupPosts } }));

it('samples confirmed local room counts and keeps account names and IDs outside snapshot rows', () => {
    const tag = 'wrld_known:1122~private(usr_self)~region(jp)';
    const now = Date.now();
    const sample = {
        gameRunning: true,
        currentTag: tag,
        userId: 'usr_self',
        friendIds: new Set(['usr_friend']),
        lastLocation: {
            name: 'Private world name',
            location: tag,
            date: now - 125_000,
            playerList: new Map([['usr_self', {}], ['usr_friend', {}]]),
            friendList: new Map([['usr_friend', {}]])
        }
    };
    expect(readAnalysisCurrentRoom({ ...sample, leaving: true }, now).status)
        .toBe('room_not_verified');
    expect(readAnalysisCurrentRoom({ ...sample, userId: 'usr_other' }, now).status)
        .toBe('room_not_verified');
    const registry = createAnalysisEntities();
    const data = projectAnalysisAccountData({
        currentRoom: readAnalysisCurrentRoom(sample, now),
        avatarUsage: [['avtr_known', new Date(now).toISOString(), 125_000, 'Private model name']],
        favoriteGroups: {
            ready: true,
            rows: [{ kind: 2, storage: 1, key: 'Private group name', label: 'Private group name', count: 4, capacity: null }]
        }
    }, { currentRoom: true, avatarUsage: true, favoriteGroups: true }, registry);
    const { current_room, avatar_usage, favorite_groups } = data.tables;
    expect(current_room).toEqual([[expect.stringMatching(/^world_/), 4, 2, 1, 2]]);
    expect(avatar_usage).toEqual([[expect.stringMatching(/^avatar_/), analysisDay(now), 2]]);
    expect(favorite_groups).toEqual([[expect.stringMatching(/^collection_/), 2, 1, 4, null]]);
    expect(registry.locationWorlds.get(current_room[0][0]).label).toBe('Private world name');
    expect(JSON.stringify(data)).not.toMatch(/Private|usr_|wrld_|avtr_|1122/);
});

it('returns joinable public samples with opaque room keys and rejects restricted instance tags', async () => {
    getWorld.mockResolvedValueOnce({ json: {
        id: 'wrld_fixture',
        name: 'Public fixture',
        releaseStatus: 'public',
        capacity: 25,
        instances: [
            ['public-example~region(jp)', 12],
            ['group-example~group(grp_secret)~groupAccessType(public)~region(eu)', 8],
            ['full-example', 25],
            ['unknown-example', null],
            ['private-example~private(usr_secret)', 9],
            ['age-example~ageGate', 5],
            ['restricted-example~group(grp_secret)~groupAccessType(plus)', 3],
            ['future-modifier~unknown', 2]
        ]
    } });
    const registered = new Map();
    const result = await readPublicWorldRooms({ id: 'wrld_fixture', availableOnly: true }, {
        assertActive: vi.fn(),
        registerWorld: () => 'world_fixture',
        registerRoom(tag) {
            const key = `room_${registered.size}`;
            registered.set(key, tag);
            return key;
        }
    });
    expect(result.rooms).toEqual([
        { roomKey: 'room_0', access: 'public', region: 'jp', occupants: 12, capacity: 25, hasSpace: true },
        { roomKey: 'room_1', access: 'group_public', region: 'eu', occupants: 8, capacity: 25, hasSpace: true }
    ]);
    expect(registered.size).toBe(2);
    expect(JSON.stringify(result)).not.toMatch(/example|grp_secret|usr_secret|wrld_fixture/);
});

it('enforces announcement visibility before forwarding content and reports failed group pages', async () => {
    const createdAt = new Date().toISOString();
    const fixture = { json: { posts: [
        { title: 'Welcome', text: 'See https://example.com/invite and usr_private', visibility: 'public', createdAt },
        { title: 'Member post', text: 'Members only', visibility: 'group', createdAt },
        { title: 'Unknown', text: 'Unknown visibility', createdAt }
    ], total: 3 } };
    const groups = new Map([['grp_test', { name: 'Private group name' }], ['grp_error', {}]]);
    getGroupPosts.mockImplementation(async ({ groupId }) => {
        if (groupId === 'grp_error') throw new Error('network');
        return fixture;
    });
    const registry = createAnalysisEntities();
    const source = {
        assertActive: vi.fn(),
        getGroups: () => ({ ready: true, groups }),
        registerGroup: (id, label) => registry.entity('group', id, label),
        redact: (text) => redactAnalysisQuestion(text, registry)
    };
    const cloud = await readGroupAnnouncements({}, { ...source, local: false });
    expect(cloud.announcements).toHaveLength(1);
    expect(cloud.announcements[0].text).toBe('See [redacted] and [redacted]');
    expect(cloud.coverage).toMatchObject({ status: 'partial', scannedGroups: 1, requestedGroups: 2 });
    const local = await readGroupAnnouncements({ groupId: 'grp_test' }, { ...source, local: true });
    expect(local.announcements.map(({ title }) => title)).toEqual(['Welcome', 'Member post']);
});
