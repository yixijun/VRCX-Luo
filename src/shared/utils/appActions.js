import { toast } from 'vue-sonner';

import { useExternalLinkStore, useSearchStore } from '../../stores';
import { escapeTag } from './base/string';
import { i18n } from '../../plugins/i18n';

/**
 * @param {string} fileName
 * @param {*} data
 */
function downloadAndSaveJson(fileName, data) {
    if (!fileName || !data) {
        return;
    }
    try {
        const link = document.createElement('a');
        link.setAttribute(
            'href',
            `data:application/json;charset=utf-8,${encodeURIComponent(
                JSON.stringify(data, null, 2)
            )}`
        );
        link.setAttribute('download', `${fileName}.json`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    } catch {
        toast.error(escapeTag(i18n.global.t('message.json_download_failed')));
    }
}

/**
 *
 * @param {string} text
 * @param {string} message
 */
function copyToClipboard(text, message = i18n.global.t('message.copied_successfully')) {
    navigator.clipboard
        .writeText(text)
        .then(() => {
            toast.success(message);
        })
        .catch((err) => {
            console.error('Copy failed:', err);
            toast.error(i18n.global.t('message.copy_failed'));
        });
}

/**
 *
 * @param {string} link
 */
function openExternalLink(link) {
    const searchStore = useSearchStore();
    if (searchStore.directAccessParse(link)) {
        return;
    }

    useExternalLinkStore().showExternalLinkDialog(link);
}

function openDiscordProfile(discordId) {
    if (!discordId) {
        toast.error(i18n.global.t('message.discord_profile.no_id'));
        return;
    }
    AppApi.OpenDiscordProfile(discordId).catch((err) => {
        console.error('Failed to open Discord profile:', err);
        toast.error(i18n.global.t('message.discord_profile.open_failed'));
    });
}

// #region | App: Random unsorted app methods, data structs, API functions, and an API feedback/file analysis event

function openFolderGeneric(path, isFolder = true) {
    AppApi.OpenFolderAndSelectItem(path, isFolder);
}

export {
    downloadAndSaveJson,
    copyToClipboard,
    openExternalLink,
    openDiscordProfile,
    openFolderGeneric
};
