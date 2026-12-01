<template>
    <template v-if="watchState.isLoggedIn">
        <div v-if="vrWorkspace.active" v-show="!vrWorkspace.home && !vrWorkspace.library" class="vr-workspace-content">
            <RouterView v-slot="{ Component, route }"><component :is="Component" :key="route.path" /></RouterView>
        </div>
        <div v-else class="flex flex-col flex-1 h-full min-h-0 min-w-0 overflow-hidden">
            <section v-show="desktopSidebarActive" class="flex h-full min-h-0 flex-col bg-[var(--surface-canvas)]">
                <header class="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-sidebar px-3 py-2">
                    <h1 class="text-sm font-semibold">{{ t('side_panel.desktop_mode.title') }}</h1>
                    <div class="flex flex-wrap items-center gap-2">
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            :disabled="desktopSidebarBusy"
                            :aria-label="desktopSidebarMoveLabel"
                            :title="desktopSidebarMoveLabel"
                            @click="setDesktopSidebar(true, undefined, oppositeDesktopSidebarSide)">
                            <PanelLeft v-if="oppositeDesktopSidebarSide === 'left'" aria-hidden="true" />
                            <PanelRight v-else aria-hidden="true" />
                        </Button>
                        <label class="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Switch
                                :model-value="desktopSidebarAutoHide"
                                :disabled="desktopSidebarBusy"
                                @update:model-value="setDesktopSidebar(true, $event)" />
                            {{ t('side_panel.desktop_mode.auto_hide') }}
                        </label>
                        <Button
                            variant="outline"
                            size="sm"
                            :disabled="desktopSidebarBusy"
                            aria-keyshortcuts="Escape"
                            :title="`${t('side_panel.desktop_mode.restore')} (Esc)`"
                            @click="setDesktopSidebar(false)">
                            <Maximize2 aria-hidden="true" />
                            {{ t('side_panel.desktop_mode.restore') }}
                        </Button>
                    </div>
                </header>
                <div id="desktop-friends-sidebar-target" class="min-h-0 flex-1 overflow-hidden"></div>
            </section>
            <SidebarProvider
                v-show="!desktopSidebarActive"
                :open="sidebarOpen"
                :width="navWidth"
                :width-icon="48"
                class="relative flex-1 h-full min-w-0 min-h-0"
                @update:open="handleSidebarOpenChange">
                <NavMenu />

                <div
                    v-show="sidebarOpen"
                    class="group/nav-resizer absolute top-0 bottom-0 z-30 w-2 -translate-x-1/2 cursor-ew-resize select-none after:absolute after:inset-y-0 after:left-1/2 after:w-px after:-translate-x-1/2 after:bg-transparent after:transition-colors hover:after:bg-ring/50"
                    :style="{ left: 'var(--sidebar-width)' }"
                    @pointerdown.prevent="startNavResize" />

                <SidebarInset class="min-w-0 bg-[var(--surface-canvas)] !m-0 !rounded-none !shadow-none">
                    <ResizablePanelGroup
                        direction="horizontal"
                        auto-save-id="vrcx-main-layout-right-sidebar"
                        :storage="asideLayoutStorage"
                        :class="[
                            'group/main-layout flex-1 h-full min-w-0',
                            { 'aside-collapsed': isAsideCollapsedStatic }
                        ]"
                        @layout="handleLayout">
                        <template #default="{ layout }">
                            <ResizablePanel :default-size="mainDefaultSize" :order="1">
                                <RouterView v-slot="{ Component, route }">
                                    <Transition name="main-route">
                                        <KeepAlive exclude="ChartsInstance, ChartsMutual">
                                            <component :is="Component" :key="route.path" />
                                        </KeepAlive>
                                    </Transition>
                                </RouterView>
                            </ResizablePanel>

                            <ResizableHandle
                                with-handle
                                :class="[
                                    isAsideCollapsed(layout) ? 'opacity-100' : 'opacity-0',
                                    'z-20 transition-opacity duration-150 [&>div]:-translate-x-1/2'
                                ]"></ResizableHandle>
                            <ResizablePanel
                                ref="asidePanelRef"
                                :default-size="asideDefaultSize"
                                :min-size="asideMinSize"
                                :collapsed-size="0"
                                collapsible
                                :order="2"
                                :style="{ maxWidth: `${asideMaxPx}px` }">
                                <Teleport defer to="#desktop-friends-sidebar-target" :disabled="!desktopSidebarActive">
                                    <Sidebar />
                                </Teleport>
                            </ResizablePanel>
                        </template>
                    </ResizablePanelGroup>
                    <TooltipWrapper v-if="showAsideExpandButton" side="left" :content="t('nav_tooltip.expand_sidebar')">
                        <Button
                            variant="outline"
                            size="icon-sm"
                            class="absolute right-0 top-1/2 z-30 -translate-y-1/2 rounded-r-none"
                            :aria-label="t('nav_tooltip.expand_sidebar')"
                            @click="asidePanelRef?.expand()">
                            <ChevronLeft />
                        </Button>
                    </TooltipWrapper>
                </SidebarInset>
            </SidebarProvider>
            <StatusBar v-show="!desktopSidebarActive" />
        </div>

        <!-- ## Dialogs ## -->
        <MainDialogContainer></MainDialogContainer>

        <GroupMemberModerationDialog></GroupMemberModerationDialog>

        <GroupEditDialog></GroupEditDialog>

        <GroupEventEditDialog></GroupEventEditDialog>

        <InviteGroupDialog></InviteGroupDialog>

        <FullscreenImagePreview></FullscreenImagePreview>

        <LaunchDialog></LaunchDialog>

        <LaunchOptionsDialog></LaunchOptionsDialog>

        <FriendImportDialog></FriendImportDialog>

        <WorldImportDialog></WorldImportDialog>

        <AvatarImportDialog></AvatarImportDialog>

        <ChooseFavoriteGroupDialog></ChooseFavoriteGroupDialog>

        <VRChatConfigDialog></VRChatConfigDialog>

        <PrimaryPasswordDialog></PrimaryPasswordDialog>

        <SendBoopDialog></SendBoopDialog>

        <AutoFollowDialog v-model:open="isAutoFollowDialogOpen"></AutoFollowDialog>

        <GlobalToolsDialogs></GlobalToolsDialogs>
        <InventoryBundleDialog />
        <FreeStoreItemDialog />
        <ModerationReportDialog />

        <ChangelogDialog></ChangelogDialog>

        <WhatsNewDialog></WhatsNewDialog>

        <SpotlightDialog></SpotlightDialog>
    </template>
