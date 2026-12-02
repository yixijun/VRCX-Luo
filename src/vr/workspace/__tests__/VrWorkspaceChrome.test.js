import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';

import { vrWorkspace } from '../../../services/vrWorkspace';
import VrWorkspaceChrome from '../VrWorkspaceChrome.vue';

vi.mock('../../../stores/user', () => ({
    useUserStore: () => ({ currentUser: {} })
}));
vi.mock('../../../stores/location', () => ({
    useLocationStore: () => ({ lastLocation: {} })
}));
vi.mock('../../../stores/dashboard', () => ({
    useDashboardStore: () => ({ dashboards: [] })
}));
vi.mock('../../../stores/search', () => ({
    useSearchStore: () => ({ directAccessPaste: vi.fn() })
}));
vi.mock('../../../coordinators/userCoordinator', () => ({
    showUserDialog: vi.fn()
}));
vi.mock('../../../components/AccountViewSwitcher.vue', () => ({
    default: { template: '<div />' }
}));
vi.mock('../../../views/Sidebar/Sidebar.vue', () => ({
    default: { template: '<div />' }
}));
vi.mock('../../../components/nav-menu/NavMenu.vue', () => ({
    default: { template: '<div />' }
}));
vi.mock('../../../components/StatusBar.vue', () => ({
    default: { template: '<div>Desktop status</div>' }
}));
vi.mock('../../../components/ui/sidebar', () => ({
    SidebarProvider: { template: '<div><slot /></div>' }
}));
vi.mock('../../../services/vrWorkspaceFilePicker', () => ({
    vrFilePicker: null
}));
vi.mock('../../../services/accountHub', () => ({
    accountHub: { isMergedView: false }
}));
vi.mock('../VrFilePicker.vue', () => ({ default: { template: '<div />' } }));

describe('SteamVR workspace navigation', () => {
    let router;
    let wrapper;

    async function click(label, selector = 'button') {
        const button = wrapper
            .findAll(selector)
            .find((item) => item.text().trim() === label);
        expect(button, label).toBeDefined();
        await button.trigger('click');
        await flushPromises();
    }

    beforeEach(async () => {
        const component = { template: '<div />' };
        router = createRouter({
            history: createMemoryHistory(),
            routes: [
                { path: '/feed', name: 'feed', component },
                { path: '/favorites', name: 'favorite-worlds', component }
            ]
        });
        await router.push('/feed');
        vrWorkspace.home = true;
        vrWorkspace.library = '';
        wrapper = mount(VrWorkspaceChrome, { global: { plugins: [router] } });
    });

    afterEach(() => wrapper.unmount());

    it('returns from a desktop page to the category the user opened it from', async () => {
        await click('社交与收藏', 'aside button');
        await click('收藏的世界', 'main button');
        expect(router.currentRoute.value.name).toBe('favorite-worlds');
        await click('返回');
        expect(wrapper.get('h1').text()).toBe('社交与收藏');
        await click('返回');
        expect(wrapper.find('main .vr-category-grid').exists()).toBe(true);
    });

    it('tracks the workspace screen when opening the current desktop route', async () => {
        await click('动态与房间', 'aside button');
        await click('活动动态', 'main button');
        expect(vrWorkspace.home).toBe(false);
        await click('返回');
        expect(wrapper.get('h1').text()).toBe('动态与房间');
    });

    it('returns from a library to the exact desktop route and then to the category', async () => {
        await click('社交与收藏', 'aside button');
        await click('收藏的世界', 'main button');
        await router.push('/favorites?tab=recent');
        await click('好友与群组', 'aside button');
        expect(vrWorkspace.library).toBe('sidebar');
        await click('返回');
        expect(router.currentRoute.value.fullPath).toBe(
            '/favorites?tab=recent'
        );
        expect(vrWorkspace.home).toBe(false);
        await click('返回');
        expect(router.currentRoute.value.fullPath).toBe('/favorites');
        await click('返回');
        expect(wrapper.get('h1').text()).toBe('社交与收藏');
    });

    it('opens the desktop status panel and returns to the same searchable workspace screen', async () => {
        await wrapper.get('input[type="search"]').setValue('收藏');
        await click('运行状态', 'aside button');
        expect(wrapper.get('.vr-status-panel').text()).toBe('Desktop status');
        await click('返回');
        expect(wrapper.get('input[type="search"]').element.value).toBe('收藏');
        const result = wrapper.get('main .vr-module-card');
        expect(result.text()).toContain('收藏的世界');
        await result.trigger('click');
        await flushPromises();
        expect(router.currentRoute.value.name).toBe('favorite-worlds');
    });
});
