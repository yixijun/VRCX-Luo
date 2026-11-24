import { flushPromises, mount } from '@vue/test-utils';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { createI18n } from 'vue-i18n';
import en from '@/localization/en.json';
import { watchState } from '@/services/watchState';
import { createSocialAnalysisHistory } from '@/services/socialAnalysisHistory';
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
    push: vi.fn(),
    confirm: vi.fn()
}));

let modelSettings;
let deviceDatabase;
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
        attachTo: document.body,
        global: {
            plugins: [
                createI18n({ legacy: false, locale: 'en', messages: { en } })
            ]
        }
    });
}

beforeEach(() => {
    vi.resetAllMocks();
    deviceDatabase = new DatabaseSync(':memory:');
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
    deviceDatabase.close();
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

it('restores de-identified history after reopening, continues with past aliases, and deletes the chat', async () => {
    let wrapper = render();
    await flushPromises();
    expect(wrapper.get('h1').text()).toBe('AI');
    const alias = JSON.parse(mock.open.mock.calls[0][0]).tables
        .world_activity[0][1];
    mock.send.mockResolvedValueOnce(
        JSON.stringify({
            data: JSON.stringify({
                usage: { prompt_tokens: 11, completion_tokens: 5 },
                choices: [
                    {
                        message: {
                            content: `${alias} had two visits. Private Self mock-key`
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
    expect(mock.send).toHaveBeenCalledTimes(1);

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
    const body = JSON.parse(mock.send.mock.calls[1][4]);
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
    expect(mock.send).toHaveBeenCalledTimes(2);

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