</template>

<script setup>
    import { computed, nextTick, onMounted, onUnmounted, provide, ref, watch } from 'vue';
    import { storeToRefs } from 'pinia';
    import { useEventListener } from '@vueuse/core';
    import { onBeforeRouteLeave, useRouter } from 'vue-router';
    import { useI18n } from 'vue-i18n';
    import { ChevronLeft, Maximize2, PanelLeft, PanelRight } from 'lucide-vue-next';
    import { toast } from 'vue-sonner';
    import { Button } from '../../components/ui/button';
    import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '../../components/ui/resizable';
    import { SidebarInset, SidebarProvider } from '../../components/ui/sidebar';
    import { Switch } from '../../components/ui/switch';
    import { useAppearanceSettingsStore } from '../../stores';
    import { useMainLayoutResizable } from '../../composables/useMainLayoutResizable';
    import { desktopFriendsSidebarKey, useDesktopFriendsSidebar } from '../../composables/useDesktopFriendsSidebar';
    import { watchState } from '../../services/watchState';
    import { vrWorkspace } from '../../services/vrWorkspace';
    import AvatarImportDialog from '../Favorites/dialogs/AvatarImportDialog.vue';
    import ChangelogDialog from '../Settings/dialogs/ChangelogDialog.vue';
    import AutoFollowDialog from '../../components/dialogs/AutoFollowDialog.vue';
    import ChooseFavoriteGroupDialog from '../../components/dialogs/ChooseFavoriteGroupDialog.vue';
    import FreeStoreItemDialog from '../../components/dialogs/FreeStoreItemDialog.vue';
    import FriendImportDialog from '../Favorites/dialogs/FriendImportDialog.vue';
    import FullscreenImagePreview from '../../components/FullscreenImagePreview.vue';
    import GlobalToolsDialogs from '../Tools/components/GlobalToolsDialogs.vue';
    import GroupMemberModerationDialog from '../../components/dialogs/GroupDialog/GroupMemberModerationDialog.vue';
    import GroupEditDialog from '../../components/dialogs/GroupDialog/GroupEditDialog.vue';
    import GroupEventEditDialog from '../../components/dialogs/GroupDialog/GroupEventEditDialog.vue';
    import InventoryBundleDialog from '../../components/dialogs/InventoryBundleDialog.vue';
    import InviteGroupDialog from '../../components/dialogs/InviteGroupDialog.vue';
    import LaunchDialog from '../../components/dialogs/LaunchDialog.vue';
    import LaunchOptionsDialog from '../Settings/dialogs/LaunchOptionsDialog.vue';
    import MainDialogContainer from '../../components/dialogs/MainDialogContainer.vue';
    import ModerationReportDialog from '../../components/dialogs/ModerationReportDialog.vue';
    import NavMenu from '../../components/nav-menu/NavMenu.vue';
    import PrimaryPasswordDialog from '../Settings/dialogs/PrimaryPasswordDialog.vue';
    import SendBoopDialog from '../../components/dialogs/SendBoopDialog.vue';
    import Sidebar from '../Sidebar/Sidebar.vue';
    import StatusBar from '../../components/StatusBar.vue';
    import VRChatConfigDialog from '../Settings/dialogs/VRChatConfigDialog.vue';
    import WorldImportDialog from '../Favorites/dialogs/WorldImportDialog.vue';
    import WhatsNewDialog from '../../components/onboarding/WhatsNewDialog.vue';
    import SpotlightDialog from '../../components/onboarding/SpotlightDialog.vue';
    import { isAutoFollowDialogOpen } from '../../coordinators/autoFollowCoordinator';
    const router = useRouter();
    const { t } = useI18n();
    const {
        active: desktopSidebarActive,
        autoHide: desktopSidebarAutoHide,
        side: desktopSidebarSide,
        busy: desktopSidebarBusy,
        supported: desktopSidebarSupported,
        configure: configureDesktopSidebar,
        rememberDock: rememberDesktopSidebarDock
    } = useDesktopFriendsSidebar();

    const oppositeDesktopSidebarSide = computed(() => desktopSidebarSide.value === 'left' ? 'right' : 'left');
    const desktopSidebarMoveLabel = computed(() => t(`side_panel.desktop_mode.dock_${oppositeDesktopSidebarSide.value}`));

    async function setDesktopSidebar(enabled, autoHide, side) {
        if (!(await configureDesktopSidebar(enabled, autoHide, side)))
            toast.error(t('side_panel.desktop_mode.failed'));
    }

    provide(desktopFriendsSidebarKey, {
        available: computed(() => desktopSidebarSupported && !vrWorkspace.active),
        busy: desktopSidebarBusy,
        autoHide: desktopSidebarAutoHide,
        side: desktopSidebarSide,
        open: () => setDesktopSidebar(true),
        setAutoHide: (value) => setDesktopSidebar(desktopSidebarActive.value, value),
        setSide: (value) => setDesktopSidebar(desktopSidebarActive.value, undefined, value)
    });

    useEventListener(window, 'vrcx-desktop-friends-sidebar-docked', (event) => rememberDesktopSidebarDock(event.detail));
    useEventListener(window, 'keydown', (event) => {
        if (!desktopSidebarActive.value || desktopSidebarBusy.value || event.key !== 'Escape' ||
            event.defaultPrevented || event.isComposing || event.repeat) return;
        if (event.target instanceof HTMLElement && (event.target.isContentEditable ||
            event.target.closest('input, textarea, select, [role="combobox"]'))) return;
        if (document.querySelector('[role="dialog"][data-state="open"], [role="menu"][data-state="open"], [role="listbox"][data-state="open"]'))
            return;
        event.preventDefault();
        void setDesktopSidebar(false);
    });

    onMounted(() => {
        if (!vrWorkspace.active && desktopSidebarSupported) void configureDesktopSidebar(false);
    });

    onBeforeRouteLeave(async () => {
        if (desktopSidebarActive.value || desktopSidebarBusy.value) await configureDesktopSidebar(false);
    });

    watch(
        () => router.currentRoute.value.fullPath,
        () => {
            if (desktopSidebarActive.value || desktopSidebarBusy.value) void configureDesktopSidebar(false);
        }
    );

    const appearanceSettingsStore = useAppearanceSettingsStore();
    const { navWidth, isNavCollapsed } = storeToRefs(appearanceSettingsStore);

    const sidebarOpen = computed(() => !isNavCollapsed.value);

    const handleSidebarOpenChange = (open) => {
        appearanceSettingsStore.setNavCollapsed(!open);
    };

    let isResizingNav = false;
    let cleanupNavResize = null;

    const startNavResize = (event) => {
        if (!sidebarOpen.value) {
            return;
        }

        isResizingNav = true;
        const prevUserSelect = document.body.style.userSelect;
        const prevCursor = document.body.style.cursor;
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'col-resize';

        const handleMove = (e) => {
            if (!isResizingNav) {
                return;
            }
            appearanceSettingsStore.setNavWidth(e.clientX);
        };

        const handleUp = () => {
            isResizingNav = false;
            document.body.style.userSelect = prevUserSelect;
            document.body.style.cursor = prevCursor;
            window.removeEventListener('pointermove', handleMove);
            window.removeEventListener('pointerup', handleUp);
            cleanupNavResize = null;
        };

        window.addEventListener('pointermove', handleMove);
        window.addEventListener('pointerup', handleUp);
        cleanupNavResize = handleUp;
        appearanceSettingsStore.setNavWidth(event.clientX);
    };

    onUnmounted(() => {
        cleanupNavResize?.();
        if (desktopSidebarActive.value) void configureDesktopSidebar(false);
    });

    const {
        asideDefaultSize,
        asideMinSize,
        asideMaxPx,
        mainDefaultSize,
        handleLayout,
        isAsideCollapsedStatic,
        isSideBarTabShow
    } = useMainLayoutResizable();

    const asidePanelRef = ref(null);
    const showAsideExpandButton = computed(() => isSideBarTabShow.value && isAsideCollapsedStatic.value);
    const asideLayoutStorage = {
        getItem: (name) => localStorage.getItem(name),
        setItem: (name, value) => {
            if (isSideBarTabShow.value && !desktopSidebarActive.value && !desktopSidebarBusy.value)
                localStorage.setItem(name, value);
        }
    };
    function isAsideCollapsed(layout) {
        return Array.isArray(layout) ? layout[1] === 0 : isAsideCollapsedStatic.value;
    }
    let restoreAsideAfterHiddenRoute = false;

    watch(
        isSideBarTabShow,
        async (show) => {
            await nextTick();
            if (show) {
                asidePanelRef.value?.expand();
            } else {
                asidePanelRef.value?.collapse();
            }
        },
        { immediate: true }
    );

    watch(
        () => watchState.isLoggedIn,
        (isLoggedIn) => {
            if (!isLoggedIn) {
                router.replace({ name: 'login' });
            }
        },
        { immediate: true }
    );
</script>

<style scoped>
    .main-route-enter-active {
        transition:
            opacity 160ms ease-out,
            transform 180ms cubic-bezier(0.2, 0.75, 0.25, 1);
    }

    .main-route-leave-active {
        transition:
            opacity 100ms ease-in,
            transform 120ms ease-in;
    }

    .main-route-enter-from {
        opacity: 0;
        transform: translateX(8px);
    }

    .main-route-leave-to {
        opacity: 0;
        transform: translateX(-5px);
    }

    @media (prefers-reduced-motion: reduce) {
        .main-route-enter-active,
        .main-route-leave-active {
            transition: opacity 80ms linear;
        }

        .main-route-enter-from,
        .main-route-leave-to {
            transform: none;
        }
    }
</style>
