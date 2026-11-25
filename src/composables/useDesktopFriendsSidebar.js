import { ref } from 'vue';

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

export function useDesktopFriendsSidebar(api = window.AppApi, storage = window.localStorage) {
    const saved = readPreferences(storage);
    const supported = typeof api?.SetDesktopFriendsSidebar === 'function';
    const active = ref(false);
    const autoHide = ref(saved?.autoHide !== false);
    const side = ref(validSide(saved?.side) ? saved.side : 'right');
    const busy = ref(false);
    let pending = 0;
    let queue = Promise.resolve();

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

    function configure(enabled, hideAtEdge, dockSide) {
        if (!supported) return Promise.resolve(false);
        pending++;
        busy.value = true;
        const operation = queue.then(async () => {
            const hide = hideAtEdge ?? autoHide.value;
            const nextSide = validSide(dockSide) ? dockSide : null;
            const placement = enabled ? nextSide ?? (active.value ? '' : side.value) : '';
            try {
                if (!(await api.SetDesktopFriendsSidebar(enabled, hide, placement))) return false;
                const changed = hide !== autoHide.value || (nextSide && nextSide !== side.value);
                active.value = enabled;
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

    return { supported, active, autoHide, side, busy, configure, rememberDock };
}
