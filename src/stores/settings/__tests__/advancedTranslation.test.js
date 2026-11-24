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
    ).resolves.toBeNull();
    expect(mocks.execute).toHaveBeenCalledOnce();
    expect(mocks.warning).not.toHaveBeenCalled();
    expect(mocks.error).not.toHaveBeenCalled();
});
