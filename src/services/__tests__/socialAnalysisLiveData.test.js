import { expect, it, vi } from 'vitest';
import { readGroupAnnouncements, readPublicGroupDetails, readPublicWorldRooms } from '../socialAnalysisLiveData';
import { favoriteAvatarIds, projectAnalysisAccountData, readAnalysisCurrentRoom } from '../socialAnalysisAccountData';
import { createAnalysisEntities, redactAnalysisQuestion } from '../socialAnalysisSnapshot';
import { analysisDay } from '../socialAnalysisDates';
import { projectAnalysisGameSessions } from '../socialAnalysisGameSessions';

const { getWorld, getGroupPosts, groupSearch, getGroup, getGroupCalendar, getGroupInstances } = vi.hoisted(() => ({
    getWorld: vi.fn(),
    getGroupPosts: vi.fn(),
    groupSearch: vi.fn(),
    getGroup: vi.fn(),
    getGroupCalendar: vi.fn(),
    getGroupInstances: vi.fn()
}));
vi.mock('../../api/world', () => ({ default: { getWorld } }));
vi.mock('../../api/group', () => ({ default: { getGroupPosts, groupSearch, getGroup, getGroupCalendar, getGroupInstances } }));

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

it('confirms public groups and filters their activities before exposing a discovery result', async () => {
    groupSearch.mockResolvedValue({ json: [{ id: 'grp_public' }, { id: 'grp_private' }] });
    getGroup.mockImplementation(async ({ groupId }) => ({ json: {
        id: groupId, name: 'Group name', privacy: groupId === 'grp_public' ? 'default' : 'private',
        languages: ['zho'], memberCount: 51, description: 'public description', membershipStatus: 'member',
        bannerUrl: 'https://files.vrchat.cloud/group.png?secret=x'
    } }));
    const startsAt = new Date(Date.now() + 60_000).toISOString();
    getGroupCalendar.mockResolvedValue({ json: { results: [
        { ownerId: 'grp_public', id: 'public-event', title: 'Public meetup', startsAt, accessType: 'public' },
        { ownerId: 'grp_public', id: 'restricted-event', title: 'Members only', startsAt, accessType: 'public', roleIds: ['restricted-role'] }
    ] } });
    getGroupInstances.mockResolvedValue({ json: { instances: [
        { location: 'wrld_public:public-room~group(grp_public)~groupAccessType(public)~region(jp)', userCount: 9 },
        { location: 'wrld_public:private-room~group(grp_public)~groupAccessType(plus)', userCount: 4 }
    ] } });
    const result = await readPublicGroupDetails({ search: '中文', language: 'zh-CN', withActivity: true }, {
        assertActive: vi.fn(), redact: (value) => value, registerGroup: () => 'group_key',
        registerEvent: () => 'event_key', registerRoom: () => 'room_key'
    });
    expect(result.groups).toHaveLength(1);
    expect(result.groups[0]).toMatchObject({
        bannerUrl: 'https://files.vrchat.cloud/group.png',
        languages: ['zho'],
        memberCount: 51,
        activity: { events: [{ eventKey: 'event_key', title: 'Public meetup' }], rooms: [{ roomKey: 'room_key', occupants: 9 }] }
    });
    expect(getGroupCalendar).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(result)).not.toMatch(/Members only|membershipStatus|private-room|public-room|grp_|secret=x/);
});

it('reuses collection and avatar keys across joins and checks usage beyond the displayed history sample', () => {
    const registry = createAnalysisEntities();
    const favoriteGroups = { ready: true, rows: [
        { kind: 2, storage: 0, key: 'cloud-slug', label: 'Remote folder', count: 1, capacity: 25, entries: [{ id: 'avtr_often' }] },
        { kind: 2, storage: 1, key: 'local-slug', label: 'Local folder', count: 2, capacity: null, entries: [{ id: 'avtr_often' }, { id: 'avtr_unknown' }] }
    ] };
    expect(favoriteAvatarIds(favoriteGroups)).toEqual(['avtr_often', 'avtr_unknown']);
    const { tables } = projectAnalysisAccountData({
        favoriteGroups, avatarUsage: [], usedFavoriteAvatars: new Set(['avtr_often'])
    }, { favoriteGroups: true, favoriteEntries: true, avatarUsage: true }, registry);
    const [[first], [second]] = tables.favorite_groups;
    const known = registry.entity('avatar', 'avtr_often');
    expect(tables.favorite_entries).toEqual([
        [first, null, known, null, 1],
        [second, null, known, null, 1],
        [second, null, registry.entity('avatar', 'avtr_unknown'), null, 0]
    ]);
    expect(JSON.stringify(tables)).not.toMatch(/folder|slug|avtr_/);
});

it('matches playback only to the active logged room visit, retaining titles and URLs locally', () => {
    const from = new Date(2026, 10, 24);
    const to = new Date(2026, 10, 25);
    const at = (minute) => new Date(+from + minute * 60_000).toISOString();
    const tag = 'wrld_fixture:private-fixture~hidden(usr_owner)';
    const nextTag = 'wrld_next:second-room';
    const registry = createAnalysisEntities();
    const projected = projectAnalysisGameSessions({
        locations: [[1, at(-30), tag, 'wrld_fixture', 'Secret world', 60 * 60_000],
            [2, at(45), nextTag, 'wrld_next', 'Next world', 15 * 60_000]],
        events: [[0, 1, at(2), tag], [1, 1, at(3), tag, 'Local video', 'https://example.org/video'],
            [1, 2, at(40), tag, 'Outside the visit', 'https://example.org/other']]
    }, { from: from.toISOString(), to: to.toISOString() }, registry);
    const [[visit, , day, period, order, minutes, carry]] = projected.sessions;
    expect([day, period, order, minutes, carry]).toEqual(['2026-11-24', 0, 1, 30, 1]);
    const [[,, , portal, none], [linked, , eventOrder, playback, media]] = projected.events;
    expect([portal, none, linked, eventOrder, playback, projected.skipped]).toEqual([0, null, visit, 2, 1, 1]);
    expect(registry.media.get(media)).toMatchObject({ label: 'Local video', url: 'https://example.org/video' });
    expect(JSON.stringify(projected)).not.toMatch(/Local video|example.org|private-fixture|Secret world/);
});
