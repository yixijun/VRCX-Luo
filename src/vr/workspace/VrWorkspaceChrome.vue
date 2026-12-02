<template>
    <div class="vr-workspace-chrome">
        <VrFilePicker v-if="vrFilePicker" :key="vrFilePicker.id" />
        <header v-if="!vrWorkspace.home" class="vr-workspace-header">
            <h1>{{ currentTitle }}</h1>
            <span v-if="location.lastLocation.name">{{ location.lastLocation.name }}</span>
        </header>
        <aside class="vr-workspace-nav" aria-label="VR 功能导航">
            <div class="vr-nav-primary">
                <button :disabled="!canGoBack" @click="back">
                    <i class="ri-arrow-left-line" aria-hidden="true" /> 返回
                </button>
                <button :aria-current="vrWorkspace.home && !selectedSection ? 'page' : undefined" @click="home">
                    <i class="ri-home-5-line" aria-hidden="true" /> 功能大厅
                </button>
                <button
                    :aria-current="vrWorkspace.library === 'sidebar' ? 'page' : undefined"
                    @click="openLibrary('sidebar')">
                    <i class="ri-contacts-line" aria-hidden="true" /> 好友与群组
                </button>
            </div>
            <div class="vr-nav-sections">
                <button
                    v-for="section in sections"
                    :key="section"
                    :aria-current="selectedSection === section && vrWorkspace.home ? 'page' : undefined"
                    @click="showSection(section)">
                    <i :class="workspaceSectionMeta(section).icon" aria-hidden="true" /> {{ section }}
                </button>
            </div>
            <div class="vr-nav-bottom">
                <button @click="directAccessPaste"><i class="ri-link" aria-hidden="true" /> 链接直达</button>
                <button
                    :aria-current="vrWorkspace.library === 'status' ? 'page' : undefined"
                    @click="openLibrary('status')">
                    <i class="ri-pulse-line" aria-hidden="true" /> 运行状态
                </button>
                <button
                    :aria-current="vrWorkspace.library === 'manage' ? 'page' : undefined"
                    @click="openLibrary('manage')">
                    <i class="ri-settings-4-line" aria-hidden="true" /> 账户与管理
                </button>
                <button class="vr-profile-button" @click="profile">
                    <span class="vr-profile-mark">{{ (user.currentUser.displayName || '?').slice(0, 1) }}</span
                    ><span
                        ><strong>{{ user.currentUser.displayName || '未登录' }}</strong
                        ><small>我的资料</small></span
                    >
                </button>
                <div class="vr-nav-account"><AccountViewSwitcher /></div>
            </div>
        </aside>
        <VrWorkspaceHome
            v-if="vrWorkspace.home"
            :entries="entries"
            :sections="sections"
            :selected-section="selectedSection"
            v-model:query="featureQuery"
            :display-name="user.currentUser.displayName"
            :location-name="location.lastLocation.name"
            @navigate="navigate"
            @select-section="showSection" />
        <section v-if="vrWorkspace.library === 'sidebar'" class="vr-workspace-library"><Sidebar /></section>
        <section v-if="vrWorkspace.library === 'manage'" class="vr-workspace-library">
            <SidebarProvider :open="true" width="100%" class="relative min-h-0 h-full"
                ><NavMenu embedded
            /></SidebarProvider>
        </section>
        <section v-if="vrWorkspace.library === 'status'" class="vr-workspace-library vr-status-library">
            <StatusBar class="vr-status-panel" />
            <p>用右键管理状态栏项目。</p>
        </section>
    </div>
</template>

