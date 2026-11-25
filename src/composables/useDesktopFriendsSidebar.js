import { ref } from 'vue';

export const desktopFriendsSidebarKey = Symbol('desktopFriendsSidebar');

export function useDesktopFriendsSidebar(api = window.AppApi) {
    const supported = typeof api?.SetDesktopFriendsSidebar === 'function';
    const active = ref(false);
    const autoHide = ref(true);
    const busy = ref(false);
    let pending = 0;
    let queue = Promise.resolve();

    function configure(enabled, hideAtEdge) {
        if (!supported) return Promise.resolve(false);
        pending++;
        busy.value = true;
        const operation = queue.then(async () => {
            const hide = hideAtEdge ?? autoHide.value;
            try {
                if (!(await api.SetDesktopFriendsSidebar(enabled, hide))) return false;
                active.value = enabled;
                autoHide.value = hide;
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

    return { supported, active, autoHide, busy, configure };
}
