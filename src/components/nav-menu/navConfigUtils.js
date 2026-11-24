import dayjs from 'dayjs';

import { isToolNavKey } from '../../shared/constants';
import { AI_NAV_KEY } from './navLayoutDefaults';
import { collectLayoutKeys } from './navLayoutHelpers';

export const NAV_CONFIG_KEY = 'VRCX_customNavMenuLayoutList';
const NAV_CONFIG_VERSION = 1;

export function serializeNavConfig(layout, hiddenKeys) {
    return JSON.stringify({ version: NAV_CONFIG_VERSION, layout, hiddenKeys });
}

function currentNavKey(key) {
    return key === 'tool-screenshot-metadata' ? 'tool-screenshot-album' : key;
}

export function generateNavFolderId() {
    if (
        typeof crypto !== 'undefined' &&
        typeof crypto.randomUUID === 'function'
    ) {
        return `nav-folder-${crypto.randomUUID()}`;
    }

    return `nav-folder-${dayjs().toISOString()}-${Math.random().toString().slice(2, 4)}`;
}

export function createNavDefinitionMap(definitions = []) {
    const map = new Map();
    definitions.forEach((definition) => {
        if (definition?.key) {
            map.set(definition.key, definition);
        }
    });
    return map;
}

export function buildNavDefinitionsForLayout(
    baseDefinitions = [],
    dashboardDefinitions = [],
    layout = [],
    hiddenKeys = []
) {
    const keysInLayout = collectLayoutKeys(layout);
    const hiddenSet = new Set(Array.isArray(hiddenKeys) ? hiddenKeys : []);
    const visibleBaseDefinitions = baseDefinitions.filter(
        (definition) =>
            !isToolNavKey(definition.key) || keysInLayout.has(definition.key)
    );
    const visibleDashboardDefinitions = dashboardDefinitions.filter(
        (definition) =>
            keysInLayout.has(definition.key) || hiddenSet.has(definition.key)
    );

    return [...visibleBaseDefinitions, ...visibleDashboardDefinitions];
}

/**
 * @param {{getString: (key: string) => Promise<string | null>}} repository
 * @param {any[]} fallbackLayout
 * @param {{configKey?: string, filterHiddenKey?: (key: string) => boolean}} [options]
 * @returns {Promise<{layout: any[], hiddenKeys: string[], needsSave: boolean}>}
 */
export async function loadStoredNavConfig(
    repository,
    fallbackLayout,
    { configKey = NAV_CONFIG_KEY, filterHiddenKey = () => true } = {}
) {
    let layout = fallbackLayout;
    let hiddenKeys = [];
    let needsSave = false;

    const storedValue = await repository.getString(configKey);
    if (!storedValue) {
        return { layout, hiddenKeys, needsSave };
    }

    try {
        const parsed = JSON.parse(storedValue);
        if (Array.isArray(parsed)) {
            layout = parsed;
        } else if (Array.isArray(parsed?.layout)) {
            layout = parsed.layout;
            hiddenKeys = Array.isArray(parsed.hiddenKeys)
                ? parsed.hiddenKeys.map(currentNavKey).filter(filterHiddenKey)
                : [];
        }
        layout = layout.map((entry) => {
            if (entry?.type === 'item') {
                return { ...entry, key: currentNavKey(entry.key) };
            }
            if (entry?.type === 'folder' && Array.isArray(entry.items)) {
                return { ...entry, items: entry.items.map(currentNavKey) };
            }
            return entry;
        });
        if (
            (Array.isArray(parsed) || Array.isArray(parsed?.layout)) &&
            (parsed.version ?? 0) < NAV_CONFIG_VERSION &&
            collectLayoutKeys(fallbackLayout).has(AI_NAV_KEY)
        ) {
            needsSave = true;
            if (!layout.length) {
                layout = fallbackLayout;
            } else if (
                !collectLayoutKeys(layout).has(AI_NAV_KEY) &&
                !parsed.hiddenKeys?.includes?.(AI_NAV_KEY)
            ) {
                const beforeTools = layout.findIndex(
                    (entry) =>
                        entry?.type === 'item' &&
                        (entry.key === 'tools' || entry.key === 'direct-access')
                );
                layout.splice(
                    beforeTools === -1 ? layout.length : beforeTools,
                    0,
                    { type: 'item', key: AI_NAV_KEY }
                );
            }
        }
    } catch {
        // keep defaults
    }

    return { layout, hiddenKeys, needsSave };
}
