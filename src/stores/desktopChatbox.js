import { defineStore } from 'pinia';
import { onScopeDispose, ref, watch } from 'vue';
import configRepository from '../services/config';
import { readNativeThemeColors } from '../services/nativeThemeColors';
import { watchState } from '../services/watchState';
import { normalizeChatboxText, useChatboxStore } from './chatbox';
import { useAdvancedSettingsStore } from './settings/advanced';
import { useAppearanceSettingsStore } from './settings/appearance';

const settingKey = 'VRCX_desktopChatboxHotkey';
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
    const advanced = useAdvancedSettingsStore();
    const appearance = useAppearanceSettingsStore();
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
                    Boolean(advanced.translationApi),
                    appearance.appLanguage,
                    palette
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
            () => watchState.isLoggedIn,
            () => Boolean(advanced.translationApi),
            () => appearance.appLanguage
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
            enabled.value = Boolean(
                await configRepository.getBool(settingKey, false)
            );
        } catch {
            setupFailed.value = true;
        } finally {
            ready.value = true;
        }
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
        const draft = normalizeChatboxText(text);
        if (!draft || draft.includes('\0')) return '';

        if (operation === 'send')
            return (await useChatboxStore().sendMessage(draft)) ? 'sent' : '';
        if (operation === 'translate' && advanced.translationApi) {
            const translation = await advanced.translateText(
                draft,
                advanced.bioLanguage
            );
            return typeof translation === 'string' && translation.length <= 4096
                ? normalizeChatboxText(translation)
                : '';
        }
        return '';
    }

    return { supported, enabled, ready, setupFailed, init, setEnabled, run };
});
