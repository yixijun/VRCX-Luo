<template>
    <Dialog
        :open="inviteDialog.visible"
        @update:open="
            (open) => {
                if (!open) closeInviteDialog();
            }
        ">
        <DialogContent class="x-dialog sm:max-w-125">
            <DialogHeader>
                <DialogTitle>{{ t('dialog.invite.header') }}</DialogTitle>
            </DialogHeader>

            <div v-if="inviteDialog.visible" class="overflow-hidden">
                <Location :location="inviteDialog.worldId" :link="false" class="cursor-default" />
                <br />
                <Button size="sm" class="mr-2 mt-2" variant="outline" @click="addSelfToInvite">{{
                    t('dialog.invite.add_self')
                }}</Button>
                <Button
                    size="sm"
                    class="mr-2 mt-2"
                    variant="outline"
                    :disabled="inviteDialog.loading || !friendsInInstance.length"
                    @click="addRoomFriendsToInvite(friendsInInstance)"
                    >{{ t('dialog.invite.add_friends_in_instance') }}</Button
                >
                <DropdownMenu>
                    <DropdownMenuTrigger as-child>
                        <Button
                            size="sm"
                            class="mr-2 mt-2"
                            variant="outline"
                            :disabled="inviteDialog.loading || !roomGroups.length">
                            {{ t('dialog.invite.add_friends_by_instance') }}
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" class="w-80 max-w-[calc(100vw-2rem)]">
                        <DropdownMenuItem
                            v-for="group in roomGroups"
                            :key="group.location"
                            class="flex-col items-start gap-1"
                            @select="addRoomFriendsToInvite(group.friends)">
                            <div class="flex w-full min-w-0 items-center justify-between gap-2">
                                <Location
                                    :location="group.location"
                                    :link="false"
                                    disable-tooltip
                                    class="pointer-events-none min-w-0" />
                                <span class="shrink-0 text-muted-foreground">{{ group.friends.length }}</span>
                            </div>
                            <span class="w-full break-words text-xs text-muted-foreground">{{ group.names }}</span>
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
                <DropdownMenu>
                    <DropdownMenuTrigger as-child>
                        <Button
                            class="mt-2"
                            size="sm"
                            variant="outline"
                            :disabled="
                                remoteFriendFavoriteGroupItems.length === 0 &&
                                localFriendFavoriteGroupItems.length === 0
                            "
                            >{{ t('dialog.invite.add_favorite_friends') }}</Button
                        >
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" class="w-48">
                        <DropdownMenuItem
                            v-for="group in remoteFriendFavoriteGroupItems"
                            :key="group.key"
                            @select.prevent
                            @click="addGroupOnlineFriendsToInvite(group)">
                            {{ group.displayName }}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator
                            v-if="remoteFriendFavoriteGroupItems.length && localFriendFavoriteGroupItems.length" />
                        <DropdownMenuItem
                            v-for="group in localFriendFavoriteGroupItems"
                            :key="group.key"
                            @select.prevent
                            @click="addGroupOnlineFriendsToInvite(group)">
                            {{ group.displayName }}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>

                <div class="mt-4" style="width: 100%">
                    <VirtualCombobox
                        :model-value="Array.isArray(inviteDialog.userIds) ? inviteDialog.userIds : []"
                        @update:modelValue="setInviteUserIds"
                        :groups="userPickerGroups"
                        multiple
                        :disabled="inviteDialog.loading"
                        :placeholder="t('dialog.invite.select_placeholder')"
                        :search-placeholder="t('dialog.invite.select_placeholder')"
                        :clearable="true">
                        <template #item="{ item, selected }">
                            <div class="flex w-full items-center p-1.5 text-[13px]">
                                <template v-if="item.user">
                                    <div
                                        class="relative inline-block flex-none size-9 mr-2.5"
                                        :class="userStatusClass(item.user)">
                                        <img
                                            class="size-full rounded-full object-cover"
                                            :src="userImage(item.user)"
                                            loading="lazy" />
                                    </div>
                                    <div class="flex-1 overflow-hidden">
                                        <span
                                            class="block truncate font-medium leading-[18px]"
                                            :style="{ color: item.user.$userColour }"
                                            >{{ item.user.displayName }}</span
                                        >
                                    </div>
                                </template>
                                <template v-else>
                                    <span>{{ item.label }}</span>
                                </template>

                                <CheckIcon :class="['ml-auto size-4', selected ? 'opacity-100' : 'opacity-0']" />
                            </div>
                        </template>
                    </VirtualCombobox>
                </div>
            </div>

            <DialogFooter>
                <Button
                    variant="secondary"
                    class="mr-2"
                    :disabled="inviteDialog.loading || !inviteDialog.userIds.length"
                    @click="showSendInviteDialog"
                    >{{ t('dialog.invite.invite_with_message') }}</Button
                >
                <Button :disabled="inviteDialog.loading || !inviteDialog.userIds.length" @click="sendInvite">{{
                    t('dialog.invite.invite')
                }}</Button>
            </DialogFooter>
        </DialogContent>

        <SendInviteDialog
            v-model:sendInviteDialogVisible="sendInviteDialogVisible"
            v-model:sendInviteDialog="sendInviteDialog"
            :invite-dialog="inviteDialog"
            @closeInviteDialog="closeInviteDialog" />
    </Dialog>
