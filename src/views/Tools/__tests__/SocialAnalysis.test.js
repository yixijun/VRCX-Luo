import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { createI18n } from 'vue-i18n';
import en from '@/localization/en.json';
import { watchState } from '@/services/watchState';
import SocialAnalysis from '../SocialAnalysis.vue';

const mock = vi.hoisted(() => ({
    userId: 'usr_self',
    execute: vi.fn(),
    open: vi.fn(),
    query: vi.fn(),
    close: vi.fn(),
    send: vi.fn(),
    cancel: vi.fn(),
    showWorld: vi.fn()
}));

vi.mock('@/services/sqlite', () => ({
    default: {
        hasPrimaryScope: true,
        scope: 'account-scope',
        forScope: () => ({ execute: mock.execute })
    }
}));
vi.mock('@/services/database', () => ({ dbVars: { userId: mock.userId } }));
vi.mock('@/stores/user', () => ({
    useUserStore: () =>
        reactive({
            currentUser: {
                id: mock.userId,
                displayName: 'Private Self',
                friends: []
            },
            cachedUsers: new Map()
        })
}));
vi.mock('@/stores/world', () => ({
    useWorldStore: () => ({ cachedWorlds: new Map() })
}));
vi.mock('@/coordinators/worldCoordinator', () => ({
    showWorldDialog: mock.showWorld
}));
vi.mock('@/coordinators/userCoordinator', () => ({ showUserDialog: vi.fn() }));
vi.mock('vue-router', () => ({
    onBeforeRouteLeave: vi.fn(),
    useRouter: () => ({ push: vi.fn() })
}));

function render() {
    return mount(SocialAnalysis, {
        global: {
            plugins: [
                createI18n({ legacy: false, locale: 'en', messages: { en } })
            ]
        }
    });
}

beforeEach(() => {
    vi.resetAllMocks();
    vi.setSystemTime(new Date('2026-11-24T12:00:00Z'));
    watchState.isLoggedIn = true;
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
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it('previews and confirms cloud questions, then discards all session history on logout', async () => {
    const wrapper = render();
    await wrapper.findAll('select')[0].setValue('cloud');
    await wrapper.get('input[maxlength="200"]').setValue('mock-model');
    await wrapper.get('input[type="password"]').setValue('mock-key');
    await wrapper.get('form').trigger('submit');
    await flushPromises();

    const snapshot = JSON.parse(mock.open.mock.calls[0][0]);
    const alias = snapshot.tables.world_activity[0][1];
    expect(mock.open.mock.calls[0][0]).not.toMatch(
        /Secret World|raw-room|wrld_fixture/
    );
    expect(mock.send).not.toHaveBeenCalled();
    mock.send.mockResolvedValue(
        JSON.stringify({
            data: JSON.stringify({
                usage: { prompt_tokens: 11, completion_tokens: 5 },
                choices: [
                    { message: { content: `You visited ${alias} twice.` } }
                ]
            })
        })
    );

    const form = wrapper.findAll('form')[1];
    await wrapper
        .get('textarea')
        .setValue('How often did Private Self visit Secret World?');
    await form.trigger('submit');
    expect(mock.send).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain(
        `How often did [redacted] visit ${alias}?`
    );
    await form.trigger('submit');
    await flushPromises();

    expect(mock.send).toHaveBeenCalledTimes(1);
    const [, endpoint, provider, key, body, local] = mock.send.mock.calls[0];
    expect([endpoint, provider, key, local]).toEqual([
        'https://api.openai.com/v1/chat/completions',
        'openai',
        'mock-key',
        false
    ]);
    expect(body).not.toMatch(/Private Self|Secret World|mock-key|raw-room/);
    expect(wrapper.text()).toContain('Total 16 tokens');
    await wrapper.get(`button[title="${alias}"]`).trigger('click');
    expect(mock.showWorld).toHaveBeenCalledExactlyOnceWith('wrld_fixture');

    watchState.isLoggedIn = false;
    await flushPromises();
    expect(mock.close).toHaveBeenCalledExactlyOnceWith('snapshot-a');
    expect(wrapper.text()).not.toContain('Total 16 tokens');
    expect(wrapper.find('textarea').exists()).toBe(false);
    wrapper.unmount();
});

it('closes a snapshot that finishes opening after an account change and sends nothing when the source is empty', async () => {
    let finishOpen;
    mock.open.mockImplementationOnce(
        () =>
            new Promise((resolve) => {
                finishOpen = resolve;
            })
    );
    const wrapper = render();
    await wrapper.get('input[maxlength="200"]').setValue('mock-model');
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    watchState.isLoggedIn = false;
    finishOpen(JSON.stringify({ id: 'stale-snapshot' }));
    await flushPromises();
    expect(mock.close).toHaveBeenCalledExactlyOnceWith('stale-snapshot');
    expect(wrapper.find('textarea').exists()).toBe(false);

    watchState.isLoggedIn = true;
    mock.execute.mockImplementation(async () => {});
    await wrapper.get('form').trigger('submit');
    await flushPromises();
    expect(mock.open).toHaveBeenCalledTimes(1);
    expect(mock.send).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('No usable records');
    wrapper.unmount();
});
