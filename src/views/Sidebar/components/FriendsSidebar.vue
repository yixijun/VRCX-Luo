<template>
    <div class="relative h-full">
        <div ref="scrollViewportRef" class="h-full w-full overflow-auto overflow-x-hidden">
            <div class="px-1.5 py-2.5">
                <div class="relative w-full box-border" :style="virtualContainerStyle">
                    <div
                        v-for="item in virtualItems"
                        :key="String(item.virtualItem.key)"
                        v-measure-row="!hasFixedRowHeight(item.row)"
                        v-friend-presence
                        class="absolute left-0 top-0 w-full box-border"
                        :data-friend-id="item.row?.friend?.id"
                        :data-index="item.virtualItem.index"
                        :style="rowStyle(item)">
                        <template v-if="item.row.type === 'toggle-header'">
                            <div
                                class="flex cursor-pointer items-center pt-4 pb-1.5 text-xs"
                                :style="item.row.headerPadding ? { padding: item.row.headerPadding } : undefined"
                                @click="item.row.onClick && item.row.onClick()">
                                <ChevronDown
                                    class="transition-transform duration-200 ease-in-out"
                                    :class="{ '-rotate-90': !item.row.expanded }" />
                                <span class="ml-1.5">
                                    {{ item.row.label }}
                                    <template v-if="item.row.count !== null && item.row.count !== undefined">
                                        &horbar; {{ item.row.count }}
                                    </template>
                                </span>
                            </div>
                        </template>

                        <template v-else-if="item.row.type === 'me-item'">
                            <ContextMenu>
                                <ContextMenuTrigger as-child>
                                    <div
                                        class="friend-row box-border flex items-center p-1.5 text-[13px] cursor-pointer hover:bg-muted/50 hover:rounded-lg"
                                        @click="showUserDialog(currentUser.id)">
                                        <div
                                            class="relative inline-block flex-none size-9 mr-2.5"
                                            :class="userStatusClass(currentUser)">
                                            <Avatar class="size-full rounded-full">
                                                <AvatarImage :src="userImage(currentUser)" class="object-cover" />
                                                <AvatarFallback>
                                                    <User class="size-5 text-muted-foreground" />
                                                </AvatarFallback>
                                            </Avatar>
                                            <IconFrame
                                                :enabled="sidebarCosmetics"
                                                :icon-frame="currentUser.iconFrame" />
                                        </div>
                                        <div class="flex-1 overflow-hidden h-9 flex flex-col justify-between">
                                            <span
                                                class="block truncate font-medium leading-[18px]"
                                                :style="{ color: currentUser.$userColour }"
                                                >{{ currentUser.displayName }}</span
                                            >
                                            <Location
                                                v-if="isGameRunning && !gameLogDisabled"
                                                class="extra block truncate text-xs"
                                                :location="lastLocation.location"
                                                :traveling="lastLocationDestination"
                                                :link="false" />
                                            <Location
                                                v-else-if="
                                                    isRealInstance(currentUser.$locationTag) ||
                                                    isRealInstance(currentUser.$travelingToLocation)
                                                "
                                                class="extra block truncate text-xs"
                                                :location="currentUser.$locationTag"
                                                :traveling="currentUser.$travelingToLocation"
                                                :link="false" />

                                            <span v-else class="extra block truncate text-xs">{{
                                                currentUser.statusDescription
                                            }}</span>
                                        </div>
                                    </div>
                                </ContextMenuTrigger>
                                <ContextMenuContent>
                                    <ContextMenuSub>
                                        <ContextMenuSubTrigger>
                                            {{ t('dialog.user.actions.edit_status') }}
                                        </ContextMenuSubTrigger>
                                        <ContextMenuSubContent>
                                            <ContextMenuCheckboxItem
                                                v-for="option in statusOptions"
                                                :key="option.value"
                                                :model-value="currentUser.status === option.value"
                                                class="gap-2"
                                                @click="changeStatus(option.value)">
                                                <i class="x-user-status" :class="option.statusClass"></i>
                                                {{ option.label }}
                                            </ContextMenuCheckboxItem>
                                        </ContextMenuSubContent>
                                    </ContextMenuSub>
                                    <ContextMenuSub>
                                        <ContextMenuSubTrigger>
                                            {{ t('dialog.social_status.history') }}
                                        </ContextMenuSubTrigger>
                                        <ContextMenuSubContent>
                                            <ContextMenuCheckboxItem
                                                :model-value="!currentUser.statusDescription"
                                                @click="setStatusFromHistory('')">
                                                {{ t('dialog.gallery_select.none') }}
                                            </ContextMenuCheckboxItem>
                                            <ContextMenuSeparator v-if="recentStatuses.length" />
                                            <ContextMenuCheckboxItem
                                                v-for="(item, idx) in recentStatuses"
                                                :key="idx"
                                                :model-value="currentUser.statusDescription === item"
                                                @click="setStatusFromHistory(item)">
                                                {{ item }}
                                            </ContextMenuCheckboxItem>
                                        </ContextMenuSubContent>
                                    </ContextMenuSub>
                                    <ContextMenuSub v-if="statusPresets.length">
                                        <ContextMenuSubTrigger>
                                            {{ t('dialog.social_status.presets') }}
                                        </ContextMenuSubTrigger>
                                        <ContextMenuSubContent>
                                            <ContextMenuItem
                                                v-for="(preset, idx) in statusPresets"
                                                :key="idx"
                                                class="gap-2"
                                                @click="applyStatusPreset(preset)">
                                                <i class="x-user-status" :class="presetStatusClass(preset.status)"></i>
                                                <span class="truncate max-w-[180px]">{{
                                                    getPresetDisplayText(preset)
                                                }}</span>
                                            </ContextMenuItem>
                                        </ContextMenuSubContent>
                                    </ContextMenuSub>
                                </ContextMenuContent>
                            </ContextMenu>
                        </template>

                        <template v-else-if="item.row.type === 'instance-header'">
                            <div class="mb-1 flex items-center">
                                <AccountLocationText
                                    v-if="item.row.accountId && item.row.accountId !== accountHub.primaryId"
                                    class="truncate text-xs"
                                    :account-id="item.row.accountId"
                                    :location="item.row.location" />
                                <Location v-else class="inline text-xs" :location="item.row.location" />
                                <span class="text-xs ml-1.5">{{ `(${item.row.count})` }}</span>
                            </div>
                        </template>

                        <template v-else-if="item.row.type === 'friend-item'">
                            <FriendItem
                                v-if="isAccountProjection && (!item.row.friend.$accountId || item.row.friend.$accountId !== accountHub.primaryId)"
                                :friend="item.row.friend"
                                :is-group-by-instance="item.row.isGroupByInstance"
                                @open-account-profile="openAccountProfile"
                                read-only />
                            <ContextMenu v-else @update:open="(open) => open && (lastFriendMenuKey = item.row.key)">
                                <ContextMenuTrigger as-child>
                                    <FriendItem
                                        :friend="item.row.friend"
                                        :is-group-by-instance="item.row.isGroupByInstance" />
                                </ContextMenuTrigger>
                                <ContextMenuContent v-if="lastFriendMenuKey === item.row.key">
                                    <ContextMenuItem
                                        v-if="item.row.friend.state === 'online'"
                                        @click="handleFriendAction('request', item.row.friend)">
                                        <Mail class="size-4" />
                                        {{ t('dialog.user.actions.request_invite') }}
                                        <ContextMenuShortcut
                                            v-if="isActionRecent(item.row.friend.id, 'Request Invite')">
                                            <Clock class="size-3.5 text-muted-foreground" />
                                        </ContextMenuShortcut>
                                    </ContextMenuItem>
                                    <ContextMenuItem
                                        v-if="isGameRunning"
                                        :disabled="!canInviteToMyLocation"
                                        @click="handleFriendAction('invite', item.row.friend)">
                                        <MessageSquare class="size-4" />
                                        {{ t('dialog.user.actions.invite') }}
                                        <ContextMenuShortcut v-if="isActionRecent(item.row.friend.id, 'Invite')">
                                            <Clock class="size-3.5 text-muted-foreground" />
                                        </ContextMenuShortcut>
                                    </ContextMenuItem>
                                    <ContextMenuItem
                                        :disabled="!currentUser.isBoopingEnabled"
                                        @click="handleFriendAction('boop', item.row.friend)">
                                        <Hand class="size-4" />
                                        {{ t('dialog.user.actions.send_boop') }}
                                    </ContextMenuItem>
                                    <ContextMenuSeparator
                                        v-if="
                                            item.row.friend.state === 'online' && hasFriendLocation(item.row.friend)
                                        " />
                                    <ContextMenuItem
                                        v-if="item.row.friend.state === 'online' && hasFriendLocation(item.row.friend)"
                                        :disabled="!canJoinFriend(item.row.friend)"
                                        @click="handleFriendAction('join', item.row.friend)">
                                        <LogIn class="size-4" />
                                        {{ t('dialog.user.info.launch_invite_tooltip') }}
                                    </ContextMenuItem>
                                    <ContextMenuItem
                                        v-if="item.row.friend.state === 'online' && hasFriendLocation(item.row.friend)"
                                        :disabled="!canJoinFriend(item.row.friend)"
                                        @click="handleFriendAction('inviteSelf', item.row.friend)">
                                        <Mail class="size-4" />
                                        {{ t('dialog.user.info.self_invite_tooltip') }}
                                    </ContextMenuItem>
                                </ContextMenuContent>
                            </ContextMenu>
                        </template>
                    </div>
                </div>
            </div>
        </div>
        <AccountFriendProfileDialog
            v-if="accountProfileFriend"
            :friend="accountProfileFriend"
            @close="accountProfileSelection = null" />
        <QuickLaunchButton v-if="active" :target="scrollViewportRef" :teleport="false" />
        <BackToTop
            v-if="active"
            :virtualizer="virtualizer"
            :target="scrollViewportRef"
            :tooltip="false"
            :teleport="false" />

        <!-- <div class="absolute bottom-5 right-[70px] z-10">
            <button
                class="auto-follow-btn"
                :class="{ 'auto-follow-btn--active': autoFollowStore.isActive }"
                @click="toggleAutoFollow">
                {{ autoFollowStore.isActive ? '跟随中 ■' : '自动跟随' }}
                <Navigation class="w-3.5 h-3.5 ml-1.5" />
            </button>
        </div> -->
    </div>
