import { defineStore } from 'pinia';
import { ref, watch } from 'vue';
import configRepository from '../services/config';
import { watchState } from '../services/watchState';
import { normalizeChatboxText, useChatboxStore } from './chatbox';
import { useAdvancedSettingsStore } from './settings/advanced';
import { useAppearanceSettingsStore } from './settings/appearance';

const settingKey = 'VRCX_desktopChatboxHotkey';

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

    watch(
        [
            enabled,
            () => watchState.isLoggedIn,
            () => Boolean(advanced.translationApi),
            () => appearance.appLanguage
        ],
        ([preferred, loggedIn, canTranslate, language]) => {
            if (!supported) return;
            const active = preferred && loggedIn;
            const version = ++configVersion;
            pendingConfig = pendingConfig.then(async () => {
                if (version !== configVersion) return;
                let success = false;
                try {
                    success = await window.AppApi.SetDesktopChatboxHotkey(
                        active,
                        canTranslate,
                        language
                    );
                } catch {
                    // The browser or its native window may be closing.
                }
                if (version === configVersion)
                    setupFailed.value = active && !success;
            });
        }
    );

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
