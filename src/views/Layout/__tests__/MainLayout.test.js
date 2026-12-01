import { describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { inject, markRaw, ref } from 'vue';
import { desktopFriendsSidebarKey } from '../../../composables/useDesktopFriendsSidebar';
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));
vi.mock('../../../components/dialogs/InventoryBundleDialog.vue', () => ({ default: { template: '<div />' } }));
vi.mock('../../../components/dialogs/FreeStoreItemDialog.vue', () => ({ default: { template: '<div />' } }));
vi.mock('../../../components/dialogs/ModerationReportDialog.vue', () => ({ default: { template: '<div />' } }));

const mocks = vi.hoisted(() => ({
    replace: vi.fn(),
    setNavCollapsed: vi.fn(),
    setNavWidth: vi.fn(),
    watchState: { isLoggedIn: false },
    workspace: {active: false, home: false, library: ''}
}));

vi.mock('pinia', async (i) => ({ ...(await i()), storeToRefs: (s) => s }));
vi.mock('vue-router', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        useRouter: () => ({ replace: (...a) => mocks.replace(...a) })
    };
});
vi.mock('../../../services/watchState', () => ({
    watchState: mocks.watchState
}));
vi.mock('../../../services/vrWorkspace', () => ({vrWorkspace: mocks.workspace}));
vi.mock('../../../stores', () => ({
    useAppearanceSettingsStore: () => ({
        navWidth: ref(240),
        isNavCollapsed: ref(false),
        setNavCollapsed: (...a) => mocks.setNavCollapsed(...a),
        setNavWidth: (...a) => mocks.setNavWidth(...a)
    })
}));
vi.mock('../../../composables/useMainLayoutResizable', () => ({
    useMainLayoutResizable: () => ({
        asideDefaultSize: 30,
        asideMinSize: 0,
        asideMaxPx: 480,
        mainDefaultSize: 70,
        handleLayout: vi.fn(),
        isAsideCollapsed: () => false,
        isAsideCollapsedStatic: false,
        isSideBarTabShow: ref(true)
    })
}));
vi.mock('../../../components/ui/resizable', () => ({
    ResizablePanelGroup: { template: '<div><slot :layout="[]" /></div>' },
    ResizablePanel: { template: '<div><slot /></div>', methods: {expand() {}, collapse() {}} },
    ResizableHandle: { template: '<div />' }
}));
vi.mock('../../../components/ui/sidebar', () => ({
    SidebarProvider: { template: '<div><slot /></div>' },
    SidebarInset: { template: '<div><slot /></div>' }
}));
vi.mock('../../../components/nav-menu/NavMenu.vue', () => ({
    default: {
        setup: () => ({ desktopSidebar: inject(desktopFriendsSidebarKey) }),
        template: '<button data-testid="desktop-nav" :aria-pressed="desktopSidebar.active.value" @click="desktopSidebar.setEnabled(!desktopSidebar.active.value)" />'
    }
}));
vi.mock('../../Sidebar/Sidebar.vue', () => ({
    default: { template: '<div data-testid="friends-sidebar" />' }
}));
vi.mock('../../../components/StatusBar.vue', () => ({
    default: { template: '<div />' }
}));
vi.mock('../../../components/dialogs/MainDialogContainer.vue', () => ({
    default: { template: '<div data-testid="main-dialogs" />' }
}));
vi.mock('../../../components/FullscreenImagePreview.vue', () => ({
    default: { template: '<div />' }
}));
vi.mock('../../../components/dialogs/ChooseFavoriteGroupDialog.vue', () => ({
    default: { template: '<div />' }
}));
vi.mock('../../../components/dialogs/LaunchDialog.vue', () => ({
    default: { template: '<div />' }
}));
vi.mock('../../Settings/dialogs/LaunchOptionsDialog.vue', () => ({
    default: { template: '<div />' }
}));
vi.mock('../../Favorites/dialogs/FriendImportDialog.vue', () => ({
    default: { template: '<div />' }
}));
vi.mock('../../Favorites/dialogs/WorldImportDialog.vue', () => ({
    default: { template: '<div />' }
}));
vi.mock('../../Favorites/dialogs/AvatarImportDialog.vue', () => ({
    default: { template: '<div />' }
}));
vi.mock(
    '../../../components/dialogs/GroupDialog/GroupMemberModerationDialog.vue',
    () => ({ default: { template: '<div />' } })
);
vi.mock('../../../components/dialogs/InviteGroupDialog.vue', () => ({
    default: { template: '<div />' }
}));
vi.mock('../../../components/dialogs/GroupDialog/GroupEditDialog.vue', () => ({default: {template: '<div />'}}));
vi.mock('../../../components/dialogs/GroupDialog/GroupEventEditDialog.vue', () => ({default: {template: '<div />'}}));
vi.mock('../../Settings/dialogs/VRChatConfigDialog.vue', () => ({
    default: { template: '<div />' }
}));
vi.mock('../../Settings/dialogs/PrimaryPasswordDialog.vue', () => ({
    default: { template: '<div />' }
}));
vi.mock('../../../components/dialogs/SendBoopDialog.vue', () => ({
    default: { template: '<div />' }
}));
vi.mock('../../Settings/dialogs/ChangelogDialog.vue', () => ({
    default: { template: '<div />' }
}));