</template>

<script setup>
    import '@/styles/status-icon.css';
    import { computed, inject, reactive, ref, watch } from 'vue';
    import { ChevronDown, Clock, Hand, LogIn, Mail, MessageSquare, Navigation, User } from 'lucide-vue-next';
    import { storeToRefs } from 'pinia';
    import { toast } from 'vue-sonner';
    import { useI18n } from 'vue-i18n';
    import { defaultRangeExtractor, useVirtualizer } from '@tanstack/vue-virtual';
    import {
        ContextMenu,
        ContextMenuCheckboxItem,
        ContextMenuContent,
        ContextMenuItem,
        ContextMenuSeparator,
        ContextMenuShortcut,
        ContextMenuSub,
        ContextMenuSubContent,
        ContextMenuSubTrigger,
        ContextMenuTrigger
    } from '../../../components/ui/context-menu';
    import { Avatar, AvatarFallback, AvatarImage } from '../../../components/ui/avatar';
    import IconFrame from '../../../components/IconFrame.vue';
    import {
        useAdvancedSettingsStore,
        useAppearanceSettingsStore,
        useFavoriteStore,
        useFriendStore,
        useGameStore,
        useLaunchStore,
        useLocationStore,
        useUserStore,
        useAutoFollowStore
    } from '../../../stores';
    import { buildFriendRow, buildInstanceHeaderRow, buildToggleRow, estimateRowSize } from '../friendsSidebarUtils';
    import { getFriendsSortFunction, isRealInstance, parseLocation } from '../../../shared/utils';
    import { instanceRequest, notificationRequest, queryRequest, userRequest } from '../../../api';
    import { useInviteChecks } from '../../../composables/useInviteChecks';
    import { isActionRecent, recordRecentAction } from '../../../composables/useRecentActions';
    import { useUserDisplay } from '../../../composables/useUserDisplay';
    import { useFriendPresenceMotion } from '../../../composables/useFriendPresenceMotion';
    import { getFriendsLocations } from '../../../shared/utils/location.js';
    import BackToTop from '../../../components/BackToTop.vue';
    import QuickLaunchButton from '../../../components/QuickLaunchButton.vue';
    import FriendItem from './FriendItem.vue';
    import { desktopFriendActionsKey, desktopSidebarToastId } from '../desktopFriendActions';
    import AccountFriendProfileDialog from './AccountFriendProfileDialog.vue';
    import AccountLocationText from '../../../components/AccountLocationText.vue';
    import Location from '../../../components/Location.vue';
    import configRepository from '../../../services/config';
    import { useStatusPresets } from '../../../components/dialogs/UserDialog/composables/useStatusPresets';
    import { accountHub } from '../../../services/accountHub.js';
    import { showUserDialog } from '../../../coordinators/userCoordinator';
    import { openAutoFollowDialog } from '../../../coordinators/autoFollowCoordinator';
    const props = defineProps({
        active: { type: Boolean, default: true },
        accountFriends: { type: Map, default: null }
    });
    const isAccountProjection = computed(() => Boolean(props.accountFriends));
    const accountProfileSelection = ref(null);
    const accountProfileFriend = computed(() => {
        const selected = accountProfileSelection.value;
        if (!selected) return undefined;
        const friend = props.accountFriends?.get(selected.id);
        return friend?.$accountId === selected.accountId ? friend : undefined;
    });

    function openAccountProfile(id) {
        const friend = props.accountFriends?.get(id);
        if (friend) accountProfileSelection.value = { id, accountId: friend.$accountId };
    }

    watch(accountProfileFriend, (friend) => {
        if (!friend) accountProfileSelection.value = null;
    });

    const { t } = useI18n();

    const autoFollowStore = useAutoFollowStore();

    function toggleAutoFollow() {
        if (autoFollowStore.isActive) {
            autoFollowStore.stopFollow();
        } else {
            openAutoFollowDialog();
        }
    }

    const friendStore = useFriendStore();
    const {
        allFavoriteOnlineFriends,
        allFavoriteFriendIds,
        onlineFriends,
        activeFriends,
        offlineFriends,
        friendsInSameInstance
    } = storeToRefs(friendStore);
    const appearanceSettingsStore = useAppearanceSettingsStore();
    const vFriendPresence = useFriendPresenceMotion(
        () => [...onlineFriends.value, ...activeFriends.value, ...offlineFriends.value],
        () => appearanceSettingsStore.animationsEnabled && !isAccountProjection.value
    );
    const {
        isSidebarGroupByInstance,
        isHideFriendsInSameInstance,
        isSameInstanceAboveFavorites,
        isSidebarDivideByFriendGroup,
        sidebarFavoriteGroups,
        sidebarFavoriteGroupOrder,
        sidebarSortMethods,
        sidebarCosmetics
    } = storeToRefs(appearanceSettingsStore);
    const { gameLogDisabled } = storeToRefs(useAdvancedSettingsStore());
    const { showSendBoopDialog } = useUserStore();
    const launchStore = useLaunchStore();
    const { favoriteFriendGroups, groupedByGroupKeyFavoriteFriends, localFriendFavorites } =
        storeToRefs(useFavoriteStore());
    const { lastLocation, lastLocationDestination } = storeToRefs(useLocationStore());
    const { isGameRunning } = storeToRefs(useGameStore());
    const { currentUser } = storeToRefs(useUserStore());
    const { checkCanInvite, checkCanInviteSelf } = useInviteChecks();
    const desktopActions = inject(desktopFriendActionsKey, null);
    const toastOptions = desktopActions ? [{ toasterId: desktopSidebarToastId }] : [];
    const { userImage, userStatusClass } = useUserDisplay();
    const { presets: statusPresets, getStatusClass: presetStatusClass } = useStatusPresets();

    const isFriendsGroupMe = ref(true);
    const isVIPFriends = ref(true);
    const isOnlineFriends = ref(true);
    const isActiveFriends = ref(true);
    const isOfflineFriends = ref(true);
    const isSidebarGroupByInstanceCollapsed = ref(false);
    const collapsedFavGroups = reactive(new Set());
    const scrollViewportRef = ref(null);
    // Keep the most recently opened menu mounted so its close animation can finish.
    const lastFriendMenuKey = ref(null);

    loadFriendsGroupStates();

    const sameInstanceFriendId = computed(() => {
        const ids = new Set();
        for (const item of friendsInSameInstance.value) {
            for (const friend of item) {
                if (isRealInstance(friend.ref?.$location.tag) || lastLocation.value.friendList.has(friend.id)) {
                    ids.add(friend.id);
                }
            }
        }
        return ids;
    });

    const shouldHideSameInstance = computed(() => isSidebarGroupByInstance.value && isHideFriendsInSameInstance.value);

    const selectedFavoriteGroups = computed(() => {
        const remoteFriendsByGroup = groupedByGroupKeyFavoriteFriends.value;
        const selectedGroups = new Set(sidebarFavoriteGroups.value);
        const hasFilter = selectedGroups.size > 0;
        const groups = [];

        for (const key in remoteFriendsByGroup) {
            if (hasFilter && !selectedGroups.has(key)) continue;
            const groupName = favoriteFriendGroups.value.find((g) => g.key === key)?.displayName || '';
            const memberIds = new Set(remoteFriendsByGroup[key].map((f) => f.id));
            groups.push({ key, groupName, memberIds });
        }

        for (const groupName in localFriendFavorites.value) {
            const key = `local:${groupName}`;
            if (hasFilter && !selectedGroups.has(key)) continue;
            const userIds = localFriendFavorites.value[groupName];
            if (userIds?.length) {
                groups.push({ key, groupName, memberIds: new Set(userIds) });
            }
        }
        return groups;
    });

    const selectedFavoriteGroupIds = computed(() => {
        const ids = new Set();
        for (const { memberIds } of selectedFavoriteGroups.value) {
            for (const id of memberIds) ids.add(id);
        }
        return ids;
    });

    const allOnlineFriends = computed(() =>
        Array.from(
            new Map(
                [...allFavoriteOnlineFriends.value, ...onlineFriends.value].map((friend) => [friend.id, friend])
            ).values()
        ).sort(getFriendsSortFunction(sidebarSortMethods.value))
    );

    const visibleFavoriteOnlineFriends = computed(() => {
        const selectedIds = selectedFavoriteGroupIds.value;
        return excludeSameInstance(allOnlineFriends.value.filter((f) => selectedIds.has(f.id)));
    });

    /**
     *
     * @param list
     */
    function excludeSameInstance(list) {
        if (!shouldHideSameInstance.value) {
            return list;
        }
        return list.filter((item) => !sameInstanceFriendId.value.has(item.id));
    }

    const onlineFriendsByGroupStatus = computed(() => {
        const selectedIds = selectedFavoriteGroupIds.value;
        return excludeSameInstance(allOnlineFriends.value.filter((f) => !selectedIds.has(f.id)));
    });

    function getOfflineTimestamp(friend) {
        const parseTimestamp = (value) => {
            if (typeof value === 'number') {
                return Number.isFinite(value) && value > 0 ? value : null;
            }
            if (typeof value !== 'string' || value.trim() === '') {
                return null;
            }
            const numericTimestamp = Number(value);
            if (Number.isFinite(numericTimestamp) && numericTimestamp > 0) {
                return numericTimestamp;
            }
            const parsedTimestamp = Date.parse(value);
            return Number.isFinite(parsedTimestamp) && parsedTimestamp > 0 ? parsedTimestamp : null;
        };

        const ref = friend?.ref;
        return (
            parseTimestamp(ref?.$offline_for) ?? parseTimestamp(ref?.last_activity) ?? parseTimestamp(ref?.last_login)
        );
    }

    function compareByOfflineRecency(a, b) {
        const aTime = getOfflineTimestamp(a);
        const bTime = getOfflineTimestamp(b);
        if (aTime === null && bTime === null) return 0;
        if (aTime === null) return 1;
        if (bTime === null) return -1;
        return bTime - aTime;
    }

    const offlineFriendsByRecency = computed(() => offlineFriends.value.slice().sort(compareByOfflineRecency));

    // VIP friends divide by group
    const vipFriendsDivideByGroup = computed(() => {
        const result = [];
        for (const { key, groupName, memberIds } of selectedFavoriteGroups.value) {
            const filteredFriends = visibleFavoriteOnlineFriends.value.filter((friend) => memberIds.has(friend.id));
            if (filteredFriends.length > 0) {
                result.push(filteredFriends.map((item) => ({ groupName, key, ...item })));
            }
        }

        const order = sidebarFavoriteGroupOrder.value;
        return result.sort((a, b) => {
            const idxA = order.indexOf(a[0]?.key);
            const idxB = order.indexOf(b[0]?.key);
            if (idxA !== -1 && idxB !== -1) return idxA - idxB;
            if (idxA !== -1) return -1;
            if (idxB !== -1) return 1;
            return (a[0]?.key ?? '').localeCompare(b[0]?.key ?? '');
        });
    });

    function buildFavoriteRows(rows) {
        const vipFriendCount = isSidebarDivideByFriendGroup.value
            ? vipFriendsDivideByGroup.value.reduce((sum, group) => sum + group.length, 0)
            : visibleFavoriteOnlineFriends.value.length;

        if (vipFriendCount) {
            rows.push(
                buildToggleRow({
                    key: 'vip-header',
                    label: t('side_panel.favorite'),
                    count: vipFriendCount,
                    expanded: isVIPFriends.value,
                    onClick: toggleVIPFriends
                })
            );
        }

        if (isVIPFriends.value) {
            if (isSidebarDivideByFriendGroup.value) {
                vipFriendsDivideByGroup.value.forEach((group, groupIndex) => {
                    const groupName = group?.[0]?.groupName ?? '';
                    const groupKey = group?.[0]?.key ?? groupIndex;
                    const isExpanded = !collapsedFavGroups.has(groupKey);
                    if (groupName) {
                        rows.push(
                            buildToggleRow({
                                key: `vip-subheader:${groupKey}`,
                                label: groupName,
                                count: group.length,
                                expanded: isExpanded,
                                headerPadding: '4px 0 4px 4px',
                                onClick: () => {
                                    if (collapsedFavGroups.has(groupKey)) {
                                        collapsedFavGroups.delete(groupKey);
                                    } else {
                                        collapsedFavGroups.add(groupKey);
                                    }
                                }
                            })
                        );
                    }
                    if (isExpanded) {
                        group.forEach((friend, idx) => {
                            rows.push(
                                buildFriendRow(friend, `vip:${groupKey}:${friend?.id ?? idx}`, {
                                    paddingBottom: idx === group.length - 1 ? 10 : undefined
                                })
                            );
                        });
                    }
                });
            } else {
                visibleFavoriteOnlineFriends.value.forEach((friend, idx) => {
                    rows.push(buildFriendRow(friend, `vip:${friend?.id ?? idx}`));
                });
            }
        }
    }

    function buildSameInstanceRows(rows) {
        if (isSidebarGroupByInstance.value && friendsInSameInstance.value.length) {
            rows.push(
                buildToggleRow({
                    key: 'same-instance-header',
                    label: t('side_panel.same_instance'),
                    count: friendsInSameInstance.value.length,
                    expanded: !isSidebarGroupByInstanceCollapsed.value,
                    onClick: toggleSwitchGroupByInstanceCollapsed,
                    paddingBottom: 4
                })
            );

            if (!isSidebarGroupByInstanceCollapsed.value) {
                friendsInSameInstance.value.forEach((friendArr, groupIndex) => {
                    if (!friendArr || !friendArr.length) return;
                    const groupKey = friendArr?.[0]?.ref?.$location?.tag ?? `group-${groupIndex}`;
                    rows.push(
                        buildInstanceHeaderRow(
                            getFriendsLocations(friendArr, lastLocation.value),
                            friendArr.length,
                            `instance:${groupKey}`
                        )
                    );
                    friendArr.forEach((friend, idx) => {
                        rows.push(
                            buildFriendRow(friend, `instance:${groupKey}:${friend?.id ?? idx}`, {
                                isGroupByInstance: true,
                                paddingBottom: idx === friendArr.length - 1 ? 11 : undefined
                            })
                        );
                    });
                });
            }
        }
    }

    watch(() => accountHub.viewMode, () => {
        accountProfileSelection.value = null;
        if (scrollViewportRef.value) scrollViewportRef.value.scrollTop = 0;
    });

    function appendAccountOnlineRows(rows, friends) {
        const groups = new Map();
        const orderedGroups = [];
        for (const friend of friends) {
            const location = friend.ref?.location ?? '';
            const parsed = parseLocation(location);
            if (!isSidebarGroupByInstance.value || !friend.$accountId ||
                !parsed.worldId?.startsWith('wrld_') || !parsed.instanceId) {
                orderedGroups.push({ members: [friend] });
                continue;
            }
            if (!groups.has(location)) {
                const group = { location, members: [] };
                groups.set(location, group);
                orderedGroups.push(group);
            }
            groups.get(location).members.push(friend);
        }

        for (const { location, members } of orderedGroups) {
            const grouped = members.length > 1;
            if (grouped) {
                rows.push({
                    ...buildInstanceHeaderRow(location, members.length, `merged-room:${location}`),
                    accountId: members.find((friend) => friend.$accountId === accountHub.primaryId)?.$accountId ??
                        members[0].$accountId
                });
            }
            for (const friend of members) {
                rows.push(buildFriendRow(friend, `merged-online:${friend.id}`, { isGroupByInstance: grouped }));
            }
        }
    }

    function buildAccountRows() {
        const rows = [];
        const friends = [...props.accountFriends.values()].sort(
            getFriendsSortFunction(sidebarSortMethods.value)
        );
        const online = [];
        const active = [];
        const offline = [];

        for (const ctx of friends) {
            const state = ctx.state || 'offline';
            if (state === 'online') online.push(ctx);
            else if (state === 'active') active.push(ctx);
            else offline.push(ctx);
        }

        if (online.length) {
            rows.push(
                buildToggleRow({
                    key: 'merged-online-header',
                    label: t('side_panel.online'),
                    count: online.length,
                    expanded: isOnlineFriends.value,
                    onClick: toggleOnlineFriends
                })
            );
            if (isOnlineFriends.value) {
                appendAccountOnlineRows(rows, online);
            }
        }

        if (active.length) {
            rows.push(
                buildToggleRow({
                    key: 'merged-active-header',
                    label: t('side_panel.active'),
                    count: active.length,
                    expanded: isActiveFriends.value,
                    onClick: toggleActiveFriends
                })
            );
            if (isActiveFriends.value) {
                active.forEach((friend, idx) => {
                    rows.push(buildFriendRow(friend, `merged-active:${friend?.id ?? idx}`));
                });
            }
        }

        if (offline.length) {
            rows.push(
                buildToggleRow({
                    key: 'merged-offline-header',
                    label: t('side_panel.offline'),
                    count: offline.length,
                    expanded: isOfflineFriends.value,
                    onClick: toggleOfflineFriends
                })
            );
            if (isOfflineFriends.value) {
                offline.forEach((friend, idx) => {
                    rows.push(buildFriendRow(friend, `merged-offline:${friend?.id ?? idx}`));
                });
            }
        }

        return rows;
    }

    const virtualRows = computed(() => {
        if (isAccountProjection.value) {
            return buildAccountRows();
        }

        const rows = [];

        rows.push(
            buildToggleRow({
                key: 'me-header',
                label: t('side_panel.me'),
                expanded: isFriendsGroupMe.value,
                headerPadding: '0 0 5px',
                onClick: toggleFriendsGroupMe
            })
        );

        if (isFriendsGroupMe.value) {
            rows.push({ type: 'me-item', key: `me:${currentUser.value?.id ?? 'me'}` });
        }

        if (isSameInstanceAboveFavorites.value) {
            buildSameInstanceRows(rows);
            buildFavoriteRows(rows);
        } else {
            buildFavoriteRows(rows);
            buildSameInstanceRows(rows);
        }

        if (onlineFriendsByGroupStatus.value.length) {
            rows.push(
                buildToggleRow({
                    key: 'online-header',
                    label: t('side_panel.online'),
                    count: onlineFriendsByGroupStatus.value.length,
                    expanded: isOnlineFriends.value,
                    onClick: toggleOnlineFriends
                })
            );
        }

        if (isOnlineFriends.value) {
            onlineFriendsByGroupStatus.value.forEach((friend, idx) => {
                rows.push(buildFriendRow(friend, `online:${friend?.id ?? idx}`));
            });
        }

        if (activeFriends.value.length) {
            rows.push(
                buildToggleRow({
                    key: 'active-header',
                    label: t('side_panel.active'),
                    count: activeFriends.value.length,
                    expanded: isActiveFriends.value,
                    onClick: toggleActiveFriends
                })
            );
        }

        if (isActiveFriends.value) {
            activeFriends.value.forEach((friend, idx) => {
                rows.push(buildFriendRow(friend, `active:${friend?.id ?? idx}`));
            });
        }

        if (offlineFriendsByRecency.value.length) {
            rows.push(
                buildToggleRow({
                    key: 'offline-header',
                    label: t('side_panel.offline'),
                    count: offlineFriendsByRecency.value.length,
                    expanded: isOfflineFriends.value,
                    onClick: toggleOfflineFriends
                })
            );
        }

        if (isOfflineFriends.value) {
            offlineFriendsByRecency.value.forEach((friend, idx) => {
                rows.push(buildFriendRow(friend, `offline:${friend?.id ?? idx}`));
            });
        }

        return rows;
    });

    function hasFixedRowHeight(row) {
        return row.type === 'me-item' || (row.type === 'friend-item' && Boolean(row.friend?.ref));
    }

    const virtualRowKeys = computed((previous) => {
        // A loaded profile uses its known height instead of the placeholder's measured height.
        const keys = virtualRows.value.map((row) =>
            row.type === 'friend-item' && !hasFixedRowHeight(row) ? `placeholder:${row.key}` : row.key
        );
        if (previous?.length === keys.length && keys.every((key, index) => key === previous[index])) {
            return previous;
        }
        return keys;
    });

    let previousRangeStart = null;
    function extractSidebarRange(range) {
        const visibleRows = range.endIndex - range.startIndex + 1;
        const jumped =
            previousRangeStart !== null && Math.abs(range.startIndex - previousRangeStart) >= visibleRows * 0.75;
        previousRangeStart = range.startIndex;
        // A large jump already uses up the usual buffer. Mount visible rows first.
        return defaultRangeExtractor(jumped ? { ...range, overscan: 2 } : range);
    }

    const virtualizer = useVirtualizer(computed(() => {
        const keys = virtualRowKeys.value;
        return {
            count: keys.length,
            getScrollElement: () => scrollViewportRef.value,
            estimateSize: (index) => estimateRowSize(virtualRows.value[index]),
            getItemKey: (index) => keys[index] ?? index,
            rangeExtractor: extractSidebarRange,
            overscan: 6
        };
    }));

    // Only headers and unresolved profiles need ResizeObserver during scrolling.
    const vMeasureRow = {
        mounted(element, { value }) {
            if (value) virtualizer.value.measureElement(element);
        },
        unmounted(_element, { value }) {
            if (value) virtualizer.value.measureElement(null);
        }
    };

    const virtualItems = computed(() => {
        const items = virtualizer.value?.getVirtualItems?.() ?? [];
        return items
            .map((virtualItem) => ({
                virtualItem,
                row: virtualRows.value[virtualItem.index]
            }))
            .filter((item) => item.row);
    });

    const virtualContainerStyle = computed(() => ({
        height: `${virtualizer.value?.getTotalSize?.() ?? 0}px`,
        width: '100%'
    }));

    const rowStyle = (item) => {
        const paddingBottom = item?.row?.paddingBottom;
        return {
            transform: `translateY(${item.virtualItem.start}px)`,
            height: hasFixedRowHeight(item.row) ? `${item.virtualItem.size}px` : undefined,
            ...(paddingBottom ? { paddingBottom: `${paddingBottom}px` } : {})
        };
    };

    /**
     *
     */
    function saveFriendsGroupStates() {
        configRepository.setBool('VRCX_isFriendsGroupMe', isFriendsGroupMe.value);
        configRepository.setBool('VRCX_isFriendsGroupFavorites', isVIPFriends.value);
        configRepository.setBool('VRCX_isFriendsGroupOnline', isOnlineFriends.value);
        configRepository.setBool('VRCX_isFriendsGroupActive', isActiveFriends.value);
        configRepository.setBool('VRCX_isFriendsGroupOffline', isOfflineFriends.value);
    }

    /**
     *
     */
    async function loadFriendsGroupStates() {
        isFriendsGroupMe.value = await configRepository.getBool('VRCX_isFriendsGroupMe', true);
        isVIPFriends.value = await configRepository.getBool('VRCX_isFriendsGroupFavorites', true);
        isOnlineFriends.value = await configRepository.getBool('VRCX_isFriendsGroupOnline', true);
        isActiveFriends.value = await configRepository.getBool('VRCX_isFriendsGroupActive', true);
        isOfflineFriends.value = await configRepository.getBool('VRCX_isFriendsGroupOffline', true);
        isSidebarGroupByInstanceCollapsed.value = await configRepository.getBool(
            'VRCX_sidebarGroupByInstanceCollapsed',
            false
        );
    }

    /**
     *
     */
    function toggleSwitchGroupByInstanceCollapsed() {
        isSidebarGroupByInstanceCollapsed.value = !isSidebarGroupByInstanceCollapsed.value;
        configRepository.setBool('VRCX_sidebarGroupByInstanceCollapsed', isSidebarGroupByInstanceCollapsed.value);
    }

    /**
     *
     */
    function toggleFriendsGroupMe() {
        isFriendsGroupMe.value = !isFriendsGroupMe.value;
        saveFriendsGroupStates();
    }

    /**
     *
     */
    function toggleVIPFriends() {
        isVIPFriends.value = !isVIPFriends.value;
        saveFriendsGroupStates();
    }

    /**
     *
     */
    function toggleOnlineFriends() {
        isOnlineFriends.value = !isOnlineFriends.value;
        saveFriendsGroupStates();
    }

    /**
     *
     */
    function toggleActiveFriends() {
        isActiveFriends.value = !isActiveFriends.value;
        saveFriendsGroupStates();
    }

    /**
     *
     */
    function toggleOfflineFriends() {
        isOfflineFriends.value = !isOfflineFriends.value;
        saveFriendsGroupStates();
    }

    const statusOptions = computed(() => [
        {
            value: 'join me',
            statusClass: 'joinme',
            label: t('dialog.user.status.join_me')
        },
        {
            value: 'active',
            statusClass: 'online',
            label: t('dialog.user.status.online')
        },
        {
            value: 'ask me',
            statusClass: 'askme',
            label: t('dialog.user.status.ask_me')
        },
        {
            value: 'busy',
            statusClass: 'busy',
            label: t('dialog.user.status.busy')
        }
    ]);

    const recentStatuses = computed(() => {
        const history = currentUser.value?.statusHistory;
        if (!history || !history.length) return [];
        return history.slice(0, 10);
    });

    /**
     *
     * @param value
     */
    function changeStatus(value) {
        userRequest.saveCurrentUser({ status: value }).then(() => {
            toast.success(t('message.status_updated'));
        });
    }

    /**
     *
     * @param status
     */
    function setStatusFromHistory(status) {
        userRequest.saveCurrentUser({ statusDescription: status }).then(() => {
            toast.success(t('message.status_updated'));
        });
    }

    function getPresetDisplayText(preset) {
        if (preset.statusDescription) return preset.statusDescription;
        const option = statusOptions.value.find((o) => o.value === preset.status);
        return option?.label || preset.status;
    }

    function applyStatusPreset(preset) {
        userRequest
            .saveCurrentUser({
                status: preset.status,
                statusDescription: preset.statusDescription
            })
            .then(() => {
                toast.success(t('message.status_updated'));
            });
    }

    const canInviteToMyLocation = computed(() => checkCanInvite(lastLocation.value.location));

    const friendActions = {
        request: { run: friendRequestInvite, label: 'dialog.user.actions.request_invite' },
        invite: { run: friendInvite, label: 'dialog.user.actions.invite' },
        boop: { run: friendSendBoop },
        join: { run: friendJoin },
        inviteSelf: { run: friendInviteSelf, label: 'dialog.user.info.self_invite_tooltip' }
    };

    function handleFriendAction(type, friend) {
        const { run, label } = friendActions[type];
        if (!desktopActions || !label) return run(friend);

        const sender = currentUser.value.id;
        desktopActions.confirm(t(label), friend.ref?.displayName ?? friend.id, () => {
            if (currentUser.value.id !== sender ||
                (type === 'invite' && !canInviteToMyLocation.value) ||
                (type === 'inviteSelf' && !canJoinFriend(friend))) {
                throw new Error('The friend action is no longer available.');
            }
            return run(friend);
        });
    }

    /**
     * @param {object} friend - friend item from friend list
     * @returns {boolean} whether the friend has a valid joinable location
     */
    function hasFriendLocation(friend) {
        const loc = friend.ref?.location;
        return !!loc && isRealInstance(loc);
    }

    /**
     * @param {object} friend - friend item from friend list
     * @returns {boolean} whether the current user can join friend's instance
     */
    function canJoinFriend(friend) {
        const loc = friend.ref?.location;
        if (!loc || !isRealInstance(loc)) return false;
        return checkCanInviteSelf(loc);
    }

    /**
     * @param {object} friend - friend item from friend list
     */
    function friendRequestInvite(friend) {
        return notificationRequest.sendRequestInvite({ platform: 'standalonewindows' }, friend.id).then(() => {
            recordRecentAction(friend.id, 'Request Invite');
            toast.success(t('message.user.request_invite_sent'), ...toastOptions);
        });
    }

    /**
     * @param {object} friend - friend item from friend list
     */
    function friendInvite(friend) {
        let currentLocation = lastLocation.value.location;
        if (currentLocation === 'traveling') {
            currentLocation = lastLocationDestination.value;
        }
        const L = parseLocation(currentLocation);
        return queryRequest.fetch('world.location', { worldId: L.worldId }).then((args) => {
            return notificationRequest
                .sendInvite(
                    {
                        instanceId: L.tag,
                        worldId: L.tag,
                        worldName: args.ref.name
                    },
                    friend.id
                )
                .then(() => {
                    recordRecentAction(friend.id, 'Invite');
                    toast.success(t('message.invite.sent'), ...toastOptions);
                });
        });
    }

    /**
     * @param {object} friend - friend item from friend list
     */
    function friendSendBoop(friend) {
        if (desktopActions) desktopActions.boop(friend);
        else showSendBoopDialog(friend.id);
    }

    /**
     * Join friend's instance (launch dialog)
     * @param {object} friend - friend item from friend list
     */
    function friendJoin(friend) {
        const loc = friend.ref?.location;
        if (!loc) return;
        if (desktopActions) return desktopActions.launch(loc);
        return launchStore.showLaunchDialog(loc);
    }

    /**
     * @param {object} friend - friend item from friend list
     */
    function friendInviteSelf(friend) {
        const loc = friend.ref?.location;
        if (!loc) return;
        const L = parseLocation(loc);
        return instanceRequest
            .selfInvite({
                instanceId: L.instanceId,
                worldId: L.worldId
            })
            .then(() => {
                toast.success(t('message.invite.self_sent'), ...toastOptions);
            });
    }
</script>

<style scoped>
    .auto-follow-btn {
        display: inline-flex;
        align-items: center;
        padding: 6px 14px;
        border-radius: 9999px;
        border: none;
        background: rgba(59, 130, 246, 0.4);
        backdrop-filter: blur(4px);
        color: white;
        font-size: 13px;
        font-weight: 500;
        text-shadow: 0 1px 2px rgba(0, 0, 0, 0.4);
        cursor: pointer;
        transition: all 0.2s ease;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
    }

    .auto-follow-btn:hover {
        background: rgba(59, 130, 246, 0.55);
        transform: translateY(-1px);
        box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
    }

    .auto-follow-btn:active {
        transform: scale(0.96);
    }

    .auto-follow-btn--active {
        background: rgba(249, 115, 22, 0.5);
    }

    .auto-follow-btn--active:hover {
        background: rgba(249, 115, 22, 0.65);
    }
</style>