</template>

<script setup>
    import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
    import { computed, ref } from 'vue';
    import { Button } from '@/components/ui/button';
    import { Check as CheckIcon } from 'lucide-vue-next';
    import { storeToRefs } from 'pinia';
    import { toast } from 'vue-sonner';
    import { useI18n } from 'vue-i18n';

    import {
        useAdvancedSettingsStore,
        useFavoriteStore,
        useFriendStore,
        useGalleryStore,
        useGameStore,
        useInviteStore,
        useLocationStore,
        useModalStore,
        useUserStore
    } from '../../../stores';
    import { parseLocation } from '../../../shared/utils';
    import { accountHub } from '../../../services/accountHub.js';
    import { useUserDisplay } from '../../../composables/useUserDisplay';
    import { instanceRequest, notificationRequest } from '../../../api';
    import { VirtualCombobox } from '../../ui/virtual-combobox';
    import {
        DropdownMenu,
        DropdownMenuContent,
        DropdownMenuItem,
        DropdownMenuSeparator,
        DropdownMenuTrigger
    } from '../../ui/dropdown-menu';

    import SendInviteDialog from './SendInviteDialog.vue';

    const { userImage, userStatusClass } = useUserDisplay();
    const friendStore = useFriendStore();
    const { vipFriends, onlineFriends, activeFriends, friends } = storeToRefs(friendStore);
    const favoriteStore = useFavoriteStore();
    const { favoriteFriendGroups, localFriendFavoriteGroups, localFriendFavorites, groupedByGroupKeyFavoriteFriends } =
        storeToRefs(favoriteStore);
    const { refreshInviteMessageTableData } = useInviteStore();
    const { currentUser } = storeToRefs(useUserStore());
    const { lastLocation } = storeToRefs(useLocationStore());
    const { isGameRunning } = storeToRefs(useGameStore());
    const advancedSettingsStore = useAdvancedSettingsStore();
    const { clearInviteImageUpload } = useGalleryStore();

    const modalStore = useModalStore();

    const { t } = useI18n();
    const props = defineProps({
        inviteDialog: {
            type: Object,
            required: true
        }
    });

    const emit = defineEmits(['closeInviteDialog']);

    const sendInviteDialogVisible = ref(false);
    const sendInviteDialog = ref({
        messageSlot: {},
        userId: '',
        params: {}
    });

    function getRoomKey(location) {
        const room = parseLocation(location);
        return room.isRealInstance && room.worldId && room.instanceId ? `${room.worldId}:${room.instanceId}` : '';
    }

    const useLocalRoom = computed(
        () => isGameRunning.value && !advancedSettingsStore.gameLogDisabled && !!lastLocation.value.location
    );
    const currentRoomKey = computed(() =>
        getRoomKey(useLocalRoom.value ? lastLocation.value.location : currentUser.value?.$locationTag)
    );

    const friendsByRoom = computed(() => {
        const rooms = new Map();
        const userId = currentUser.value?.id;
        if (!userId || (accountHub.primaryId && accountHub.primaryId !== userId)) return rooms;

        const { playerList, friendList } = lastLocation.value;
        for (const friend of friends.value.values()) {
            if (friend.id === userId) continue;
            const player = useLocalRoom.value && (playerList.get(friend.id) ?? friendList.get(friend.id));
            const roomKey = player
                ? currentRoomKey.value
                : getRoomKey(friend.state === 'online' ? friend.ref?.location : '');
            if (!roomKey) continue;

            const members = rooms.get(roomKey) ?? [];
            members.push(player ? { ...friend, name: friend.name || player.displayName } : friend);
            rooms.set(roomKey, members);
        }
        return rooms;
    });

    const friendsInInstance = computed(() => friendsByRoom.value.get(currentRoomKey.value) ?? []);
    const roomGroups = computed(() =>
        [...friendsByRoom.value]
            .filter(([, members]) => members.length > 1)
            .map(([location, members]) => ({
                location,
                friends: members,
                names: members.map((friend) => friend.ref?.displayName || friend.name || friend.id).join(', ')
            }))
            .sort((a, b) => b.friends.length - a.friends.length)
    );

    const friendSections = computed(() => [
        {
            key: 'friendsInInstance',
            label: t('dialog.invite.friends_in_instance'),
            friends: friendsInInstance.value
        },
        {
            key: 'vip',
            label: t('side_panel.favorite'),
            friends: vipFriends.value
        },
        {
            key: 'online',
            label: t('side_panel.online'),
            friends: onlineFriends.value
        },
        {
            key: 'active',
            label: t('side_panel.active'),
            friends: activeFriends.value
        }
    ]);

    const userPickerGroups = computed(() => {
        const groups = [];

        if (currentUser.value) {
            groups.push({
                key: 'me',
                label: t('side_panel.me'),
                items: [
                    {
                        value: String(currentUser.value.id),
                        label: currentUser.value.displayName,
                        search: currentUser.value.displayName,
                        user: currentUser.value
                    }
                ]
            });
        }

        const addFriendGroup = ({ key, label, friends }) => {
            if (!friends?.length) return;
            groups.push({
                key,
                label,
                items: friends.map((friend) => {
                    const user = friend?.ref ?? null;
                    const displayName = resolveUserDisplayName(friend.id);
                    return {
                        value: String(friend.id),
                        label: displayName,
                        search: displayName,
                        user
                    };
                })
            });
        };

        friendSections.value.forEach(addFriendGroup);

        return groups;
    });

    /**
     *
     * @param value
     */
    function setInviteUserIds(value) {
        const next = Array.isArray(value) ? value.map((v) => String(v ?? '')).filter(Boolean) : [];
        const ids = Array.isArray(props.inviteDialog.userIds) ? props.inviteDialog.userIds : [];
        ids.splice(0, ids.length, ...next);
    }

    const friendById = computed(() => {
        const map = new Map();
        for (const section of friendSections.value) {
            for (const friend of section.friends ?? []) {
                map.set(friend.id, friend);
            }
        }
        return map;
    });

    /**
     *
     * @param userId
     */
    function resolveUserDisplayName(userId) {
        if (currentUser.value?.id && currentUser.value.id === userId) {
            return currentUser.value.displayName;
        }
        const friend = friendById.value.get(userId);
        return friend?.ref?.displayName ?? friend?.name ?? String(userId);
    }

    /**
     *
     */
    function closeInviteDialog() {
        emit('closeInviteDialog');
    }

    /**
     *
     * @param params
     * @param userId
     */
    function showSendInviteDialog(params, userId) {
        sendInviteDialog.value = {
            params,
            userId,
            messageSlot: {}
        };
        refreshInviteMessageTableData('message');
        clearInviteImageUpload();
        sendInviteDialogVisible.value = true;
    }

    /**
     *
     */
    function addSelfToInvite() {
        const D = props.inviteDialog;
        if (!D.userIds.includes(currentUser.value.id)) {
            D.userIds.push(currentUser.value.id);
        }
    }

    function addRoomFriendsToInvite(roomFriends) {
        const D = props.inviteDialog;
        if (D.loading) return;
        for (const friend of roomFriends) {
            if (!D.userIds.includes(friend.id)) {
                D.userIds.push(friend.id);
            }
        }
    }

    /**
     * @param {string[]} userIds
     * @returns {boolean}
     */
    function hasOnlineFriend(userIds) {
        for (const id of userIds) {
            const ctx = friends.value.get(id);
            if (ctx && ctx.state === 'online') return true;
        }
        return false;
    }

    const remoteFriendFavoriteGroupItems = computed(() =>
        favoriteFriendGroups.value
            .filter((group) => {
                const favorites = groupedByGroupKeyFavoriteFriends.value[group.key];
                return favorites?.length && hasOnlineFriend(favorites.map((f) => f.id));
            })
            .map((group) => ({
                key: group.key,
                displayName: group.displayName,
                type: 'remote'
            }))
    );

    const localFriendFavoriteGroupItems = computed(() =>
        localFriendFavoriteGroups.value
            .filter((groupName) => {
                const userIds = localFriendFavorites.value[groupName];
                return userIds?.length && hasOnlineFriend(userIds);
            })
            .map((groupName) => ({
                key: `local:${groupName}`,
                displayName: groupName,
                type: 'local',
                localName: groupName
            }))
    );

    /**
     * @param {object} group
     */
    function addGroupOnlineFriendsToInvite(group) {
        const D = props.inviteDialog;
        let userIds;

        if (group.type === 'remote') {
            const favorites = groupedByGroupKeyFavoriteFriends.value[group.key] || [];
            userIds = favorites.map((fav) => fav.id);
        } else {
            userIds = localFriendFavorites.value[group.localName] || [];
        }

        for (const userId of userIds) {
            const ctx = friends.value.get(userId);
            if (ctx && ctx.state === 'online' && !D.userIds.includes(userId)) {
                D.userIds.push(userId);
            }
        }
    }

    /**
     *
     */
    function sendInvite() {
        modalStore
            .confirm({
                description: t('confirm.invite'),
                title: 'Confirm'
            })
            .then(({ ok }) => {
                if (!ok) return;
                const D = props.inviteDialog;
                if (D.loading === true) {
                    return;
                }
                D.loading = true;
                const inviteLoop = () => {
                    if (D.userIds.length > 0) {
                        const receiverUserId = D.userIds.shift();
                        if (receiverUserId === currentUser.value.id) {
                            // can't invite self!?
                            const L = parseLocation(D.worldId);
                            instanceRequest
                                .selfInvite({
                                    instanceId: L.instanceId,
                                    worldId: L.worldId
                                })
                                .finally(inviteLoop);
                        } else {
                            notificationRequest
                                .sendInvite(
                                    {
                                        instanceId: D.worldId,
                                        worldId: D.worldId,
                                        worldName: D.worldName
                                    },
                                    receiverUserId
                                )
                                .finally(inviteLoop);
                        }
                    } else {
                        D.loading = false;
                        D.visible = false;
                        toast.success(t('message.invite.sent'));
                    }
                };
                inviteLoop();
            });
    }
</script>
