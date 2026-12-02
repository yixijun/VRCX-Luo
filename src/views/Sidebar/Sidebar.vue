<template>
    <div class="x-aside-container">
        <div style="display: flex; align-items: baseline">
            <div class="search-container p-2 pl-0" style="flex: 1">
                <button
                    type="button"
                    class="border-input dark:bg-input/30 flex h-9 w-full items-center gap-2 rounded-md border bg-transparent px-3 shadow-xs transition-[color,box-shadow] hover:border-ring cursor-pointer overflow-hidden"
                    @click="openQuickSearch">
                    <Search class="size-4 shrink-0 opacity-50" />
                    <span class="search-text flex-1 min-w-0 text-left text-sm text-muted-foreground truncate">{{
                        t('side_panel.search_placeholder')
                    }}</span>
                    <Kbd class="search-kbd shrink-0">{{ isMac ? '⌘' : 'Ctrl' }}</Kbd>
                    <Kbd class="search-kbd shrink-0">K</Kbd>
                </button>
            </div>
            <div class="flex items-center mx-1 gap-1">
                <AccountViewSwitcher />
                <TooltipWrapper side="bottom" :content="t('side_panel.refresh_tooltip')">
                    <Button
                        class="rounded-full"
                        variant="ghost"
                        size="icon-sm"
                        :disabled="isRefreshingFriends"
                        @click="refreshVisibleFriends">
                        <Spinner v-if="isRefreshingFriends" />
                        <RefreshCw v-else />
                    </Button>
                </TooltipWrapper>
                <template v-if="notificationLayout !== 'table'">
                    <ContextMenu v-if="hasUnseenNotifications">
                        <ContextMenuTrigger as-child>
                            <TooltipWrapper side="bottom" :content="t('side_panel.notification_center.title')">
                                <Button
                                    class="rounded-full relative"
                                    variant="ghost"
                                    size="icon-sm"
                                    @click="toggleNotificationCenter">
                                    <Bell />
                                    <span class="absolute top-1 right-1.25 size-1.5 rounded-full bg-red-500" />
                                </Button>
                            </TooltipWrapper>
                        </ContextMenuTrigger>
                        <ContextMenuContent>
                            <ContextMenuItem @click="markNotificationsRead">
                                {{ t('nav_menu.mark_all_read') }}
                            </ContextMenuItem>
                        </ContextMenuContent>
                    </ContextMenu>
                    <TooltipWrapper v-else side="bottom" :content="t('side_panel.notification_center.title')">
                        <Button
                            class="rounded-full relative"
                            variant="ghost"
                            size="icon-sm"
                            @click="toggleNotificationCenter"
                            @contextmenu.prevent="
                                toast.info(t('side_panel.notification_center.no_unseen_notifications'))
                            ">
                            <Bell />
                        </Button>
                    </TooltipWrapper>
                </template>
                <Popover v-model:open="isSettingsPopoverOpen">
                    <PopoverTrigger as-child>
                        <Button class="rounded-full" variant="ghost" size="icon-sm">
                            <Settings />
                        </Button>
                    </PopoverTrigger>
                    <PopoverContent side="bottom" align="end" class="w-64 p-3" @open-auto-focus.prevent>
                        <div class="flex flex-col gap-2.5 text-xs">
                            <!-- Display Section -->
                            <span class="text-[11px] font-medium text-muted-foreground uppercase tracking-wide">
                                {{ t('side_panel.settings.display') }}
                            </span>
                            <Field orientation="horizontal">
                                <FieldLabel>{{ t('side_panel.settings.group_by_instance') }}</FieldLabel>
                                <Switch
                                    :model-value="isSidebarGroupByInstance"
                                    @update:modelValue="setIsSidebarGroupByInstance" />
                            </Field>
                            <Field v-if="isSidebarGroupByInstance" orientation="horizontal">
                                <FieldLabel>{{ t('side_panel.settings.hide_friends_in_same_instance') }}</FieldLabel>
                                <Switch
                                    :model-value="isHideFriendsInSameInstance"
                                    @update:modelValue="setIsHideFriendsInSameInstance" />
                            </Field>
                            <Field v-if="isSidebarGroupByInstance" orientation="horizontal">
                                <FieldLabel>{{ t('side_panel.settings.same_instance_above_favorites') }}</FieldLabel>
                                <Switch
                                    :model-value="isSameInstanceAboveFavorites"
                                    @update:modelValue="setIsSameInstanceAboveFavorites" />
                            </Field>
                            <Field orientation="horizontal">
                                <FieldLabel>{{ t('side_panel.settings.split_favorite_friends') }}</FieldLabel>
                                <Switch
                                    :model-value="isSidebarDivideByFriendGroup"
                                    @update:modelValue="setIsSidebarDivideByFriendGroup" />
                            </Field>
                            <Field orientation="horizontal">
                                <FieldLabel>{{ t('view.settings.appearance.appearance.show_cosmetics') }}</FieldLabel>
                                <Switch
                                    :model-value="sidebarCosmetics"
                                    :ariaLabel="t('view.settings.appearance.appearance.show_cosmetics')"
                                    @update:modelValue="setSidebarCosmetics" />
                            </Field>

                            <Separator />

                            <!-- Advanced Section (Collapsible) -->
                            <Collapsible v-model:open="isAdvancedOpen">
                                <CollapsibleTrigger as-child>
                                    <button
                                        type="button"
                                        class="flex w-full items-center justify-between py-0.5 text-[11px] font-medium text-muted-foreground uppercase tracking-wide cursor-pointer hover:text-foreground transition-colors cursor-pointer">
                                        {{ t('side_panel.settings.advanced') }}
                                        <ChevronDown
                                            class="size-3.5 transition-transform duration-200"
                                            :class="{ 'rotate-180': isAdvancedOpen }" />
                                    </button>
                                </CollapsibleTrigger>
                                <CollapsibleContent>
                                    <div class="flex flex-col gap-2.5 pt-2.5">
                                        <!-- Sorting Sub-section -->
                                        <span
                                            class="text-[10px] font-medium text-muted-foreground/70 uppercase tracking-wide">
                                            {{ t('side_panel.settings.sorting') }}
                                        </span>
                                        <Field>
                                            <FieldContent>
                                                <Select
                                                    :model-value="sidebarSortMethod1"
                                                    @update:modelValue="setSidebarSortMethod1">
                                                    <SelectTrigger size="sm">
                                                        <SelectValue
                                                            :placeholder="
                                                                t(
                                                                    'view.settings.appearance.side_panel.sorting.placeholder'
                                                                )
                                                            " />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem
                                                            v-for="opt in sortOptions"
                                                            :key="opt.value"
                                                            :value="opt.value">
                                                            {{ opt.label }}
                                                        </SelectItem>
                                                    </SelectContent>
                                                </Select>
                                            </FieldContent>
                                        </Field>
                                        <Field>
                                            <FieldLabel>{{ t('side_panel.settings.sort_secondary') }}</FieldLabel>
                                            <FieldContent>
                                                <Select
                                                    :model-value="sidebarSortMethod2"
                                                    :disabled="!sidebarSortMethod1"
                                                    @update:modelValue="
                                                        (v) => setSidebarSortMethod2(v === CLEAR_VALUE ? '' : v)
                                                    ">
                                                    <SelectTrigger size="sm">
                                                        <SelectValue
                                                            :placeholder="
                                                                t(
                                                                    'view.settings.appearance.side_panel.sorting.placeholder'
                                                                )
                                                            " />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem :value="CLEAR_VALUE">{{
                                                            t('dialog.gallery_select.none')
                                                        }}</SelectItem>
                                                        <SelectItem
                                                            v-for="opt in sortOptions"
                                                            :key="opt.value"
                                                            :value="opt.value">
                                                            {{ opt.label }}
                                                        </SelectItem>
                                                    </SelectContent>
                                                </Select>
                                            </FieldContent>
                                        </Field>
                                        <Field>
                                            <FieldLabel>{{ t('side_panel.settings.sort_tertiary') }}</FieldLabel>
                                            <FieldContent>
                                                <Select
                                                    :model-value="sidebarSortMethod3"
                                                    :disabled="!sidebarSortMethod2"
                                                    @update:modelValue="
                                                        (v) => setSidebarSortMethod3(v === CLEAR_VALUE ? '' : v)
                                                    ">
                                                    <SelectTrigger size="sm">
                                                        <SelectValue
                                                            :placeholder="
                                                                t(
                                                                    'view.settings.appearance.side_panel.sorting.placeholder'
                                                                )
                                                            " />
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem :value="CLEAR_VALUE">{{
                                                            t('dialog.gallery_select.none')
                                                        }}</SelectItem>
                                                        <SelectItem
                                                            v-for="opt in sortOptions"
                                                            :key="opt.value"
                                                            :value="opt.value">
                                                            {{ opt.label }}
                                                        </SelectItem>
                                                    </SelectContent>
                                                </Select>
                                            </FieldContent>
                                        </Field>

                                        <Separator />

                                        <!-- Favorites Sub-section -->
                                        <span
                                            class="text-[10px] font-medium text-muted-foreground/70 uppercase tracking-wide">
                                            {{ t('side_panel.settings.favorites_section') }}
                                        </span>
                                        <Field>
                                            <FieldLabel>{{ t('side_panel.settings.favorite_groups') }}</FieldLabel>
                                            <FieldContent>
                                                <Select
                                                    :model-value="resolvedSidebarFavoriteGroups"
                                                    multiple
                                                    @update:modelValue="handleFavoriteGroupsChange">
                                                    <SelectTrigger size="sm" class="w-full overflow-hidden">
                                                        <SelectValue
                                                            :placeholder="
                                                                t('side_panel.settings.favorite_groups_placeholder')
                                                            ">
                                                            <template v-if="resolvedSidebarFavoriteGroups.length">
                                                                <span class="truncate">{{
                                                                    selectedFavGroupLabel
                                                                }}</span>
                                                                <span
                                                                    v-if="resolvedSidebarFavoriteGroups.length > 1"
                                                                    class="bg-primary text-primary-foreground shrink-0 rounded px-1 text-xs">
                                                                    +{{ resolvedSidebarFavoriteGroups.length - 1 }}
                                                                </span>
                                                            </template>
                                                        </SelectValue>
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectGroup>
                                                            <SelectItem
                                                                v-for="group in favoriteFriendGroups"
                                                                :key="group.key"
                                                                :value="group.key">
                                                                {{ group.displayName }}
                                                            </SelectItem>
                                                        </SelectGroup>
                                                        <template v-if="localFriendFavoriteGroups.length">
                                                            <SelectSeparator />
                                                            <SelectGroup>
                                                                <SelectItem
                                                                    v-for="group in localFriendFavoriteGroups"
                                                                    :key="'local:' + group"
                                                                    :value="'local:' + group">
                                                                    {{ group }}
                                                                </SelectItem>
                                                            </SelectGroup>
                                                        </template>
                                                    </SelectContent>
                                                </Select>
                                            </FieldContent>
                                        </Field>
                                        <Button
                                            v-if="isSidebarDivideByFriendGroup"
                                            variant="outline"
                                            size="sm"
                                            class="w-full text-sm"
                                            @click="
                                                isSettingsPopoverOpen = false;
                                                isGroupOrderDialogOpen = true;
                                            ">
                                            {{ t('side_panel.settings.edit_group_order') }}
                                        </Button>
                                    </div>
                                </CollapsibleContent>
                            </Collapsible>
                        </div>
                    </PopoverContent>
                </Popover>
            </div>
        </div>
        <TabsUnderline
            v-model="activeSidebarTab"
            default-value="friends"
            :items="sidebarTabs"
            :unmount-on-hide="false"
            variant="equal"
            fill
            class="zero-margin-tabs"
            style="height: calc(100% - 70px); margin-top: 6px">
            <template #label-friends>
                <span>{{ t('side_panel.friends') }}</span>
                <span class="sidebar-tab-count"> ({{ visibleFriendCounts.online }}/{{ visibleFriendCounts.total }}) </span>
            </template>
            <template #label-groups>
                <span>{{ t('side_panel.groups') }}</span>
                <span class="sidebar-tab-count"> ({{ groupInstances.length }}) </span>
            </template>
            <template #label-tracked>
                <span>{{ t('side_panel.tracked_nonfriends.tab_label') }}</span>
                <span class="sidebar-tab-count"> ({{ trackedNonFriendsList.length }}) </span>
            </template>
            <template #label-inactive>
                <span>{{ t('side_panel.inactive_friends.tab_label') }}</span>
                <span class="sidebar-tab-count"> ({{ inactiveFriends.length }}) </span>
            </template>
            <template #friends>
                <div class="h-full overflow-hidden">
                    <FriendsSidebar :active="activeSidebarTab === 'friends'" :account-friends="accountFriends" />
                </div>
            </template>
            <template #groups>
                <div class="h-full overflow-hidden">
                    <GroupsSidebar :active="activeSidebarTab === 'groups'" />
                </div>
            </template>
            <template #tracked>
                <div class="h-full overflow-hidden">
                    <TrackedNonFriendsSidebar />
                </div>
            </template>
            <template #inactive>
                <div class="h-full overflow-hidden">
                    <InactiveFriendsSidebar />
                </div>
            </template>
        </TabsUnderline>
        <NotificationCenterSheet v-if="!desktop" />
        <FavoriteFriendGroupOrderDialog v-model:open="isGroupOrderDialogOpen" />
        <QuickSearchDialog v-if="!desktop" />
    </div>