<script setup>
    import { computed, onBeforeUnmount, ref, shallowRef } from 'vue';
    import { isNavigationFailure, NavigationFailureType, useRouter, useRoute } from 'vue-router';
    import { useUserStore } from '../../stores/user';
    import { useLocationStore } from '../../stores/location';
    import { useDashboardStore } from '../../stores/dashboard';
    import { useSearchStore } from '../../stores/search';
    import { showUserDialog } from '../../coordinators/userCoordinator';
    import { vrWorkspace } from '../../services/vrWorkspace';
    import { accountHub } from '../../services/accountHub';
    import AccountViewSwitcher from '../../components/AccountViewSwitcher.vue';
    import Sidebar from '../../views/Sidebar/Sidebar.vue';
    import NavMenu from '../../components/nav-menu/NavMenu.vue';
    import { MERGED_VIEW_HIDDEN_KEYS } from '../../components/nav-menu/navMenuUtils';
    import StatusBar from '../../components/StatusBar.vue';
    import { SidebarProvider } from '../../components/ui/sidebar';
    import { buildVrWorkspaceCatalog, workspaceSectionMeta } from './catalog';
    import VrWorkspaceHome from './VrWorkspaceHome.vue';
    import VrFilePicker from './VrFilePicker.vue';
    import { vrFilePicker } from '../../services/vrWorkspaceFilePicker';

    const router = useRouter();
    const route = useRoute();
    const user = useUserStore();
    const location = useLocationStore();
    const dashboards = useDashboardStore();
    const { directAccessPaste } = useSearchStore();
    const selectedSection = ref('');
    const featureQuery = ref('');
    const entries = computed(() => {
        const catalog = buildVrWorkspaceCatalog(router.getRoutes(), dashboards.dashboards);
        return accountHub.isMergedView && accountHub.hasSecondarySessions
            ? catalog.filter((entry) => !MERGED_VIEW_HIDDEN_KEYS.has(entry.id))
            : catalog;
    });
    const sections = computed(() => [...new Set(entries.value.map((entry) => entry.section))]);
    const libraryTitles = { manage: '账户与管理', sidebar: '好友与群组', status: '运行状态' };
    const currentTitle = computed(
        () =>
            libraryTitles[vrWorkspace.library] ||
            entries.value.find(
                (entry) => entry.to.name === route.name && (!entry.to.params || entry.to.params.id === route.params.id)
            )?.label ||
            'VRCX-Luo'
    );
    const history = shallowRef([]);
    const restoring = ref(false);
    const canGoBack = computed(() => history.value.length > 0 && !restoring.value);

    function currentView(path = route.fullPath) {
        if (vrWorkspace.home) return { section: selectedSection.value };
        if (vrWorkspace.library) return { library: vrWorkspace.library };
        return { path };
    }

    function show(view) {
        vrWorkspace.home = view.section !== undefined;
        vrWorkspace.library = view.library || '';
        selectedSection.value = view.section || '';
    }

    function visit(view, previous = currentView()) {
        if (previous.path === view.path && previous.section === view.section && previous.library === view.library)
            return;
        history.value = [...history.value, previous];
        show(view);
    }

    const removeAfterEach = router.afterEach((to, from, failure) => {
        const selectedCurrentRouteFromMenu =
            vrWorkspace.library === 'manage' && isNavigationFailure(failure, NavigationFailureType.duplicated);
        if (!restoring.value && (selectedCurrentRouteFromMenu || (!failure && to.fullPath !== from.fullPath))) {
            visit({ path: to.fullPath }, currentView(from.fullPath));
        }
    });
    onBeforeUnmount(removeAfterEach);
    function home() {
        featureQuery.value = '';
        visit({ section: '' });
    }
    function showSection(section) {
        visit({ section });
    }
    function openLibrary(library) {
        visit({ library });
    }
    function navigate(entry) {
        const target = router.resolve(entry.to);
        if (target.fullPath === route.fullPath) {
            visit({ path: target.fullPath });
            return;
        }
        return router.push(entry.to);
    }
    async function back() {
        if (!canGoBack.value) return;
        const previous = history.value.at(-1);
        if (previous.path && previous.path !== route.fullPath) {
            restoring.value = true;
            try {
                const failure = await router.replace(previous.path);
                if (failure || router.currentRoute.value.fullPath !== previous.path) return;
            } finally {
                restoring.value = false;
            }
        }
        history.value = history.value.slice(0, -1);
        show(previous);
    }
    function profile() {
        if (user.currentUser.id) showUserDialog(user.currentUser.id);
    }
</script>
