import { flushPromises, mount } from '@vue/test-utils';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { createI18n } from 'vue-i18n';
import en from '@/localization/en.json';
import zhCN from '@/localization/zh-CN.json';
import { watchState } from '@/services/watchState';
import { createSocialAnalysisHistory } from '@/services/socialAnalysisHistory';
import { takeAnalysisAlbumPhoto } from '@/services/socialAnalysisAlbum';
import { approveAnalysisAction, pendingAnalysisAction } from '@/services/socialAnalysisActions';
import SocialAnalysis from '../SocialAnalysis.vue';
import SocialAnalysisHistory from '../components/SocialAnalysisHistory.vue';

const mock = vi.hoisted(() => ({
    userId: 'usr_self',
    execute: vi.fn(),
    open: vi.fn(),
    query: vi.fn(),
    close: vi.fn(),
    send: vi.fn(),
    cancel: vi.fn(),
    showWorld: vi.fn(),
    showGroup: vi.fn(),
    getPublicWorld: vi.fn(),
    calendar: vi.fn(),
    following: vi.fn(),
    push: vi.fn(),
    confirm: vi.fn(),
    prepareAction: vi.fn(),
    launch: vi.fn()
}));

let modelSettings;
let deviceDatabase;
let friendStates;
vi.mock('@/stores/settings/advanced', () => ({
    useAdvancedSettingsStore: () => modelSettings
}));

vi.mock('@/services/sqlite', () => ({
    default: {
        hasPrimaryScope: true,
        scope: 'account-scope',
        forScope: (scope) =>
            scope === 'device-config'
                ? {
                      executeNonQuery: async (sql, params = {}) =>
                          Number(
                              deviceDatabase.prepare(sql).run(params).changes
                          ),
                      execute: async (receive, sql, params) => {
                          for (const row of deviceDatabase
                              .prepare(sql)
                              .all(params))
                              receive(Object.values(row));
                      }
                  }
                : { execute: mock.execute }
    }
}));
vi.mock('@/stores/modal', () => ({
    useModalStore: () => ({ confirm: mock.confirm })
}));
vi.mock('@/services/database', () => ({ dbVars: { userId: mock.userId } }));
vi.mock('@/stores/user', () => ({
    useUserStore: () =>
        reactive({
            currentUser: {
                id: mock.userId,
                displayName: 'Private Self',
                friends: ['usr_online', 'usr_offline', 'usr_web']
            },
            cachedUsers: new Map()
        })
}));
vi.mock('@/stores/world', () => ({
    useWorldStore: () => ({
        cachedWorlds: new Map([['wrld_fixture', { name: 'Secret World' }]])
    })
}));
vi.mock('@/stores/friend', () => ({
    useFriendStore: () => ({ friends: friendStates })
}));
vi.mock('@/stores/favorite', () => ({
    useFavoriteStore: () => ({ localWorldFavoritesList: [], favoriteWorlds: [] })
}));
vi.mock('@/api/world', () => ({ default: { getWorlds: vi.fn(), getWorld: mock.getPublicWorld } }));
vi.mock('@/api/instance', () => ({ default: { getInstanceShortName: vi.fn() } }));
vi.mock('@/services/socialAnalysisActionPlans', () => ({ prepareAnalysisAction: mock.prepareAction }));
vi.mock('@/stores/launch', () => ({ useLaunchStore: () => ({ showLaunchDialog: mock.launch }) }));
vi.mock('@/services/socialAnalysisMcp', () => ({
    analysisMcpState: { value: 'off' },
    analysisMcpConfiguration: vi.fn(),
    analysisMcpOptions: vi.fn(),
    startAnalysisMcp: vi.fn(),
    stopAnalysisMcp: vi.fn()
}));
vi.mock('@/stores/group', () => ({
    useGroupStore: () => ({
        currentUserGroupsInit: true,
        currentUserGroups: new Map([
            ['grp_fixture', { name: 'Club House', memberCount: 1247 }]
        ]),
        cachedGroups: new Map(),
        groupDialog: { visible: false, calendar: [] }
    })
}));
vi.mock('@/coordinators/groupCoordinator', () => ({
    showGroupDialog: mock.showGroup
}));
vi.mock('@/api/group', () => ({
    default: {
        getGroupCalendars: mock.calendar,
        getFollowingGroupCalendars: mock.following
    }
}));
vi.mock('@/coordinators/worldCoordinator', () => ({
    showWorldDialog: mock.showWorld
}));
vi.mock('@/coordinators/userCoordinator', () => ({ showUserDialog: vi.fn() }));
vi.mock('vue-router', () => ({
    onBeforeRouteLeave: vi.fn(),
    useRouter: () => ({ push: mock.push })
}));
vi.mock('@/plugins/router', () => ({ router: {} }));

function render(locale = 'en') {
    return mount(SocialAnalysis, {
        attachTo: document.body,
        global: {
            stubs: { SocialAnalysisMcpButton: true },
            plugins: [
                createI18n({ legacy: false, locale, messages: { en, 'zh-CN': zhCN } })
            ]
        }
    });
}

