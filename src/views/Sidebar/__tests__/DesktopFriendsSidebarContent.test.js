import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import { inject } from 'vue';
import { desktopFriendActionsKey } from '../desktopFriendActions';
import DesktopFriendsSidebarContent from '../DesktopFriendsSidebarContent.vue';

const mocks = vi.hoisted(() => ({ send: vi.fn() }));

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));
vi.mock('@/stores', () => ({ useAppearanceSettingsStore: () => ({ animationsEnabled: true }) }));
vi.mock('@/stores/settings/general', () => ({ useGeneralSettingsStore: () => ({}) }));
vi.mock('../Sidebar.vue', () => ({
    default: {
        setup() {
            const actions = inject(desktopFriendActionsKey);
            return { open: () => actions.confirm('Request invite', 'Test friend', mocks.send) };
        },
        template: '<button data-testid="open-actions" @click="open">Open actions</button>'
    }
}));
vi.mock('@/components/dialogs/SendBoopDialog.vue', () => ({ default: { template: '<span />' } }));
vi.mock('@/components/dialogs/LaunchDialog.vue', () => ({ default: { template: '<span />' } }));
vi.mock('@/components/ui/sonner', () => ({ Toaster: { template: '<span />' } }));

afterEach(() => vi.unstubAllGlobals());

it('confirms a friend action in the popup document and holds the window open while it is pending', async () => {
    const configure = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('AppApi', { SetDesktopFriendsSidebarPresentation: configure });
    mocks.send.mockReset().mockRejectedValueOnce(new Error('request failed')).mockResolvedValueOnce(undefined);
    const popup = document.implementation.createHTMLDocument();
    const target = popup.body.appendChild(popup.createElement('div'));
    const wrapper = mount(DesktopFriendsSidebarContent, { props: { target }, attachTo: target });

    try {
        await wrapper.get('[data-testid="open-actions"]').trigger('click');
        await flushPromises();
        expect(mocks.send).not.toHaveBeenCalled();
        expect(configure).toHaveBeenLastCalledWith(true, true);
        const dialog = popup.querySelector('[role="dialog"]');
        expect(dialog?.textContent).toContain('Test friend');
        expect(document.querySelector('[role="dialog"]')).toBeNull();

        const confirm = [...dialog.querySelectorAll('button')].find((button) => button.textContent.trim() === 'common.actions.confirm');
        confirm.click();
        await flushPromises();
        expect(dialog.querySelector('[role="alert"]')?.textContent).toContain('side_panel.desktop_mode.action_failed');
        confirm.click();
        await flushPromises();
        expect(mocks.send).toHaveBeenCalledTimes(2);
        expect(popup.querySelector('[role="dialog"]')).toBeNull();
        expect(configure).toHaveBeenLastCalledWith(false, true);
    } finally {
        wrapper.unmount();
    }
});