</template>

<script setup>
    import {
        Select,
        SelectContent,
        SelectGroup,
        SelectItem,
        SelectSeparator,
        SelectTrigger,
        SelectValue
    } from '@/components/ui/select';
    import { Bell, ChevronDown, RefreshCw, Search, Settings } from 'lucide-vue-next';
    import { toast } from 'vue-sonner';
    import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu';
    import { Field, FieldContent, FieldLabel } from '@/components/ui/field';
    import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
    import { computed, inject, ref, watch } from 'vue';
    import { useMagicKeys, whenever } from '@vueuse/core';
    import { Button } from '@/components/ui/button';
    import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
    import { Kbd } from '@/components/ui/kbd';
    import { Separator } from '@/components/ui/separator';
    import { Spinner } from '@/components/ui/spinner';
    import { Switch } from '@/components/ui/switch';
    import { TabsUnderline } from '@/components/ui/tabs';
    import { portalDocumentKey } from '@/lib/portalDocument';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';
    import {
        useAppearanceSettingsStore,
        useFavoriteStore,
        useFriendStore,
        useGroupStore,
        useNotificationStore,
        useNotificationsSettingsStore
    } from '../../stores';
    import { runRefreshFriendsListFlow } from '../../coordinators/friendSyncCoordinator';
    import { accountHub } from '../../services/accountHub.js';
    import { mergeFriends } from '../../services/aggregatedView.js';
    import { normalizeFavoriteGroupsChange, resolveFavoriteGroups } from './sidebarSettingsUtils';
    import { useQuickSearchStore } from '../../stores/quickSearch';
    import { useTrackedNonFriendsStore } from '../../stores/trackedNonFriends';
    import AccountViewSwitcher from '../../components/AccountViewSwitcher.vue';
    import FriendsSidebar from './components/FriendsSidebar.vue';
    import QuickSearchDialog from '../../components/QuickSearchDialog.vue';
    import FavoriteFriendGroupOrderDialog from './components/FavoriteFriendGroupOrderDialog.vue';
    import GroupsSidebar from './components/GroupsSidebar.vue';
    import NotificationCenterSheet from './components/NotificationCenterSheet.vue';
    import TrackedNonFriendsSidebar from './components/TrackedNonFriendsSidebar.vue';
    import InactiveFriendsSidebar from './components/InactiveFriendsSidebar.vue';

    const props = defineProps({ desktop: Boolean });
    const portalDocument = inject(portalDocumentKey, null);
    const { friends, sortedFriends, inactiveFriends, isRefreshFriendsLoading, onlineFriendCount } = storeToRefs(useFriendStore());
    const { groupInstances } = storeToRefs(useGroupStore());
    const notificationStore = useNotificationStore();
    const { isNotificationCenterOpen, hasUnseenNotifications } = storeToRefs(notificationStore);
    const { notificationLayout } = storeToRefs(useNotificationsSettingsStore());
    const quickSearchStore = useQuickSearchStore();
    const trackedNonFriendsStore = useTrackedNonFriendsStore();
    const { trackedList: trackedNonFriendsList } = storeToRefs(trackedNonFriendsStore);
    const { t } = useI18n();
    const accountFriends = computed(() => accountHub.selectedSecondary?.friendsCache ??
        (accountHub.isMergedView ? mergeFriends(sortedFriends.value) : null));
    const visibleFriendCounts = computed(() => {
        const rows = accountFriends.value;
        if (!rows) return { online: onlineFriendCount.value, total: friends.value.size };
        let online = 0;
        for (const friend of rows.values()) {
            if (friend.state === 'online') online++;
        }
        return { online, total: rows.size };
    });
    const isRefreshingAccounts = ref(false);
    const isRefreshingFriends = computed(() =>
        isRefreshingAccounts.value || (!accountHub.selectedSecondary && isRefreshFriendsLoading.value)
    );

    async function refreshVisibleFriends() {
        const selected = accountHub.selectedSecondary;
        const accounts = selected ? [selected] : accountHub.isMergedView ? accountHub.secondarySessions : [];
        const refreshes = accounts.map((session) => session.refreshFriends());
        if (!selected) refreshes.push(runRefreshFriendsListFlow());
        isRefreshingAccounts.value = true;
        try {
            const results = await Promise.allSettled(refreshes);
            if (results.some((result) => result.status === 'rejected')) {
                toast.error(t('message.friend.load_failed'));
            }
        } finally {
            isRefreshingAccounts.value = false;
        }
    }

    const isMac = navigator.platform.toUpperCase().indexOf('MAC') >= 0;

    // Keyboard shortcut: Ctrl+K (Windows) / ⌘K (Mac)
    const keys = useMagicKeys({ target: portalDocument?.defaultView ?? window });
    whenever(keys['Meta+k'], () => openQuickSearch());
    whenever(keys['Ctrl+k'], () => openQuickSearch());

    /**
     *
     */
    function openQuickSearch() {
        if (props.desktop) void window.AppApi.FocusWindow();
        quickSearchStore.open();
    }

    function toggleNotificationCenter() {
        if (props.desktop) {
            void window.AppApi.FocusWindow();
            isNotificationCenterOpen.value = true;
        } else {
            isNotificationCenterOpen.value = !isNotificationCenterOpen.value;
        }
    }

    /**
     *
     */
    function markNotificationsRead() {
        notificationStore.markAllAsSeen();
    }

    const appearanceSettingsStore = useAppearanceSettingsStore();
    const {
        sidebarSortMethod1,
        sidebarSortMethod2,
        sidebarSortMethod3,
        isSidebarGroupByInstance,
        isHideFriendsInSameInstance,
        isSameInstanceAboveFavorites,
        isSidebarDivideByFriendGroup,
        sidebarFavoriteGroups,
        sidebarCosmetics
    } = storeToRefs(appearanceSettingsStore);
    const {
        setSidebarSortMethod1,
        setSidebarSortMethod2,
        setSidebarSortMethod3,
        setIsSidebarGroupByInstance,
        setIsHideFriendsInSameInstance,
        setIsSameInstanceAboveFavorites,
        setIsSidebarDivideByFriendGroup,
        setSidebarFavoriteGroups,
        setSidebarCosmetics
    } = appearanceSettingsStore;

    const favoriteStore = useFavoriteStore();
    const { favoriteFriendGroups, localFriendFavoriteGroups } = storeToRefs(favoriteStore);

    const allFavoriteGroupKeys = computed(() => {
        const keys = favoriteFriendGroups.value.map((g) => g.key);
        for (const group of localFriendFavoriteGroups.value) {
            keys.push('local:' + group);
        }
        return keys;
    });

    const resolvedSidebarFavoriteGroups = computed(() =>
        resolveFavoriteGroups(sidebarFavoriteGroups.value, allFavoriteGroupKeys.value)
    );

    /**
     *
     * @param value
     */
    function handleFavoriteGroupsChange(value) {
        setSidebarFavoriteGroups(normalizeFavoriteGroupsChange(value, allFavoriteGroupKeys.value));
    }

    const selectedFavGroupLabel = computed(() => {
        const key = resolvedSidebarFavoriteGroups.value[0];
        if (!key) return '';
        if (key.startsWith('local:')) return key.slice(6);
        return favoriteFriendGroups.value.find((g) => g.key === key)?.displayName || key;
    });

    const CLEAR_VALUE = '__clear__';
    const activeSidebarTab = ref('friends');
    const isGroupOrderDialogOpen = ref(false);
    const isSettingsPopoverOpen = ref(false);
    const isAdvancedOpen = ref(false);

    const sortOptions = computed(() => [
        { value: 'Sort Alphabetically', label: t('view.settings.appearance.side_panel.sorting.alphabetical') },
        { value: 'Sort by Status', label: t('view.settings.appearance.side_panel.sorting.status') },
        { value: 'Sort Private to Bottom', label: t('view.settings.appearance.side_panel.sorting.private_to_bottom') },
        { value: 'Sort by Last Active', label: t('view.settings.appearance.side_panel.sorting.last_active') },
        { value: 'Sort by Last Seen', label: t('view.settings.appearance.side_panel.sorting.last_seen') },
        { value: 'Sort by Time in Instance', label: t('view.settings.appearance.side_panel.sorting.time_in_instance') },
        { value: 'Sort by Location', label: t('view.settings.appearance.side_panel.sorting.location') }
    ]);

    const sidebarTabs = computed(() => {
        const tabs = [{ value: 'friends', label: t('side_panel.friends') }];

        if (groupInstances.value.length > 0) {
            tabs.push({ value: 'groups', label: t('side_panel.groups') });
        }

        tabs.push({ value: 'tracked', label: t('side_panel.tracked_nonfriends.tab_label') });
        if (inactiveFriends.value.length > 0) {
            tabs.push({ value: 'inactive', label: t('side_panel.inactive_friends.tab_label') });
        }
        return tabs;
    });

    watch(
        sidebarTabs,
        (tabs) => {
            if (!tabs.some((tab) => tab.value === activeSidebarTab.value)) {
                activeSidebarTab.value = 'friends';
            }
        },
        { immediate: true }
    );
</script>

<style scoped>
    .x-aside-container {
        display: flex;
        flex: none;
        flex-direction: column;
        padding: 8px 6px 6px 6px;
        order: 99;
        height: 100%;
        box-sizing: border-box;
        padding-left: 8px;
    }

    .sidebar-tab-count {
        font-size: 12px;
        margin-left: 8px;
    }

    .search-container {
        container-type: inline-size;
    }

    @container (max-width: 150px) {
        .search-text {
            display: none;
        }
    }

    @container (max-width: 80px) {
        .search-kbd {
            display: none;
        }
    }
</style>