beforeEach(() => {
    vi.resetAllMocks();
    deviceDatabase = new DatabaseSync(':memory:');
    vi.setSystemTime(new Date('2026-11-24T12:00:00Z'));
    watchState.isLoggedIn = true;
    watchState.isFriendsLoaded = true;
    mock.calendar.mockResolvedValue({ results: [], hasNext: false });
    mock.following.mockResolvedValue({ results: [], hasNext: false });
    friendStates = new Map([
        [
            'usr_online',
            {
                name: 'Hidden Friend',
                state: 'online',
                ref: { location: 'private-room' }
            }
        ],
        ['usr_offline', { name: 'Offline Friend', state: 'offline' }],
        ['usr_web', { name: 'Web Friend', state: 'active' }],
        ['usr_secondary', { name: 'Another Account Friend', state: 'online' }]
    ]);
    modelSettings = reactive({
        translationApi: false,
        translationApiType: 'openai',
        translationApiEndpoint: 'https://gateway.example/v1',
        translationApiModel: 'mock-model',
        translationApiKey: 'mock-key',
        translationApiPrompt: 'TRANSLATION ONLY',
        claudeTranslationConfig: {
            endpoint: 'http://localhost:8032/v1',
            model: 'claude-model',
            key: 'claude-key'
        }
    });
    mock.execute.mockImplementation(async (receive, sql) => {
        if (!sql.includes('FROM gamelog_location')) return;
        receive([
            '2026-11-22T01:00:00.000Z',
            'raw-room-two',
            'wrld_fixture',
            'Secret World',
            60_000
        ]);
        receive([
            '2026-11-21T01:00:00.000Z',
            'raw-room-one',
            'wrld_fixture',
            'Secret World',
            60_000
        ]);
    });
    mock.open.mockResolvedValue(JSON.stringify({ id: 'snapshot-a' }));
    mock.close.mockResolvedValue();
    mock.query.mockResolvedValue(
        JSON.stringify({ columns: ['count'], rows: [[2]], truncated: false })
    );
    vi.stubGlobal('AppApi', {
        OpenSocialAnalysisSnapshot: mock.open,
        QuerySocialAnalysisSnapshot: mock.query,
        CloseSocialAnalysisSnapshot: mock.close,
        SendSocialAnalysisRequest: mock.send,
        CancelSocialAnalysisRequest: mock.cancel
    });
});

afterEach(() => {
    watchState.isLoggedIn = false;
    watchState.isFriendsLoaded = false;
    vi.unstubAllGlobals();
    vi.useRealTimers();
    deviceDatabase.close();
});

const worldQuery = {
    datasets: ['world_visits'],
    sql: 'SELECT world_key, COUNT(*) FROM world_activity GROUP BY world_key'
};
function openAiTool(selection, name = 'query_database') {
    return JSON.stringify({
        data: JSON.stringify({
            choices: [
                {
                    message: {
                        tool_calls: [
                            {
                                id: 'query-1',
                                type: 'function',
                                function: {
                                    name,
                                    arguments: JSON.stringify(selection)
                                }
                            }
                        ]
                    }
                }
            ]
        })
    });
}

it.each(['继续。', 'Retry button'])(
    'reruns the interrupted calendar question when the user selects %s',
    async (action) => {
        const question = '群组未来有没有什么活动';
        const calendarQuery = openAiTool({
            datasets: ['group_calendar'],
            from: '2026-11-24',
            through: '2026-11-30',
            sql: 'SELECT COUNT(*) FROM group_calendar_events'
        });
        const timedOutAfterQuery = action === 'Retry button';
        const failedRequestCount = timedOutAfterQuery ? 2 : 1;
        if (timedOutAfterQuery) mock.send.mockResolvedValueOnce(calendarQuery);
        mock.send
            .mockResolvedValueOnce(JSON.stringify({ error: 'request_cancelled' }))
            .mockResolvedValueOnce(calendarQuery)
            .mockResolvedValueOnce(
                JSON.stringify({
                    data: JSON.stringify({
                        choices: [{ message: { content: 'Upcoming activities checked.' } }]
                    })
                })
            );
        const wrapper = render();
        await flushPromises();
        const composer = wrapper.get('textarea');
        const form = wrapper.get('form');
        await composer.setValue(question);
        await form.trigger('submit');
        await flushPromises();
        expect(wrapper.text()).toContain('The model request timed out or was cancelled.');
        expect(mock.send).toHaveBeenCalledTimes(failedRequestCount);
        expect(wrapper.getComponent(SocialAnalysisHistory).props('items')).toEqual([]);

        if (timedOutAfterQuery) {
            await composer.setValue('Unsent draft');
            const retry = wrapper.get('article button');
            expect(retry.text()).toBe('Retry');
            await retry.trigger('click');
            expect(composer.element.value).toBe('Unsent draft');
        } else {
            await composer.setValue(action);
            await form.trigger('submit');
            expect(composer.element.value).toBe('');
        }
        await flushPromises();

        const { messages } = JSON.parse(mock.send.mock.calls[failedRequestCount][4]);
        expect(messages).toEqual([
            expect.objectContaining({ role: 'system' }),
            { role: 'user', content: question }
        ]);
        expect(mock.calendar).toHaveBeenCalledTimes(failedRequestCount);
        expect(wrapper.findAll('article')).toHaveLength(1);
        expect(wrapper.text()).toContain('Upcoming activities checked.');
        expect(wrapper.text()).not.toContain('The model request timed out or was cancelled.');
        const [chat] = wrapper.getComponent(SocialAnalysisHistory).props('items');
        const archived = await createSocialAnalysisHistory().load('account-scope', chat.id);
        expect(archived.turns).toEqual([{ question, answer: 'Upcoming activities checked.' }]);
        wrapper.unmount();
    }
);

function activeSnapshot() {
    return JSON.parse(mock.open.mock.lastCall[0]);
}

it('answers a named friend location with the local world label and sends only the requested friend', async () => {
    friendStates.get('usr_online').ref.location = 'wrld_fixture:89765~hidden(usr_owner)~region(jp)&shortName=private-code';
    mock.send
        .mockImplementationOnce(async (_a, _b, _c, _d, body) => {
            const question = JSON.parse(body).messages.at(-1).content;
            const person = question.match(/\bperson_[a-f0-9]{12}\b/)?.[0];
            return openAiTool({ datasets: ['friend_locations'], person, sql: 'SELECT * FROM friend_locations' });
        })
        .mockImplementationOnce(async () => {
            const [person, world] = activeSnapshot().tables.friend_locations[0];
            return JSON.stringify({ data: JSON.stringify({
                choices: [{ message: { content: `${person} is playing in ${world}.` } }]
            }) });
        });
    mock.query.mockImplementation(async () => JSON.stringify({
        rows: activeSnapshot().tables.friend_locations,
        columns: ['person_key', 'world_key', 'location_state', 'room_type'],
        truncated: false
    }));
    const wrapper = render();
    await flushPromises();
    await wrapper.get('textarea').setValue('Where is Hidden Friend playing now?');
    await wrapper.get('form').trigger('submit');
    await flushPromises();

    const payload = activeSnapshot();
    expect(Object.keys(payload.tables)).toEqual(['friend_locations']);
    expect(payload.tables.friend_locations).toHaveLength(1);
    expect(payload.tables.friend_locations[0].slice(2)).toEqual([0, 1]);
    const world = payload.tables.friend_locations[0][1];
    expect(wrapper.get(`button[title="${world}"]`).text()).toBe('Secret World');
    expect(mock.send.mock.calls.map((call) => call[4]).join('\n')).not.toMatch(
        /Hidden Friend|Secret World|wrld_fixture|private-code|usr_owner|89765/
    );
    expect(mock.execute).not.toHaveBeenCalled();
    wrapper.unmount();
});

