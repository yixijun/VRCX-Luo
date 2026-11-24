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
    showWorld: vi.fn(),
    push: vi.fn()
}));

let modelSettings;
vi.mock('@/stores/settings/advanced', () => ({
    useAdvancedSettingsStore: () => modelSettings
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
    useRouter: () => ({ push: mock.push })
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

it('opens a conversation with the configured cloud model, sends once, and clears on logout', async () => {
    const wrapper = render();
    await flushPromises();
    expect(wrapper.findAll('input, select')).toHaveLength(0);
    expect(wrapper.get('textarea').element.disabled).toBe(false);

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

    const form = wrapper.get('form');
    await wrapper
        .get('textarea')
        .setValue('How often did Private Self visit Secret World? mock-key');
    const preview = wrapper.get('form details:last-child');
    preview.element.open = true;
    await preview.trigger('toggle');
    expect(mock.send).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain(
        `How often did [redacted] visit ${alias}? [redacted]`
    );
    await form.trigger('submit');
    await flushPromises();

    expect(mock.send).toHaveBeenCalledTimes(1);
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

it('closes a snapshot that finishes opening after an account change and sends nothing when the source is empty', async () => {
    let finishOpen;
    mock.open.mockImplementationOnce(
        () =>
            new Promise((resolve) => {
                finishOpen = resolve;
            })
    );
    const wrapper = render();
    await flushPromises();
    watchState.isLoggedIn = false;
    finishOpen(JSON.stringify({ id: 'stale-snapshot' }));
    await flushPromises();
    expect(mock.close).toHaveBeenCalledExactlyOnceWith('stale-snapshot');
    expect(wrapper.get('textarea').element.disabled).toBe(true);

    mock.execute.mockImplementation(async () => {});
    watchState.isLoggedIn = true;
    await flushPromises();
    expect(mock.open).toHaveBeenCalledTimes(1);
    expect(mock.send).not.toHaveBeenCalled();
    expect(wrapper.text()).toContain('No usable records');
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
    expect(mock.open).toHaveBeenCalledTimes(1);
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
