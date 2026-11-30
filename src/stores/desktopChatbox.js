import { defineStore } from 'pinia';
import { computed, onScopeDispose, ref, watch } from 'vue';
import configRepository from '../services/config';
import { readNativeThemeColors } from '../services/nativeThemeColors';
import { watchState } from '../services/watchState';
import { isOscPortValid, normalizeChatboxText, useChatboxStore } from './chatbox';
import { useAdvancedSettingsStore } from './settings/advanced';
import { useAppearanceSettingsStore } from './settings/appearance';
import {
    desktopChatboxDefaults,
    formatDesktopChatboxTranslation,
    normalizeDesktopChatboxSettings
} from './desktopChatboxSettings';

const settingKey = 'VRCX_desktopChatboxHotkey';
const optionsKey = 'VRCX_desktopChatboxOptions';
const themeVariables = {
    surface: '--popover',
    foreground: '--popover-foreground',
    input: '--background',
    border: '--border',
    inputBorder: '--input',
    ring: '--ring',
    muted: '--muted-foreground',
    destructive: '--destructive',
    primary: '--primary',
    primaryForeground: '--primary-foreground',
    secondary: '--secondary',
    secondaryForeground: '--secondary-foreground',
    hover: '--accent'
};
const themeStyles = new Set(['app-theme-mode-style', 'app-theme-color-style']);