it('shows public world covers and exact occupants without resolving an inferred activity alias', async () => {
    const cover = 'https://files.vrchat.cloud/map.png';
    mock.getPublicWorld.mockResolvedValue({ json: {
        id: 'wrld_fixture', releaseStatus: 'public', name: 'Secret World',
        description: 'Public world introduction', imageUrl: cover, occupants: 47,
        instances: [['private-room-id', 1]]
    } });
    const answer = JSON.stringify({ data: JSON.stringify({ choices: [{ message: { content: 'World checked.' } }] }) });
    mock.send
        .mockResolvedValueOnce(openAiTool(worldQuery))
        .mockImplementationOnce(async () => openAiTool({
            world: activeSnapshot().tables.world_activity[0][1]
        }, 'get_public_world_details'))
        .mockResolvedValueOnce(answer);
    const wrapper = render();
    await flushPromises();
    const textarea = wrapper.get('textarea');
    const form = wrapper.get('form');
    await textarea.setValue('Summarize my activity');
    await form.trigger('submit');
    await flushPromises();
    const inferResult = JSON.parse(JSON.parse(mock.send.mock.calls[2][4]).messages.at(-1).content);
    expect(inferResult).toEqual({ error: 'public_search_or_explicit_world_required' });
    expect(mock.getPublicWorld).not.toHaveBeenCalled();

    const activityAlias = activeSnapshot().tables.world_activity[0][1];
    mock.send
        .mockResolvedValueOnce(openAiTool({ world: activityAlias }, 'get_public_world_details'))
        .mockResolvedValueOnce(answer);
    await textarea.setValue('Show the public details for Secret World');
    await form.trigger('submit');
    await flushPromises();
    expect(JSON.parse(mock.send.mock.calls[3][4]).messages.at(-1).content).toContain(activityAlias);
    await vi.waitFor(() => {
        expect(mock.getPublicWorld).toHaveBeenCalledExactlyOnceWith({ worldId: 'wrld_fixture' });
        expect(mock.send).toHaveBeenCalledTimes(5);
    });
    await flushPromises();
    const detailReply = JSON.parse(mock.send.mock.calls[4][4]).messages.at(-1).content;
    const [world] = JSON.parse(detailReply).worlds;
    expect(world).toMatchObject({ description: 'Public world introduction', occupants: 47, imageUrl: cover });
    expect(world.worldKey).not.toBe(activityAlias);
    expect(detailReply).not.toContain('private-room-id');
    expect(wrapper.get(`img[src="${cover}"]`).exists()).toBe(true);
    expect(wrapper.text()).toContain('Public world introduction');
    await wrapper.get('button[title="Secret World"]').trigger('click');
    expect(mock.showWorld).toHaveBeenCalledExactlyOnceWith('wrld_fixture');
    wrapper.unmount();
});

it('opens an AI public room alias through the local launcher without sending the instance tag', async () => {
    const tag = 'wrld_public:public-fixture~region(jp)';
    mock.getPublicWorld.mockResolvedValue({ json: {
        id: 'wrld_public', releaseStatus: 'public', name: 'Public world',
        capacity: 32, instances: [['public-fixture~region(jp)', 5]]
    } });
    mock.send
        .mockResolvedValueOnce(openAiTool({ world: 'wrld_public' }, 'get_public_world_rooms'))
        .mockImplementationOnce(async (...args) => {
            const reply = JSON.parse(args[4]).messages.at(-1).content;
            expect(reply).not.toContain('public-fixture');
            const [room] = JSON.parse(reply).rooms;
            return JSON.stringify({ data: JSON.stringify({
                choices: [{ message: { content: `Found ${room.roomKey}.` } }]
            }) });
        });
    const wrapper = render();
    await flushPromises();
    await wrapper.get('textarea').setValue('Which public rooms have space?');
    await wrapper.get('form').trigger('submit');
    await vi.waitFor(() => expect(wrapper.find('button[title^="room_"]').exists()).toBe(true));
    expect(wrapper.text()).toContain('Public rooms');
    const link = wrapper.get('button[title^="room_"]');
    expect(mock.launch).not.toHaveBeenCalled();
    await link.trigger('click');
    expect(mock.launch).toHaveBeenCalledExactlyOnceWith(tag);
    wrapper.unmount();
});

