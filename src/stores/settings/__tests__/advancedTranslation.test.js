import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { flushPromises } from '@vue/test-utils';
import { useAdvancedSettingsStore } from '../advanced';

const mocks = vi.hoisted(() => ({
    execute: vi.fn(),
    setObject: vi.fn(),
    warning: vi.fn(),
    error: vi.fn()
}));

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));
vi.mock('vue-sonner', () => ({
    toast: { warning: mocks.warning, error: mocks.error }
}));
vi.mock('../../../services/appConfig', () => ({ logWebRequest: vi.fn() }));
vi.mock('../../../services/database', () => ({ database: {} }));
vi.mock('../../../services/config', () => {
    const defaultValue = async (_, fallback = null) => fallback;
    return {
        default: {
            getBool: defaultValue,
            getString: defaultValue,
            getObject: defaultValue,
            setObject: mocks.setObject,
            getFloat: defaultValue
        }
    };
});
vi.mock('../../../services/webapi', () => ({
    default: { execute: mocks.execute }
}));
vi.mock('../../../services/fileDialogAdapter', () => ({
    openDirectoryDialog: vi.fn()
}));
vi.mock('../../game', () => ({ useGameStore: () => ({}) }));
vi.mock('../../modal', () => ({ useModalStore: () => ({}) }));
vi.mock('../../updateLoop', () => ({ useUpdateLoopStore: () => ({}) }));
vi.mock('../../vrcxUpdater', () => ({ useVRCXUpdaterStore: () => ({}) }));
vi.mock('../../vrcx', () => ({ useVrcxStore: () => ({}) }));

beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('AppApi', { SetAppLauncherSettings: vi.fn() });
    setActivePinia(createPinia());
});

afterEach(() => vi.unstubAllGlobals());

it('tests the draft translation configuration with the service disabled', async () => {
    const store = useAdvancedSettingsStore();
    const draft = {
        type: 'openai',
        endpoint: 'https://translation.test/v1/chat/completions',
        model: 'test-model',
        key: 'sample-key'
    };
    mocks.execute.mockResolvedValue({
        status: 200,
        data: JSON.stringify({ choices: [{ message: { content: 'Bonjour' } }] })
    });

    expect(store.translationApi).toBe(false);
    const result = await store.testTranslation('Hello world', 'fr', draft);
    expect(result).toBe('Bonjour');
    expect(mocks.execute).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
            url: draft.endpoint,
            headers: expect.objectContaining({
                Authorization: 'Bearer sample-key'
            })
        })
    );
    expect(mocks.warning).not.toHaveBeenCalled();
    expect(store.translationApi).toBe(false);
});

it.each([
    [
        'https://translation.test/v1',
        'https://translation.test/v1/chat/completions'
    ],
    [
        'https://translation.test',
        'https://translation.test/'
    ],
    [
        'https://translation.test/gateway/v1/?version=1',
        'https://translation.test/gateway/v1/chat/completions?version=1'
    ],
    ['https://translation.test/custom', 'https://translation.test/custom']
])('resolves the configured endpoint %s', async (endpoint, expected) => {
    const store = useAdvancedSettingsStore();
    mocks.execute.mockResolvedValue({
        status: 200,
        data: JSON.stringify({ choices: [{ message: { content: 'Bonjour' } }] })
    });
    await store.testTranslation('Hello world', 'fr', {
        type: 'openai',
        endpoint,
        model: 'test-model'
    });
    expect(mocks.execute).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
            url: expected,
            method: 'POST'
        })
    );
});

it('keeps normal translation disabled while reporting test failures once to the dialog', async () => {
    const store = useAdvancedSettingsStore();
    await expect(store.translateText('Hello world', 'fr')).resolves.toBeNull();
    expect(mocks.execute).not.toHaveBeenCalled();
    expect(mocks.warning).toHaveBeenCalledExactlyOnceWith(
        'Translation API disabled'
    );
    mocks.warning.mockClear();

    mocks.execute.mockResolvedValue({ status: 401, data: '{}' });
    await expect(
        store.testTranslation('Hello world', 'fr', { type: 'openai' })
    ).rejects.toMatchObject({ reason: 'http', status: 401 });
    expect(mocks.execute).toHaveBeenCalledOnce();
    expect(mocks.warning).not.toHaveBeenCalled();
    expect(mocks.error).not.toHaveBeenCalled();
});

it('uses the configured provider and the popup target even when profile translation is disabled', async () => {
    const store = useAdvancedSettingsStore();
    store.translationApiType = 'openai';
    store.translationApiPrompt = 'Keep the original tone.';
    mocks.execute.mockResolvedValue({
        status: 200,
        data: JSON.stringify({ choices: [{ message: { content: 'Bonjour' } }] })
    });

    await expect(store.translateFloatingChatboxText('Hello', 'fr')).resolves.toBe('Bonjour');
    const request = JSON.parse(mocks.execute.mock.lastCall[0].body);
    expect(request.messages[0].content).toContain('Keep the original tone.');
    expect(request.messages[0].content).toContain('into fr.');
    expect(store.translationApi).toBe(false);
});

