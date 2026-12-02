import { computed, ref, shallowRef } from 'vue';
import { openDesktopFriendsSidebarWindow } from './desktopFriendsSidebarWindow';

export const desktopFriendsSidebarKey = Symbol('desktopFriendsSidebar');
const preferenceKey = 'VRCX_desktopFriendsSidebarOptions';
const validSide = (value) => value === 'left' || value === 'right';

function readPreferences(storage) {
    try {
        return JSON.parse(storage.getItem(preferenceKey));
    } catch {
        return null;
    }
}

export function useDesktopFriendsSidebar(
    api = window.AppApi, storage = window.localStorage, openWindow = openDesktopFriendsSidebarWindow
) {
    const saved = readPreferences(storage);
    const supported = typeof api?.SetDesktopFriendsSidebarWindow === 'function';
    const target = shallowRef(null);
    const active = computed(() => target.value !== null);
    const autoHide = ref(saved?.autoHide !== false);
    const side = ref(validSide(saved?.side) ? saved.side : 'right');
    const busy = ref(false);
    let pending = 0;
    let queue = Promise.resolve(false);
    let popup = null;

    function savePreferences() {
        try {
            storage.setItem(preferenceKey, JSON.stringify({ autoHide: autoHide.value, side: side.value }));
        } catch {
            // The current session still keeps the selected settings.
        }
    }

    function rememberDock(nextSide) {
        if (!active.value || !validSide(nextSide) || side.value === nextSide) return;
        side.value = nextSide;
        savePreferences();
    }

    function configure(enabled, hideAtEdge, dockSide, title = '') {
        if (!supported) return Promise.resolve(false);
        pending++;
        busy.value = true;
        const operation = queue.then(async () => {
            const show = enabled ?? active.value;
            const hide = hideAtEdge ?? autoHide.value;
            const nextSide = validSide(dockSide) ? dockSide : null;
            const placement = show ? nextSide ?? (active.value ? '' : side.value) : '';
            try {
                if (!(await api.SetDesktopFriendsSidebarWindow(show, hide, placement, title))) return false;
                if (enabled && !popup) {
                    const opened = openWindow(title, () => {
                        if (popup === opened) {
                            popup = null;
                            target.value = null;
                        }
                    });
                    if (!opened) return false;
                    popup = opened;
                    target.value = popup.root;
                } else if (!enabled && popup) {
                    popup.close();
                    popup = null;
                    target.value = null;
                }
                const changed = hide !== autoHide.value || (nextSide && nextSide !== side.value);
                autoHide.value = hide;
                if (nextSide) side.value = nextSide;
                if (changed) savePreferences();
                return true;
            } catch {
                return false;
            } finally {
                busy.value = --pending > 0;
            }
        });
        queue = operation;
        return operation;
    }

    return { supported, active, target, autoHide, side, busy, configure, rememberDock };
}
