import { onBeforeUnmount, watch } from 'vue';

/** Animate actual presence changes without animating virtual scroll mounts. */
export function useFriendPresenceMotion(getFriends, isEnabled) {
    let previous = new Map();
    const changed = new Map();
    const animations = new Set();
    watch(
        () =>
            getFriends().map((friend) => [
                friend.id,
                friend.state === 'online'
            ]),
        (entries) => {
            const now = Date.now();
            const next = new Map(entries);
            for (const [id, online] of next) {
                if (previous.has(id) && previous.get(id) !== online) {
                    changed.set(id, now);
                }
            }
            for (const [id, time] of changed) {
                if (!next.has(id) || now - time > 500) changed.delete(id);
            }
            previous = next;
        },
        { immediate: true }
    );

    function animate(element, entering) {
        const time = changed.get(element.dataset.friendId);
        if (
            time === undefined ||
            Date.now() - time > 500 ||
            !isEnabled() ||
            window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
            !element.animate
        ) {
            return;
        }

        let visual = element;
        if (!entering) {
            const parent = element.parentElement;
            if (!parent) return;
            // Keep the outgoing pixels while Vue removes the virtual row immediately.
            visual = element.cloneNode(true);
            visual.removeAttribute('data-index');
            visual.removeAttribute('data-friend-id');
            visual.setAttribute('inert', '');
            visual.setAttribute('aria-hidden', 'true');
            parent.append(visual);
        }

        // The virtualizer owns the row transform; animate opacity only.
        const animation = visual.animate(
            entering
                ? [{ opacity: 0 }, { opacity: 1 }]
                : [{ opacity: 1 }, { opacity: 0 }],
            { duration: entering ? 180 : 120, easing: 'ease-out' }
        );
        animations.add(animation);
        const finish = () => {
            animations.delete(animation);
            if (!entering) visual.remove();
        };
        animation.onfinish = finish;
        animation.oncancel = finish;
    }

    onBeforeUnmount(() => {
        for (const animation of animations) animation.cancel();
        animations.clear();
        changed.clear();
    });

    return {
        mounted: (element) => animate(element, true),
        beforeUnmount: (element) => animate(element, false)
    };
}
