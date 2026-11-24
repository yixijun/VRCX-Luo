import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useAdvancedSettingsStore } from '../advanced';

const mocks = vi.hoisted(() => ({
    execute: vi.fn(),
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
