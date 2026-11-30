import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { nextTick, reactive } from 'vue';
import { watchState } from '../../services/watchState';
import { defaultOscPort, useChatboxStore } from '../chatbox';
import { useDesktopChatboxStore } from '../desktopChatbox';

const mocks = vi.hoisted(() => ({
    getBool: vi.fn(),
    setBool: vi.fn(),
    getString: vi.fn(),
    setString: vi.fn(),
    configureHost: vi.fn(),
    readColors: vi.fn(),
    translate: vi.fn(),
    send: vi.fn()
}));

vi.mock('../../services/config', () => ({
    default: {
        getBool: mocks.getBool,
        setBool: mocks.setBool,
        getString: mocks.getString,
        setString: mocks.setString
    }
}));
vi.mock('../../services/nativeThemeColors', () => ({
    readNativeThemeColors: mocks.readColors
}));
vi.mock('../chatbox', async (importOriginal) => {
    const actual = await importOriginal();
    const chatbox = reactive({ port: actual.defaultOscPort, sendMessage: mocks.send });
    return { ...actual, useChatboxStore: () => chatbox };
});
vi.mock('../game', () => ({ useGameStore: vi.fn() }));
vi.mock('../gameLog', () => ({ useGameLogStore: vi.fn() }));
vi.mock('../settings/advanced', () => ({
    useAdvancedSettingsStore: () => ({
        bioLanguage: 'ja',
        translateFloatingChatboxText: mocks.translate
    })
}));
vi.mock('../settings/appearance', () => ({
    useAppearanceSettingsStore: () => ({ appLanguage: 'zh-CN' })
}));