it('uses native Claude messages and records the API-reported tokens for each target', async () => {
    const store = useAdvancedSettingsStore();
    await flushPromises();
    store.translationApiType = 'claude';
    store.translationApiKey = 'existing-openai-key';
    await store.saveClaudeTranslationConfig({
        endpoint: 'https://gateway.test/anthropic',
        model: 'claude-test',
        key: 'claude-key',
        prompt: 'Keep the original tone.'
    });
    expect(mocks.setObject).toHaveBeenCalledWith('VRCX_translationAPIClaudeConfig', expect.objectContaining({
        key: 'claude-key'
    }));
    expect(store.translationApiKey).toBe('existing-openai-key');

    mocks.execute.mockResolvedValue({
        status: 200,
        data: JSON.stringify({
            model: 'claude-versioned',
            content: [
                { type: 'thinking', thinking: 'internal' },
                { type: 'text', text: 'Bon' },
                { type: 'text', text: 'jour' }
            ],
            usage: { input_tokens: 16, cache_creation_input_tokens: 7, cache_read_input_tokens: 11, output_tokens: 5 }
        })
    });

    await expect(store.translateFloatingChatboxText('Hello', 'fr')).resolves.toBe('Bonjour');
    const request = mocks.execute.mock.lastCall[0];
    expect(request.url).toBe('https://gateway.test/anthropic/v1/messages');
    expect(request.headers).toMatchObject({
        'x-api-key': 'claude-key',
        'anthropic-version': '2023-06-01'
    });
    expect(request.headers.Authorization).toBeUndefined();
    expect(JSON.parse(request.body)).toMatchObject({
        model: 'claude-test',
        max_tokens: 4096,
        system: expect.stringContaining('into fr.'),
        messages: [{ role: 'user', content: 'Hello' }]
    });
    await store.testTranslation('Hello again', 'ja', { type: 'claude' });
    expect(store.translationUsage).toMatchObject([
        {
            provider: 'claude', targetLang: 'ja', isTest: true,
            input: 'Hello again', output: 'Bonjour', tokens: { input: 34, output: 5, total: 39 }
        },
        {
            provider: 'claude', model: 'claude-versioned', targetLang: 'fr', isTest: false,
            input: 'Hello', output: 'Bonjour', tokens: { input: 34, output: 5, total: 39 }
        }
    ]);
    expect(JSON.stringify(store.translationUsage)).not.toMatch(/claude-key|Keep the original tone|internal/);
});

it('fetches Claude models with the matching Messages endpoint and API key', async () => {
    const store = useAdvancedSettingsStore();
    mocks.execute.mockResolvedValue({ status: 200, data: '{"data":[{"id":"claude-test"}]}' });
    await expect(store.fetchAvailableModels({
        type: 'claude', endpoint: 'https://api.anthropic.com/v1/messages', key: 'claude-key'
    })).resolves.toEqual(['claude-test']);
    expect(mocks.execute).toHaveBeenCalledWith({
        url: 'https://api.anthropic.com/v1/models?limit=100',
        method: 'GET',
        headers: { 'x-api-key': 'claude-key', 'anthropic-version': '2023-06-01' }
    });
});

it('reports OpenAI-compatible counts and distinguishes omitted usage from zero tokens', async () => {
    const store = useAdvancedSettingsStore();
    const output = '  Bonjour\nà tous  ';
    const response = { choices: [{ message: { content: output } }] };
    mocks.execute.mockResolvedValueOnce({
        status: 200,
        data: JSON.stringify({ ...response, usage: { prompt_tokens: 0, completion_tokens: 4, total_tokens: 4 } })
    }).mockResolvedValueOnce({
        status: 200,
        data: JSON.stringify(response)
    });
    const config = { type: 'openai' };
    await expect(store.testTranslation('Hello\neveryone', 'fr', config)).resolves.toBe('Bonjour\nà tous');
    await store.testTranslation('Hello', 'fr', config);
    expect(store.translationUsage.map(({ tokens }) => tokens)).toEqual([null, { input: 0, output: 4, total: 4 }]);
    expect(store.translationUsage[1]).toMatchObject({ input: 'Hello\neveryone', output });
});

it('records the source and translated text even when Google does not report tokens', async () => {
    const store = useAdvancedSettingsStore();
    mocks.execute.mockResolvedValue({
        status: 200,
        data: '{"data":{"translations":[{"translatedText":"你好"}]}}'
    });
    await expect(store.testTranslation('Hello', 'zh-CN', { type: 'google', key: 'sample-key' })).resolves.toBe('你好');
    expect(store.translationUsage[0]).toMatchObject({
        provider: 'google', input: 'Hello', output: '你好', tokens: null
    });
});

it('distinguishes an invalid endpoint, an unreachable service and an unusable response', async () => {
    const store = useAdvancedSettingsStore();
    const draft = { type: 'openai', endpoint: 'missing-scheme.test/v1' };
    await expect(
        store.testTranslation('Hello', 'fr', draft)
    ).rejects.toMatchObject({ reason: 'endpoint' });
    expect(mocks.execute).not.toHaveBeenCalled();

    draft.endpoint = 'https://translation.test/v1';
    mocks.execute.mockRejectedValueOnce(new Error('Transport details'));
    await expect(
        store.testTranslation('Hello', 'fr', draft)
    ).rejects.toMatchObject({
        message: 'Translation test failed',
        reason: 'connection'
    });

    mocks.execute.mockResolvedValueOnce({
        status: 200,
        data: '{"choices":[]}'
    });
    await expect(
        store.testTranslation('Hello', 'fr', draft)
    ).rejects.toMatchObject({ reason: 'response' });
});
