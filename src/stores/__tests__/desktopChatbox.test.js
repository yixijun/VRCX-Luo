import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick } from 'vue';
import { watchState } from '../../services/watchState';
import { useDesktopChatboxStore } from '../desktopChatbox';

const mocks = vi.hoisted(() => ({
    getBool: vi.fn(),
    setBool: vi.fn(),
    configureHost: vi.fn(),
    translate: vi.fn(),
    send: vi.fn()
}));

vi.mock('../../services/config', () => ({
    default: { getBool: mocks.getBool, setBool: mocks.setBool }
}));
vi.mock('../chatbox', async (importOriginal) => ({
    ...(await importOriginal()),
    useChatboxStore: () => ({ sendMessage: mocks.send })
}));
vi.mock('../game', () => ({ useGameStore: vi.fn() }));
vi.mock('../gameLog', () => ({ useGameLogStore: vi.fn() }));
vi.mock('../settings/advanced', () => ({
    useAdvancedSettingsStore: () => ({
        translationApi: true,
        bioLanguage: 'ja',
        translateText: mocks.translate
    })
}));
vi.mock('../settings/appearance', () => ({
    useAppearanceSettingsStore: () => ({ appLanguage: 'zh-CN' })
}));

describe('desktop Chatbox', () => {
    let store;

    beforeEach(() => {
        vi.resetAllMocks();
        mocks.getBool.mockResolvedValue(false);
        mocks.configureHost.mockResolvedValue(true);
        watchState.isLoggedIn = false;
        vi.stubGlobal('AppApi', {
            SetDesktopChatboxHotkey: mocks.configureHost
        });
        setActivePinia(createPinia());
        store = useDesktopChatboxStore();
    });

    afterEach(() => {
        store.$dispose();
        watchState.isLoggedIn = false;
        vi.unstubAllGlobals();
    });

    it('keeps the shortcut disabled by default and releases it on logout', async () => {
        watchState.isLoggedIn = true;
        await store.init();
        await nextTick();
        expect(mocks.configureHost).not.toHaveBeenCalledWith(
            true,
            true,
            'zh-CN'
        );

        await store.setEnabled(true);
        await nextTick();
        expect(mocks.setBool).toHaveBeenCalledWith(
            'VRCX_desktopChatboxHotkey',
            true
        );
        expect(mocks.configureHost).toHaveBeenLastCalledWith(
            true,
            true,
            'zh-CN'
        );

        watchState.isLoggedIn = false;
        await nextTick();
        await Promise.resolve();
        expect(mocks.configureHost).toHaveBeenLastCalledWith(
            false,
            true,
            'zh-CN'
        );
    });

    it('returns a translation without sending it until explicitly requested', async () => {
        watchState.isLoggedIn = true;
        await store.setEnabled(true);
        mocks.translate.mockResolvedValue('こんにちは');
        mocks.send.mockResolvedValue(true);

        await expect(store.run('translate', ' 你好 ')).resolves.toBe(
            'こんにちは'
        );
        expect(mocks.translate).toHaveBeenCalledWith('你好', 'ja');
        expect(mocks.send).not.toHaveBeenCalled();

        await expect(store.run('send', ' こんにちは ')).resolves.toBe('sent');
        expect(mocks.send).toHaveBeenCalledExactlyOnceWith('こんにちは');
    });

    it('ignores requests when disabled or logged out', async () => {
        watchState.isLoggedIn = true;
        await expect(store.run('send', 'Hello')).resolves.toBe('');
        await store.setEnabled(true);
        watchState.isLoggedIn = false;
        await expect(store.run('translate', 'Hello')).resolves.toBe('');
        expect(mocks.translate).not.toHaveBeenCalled();
        expect(mocks.send).not.toHaveBeenCalled();
    });
});
