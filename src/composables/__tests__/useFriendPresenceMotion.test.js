import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, nextTick, ref } from 'vue';
import { useFriendPresenceMotion } from '../useFriendPresenceMotion';

let wrapper;
afterEach(() => {
    wrapper?.unmount();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function setup() {
    const friends = ref([{ id: 'a', state: 'offline' }]);
    const enabled = ref(true);
    const reduced = ref(false);
    vi.stubGlobal('matchMedia', () => ({ matches: reduced.value }));
    let hooks;
    wrapper = mount(
        defineComponent({
            setup() {
                hooks = useFriendPresenceMotion(
                    () => friends.value,
                    () => enabled.value
                );
                return () => null;
            }
        })
    );
    const animation = { cancel: vi.fn() };
    const animate = vi.fn(() => animation);
    const parent = document.createElement('div');
    const element = document.createElement('div');
    element.animate = animate;
    vi.spyOn(element, 'cloneNode').mockImplementation((deep) => {
        const clone = HTMLElement.prototype.cloneNode.call(element, deep);
        clone.animate = animate;
        return clone;
    });
    element.dataset.friendId = 'a';
    element.dataset.index = '12';
    element.style.transform = 'translateY(570px)';
    element.textContent = 'Example friend';
    parent.append(element);
    return { friends, enabled, reduced, hooks, element, parent, animation, animate };
}

describe('friend presence motion', () => {
    it('skips initial display, new friends and ordinary virtual-scroll mounts', async () => {
        const { friends, hooks, element, parent, animate } = setup();
        hooks.mounted(element);
        friends.value.push({ id: 'b', state: 'online' });
        await nextTick();
        const newFriend = document.createElement('div');
        newFriend.dataset.friendId = 'b';
        hooks.mounted(newFriend);
        hooks.beforeUnmount(element);
        expect(animate).not.toHaveBeenCalled();
        expect(parent.children).toHaveLength(1);
    });

    it('animates entry and removal after online and offline changes without changing position', async () => {
        const { friends, hooks, element, parent, animation, animate } = setup();
        friends.value[0].state = 'online';
        await nextTick();
        hooks.mounted(element);
        expect(animate.mock.contexts.at(-1)).toBe(element);
        expect(animate).toHaveBeenLastCalledWith(
            [{ opacity: 0 }, { opacity: 1 }],
            expect.objectContaining({ duration: 180 })
        );
        animation.onfinish();
        friends.value[0].state = 'offline';
        await nextTick();
        hooks.beforeUnmount(element);
        element.remove();
        const visual = parent.firstElementChild;
        expect(visual).not.toBe(element);
        expect(visual.textContent).toBe('Example friend');
        expect(visual.style.transform).toBe(element.style.transform);
        expect(visual.hasAttribute('data-index')).toBe(false);
        expect(visual.hasAttribute('inert')).toBe(true);
        expect(visual.getAttribute('aria-hidden')).toBe('true');
        expect(animate.mock.contexts.at(-1)).toBe(visual);
        expect(animate).toHaveBeenLastCalledWith(
            [{ opacity: 1 }, { opacity: 0 }],
            expect.objectContaining({ duration: 120 })
        );
        animation.onfinish();
        expect(parent.children).toHaveLength(0);
    });

    it('respects both animation preferences and expires changes before later scrolling', async () => {
        const { friends, enabled, reduced, hooks, element, animate } = setup();
        const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
        friends.value[0].state = 'online';
        await nextTick();
        enabled.value = false;
        hooks.mounted(element);
        enabled.value = true;
        reduced.value = true;
        hooks.beforeUnmount(element);
        reduced.value = false;
        now.mockReturnValue(1600);
        hooks.mounted(element);
        expect(animate).not.toHaveBeenCalled();
    });

    it('cancels in-flight animations when the sidebar unmounts', async () => {
        const { friends, hooks, element, animation } = setup();
        friends.value[0].state = 'online';
        await nextTick();
        hooks.mounted(element);
        wrapper.unmount();
        expect(animation.cancel).toHaveBeenCalledOnce();
    });
});