describe('desktop Chatbox', () => {
    let store;

    beforeEach(() => {
        vi.resetAllMocks();
        useChatboxStore().port = defaultOscPort;
        mocks.getBool.mockImplementation(async (key) => key === 'VRCX_translationAPI');
        mocks.getString.mockResolvedValue('{}');
        mocks.configureHost.mockResolvedValue(true);
        mocks.readColors.mockReturnValue({
            surface: '#ffffff',
            primary: '#1948ea'
        });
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
        document.documentElement.removeAttribute('data-theme-color');
    });

    it('keeps the shortcut disabled by default and releases it on logout', async () => {
        watchState.isLoggedIn = true;
        await store.init();
        await nextTick();
        expect(mocks.configureHost).not.toHaveBeenCalledWith(
            true,
            true,
            'zh-CN',
            expect.any(String),
            89,
            0,
            true,
            13,
            2,
            false,
            true,
            defaultOscPort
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
            'zh-CN',
            '{"surface":"#ffffff","primary":"#1948ea"}',
            89,
            0,
            true,
            13,
            2,
            false,
            true,
            defaultOscPort
        );

        watchState.isLoggedIn = false;
        await nextTick();
        await Promise.resolve();
        expect(mocks.configureHost).toHaveBeenLastCalledWith(
            false,
            true,
            'zh-CN',
            '',
            89,
            0,
            true,
            13,
            2,
            false,
            true,
            defaultOscPort
        );
    });

    it('updates the native typing port with the current Chatbox connection', async () => {
        watchState.isLoggedIn = true;
        await store.init();
        await store.setEnabled(true);

        const chatbox = useChatboxStore();
        chatbox.port = 9001;
        await vi.waitFor(() => expect(mocks.configureHost.mock.lastCall.at(-1)).toBe(9001));

        chatbox.port = '';
        await vi.waitFor(() => expect(mocks.configureHost.mock.lastCall.at(-1)).toBe(0));
        expect(mocks.configureHost.mock.lastCall[0]).toBe(true);
    });

    it('refreshes the native palette when the app theme or its stylesheet changes', async () => {
        watchState.isLoggedIn = true;
        await store.init();
        await store.setEnabled(true);
        await nextTick();
        mocks.readColors.mockReturnValue({
            surface: '#18181b',
            primary: '#1948ea'
        });
        document.documentElement.setAttribute('data-theme-color', 'blue');
        await vi.waitFor(() =>
            expect(mocks.configureHost).toHaveBeenLastCalledWith(
                true,
                true,
                'zh-CN',
                '{"surface":"#18181b","primary":"#1948ea"}',
                89,
                0,
                true,
                13,
                2,
                false,
                true,
                defaultOscPort
            )
        );

        mocks.readColors.mockReturnValue({
            surface: '#18181b',
            primary: '#4670f0'
        });
        const stylesheet = document.createElement('link');
        stylesheet.id = 'app-theme-color-style';
        document.head.append(stylesheet);
        try {
            stylesheet.dispatchEvent(new Event('load'));
            await vi.waitFor(() =>
                expect(mocks.configureHost).toHaveBeenLastCalledWith(
                    true,
                    true,
                    'zh-CN',
                    '{"surface":"#18181b","primary":"#4670f0"}',
                    89,
                    0,
                    true,
                    13,
                    2,
                    false,
                    true,
                    defaultOscPort
                )
            );
        } finally {
            stylesheet.remove();
        }
    });

    it('returns a translation without sending it until explicitly requested', async () => {
        watchState.isLoggedIn = true;
        await store.init();
        await store.setEnabled(true);
        mocks.translate.mockResolvedValue('こんにちは');
        mocks.send.mockResolvedValue(true);

        await expect(store.run('translate', ' 你好 ')).resolves.toBe(
            'こんにちは'
        );
        expect(mocks.translate).toHaveBeenCalledWith('你好', 'ja');
        expect(mocks.send).not.toHaveBeenCalled();

        await expect(store.run('send', ' こんにちは ')).resolves.toBe('sent');
        expect(mocks.send).toHaveBeenCalledExactlyOnceWith('こんにちは', { includeDeviceInfo: false });
    });

    it('loads the saved shortcut and replaces the native registration when options change', async () => {
        watchState.isLoggedIn = true;
        mocks.getBool.mockResolvedValue(true);
        mocks.getString.mockResolvedValue(
            '{"shortcut":{"key":75,"modifiers":3},"autoSize":false,"target":"ja"}'
        );
        await store.init();
        expect(JSON.parse(mocks.setString.mock.lastCall[1])).toMatchObject({
            translationEnabled: true,
            targets: ['ja']
        });
        await vi.waitFor(() =>
            expect(mocks.configureHost).toHaveBeenLastCalledWith(
                true,
                true,
                'zh-CN',
                expect.any(String),
                75,
                3,
                false,
                13,
                2,
                false,
                true,
                defaultOscPort
            )
        );
        await Promise.all([
            store.updateSettings({ shortcut: { key: 112, modifiers: 4 } }),
            store.updateSettings({ autoSize: true }),
            store.updateSettings({ sendShortcut: { key: 13, modifiers: 0 } })
        ]);
        expect(JSON.parse(mocks.setString.mock.lastCall[1])).toMatchObject({
            shortcut: { key: 112, modifiers: 4 },
            sendShortcut: { key: 13, modifiers: 0 },
            autoSize: true
        });
        await vi.waitFor(() =>
            expect(mocks.configureHost).toHaveBeenLastCalledWith(
                true,
                true,
                'zh-CN',
                expect.any(String),
                112,
                4,
                true,
                13,
                0,
                false,
                true,
                defaultOscPort
            )
        );
    });

    it.each([
        ['original-first', '你好\nHello'],
        ['translation-first', 'Hello\n你好'],
        ['custom', 'EN: Hello / 你好']
    ])(
        'previews %s output using the popup language without sending it',
        async (format, expected) => {
            watchState.isLoggedIn = true;
            await store.setEnabled(true);
            await store.updateSettings({
                translationEnabled: true,
                targets: ['en'],
                format,
                template: 'EN: {translation} / {original}'
            });
            mocks.translate.mockResolvedValue('Hello');
            await expect(store.run('translate', '你好')).resolves.toBe(
                expected
            );
            expect(mocks.translate).toHaveBeenCalledWith('你好', 'en');
            expect(mocks.send).not.toHaveBeenCalled();
        }
    );

    it('keeps an explicitly disabled popup translation off after loading legacy global settings', async () => {
        watchState.isLoggedIn = true;
        mocks.getString.mockResolvedValue('{"translationEnabled":false}');
        await store.init();
        await store.setEnabled(true);
        await vi.waitFor(() =>
            expect(mocks.configureHost).toHaveBeenLastCalledWith(
                true, false, 'zh-CN', expect.any(String), 89, 0, true, 13, 2, false, true, defaultOscPort
            )
        );
        await expect(store.run('translate', '你好')).resolves.toBe('');
        expect(mocks.translate).not.toHaveBeenCalled();
        expect(mocks.getBool).not.toHaveBeenCalledWith('VRCX_translationAPI', false);
    });

    it('combines several translations in selection order for preview', async () => {
        watchState.isLoggedIn = true;
        await store.setEnabled(true);
        await store.updateSettings({
            translationEnabled: true,
            targets: ['ja', 'en', 'ja'],
            format: 'original-first'
        });
        mocks.translate.mockImplementation(async (_, language) =>
            language === 'ja' ? 'こんにちは' : 'Hello'
        );
        await expect(store.run('translate', '你好')).resolves.toBe(
            '你好\nこんにちは\nHello'
        );
        expect(mocks.translate.mock.calls).toEqual([['你好', 'ja'], ['你好', 'en']]);
        expect(mocks.send).not.toHaveBeenCalled();

        await store.updateSettings({
            format: 'custom',
            template: '{translation:en} / {translation:ja}'
        });
        await expect(store.run('translate', '你好')).resolves.toBe('Hello / こんにちは');

        mocks.translate.mockResolvedValueOnce(null);
        await expect(store.run('translate', '你好')).resolves.toBe('');
    });

    it('saves the checkbox choice for the next launch and remembers unchecking it', async () => {
        watchState.isLoggedIn = true;
        await store.init();
        await store.setEnabled(true);
        await store.run('set-send-translation', 'true');
        const [key, saved] = mocks.setString.mock.lastCall;
        expect(key).toBe('VRCX_desktopChatboxOptions');
        expect(JSON.parse(saved).sendTranslation).toBe(true);
        expect(mocks.translate).not.toHaveBeenCalled();
        expect(mocks.send).not.toHaveBeenCalled();

        store.$dispose();
        setActivePinia(createPinia());
        store = useDesktopChatboxStore();
        mocks.getString.mockResolvedValue(saved);
        mocks.getBool.mockResolvedValue(true);
        await store.init();
        await vi.waitFor(() =>
            expect(mocks.configureHost).toHaveBeenLastCalledWith(
                true, true, 'zh-CN', expect.any(String), 89, 0, true, 13, 2, true, true, defaultOscPort
            )
        );
        await store.run('set-send-translation', 'false');
        expect(JSON.parse(mocks.setString.mock.lastCall[1]).sendTranslation).toBe(false);
    });

    it('restores the hidden preview independently of sending translations', async () => {
        watchState.isLoggedIn = true;
        mocks.getBool.mockResolvedValue(true);
        mocks.getString.mockResolvedValue('{"translationEnabled":true,"sendTranslation":true}');
        await store.init();
        await store.run('set-show-preview', 'false');
        const [key, saved] = mocks.setString.mock.lastCall;
        expect(key).toBe('VRCX_desktopChatboxOptions');
        expect(JSON.parse(saved)).toMatchObject({ sendTranslation: true, showPreview: false });

        store.$dispose();
        setActivePinia(createPinia());
        store = useDesktopChatboxStore();
        mocks.getString.mockResolvedValue(saved);
        await store.init();
        await vi.waitFor(() =>
            expect(mocks.configureHost).toHaveBeenLastCalledWith(
                true, true, 'zh-CN', expect.any(String), 89, 0, true, 13, 2, true, false, defaultOscPort
            )
        );
        mocks.translate.mockResolvedValue('こんにちは');
        await expect(store.run('translate', '你好')).resolves.toBe('こんにちは');
        expect(mocks.send).not.toHaveBeenCalled();
        await store.run('set-show-preview', 'true');
        expect(JSON.parse(mocks.setString.mock.lastCall[1])).toMatchObject({
            sendTranslation: true, showPreview: true
        });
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