import MainLayout from '../MainLayout.vue';

describe('MainLayout.vue', () => {
    it('keeps the main window and its sidebar while the separate sidebar opens and closes', async () => {
        mocks.watchState.isLoggedIn = true;
        const native = vi.fn().mockResolvedValue(true);
        const popupDocument = document.implementation.createHTMLDocument();
        const popup = Object.assign(new EventTarget(), {
            document: popupDocument, closed: false, close: vi.fn()
        });
        const errorHandler = vi.fn();
        vi.stubGlobal('AppApi', { SetDesktopFriendsSidebarWindow: native });
        vi.stubGlobal('open', vi.fn().mockReturnValue(popup));
        const wrapper = mount(MainLayout, {
            attachTo: document.body,
            global: {
                config: { errorHandler },
                stubs: {
                    RouterView: { template: '<div />' },
                    AutoFollowDialog: true,
                    GlobalToolsDialogs: true,
                    WhatsNewDialog: true,
                    SpotlightDialog: true
                }
            }
        });

        try {
            const originalSidebar = wrapper.get('[data-testid="friends-sidebar"]').element;
            const toggle = wrapper.get('[data-testid="desktop-nav"]');
            await toggle.trigger('click');
            await flushPromises();

            expect(native).toHaveBeenLastCalledWith(true, true, 'right', 'side_panel.desktop_mode.title');
            expect(toggle.attributes('aria-pressed')).toBe('true');
            expect(toggle.isVisible()).toBe(true);
            expect(wrapper.get('[data-testid="friends-sidebar"]').element).toBe(originalSidebar);
            expect(popupDocument.querySelector('[data-testid="friends-sidebar"]')).not.toBeNull();

            popup.dispatchEvent(new Event('pagehide'));
            await flushPromises();

            expect(toggle.attributes('aria-pressed')).toBe('false');
            expect(popupDocument.querySelector('[data-testid="friends-sidebar"]')).toBeNull();
            expect(wrapper.get('[data-testid="friends-sidebar"]').element).toBe(originalSidebar);
            expect(errorHandler).not.toHaveBeenCalled();
        } finally {
            wrapper.unmount();
            vi.unstubAllGlobals();
        }
    });

    it('redirects to login when not logged in', () => {
        mocks.watchState.isLoggedIn = false;
        mount(MainLayout, {
            global: {
                stubs: {
                    RouterView: { template: '<div />' },
                    KeepAlive: { template: '<div><slot /></div>' }
                }
            }
        });
        expect(mocks.replace).toHaveBeenCalledWith({ name: 'login' });
    });

    it('keeps routed pages visible while the main content transition runs', () => {
        mocks.watchState.isLoggedIn = true;
        const wrapper = mount(MainLayout, {
            global: {
                stubs: {
                    RouterView: {
                        template: '<slot :Component="Page" :route="route" />',
                        data: () => ({
                            Page: markRaw({ template: '<main data-testid="route-page" />' }),
                            route: { path: '/feed' }
                        })
                    },
                    KeepAlive: { template: '<div><slot /></div>' },
                    AutoFollowDialog: true,
                    GlobalToolsDialogs: true,
                    WhatsNewDialog: true,
                    SpotlightDialog: true
                }
            }
        });

        const transition = wrapper.get('transition-stub');
        expect(transition.attributes('name')).toBe('main-route');
        expect(transition.attributes('mode')).toBeUndefined();
        expect(wrapper.get('[data-testid="route-page"]').exists()).toBe(true);
    });

    it('renders VR content and retains the shared detail dialogs without the desktop sidebar', () => {
        mocks.watchState.isLoggedIn = true;
        mocks.workspace.active = true;
        const wrapper = mount(MainLayout, {global: {stubs: {
            RouterView: {template: '<slot :Component="Page" :route="route" />', data: () => ({Page: markRaw({template: '<main data-testid="vr-route" />'}), route: {path: '/feed'}})},
            AutoFollowDialog: true, GlobalToolsDialogs: true, WhatsNewDialog: true, SpotlightDialog: true
        }}});
        expect(wrapper.get('.vr-workspace-content [data-testid="vr-route"]').exists()).toBe(true);
        expect(wrapper.find('[data-testid="desktop-nav"]').exists()).toBe(false);
        expect(wrapper.find('[data-testid="main-dialogs"]').exists()).toBe(true);
        wrapper.unmount();
        mocks.workspace.active = false;
    });
});
