<template>
    <div
        class="box-border flex cursor-pointer items-center rounded-lg p-1.5 text-[13px] hover:bg-muted/50"
        :role="friend.ref || readOnly ? 'button' : undefined"
        :tabindex="friend.ref || readOnly ? 0 : undefined"
        @click="openProfile"
        @keydown.enter.self.prevent="openProfile"
        @keydown.space.self.prevent="openProfile">
        <template v-if="friend.ref">
            <div class="relative inline-block flex-none size-9 mr-2.5" :class="friendStatusClass">
                <Avatar class="size-full rounded-full">
                    <AvatarImage :src="userImage(friend.ref, true)" class="object-cover" />
                    <AvatarFallback>
                        <User class="size-5 text-muted-foreground" />
                    </AvatarFallback>
                </Avatar>
                <IconFrame :enabled="sidebarCosmetics" :icon-frame="friend.ref.iconFrame" />
                <!-- Account badges: shown in multi-account merged view -->
                <div v-if="hasAccountBadge" class="absolute -top-1 -left-1 flex gap-px">
                    <span
                        v-for="accountId in friend.$accountIds"
                        :key="accountId"
                        class="inline-block size-2 rounded-full border border-background"
                        :title="accountHub.sessions.get(accountId)?.label"
                        :style="{ background: getAccountColor(accountId) }" />
                </div>
            </div>
            <div class="flex-1 overflow-hidden h-9 flex flex-col justify-between">
                <span
                    v-if="!hideNicknames && friend.$nickName"
                    class="block truncate font-medium leading-[18px]"
                    :style="{ color: friend.ref.$userColour }">
                    {{ friend.ref.displayName }} ({{ friend.$nickName }})
                </span>
                <span
                    v-else
                    class="block truncate font-medium leading-[18px]"
                    :style="{ color: friend.ref.$userColour }"
                    >{{ friend.ref.displayName }}{{ isGroupByInstance && isFavorite ? ' ⭐' : '' }}</span
                >

                <span v-if="isFriendActiveOrOffline" class="block truncate text-xs">{{
                    friend.ref.statusDescription
                }}</span>
                <template v-else>
                    <div v-if="friend.pendingOffline" class="extra block truncate text-xs">
                        {{ t('side_panel.pending_offline') }}
                    </div>
                    <template v-else-if="isGroupByInstance">
                        <div class="flex items-center">
                            <Spinner v-if="isFriendTraveling" class="mr-1" />
                            <Timer
                                v-if="epoch"
                                class="text-xs"
                                :epoch="epoch"
                                :style="
                                    isFriendTraveling ? { display: 'inline-block', overflow: 'unset' } : undefined
                                " />
                            <span v-else class="truncate text-xs">{{ friend.ref.statusDescription }}</span>
                        </div>
                    </template>
                    <AccountLocationText
                        v-else-if="readOnly"
                        class="extra block truncate text-xs"
                        :account-id="friend.$accountId"
                        :location="isFriendTraveling && travelingProp ? travelingProp : locationProp"
                        :world-name="isFriendTraveling ? '' : friend.ref.worldName" />
                    <Location
                        v-else
                        class="extra block truncate text-xs!"
                        :location="locationProp"
                        :traveling="travelingProp"
                        :link="false" />
                </template>
            </div>
        </template>
        <template v-else-if="!friend.ref">
            <span>{{ friend.name || friend.id }}</span>
            <Button
                v-if="!readOnly && !isRefreshFriendsLoading"
                size="sm"
                variant="ghost"
                class="mr-1 w-6 h-6 text-xs"
                @click.stop="confirmDeleteFriend(friend.id)"
                ><Trash2 class="h-4 w-4" />
            </Button>
        </template>
    </div>
</template>

<script setup>
    import '@/styles/status-icon.css';
    import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
    import IconFrame from '@/components/IconFrame.vue';
    import { Trash2, User } from 'lucide-vue-next';
    import { Button } from '@/components/ui/button';
    import { Spinner } from '@/components/ui/spinner';
    import { computed } from 'vue';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';
    import Location from '@/components/Location.vue';
    import AccountLocationText from '@/components/AccountLocationText.vue';
    import Timer from '@/components/Timer.vue';
    import { useAppearanceSettingsStore, useFriendStore } from '../../../stores';
    import { useUserDisplay } from '../../../composables/useUserDisplay';
    import { accountHub } from '../../../services/accountHub.js';
    import { showUserDialog } from '../../../coordinators/userCoordinator';
    import { confirmDeleteFriend } from '../../../coordinators/friendRelationshipCoordinator';
    const props = defineProps({
        friend: { type: Object, required: true },
        isGroupByInstance: Boolean,
        isFavorite: Boolean,
        readOnly: Boolean
    });
    const emit = defineEmits(['open-account-profile']);

    function openProfile() {
        if (props.readOnly) emit('open-account-profile', props.friend.id);
        else showUserDialog(props.friend.id);
    }

    const { hideNicknames, sidebarCosmetics } = storeToRefs(useAppearanceSettingsStore());
    const { isRefreshFriendsLoading } = storeToRefs(useFriendStore());
    const { userImage, userStatusClass } = useUserDisplay();

    const { t } = useI18n();

    const hasAccountBadge = computed(
        () =>
            accountHub.hasSecondarySessions &&
            Array.isArray(props.friend.$accountIds) &&
            props.friend.$accountIds.length > 0
    );

    function getAccountColor(userId) {
        return accountHub.getAccountColor(userId);
    }

    const isFriendTraveling = computed(() => props.friend.ref?.location === 'traveling');
    const isFriendActiveOrOffline = computed(() => props.friend.state === 'active' || props.friend.state === 'offline');

    const friendStatusClass = computed(() => {
        return userStatusClass(props.friend.ref, props.friend.pendingOffline);
    });

    const epoch = computed(() =>
        isFriendTraveling.value ? props.friend.ref?.$travelingToTime : props.friend.ref?.$location_at
    );

    const locationProp = computed(() => props.friend.ref?.location || '');
    const travelingProp = computed(() => props.friend.ref?.travelingToLocation || '');
</script>