export const useDesktopChatboxStore = defineStore('DesktopChatbox', () => {
    const supported =
        typeof window.AppApi?.SetDesktopChatboxHotkey === 'function';
    const enabled = ref(false);
    const ready = ref(false);
    const setupFailed = ref(false);
    const settings = ref(
        normalizeDesktopChatboxSettings(desktopChatboxDefaults)
    );
    const settingsSaveFailed = ref(false);
    const advanced = useAdvancedSettingsStore();
    const appearance = useAppearanceSettingsStore();
    const chatbox = useChatboxStore();
    const oscPort = computed(() => (isOscPortValid(chatbox.port) ? chatbox.port : 0));
    let pendingConfig = Promise.resolve();
    let configVersion = 0;

    function configureHost() {
        if (!supported) return;
        const version = ++configVersion;
        pendingConfig = pendingConfig.then(async () => {
            if (version !== configVersion) return;
            const active = enabled.value && watchState.isLoggedIn;
            let success = false;
            try {
                const palette = active
                    ? JSON.stringify(
                          readNativeThemeColors(themeVariables, {
                              background: 'surface'
                          })
                      )
                    : '';
                success = await window.AppApi.SetDesktopChatboxHotkey(
                    active,
                    settings.value.translationEnabled,
                    appearance.appLanguage,
                    palette,
                    settings.value.shortcut.key,
                    settings.value.shortcut.modifiers,
                    settings.value.autoSize,
                    settings.value.sendShortcut.key,
                    settings.value.sendShortcut.modifiers,
                    settings.value.sendTranslation,
                    settings.value.showPreview,
                    oscPort.value
                );
            } catch {
                // The browser or its native window may be closing.
            }
            if (version === configVersion)
                setupFailed.value = active && !success;
        });
    }

    watch(
        [
            enabled,
            oscPort,
            () => watchState.isLoggedIn,
            () => settings.value.translationEnabled,
            () => appearance.appLanguage,
            () => settings.value.shortcut.key,
            () => settings.value.shortcut.modifiers,
            () => settings.value.autoSize,
            () => settings.value.sendShortcut.key,
            () => settings.value.sendShortcut.modifiers
        ],
        configureHost
    );

    if (supported) {
        const refreshTheme = () => {
            if (enabled.value && watchState.isLoggedIn) configureHost();
        };
        const observer = new MutationObserver(refreshTheme);
        observer.observe(document.documentElement, {
            attributes: true,
            attributeFilter: ['class', 'data-theme', 'data-theme-color']
        });
        const onStylesheetLoad = (event) => {
            if (themeStyles.has(event.target?.id)) refreshTheme();
        };
        document.addEventListener('load', onStylesheetLoad, true);
        onScopeDispose(() => {
            observer.disconnect();
            document.removeEventListener('load', onStylesheetLoad, true);
        });
    }

    async function init() {
        if (!supported || ready.value) return;
        try {
            const [savedEnabled, savedOptions] = await Promise.all([
                configRepository.getBool(settingKey, false),
                configRepository.getString(optionsKey, '{}')
            ]);
            let options;
            try {
                options = JSON.parse(savedOptions);
            } catch {
                // A malformed options entry should not disable the existing shortcut.
            }
            settings.value = normalizeDesktopChatboxSettings(options);
            if (typeof options?.translationEnabled !== 'boolean') {
                try {
                    const translationEnabled = await configRepository.getBool(
                        'VRCX_translationAPI',
                        false
                    );
                    settings.value = normalizeDesktopChatboxSettings({
                        ...settings.value,
                        translationEnabled
                    });
                    await configRepository.setString(
                        optionsKey,
                        JSON.stringify(settings.value)
                    );
                } catch {
                    settingsSaveFailed.value = true;
                }
            }
            enabled.value = Boolean(savedEnabled);
        } catch {
            setupFailed.value = true;
        } finally {
            ready.value = true;
        }
    }

    let savingSettings = Promise.resolve();
    function updateSettings(changes) {
        savingSettings = savingSettings.then(async () => {
            const next = normalizeDesktopChatboxSettings({
                ...settings.value,
                ...changes
            });
            try {
                await configRepository.setString(
                    optionsKey,
                    JSON.stringify(next)
                );
                settings.value = next;
                settingsSaveFailed.value = false;
            } catch {
                settingsSaveFailed.value = true;
            }
        });
        return savingSettings;
    }

    async function setEnabled(value) {
        try {
            await configRepository.setBool(settingKey, value);
            setupFailed.value = false;
            enabled.value = value;
        } catch {
            setupFailed.value = true;
        }
    }

    async function run(operation, text) {
        if (
            !enabled.value ||
            !watchState.isLoggedIn ||
            typeof text !== 'string' ||
            text.length > 4096
        )
            return '';
        if (operation === 'set-send-translation' || operation === 'set-show-preview') {
            if (text === 'true' || text === 'false') {
                const setting = operation === 'set-send-translation' ? 'sendTranslation' : 'showPreview';
                await updateSettings({ [setting]: text === 'true' });
            }
            return '';
        }
        const draft = normalizeChatboxText(text);
        if (!draft || draft.includes('\0')) return '';

        if (operation === 'send') {
            const sent = await chatbox.sendMessage(draft, {
                includeDeviceInfo: false
            });
            return sent ? 'sent' : '';
        }
        if (operation === 'translate' && settings.value.translationEnabled) {
            const options = settings.value;
            const targets = options.targets.map((target) =>
                target === 'inherit' ? advanced.bioLanguage : target
            );
            const translations = await Promise.all(
                targets.map(async (language) => {
                    const result = await advanced.translateFloatingChatboxText(
                        draft,
                        language
                    );
                    const text =
                        typeof result === 'string' && result.length <= 4096
                            ? normalizeChatboxText(result)
                            : '';
                    return { language, text };
                })
            );
            if (
                !enabled.value ||
                !watchState.isLoggedIn ||
                !settings.value.translationEnabled ||
                translations.some(({ text }) => !text || text.includes('\0'))
            )
                return '';
            const formatted = normalizeChatboxText(
                formatDesktopChatboxTranslation(draft, translations, options)
            );
            return formatted.length <= 4096 ? formatted : '';
        }
        return '';
    }

    return {
        supported,
        enabled,
        ready,
        setupFailed,
        settings,
        settingsSaveFailed,
        init,
        setEnabled,
        updateSettings,
        run
    };
});