it('searches starred photos by local metadata and hands a clicked alias to the album', async () => {
    modelSettings.translationApiEndpoint = 'http://127.0.0.1:11434/v1';
    const id = '2026-11/private-photo.png';
    const photo = { id, fileName: 'private-photo.png', sourceFile: 'C:/Fixture/private-photo.png' };
    Object.assign(AppApi, {
        ListScreenshotAlbum: vi.fn().mockResolvedValue(JSON.stringify([photo])),
        GetScreenshotAlbumFavorites: vi.fn().mockResolvedValue(JSON.stringify({ starredIds: [id] })),
        GetScreenshotAlbumDates: vi.fn().mockResolvedValue(JSON.stringify({ [id]: '2026-11-24T03:30:00Z' })),
        FindScreenshotsBySearch: vi.fn().mockResolvedValue(JSON.stringify([photo.sourceFile]))
    });
    mock.send
        .mockResolvedValueOnce(openAiTool({
            name: 'World fixture', match_by: 'world', from: '2026-11-24',
            through: '2026-11-24', starred_only: true
        }, 'find_screenshot_album'))
        .mockImplementationOnce(async (...args) => {
            const reply = JSON.parse(args[4]).messages.at(-1).content;
            expect(reply).not.toMatch(/private-photo|Fixture\//);
            const [photo] = JSON.parse(reply).photos;
            expect(photo).toMatchObject({ day: '2026-11-24', starred: true });
            return JSON.stringify({ data: JSON.stringify({
                choices: [{ message: { content: `Found ${photo.photoKey}.` } }]
            }) });
        });
    const wrapper = render();
    await flushPromises();
    await wrapper.get('textarea').setValue('Find starred screenshots in World fixture today');
    await wrapper.get('form').trigger('submit');
    await vi.waitFor(() => expect(wrapper.find('button[title^="photo_"]').exists()).toBe(true));
    expect(AppApi.FindScreenshotsBySearch).toHaveBeenCalledWith('World fixture', 2);
    await wrapper.get('button[title^="photo_"]').trigger('click');
    expect(mock.push).toHaveBeenCalledWith({ name: 'screenshot-album' });
    expect(takeAnalysisAlbumPhoto()).toBe(id);
    expect(takeAnalysisAlbumPhoto()).toBeNull();
    wrapper.unmount();
});

it('looks up just the chosen visit and renders exact events on device while the cloud gets time bands', async () => {
    const tag = 'wrld_fixture:private-fixture~hidden(usr_other)';
    const started = '2026-11-23T11:12:59.000Z';
    const joined = '2026-11-23T11:17:18.000Z';
    deviceDatabase.exec(`
        CREATE TABLE gamelog_location (id INTEGER PRIMARY KEY, created_at TEXT, location TEXT, world_id TEXT, world_name TEXT, time INTEGER);
        CREATE TABLE gamelog_join_leave (id INTEGER PRIMARY KEY, created_at TEXT, type TEXT, user_id TEXT, display_name TEXT, location TEXT);
    `);
    const visit = deviceDatabase.prepare('INSERT INTO gamelog_location VALUES (?, ?, ?, ?, ?, ?)');
    visit.run(59, started, tag, 'wrld_fixture', 'Secret World', 60 * 60_000);
    visit.run(60, '2026-11-23T12:00:00.000Z', tag, 'wrld_fixture', 'Secret World', 15 * 60_000);
    const event = deviceDatabase.prepare('INSERT INTO gamelog_join_leave (created_at, type, user_id, display_name, location) VALUES (?, ?, ?, ?, ?)');
    event.run(joined, 'OnPlayerJoined', 'usr_other', 'Local Participant', tag);
    event.run('2026-11-23T11:38:48.000Z', 'OnPlayerLeft', 'usr_other', 'Local Participant', tag);
    event.run('2026-11-23T11:43:32.000Z', 'OnPlayerJoined', 'usr_other', 'Local Participant', tag);
    event.run(joined, 'OnPlayerJoined', mock.userId, 'Private Self', tag);
    event.run('2026-11-23T11:30:00.000Z', 'OnPlayerJoined', 'usr_wrong_room', 'Wrong room', 'wrld_other:7');
    event.run('2026-11-23T12:00:00.000Z', 'OnPlayerJoined', 'usr_wrong_visit', 'Wrong visit', tag);
    mock.execute.mockImplementation(async (receive, sql, params) => {
        if (sql.includes('gamelog_portal_spawn')) return;
        for (const row of deviceDatabase.prepare(sql).all(params)) receive(Object.values(row));
    });
    mock.query.mockImplementation(async () => JSON.stringify({
        columns: ['visit_key'], rows: [[activeSnapshot().tables.game_sessions[0][0]]], truncated: false
    }));
    mock.send
        .mockResolvedValueOnce(openAiTool({
            datasets: ['game_sessions'], from: '2026-11-23', through: '2026-11-23',
            sql: 'SELECT visit_key FROM game_sessions'
        }))
        .mockImplementationOnce(async () => openAiTool({
            visit: activeSnapshot().tables.game_sessions[0][0]
        }, 'get_room_visit_timeline'))
        .mockResolvedValueOnce(JSON.stringify({ data: JSON.stringify({ choices: [{ message: { content: 'Opened the observed timeline.' } }] }) }));
    const wrapper = render();
    await flushPromises();
    await wrapper.get('textarea').setValue('Who arrived and left in the room yesterday?');
    await wrapper.get('form').trigger('submit');
    await vi.waitFor(() => expect(wrapper.text()).toContain('Opened the observed timeline.'));
    const reply = JSON.parse(mock.send.mock.calls[2][4]).messages.at(-1).content;
    expect(reply).not.toMatch(/private-fixture|usr_other|Local Participant|11:17:18|"at":/);
    const { events } = JSON.parse(reply);
    expect(events.map((item) => item.type)).toEqual(['join', 'leave', 'join']);
    expect(new Set(events.map((item) => item.personKey)).size).toBe(1);
    expect(events[0].minuteBandStart % 15).toBe(0);
    expect(wrapper.get(`time[datetime="${joined}"]`).exists()).toBe(true);
    expect(wrapper.text()).toContain('Local Participant');
    expect(wrapper.text()).not.toMatch(/Private Self|Wrong room|Wrong visit/);
    wrapper.unmount();
});

it('computes a complete weekly report from the shared disclosure projection in a single tool call', async () => {
    const tag = 'wrld_fixture:private-report-fixture';
    mock.execute.mockImplementation(async (receive, sql) => {
        const dates = ['2026-11-22', '2026-11-21'];
        for (const day of dates) {
            if (sql.includes('FROM gamelog_join_leave')) {
                receive([`${day}T11:42:00.000Z`, 'OnPlayerLeft', 'usr_online', 'Private companion', tag]);
                receive([`${day}T11:12:00.000Z`, 'OnPlayerJoined', 'usr_online', 'Private companion', tag]);
            } else if (sql.includes('SELECT created_at, time')) {
                receive([`${day}T11:00:00.000Z`, 3_600_000]);
            } else if (sql.includes('FROM gamelog_location')) {
                receive([`${day}T11:00:00.000Z`, tag, 'wrld_fixture', 'Secret World', 3_600_000]);
            }
        }
    });
    mock.send.mockResolvedValueOnce(openAiTool({ period: 'week' }, 'get_play_period_report'))
        .mockResolvedValueOnce(JSON.stringify({ data: JSON.stringify({ choices: [{ message: { content: 'Weekly play report ready.' } }] }) }));
    const wrapper = render();
    await flushPromises();
    await wrapper.get('textarea').setValue('Give me last week’s report');
    await wrapper.get('form').trigger('submit');
    await vi.waitFor(() => expect(wrapper.text()).toContain('Weekly play report ready.'));
    const reply = JSON.parse(mock.send.mock.calls[1][4]).messages.at(-1).content;
    expect(reply).not.toMatch(/private-report-fixture|usr_online|Private companion|Secret World/);
    expect(JSON.parse(reply)).toMatchObject({
        days: 7,
        current: { from: '2026-11-16', through: '2026-11-22', play: { activeDays: 2, recordedMinutes: 120 } },
        previous: { from: '2026-11-09', through: '2026-11-15' },
        topCompanions: [{ personKey: expect.stringMatching(/^person_/), recordedMinutes: 60 }],
        topWorlds: [{ worldKey: expect.stringMatching(/^world_/), visits: 2 }]
    });
    expect(mock.send).toHaveBeenCalledTimes(2);
    expect(mock.open).not.toHaveBeenCalled();
    wrapper.unmount();
});

it('updates the Chinese room card after approval and opens the existing room locally', async () => {
    const room = {
        location: 'wrld_fixture:42~hidden(usr_fixture)~region(jp)',
        shortName: 'fixture-short'
    };
    mock.prepareAction.mockResolvedValue({
        label: '中文世界',
        access: 'friends+',
        region: 'jp',
        execute: async () => ({ status: 'completed', room })
    });
    mock.send
        .mockResolvedValueOnce(JSON.stringify({
            data: JSON.stringify({ choices: [{ message: { tool_calls: [{
                id: 'room-proposal',
                type: 'function',
                function: {
                    name: 'propose_create_room',
                    arguments: JSON.stringify({ world: 'world_010203040506', access: 'friends+', region: 'jp' })
                }
            }] } }] })
        }))
        .mockResolvedValueOnce(JSON.stringify({
            data: JSON.stringify({ choices: [{ message: { content: '请核对房间申请。' } }] })
        }));

    const wrapper = render('zh-CN');
    await flushPromises();
    await wrapper.get('textarea').setValue('创建一个好友+房间');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(wrapper.text()).toContain('等待确认');
    expect(wrapper.text()).toContain('好友+ · 日本');
    expect(mock.launch).not.toHaveBeenCalled();

    await approveAnalysisAction(pendingAnalysisAction.value, new Set());
    await flushPromises();
    expect(wrapper.text()).toContain('房间已创建');
    expect(wrapper.text()).toContain('房间 ID 42');
    expect(wrapper.text()).not.toContain('等待确认');
    const join = wrapper.findAll('article button').find((button) => button.text() === '加入房间');
    await join.trigger('click');
    await flushPromises();
    expect(mock.launch).toHaveBeenCalledExactlyOnceWith(room.location, room.shortName);
    expect(mock.send.mock.calls.map((call) => call[4]).join('')).not.toContain(room.location);
    wrapper.unmount();
});

it('loads only count projections for playtime, friend changes and notifications', async () => {
    const date = new Date(2026, 10, 24, 20).toISOString();
    mock.execute.mockImplementation(async (receive, sql) => {
        if (sql.includes('FROM gamelog_location')) receive([date, 3_600_000]);
        if (sql.includes('_friend_log_history')) receive([date, 0]);
        if (sql.includes('_notifications_v2')) receive([date, 2]);
    });
    mock.send.mockResolvedValueOnce(openAiTool({
        datasets: ['play_timeline', 'social_counts'],
        from: '2026-11-22',
        through: '2026-11-24',
        sql: 'SELECT SUM(minutes) FROM play_timeline'
    })).mockResolvedValueOnce(JSON.stringify({
        data: JSON.stringify({ choices: [{ message: { content: '60 recorded minutes' } }] })
    }));
    const wrapper = render();
    await flushPromises();
    await wrapper.get('textarea').setValue('How much did I play?');
    await wrapper.get('form').trigger('submit');
    await flushPromises();

    expect(wrapper.text()).toContain('60 recorded minutes');
    expect(activeSnapshot().tables).toEqual({
        play_timeline: [['2026-11-24', 3, 1, 60, 0]],
        social_counts: [['2026-11-23', 0, 1], ['2026-11-23', 2, 1]]
    });
    expect(mock.execute.mock.calls.map(([, sql]) => sql).join('\n')).not.toMatch(/SELECT\s+\*|display_name|sender_user_id|message/);
    wrapper.unmount();
});

it('opens a conversation with the configured cloud model, sends once, and clears on logout', async () => {
    const wrapper = render();
    await flushPromises();
    expect(wrapper.findAll('input, select')).toHaveLength(0);
    expect(wrapper.get('textarea').element.disabled).toBe(false);

    expect(mock.open).not.toHaveBeenCalled();
    expect(mock.execute).not.toHaveBeenCalled();
    expect(mock.send).not.toHaveBeenCalled();
    mock.send
        .mockResolvedValueOnce(openAiTool(worldQuery))
        .mockImplementationOnce(async () =>
            JSON.stringify({
                data: JSON.stringify({
                    usage: { prompt_tokens: 11, completion_tokens: 5 },
                    choices: [
                        {
                            message: {
                                content: `You visited ${activeSnapshot().tables.world_activity[0][1]} twice.`
                            }
                        }
                    ]
                })
            })
        );

    const form = wrapper.get('form');
    await wrapper
        .get('textarea')
        .setValue('How often did Private Self visit Secret World? mock-key');
    const preview = wrapper.get('form details:last-child');
    preview.element.open = true;
    await preview.trigger('toggle');
    expect(mock.send).not.toHaveBeenCalled();
    expect(wrapper.text()).toMatch(
        /How often did \[redacted\] visit world_[a-f0-9]{12}\? \[redacted\]/
    );
    await form.trigger('submit');
    await flushPromises();

    expect(mock.send).toHaveBeenCalledTimes(2);
    const alias = activeSnapshot().tables.world_activity[0][1];
    expect(Object.keys(activeSnapshot().tables)).toEqual(['world_activity']);
    expect(mock.open.mock.calls[0][0]).not.toMatch(
        /Secret World|raw-room|wrld_fixture/
    );
    const [, endpoint, provider, key, body, local] = mock.send.mock.calls[0];
    expect([endpoint, provider, key, local]).toEqual([
        'https://gateway.example/v1/chat/completions',
        'openai',
        'mock-key',
        false
    ]);
    expect(body).not.toMatch(
        /Private Self|Secret World|mock-key|raw-room|TRANSLATION ONLY/
    );
    expect(body).toContain(alias);
    expect(wrapper.text()).toContain(
        'How often did Private Self visit Secret World?'
    );
    expect(wrapper.text()).toContain('Total 16 tokens');
    await wrapper.get(`button[title="${alias}"]`).trigger('click');
    expect(mock.showWorld).toHaveBeenCalledExactlyOnceWith('wrld_fixture');

    watchState.isLoggedIn = false;
    await flushPromises();
    expect(mock.close).toHaveBeenCalledExactlyOnceWith('snapshot-a');
    expect(wrapper.text()).not.toContain('Total 16 tokens');
    expect(wrapper.get('textarea').element.disabled).toBe(true);
    wrapper.unmount();
});

it('closes a requested snapshot that finishes opening after an account change', async () => {
    let finishOpen;
    mock.open.mockImplementationOnce(
        () =>
            new Promise((resolve) => {
                finishOpen = resolve;
            })
    );
    const wrapper = render();
    await flushPromises();
    expect(mock.open).not.toHaveBeenCalled();
    mock.send.mockResolvedValueOnce(openAiTool(worldQuery));
    await wrapper.get('textarea').setValue('Where did I go?');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    watchState.isLoggedIn = false;
    finishOpen(JSON.stringify({ id: 'stale-snapshot' }));
    await flushPromises();
    expect(mock.close).toHaveBeenCalledExactlyOnceWith('stale-snapshot');
    expect(wrapper.get('textarea').element.disabled).toBe(true);

    expect(mock.open).toHaveBeenCalledTimes(1);
    expect(mock.send).toHaveBeenCalledTimes(1);
    expect(mock.query).not.toHaveBeenCalled();
    wrapper.unmount();
});

it('links to the shared settings when Google is selected', async () => {
    modelSettings.translationApiType = 'google';
    const wrapper = render();
    expect(wrapper.get('textarea').element.disabled).toBe(true);
    const settings = wrapper
        .findAll('button')
        .find((button) => button.text() === 'AI settings');
    await settings.trigger('click');
    expect(mock.push).toHaveBeenCalledWith({
        name: 'settings',
        query: { tab: 'integrations', item: 'translation-api' }
    });
    expect(mock.open).not.toHaveBeenCalled();
    expect(mock.send).not.toHaveBeenCalled();
    wrapper.unmount();
});

it('uses the Claude profile over loopback and continues the same conversation from Enter', async () => {
    modelSettings.translationApiType = 'claude';
    mock.send.mockResolvedValue(
        JSON.stringify({
            data: JSON.stringify({
                content: [{ type: 'text', text: 'Answer' }]
            })
        })
    );
    const wrapper = render();
    await flushPromises();
    const composer = wrapper.get('textarea');
    await composer.setValue('What did I visit?');
    await composer.trigger('keydown', { key: 'Enter', isComposing: true });
    expect(mock.send).not.toHaveBeenCalled();
    await composer.trigger('keydown', { key: 'Enter' });
    await flushPromises();
    await composer.setValue('What about yesterday?');
    await composer.trigger('keydown', { key: 'Enter' });
    await flushPromises();
    expect(mock.open).not.toHaveBeenCalled();
    expect(mock.execute).not.toHaveBeenCalled();
    expect(mock.send).toHaveBeenCalledTimes(2);
    const [, endpoint, provider, key, body, local] = mock.send.mock.calls[1];
    expect([endpoint, provider, key, local]).toEqual([
        'http://127.0.0.1:8032/v1/messages',
        'claude',
        'claude-key',
        true
    ]);
    expect(JSON.parse(body).messages).toEqual([
        { role: 'user', content: 'What did I visit?' },
        { role: 'assistant', content: [{ type: 'text', text: 'Answer' }] },
        { role: 'user', content: 'What about yesterday?' }
    ]);
    wrapper.unmount();
});

it('restores de-identified history after reopening, continues with past aliases, and deletes the chat', async () => {
    let wrapper = render();
    await flushPromises();
    expect(wrapper.get('h1').text()).toBe('AI');
    mock.send
        .mockResolvedValueOnce(openAiTool(worldQuery))
        .mockImplementationOnce(async () =>
            JSON.stringify({
                data: JSON.stringify({
                    usage: { prompt_tokens: 11, completion_tokens: 5 },
                    choices: [
                        {
                            message: {
                                content: `${activeSnapshot().tables.world_activity[0][1]} had two visits. Private Self mock-key`
                            }
                        }
                    ]
                })
            })
        );
    await wrapper
        .get('textarea')
        .setValue('Tell me about Secret World, Private Self');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    const alias = activeSnapshot().tables.world_activity[0][1];
    const stored = JSON.stringify(
        deviceDatabase.prepare('SELECT * FROM ai_conversations').all()
    );
    expect(stored).toContain(alias);
    expect(stored).not.toMatch(
        /Secret World|Private Self|wrld_fixture|mock-key|prompt_tokens|tool_calls/
    );
    wrapper.unmount();

    mock.execute.mockImplementation(async () => {});
    wrapper = render();
    await flushPromises();
    const history = wrapper.getComponent(SocialAnalysisHistory);
    const [item] = history.props('items');
    expect(item.title).toContain(alias);
    await history.get('button[aria-label="History"]').trigger('click');
    await flushPromises();
    const popover = document.body.querySelector(
        '[data-slot="popover-content"]'
    );
    [...popover.querySelectorAll('button')]
        .find((button) => button.textContent.includes(item.title))
        .click();
    await flushPromises();
    expect(wrapper.text()).toContain('had two visits');
    expect(wrapper.text()).not.toContain('Total 16 tokens');
    expect(wrapper.find(`button[title="${alias}"]`).exists()).toBe(false);
    expect(mock.send).toHaveBeenCalledTimes(2);

    mock.send.mockResolvedValueOnce(
        JSON.stringify({
            data: JSON.stringify({
                choices: [{ message: { content: 'Follow-up answer' } }]
            })
        })
    );
    await wrapper.get('textarea').setValue('What did you find earlier?');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    const body = JSON.parse(mock.send.mock.calls[2][4]);
    expect(body.messages.slice(1)).toEqual([
        { role: 'user', content: `Tell me about past_${alias}, [redacted]` },
        {
            role: 'assistant',
            content: `past_${alias} had two visits. [redacted] [redacted]`
        },
        { role: 'user', content: 'What did you find earlier?' }
    ]);
    expect(
        (await createSocialAnalysisHistory().load('account-scope', item.id))
            .turns
    ).toHaveLength(2);

    modelSettings.translationApiType = 'claude';
    await flushPromises();
    history.vm.$emit('select', item.id);
    await flushPromises();
    expect(wrapper.get('textarea').element.disabled).toBe(true);
    expect(wrapper.text()).toContain('different processing mode');
    expect(mock.send).toHaveBeenCalledTimes(3);

    mock.confirm.mockResolvedValue({ ok: true });
    history.vm.$emit('remove', item);
    await flushPromises();
    expect(history.props('items')).toHaveLength(0);
    expect(wrapper.text()).not.toContain('Follow-up answer');
    wrapper.unmount();
});

it('isolates history by account and does not recreate a deleted chat on a late append', async () => {
    const store = createSocialAnalysisHistory();
    const chat = { id: 'fixture', mode: 'local', saved: false };
    await store.saveTurn('account-a', chat, {
        question: 'Account A',
        answer: 'A'
    });
    await store.saveTurn('account-b', chat, {
        question: 'Account B',
        answer: 'B'
    });
    expect((await store.list('account-a')).map(({ title }) => title)).toEqual([
        'Account A'
    ]);
    await store.remove('account-a', chat.id);
    await expect(
        store.saveTurn(
            'account-a',
            { ...chat, saved: true },
            { question: 'Late', answer: 'Reply' }
        )
    ).rejects.toThrow('history_removed');
    expect(await store.load('account-a', chat.id)).toBeNull();
    expect((await store.load('account-b', chat.id)).turns).toEqual([
        { question: 'Account B', answer: 'B' }
    ]);
});

it('allows viewing a saved local chat without carrying its context into the cloud', async () => {
    const store = createSocialAnalysisHistory();
    await store.saveTurn(
        'account-scope',
        { id: 'local-chat', mode: 'local', saved: false },
        {
            question: 'When did I visit?',
            answer: 'The recorded arrival was at 14:25 UTC.'
        }
    );
    const wrapper = render();
    await flushPromises();
    wrapper
        .getComponent(SocialAnalysisHistory)
        .vm.$emit('select', 'local-chat');
    await flushPromises();
    expect(wrapper.text()).toContain('14:25 UTC');
    expect(wrapper.get('textarea').element.disabled).toBe(true);
    await wrapper.get('form').trigger('submit');
    expect(mock.send).not.toHaveBeenCalled();
    wrapper.unmount();
});

it('loads only current presence on demand, preserves aliases across turns, and excludes raw presence fields', async () => {
    const wrapper = render();
    await flushPromises();
    const request = {
        datasets: ['friend_presence'],
        sql: 'SELECT person_key, state FROM friend_presence'
    };
    const answer = () =>
        JSON.stringify({
            data: JSON.stringify({
                choices: [
                    {
                        message: {
                            content: `Status for ${activeSnapshot().tables.friend_presence[0][0]}.`
                        }
                    }
                ]
            })
        });
    mock.query.mockImplementation(async () =>
        JSON.stringify({
            columns: ['person_key', 'state'],
            rows: activeSnapshot().tables.friend_presence
        })
    );
    mock.send
        .mockResolvedValueOnce(openAiTool(request))
        .mockImplementationOnce(async () => answer());
    await wrapper.get('textarea').setValue('Is Hidden Friend online?');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    const first = activeSnapshot();
    const alias = first.tables.friend_presence[0][0];
    expect(mock.send.mock.calls[0][4]).toContain(`Is ${alias} online?`);
    expect(first.tables.friend_presence.map((row) => row[1])).toEqual([1, 2]);
    expect(first.tables.friend_presence_totals).toEqual([
        [0, 1],
        [1, 1],
        [2, 1],
        [3, 0]
    ]);
    expect(Object.keys(first.tables)).toEqual([
        'friend_presence',
        'friend_presence_totals'
    ]);
    expect(JSON.stringify(first)).not.toMatch(
        /usr_|Hidden Friend|private-room/
    );
    expect(mock.send.mock.calls[1][4]).not.toMatch(
        /usr_|Hidden Friend|private-room/
    );
    expect(wrapper.get(`button[title="${alias}"]`).text()).toBe(
        'Hidden Friend'
    );
    expect(mock.execute).not.toHaveBeenCalled();

    friendStates.get('usr_online').state = 'active';
    mock.send
        .mockResolvedValueOnce(openAiTool(request))
        .mockImplementationOnce(async () => answer());
    await wrapper.get('textarea').setValue('Is Hidden Friend still online?');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(activeSnapshot().tables.friend_presence[0]).toEqual([alias, 2]);
    expect(
        JSON.parse(mock.send.mock.calls[2][4]).messages.every(
            ({ role }) => role !== 'tool'
        )
    ).toBe(true);
    expect(mock.open).toHaveBeenCalledTimes(2);
    expect(mock.close).toHaveBeenCalledTimes(2);
    expect(mock.execute).not.toHaveBeenCalled();
    wrapper.unmount();
});

it('joins live presence with the requested historical day without loading unrelated datasets', async () => {
    mock.execute.mockImplementation(async (receive, sql) => {
        if (!sql.includes('feed_online_offline')) return;
        receive([
            '2026-11-23T10:00:00.000Z',
            'usr_online',
            'Hidden Friend',
            'Online'
        ]);
        receive([
            '2026-11-21T10:00:00.000Z',
            'usr_online',
            'Hidden Friend',
            'Online'
        ]);
    });
    const wrapper = render();
    await flushPromises();
    const sql = `SELECT p.person_key FROM friend_presence p
        JOIN friend_activity h USING(person_key) WHERE p.state = 1 AND h.online_events > 0`;
    mock.send
        .mockResolvedValueOnce(
            openAiTool({
                datasets: ['friend_presence', 'friend_history'],
                from: '2026-11-23',
                through: '2026-11-23',
                sql
            })
        )
        .mockResolvedValueOnce(
            JSON.stringify({
                data: JSON.stringify({
                    choices: [
                        { message: { content: 'There is one recorded match.' } }
                    ]
                })
            })
        );
    await wrapper
        .get('textarea')
        .setValue('Who is online now and signed in yesterday?');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(mock.execute).toHaveBeenCalledTimes(1);
    expect(mock.execute.mock.calls[0][1]).toMatch(/feed_online_offline/);
    const tables = activeSnapshot().tables;
    expect(Object.keys(tables)).toEqual([
        'friend_activity',
        'friend_presence',
        'friend_presence_totals'
    ]);
    expect(tables.friend_activity).toEqual([
        ['2026-11-23', tables.friend_presence[0][0], 1, 0]
    ]);
    expect(mock.query).toHaveBeenCalledWith('snapshot-a', sql);
    wrapper.unmount();
});

it('answers from joined groups and followed calendar events while keeping names and details local', async () => {
    const event = {
        id: 'cal_public_fixture',
        ownerId: 'grp_fixture',
        title: 'Game Night Deluxe',
        description: 'private URL https://fixture.example/private',
        roleIds: [],
        accessType: 'public',
        category: 'gaming',
        startsAt: new Date(2026, 10, 30, 19, 45).toISOString(),
        endsAt: new Date(2026, 10, 30, 21).toISOString()
    };
    const privateEvent = {
        ...event,
        id: 'cal_private_fixture',
        title: 'Restricted Meeting',
        accessType: 'group'
    };
    mock.calendar.mockResolvedValue({
        results: [event, privateEvent],
        hasNext: false
    });
    mock.following.mockResolvedValue({
        results: [event, privateEvent],
        hasNext: false
    });
    const wrapper = render();
    await flushPromises();
    expect(mock.calendar).not.toHaveBeenCalled();
    const sql =
        'SELECT event_key, group_key FROM group_calendar_events JOIN my_groups USING(group_key) WHERE followed = 1';
    mock.send
        .mockResolvedValueOnce(
            openAiTool({
                datasets: ['my_groups', 'group_calendar'],
                from: '2026-11-30',
                through: '2026-11-30',
                sql
            })
        )
        .mockImplementationOnce(async () => {
            const [eventKey, groupKey] =
                activeSnapshot().tables.group_calendar_events[0];
            return JSON.stringify({
                data: JSON.stringify({
                    choices: [
                        {
                            message: {
                                content: `Nov 30 evening: ${eventKey} from ${groupKey}.`
                            }
                        }
                    ]
                })
            });
        });
    mock.query.mockImplementation(async () =>
        JSON.stringify({
            columns: ['event_key', 'group_key'],
            rows: activeSnapshot().tables.group_calendar_events.map((row) =>
                row.slice(0, 2)
            )
        })
    );
    await wrapper
        .get('textarea')
        .setValue('Are there events I followed from Club House?');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    const payload = activeSnapshot();
    const [[eventKey, groupKey, ...details]] =
        payload.tables.group_calendar_events;
    expect(payload.tables.group_calendar_events).toHaveLength(1);
    expect(details).toEqual(['2026-11-30', 3, null, null, 1, 7, 0]);
    expect(payload.tables.my_groups).toEqual([[groupKey, null, 2]]);
    expect(mock.send.mock.calls[0][4]).toContain(groupKey);
    expect(mock.send.mock.calls.map((call) => call[4]).join('\n')).not.toMatch(
        /Club House|Game Night Deluxe|cal_public_fixture|grp_fixture|fixture\.example|Restricted Meeting/
    );
    expect(wrapper.get(`span[title="${eventKey}"]`).text()).toContain(
        'Game Night Deluxe'
    );
    await wrapper.get(`button[title="${groupKey}"]`).trigger('click');
    expect(mock.showGroup).toHaveBeenCalledWith('grp_fixture');
    expect(mock.execute).not.toHaveBeenCalled();
    expect(mock.calendar).toHaveBeenCalledTimes(1);
    expect(mock.following).toHaveBeenCalledTimes(1);
    wrapper.unmount();
});
