<template>
    <template v-if="isFriendOnline(userDialog.friend) || currentUser.id === userDialog.id">
        <div
            class="mb-2 pb-2 border-b border-border"
            v-if="userDialog.ref.location"
            style="display: flex; flex-direction: column">
            <div style="flex: none">
                <template v-if="isRealInstance(userDialog.$location?.tag)">
                    <InstanceActionBar
                        class="mb-1"
                        :location="userDialog.$location?.tag"
                        :shortname="userDialog.$location?.shortName"
                        :currentlocation="lastLocation.location"
                        :instance="userDialog.instance?.ref"
                        :friendcount="userDialog.instance?.friendCount || 0"
                        :refresh-tooltip="t('dialog.user.info.refresh_instance_info')"
                        :on-refresh="() => refreshInstancePlayerCount(userDialog.$location?.tag)" />
                </template>
                <Location
                    class="text-sm"
                    :location="userDialog.ref.location"
                    :traveling="userDialog.ref.travelingToLocation" />
            </div>
            <div class="flex flex-wrap items-start" style="flex: 1; margin-top: 8px; max-height: 150px; overflow: auto">
                <div
                    v-if="userDialog.$location?.userId"
                    class="user-instance-creator box-border flex w-[167px] cursor-pointer items-center p-1.5 text-[13px]"
                    @click="showUserDialog(userDialog.$location.userId)">
                    <template v-if="userDialog.$location?.user">
                        <div
                            class="relative inline-block flex-none size-9 mr-2.5"
                            :class="userStatusClass(userDialog.$location.user)">
                            <Avatar class="size-9">
                                <AvatarImage :src="userImage(userDialog.$location.user, true)" class="object-cover" />
                                <AvatarFallback>
                                    <User class="size-4 text-muted-foreground" />
                                </AvatarFallback>
                            </Avatar>
                        </div>
                        <div class="flex-1 overflow-hidden">
                            <span
                                class="block truncate font-medium leading-[18px]"
                                :style="{ color: userDialog.$location.user.$userColour }"
                                v-text="userDialog.$location.user.displayName"></span>
                            <span class="block truncate text-xs">{{ t('dialog.user.info.instance_creator') }}</span>
                        </div>
                    </template>
                    <span v-else v-text="userDialog.$location.userId"></span>
                </div>
                <div
                    v-for="user in userDialog.users || []"
                    :key="user.id"
                    class="user-instance-member box-border flex w-[167px] cursor-pointer items-center rounded-md p-1.5 text-[13px]"
                    @click="showUserDialog(user.id)">
                    <div class="relative inline-block flex-none size-9 mr-2.5" :class="userStatusClass(user)">
                        <Avatar class="size-9">
                            <AvatarImage :src="userImage(user, true)" class="object-cover" />
                            <AvatarFallback>
                                <User class="size-4 text-muted-foreground" />
                            </AvatarFallback>
                        </Avatar>
                    </div>
                    <div class="flex-1 overflow-hidden">
                        <span
                            class="block truncate font-medium leading-[18px]"
                            :style="{ color: user.$userColour }"
                            v-text="user.displayName"></span>
                        <span v-if="user.location === 'traveling'" class="block truncate text-xs">
                            <Spinner class="inline-block mr-1" />
                            <Timer :epoch="user.$travelingToTime" />
                        </span>
                        <span v-else class="block truncate text-xs">
                            <Timer :epoch="user.$location_at" />
                        </span>
                    </div>
                </div>
            </div>
        </div>
    </template>

    <div class="user-info-card-grid">
        <div
            v-if="userDialog.note && !hideUserNotes"
            class="user-info-card--wide box-border flex items-center p-1.5 text-[13px] w-full cursor-pointer">
            <div class="flex-1 overflow-hidden" @click="isEditNoteAndMemoDialogVisible = true">
                <span class="block truncate font-medium leading-[18px]">{{ t('dialog.user.info.note') }}</span>
                <pre
                    class="text-xs font-[inherit]"
                    style="white-space: pre-wrap; margin: 0 0.5em 0 0; max-height: 210px; overflow-y: auto"
                    >{{ userDialog.note }}</pre
                >
            </div>
        </div>
        <div
            v-if="userDialog.memo && !hideUserMemos"
            class="user-info-card--wide box-border flex items-center p-1.5 text-[13px] w-full cursor-pointer">
            <div class="flex-1 overflow-hidden" @click="isEditNoteAndMemoDialogVisible = true">
                <span class="block truncate font-medium leading-[18px]">{{ t('dialog.user.info.memo') }}</span>
                <pre
                    class="text-xs font-[inherit]"
                    style="white-space: pre-wrap; margin: 0 0.5em 0 0; max-height: 210px; overflow-y: auto"
                    >{{ userDialog.memo }}</pre
                >
            </div>
        </div>
        <div class="user-info-card--wide box-border flex items-center p-1.5 text-[13px] w-full cursor-default">
            <div class="flex-1 overflow-hidden">
                <span class="block truncate font-medium leading-[18px]">{{ t('dialog.user.info.bio') }}</span>
                <pre
                    v-if="bioDiffEnabled && bioDiffHtml"
                    class="text-xs leading-5.5 font-[inherit]"
                    style="white-space: pre-wrap; margin: 0 0.5em 0 0; max-height: 210px; overflow-y: auto"
                    v-html="bioDiffHtml"></pre>
                <pre
                    v-else
                    class="text-xs truncate font-[inherit]"
                    style="white-space: pre-wrap; margin: 0 0.5em 0 0; max-height: 210px; overflow-y: auto"
                    >{{ bioCache.translated || dialogBio || '-' }}</pre
                >
                <div style="float: right">
                    <Button
                        v-if="translationApi && dialogBio"
                        class="w-3 h-6 text-xs mr-0.5"
                        size="icon-sm"
                        variant="ghost"
                        @click="translateBio">
                        <Spinner v-if="translateLoading" class="size-1" />
                        <Languages v-else class="h-3 w-3" />
                    </Button>
                    <Button
                        v-if="userDialog.id"
                        class="w-3 h-6 text-xs mr-0.5"
                        size="icon-sm"
                        variant="ghost"
                        :aria-label="t('dialog.user.info.bio_archive')"
                        @click="showBioArchive">
                        <Archive class="h-3 w-3" />
                    </Button>
                    <Button
                        v-if="currentUser.id !== userDialog.id"
                        class="w-3 h-6 text-xs mr-0.5"
                        size="icon-sm"
                        :variant="bioDiffEnabled ? 'secondary' : 'ghost'"
                        :aria-label="t('dialog.user.info.bio_diff_toggle')"
                        @click="toggleBioDiff">
                        <History class="h-3 w-3" />
                    </Button>
                    <Button
                        class="w-3 h-6 text-xs"
                        size="icon-sm"
                        variant="ghost"
                        v-if="userDialog.id === currentUser.id"
                        style="margin-left: 6px; padding: 0"
                        @click="$emit('showBioDialog')"
                        ><Pencil class="h-3 w-3" />
                    </Button>
                </div>
                <div style="margin-top: 6px" class="flex items-center">
                    <TooltipWrapper v-for="(link, index) in dialogBioLinks" :key="index">
                        <template #content>
                            <span v-text="link"></span>
                        </template>
                        <!-- onerror="this.onerror=null;this.class='icon-error'" -->
                        <img
                            :src="getFaviconUrl(link)"
                            style="
                                width: 16px;
                                height: 16px;
                                vertical-align: middle;
                                margin-right: 6px;
                                cursor: pointer;
                            "
                            @click.stop="openExternalLink(link)"
                            loading="lazy" />
                    </TooltipWrapper>
                </div>
            </div>
        </div>
        <template v-if="currentUser.id !== userDialog.id">
            <div class="box-border flex items-center p-1.5 text-[13px] cursor-default w-[167px]">
                <div class="flex-1 overflow-hidden">
                    <span class="block truncate font-medium leading-[18px]">
                        {{ t('dialog.user.info.last_seen') }}
                    </span>
                    <span class="block truncate text-xs">{{ formatDateFilter(userDialog.lastSeen, 'long') }}</span>
                </div>
            </div>

            <div
                class="box-border flex items-center p-1.5 text-[13px] cursor-pointer w-[167px]"
                @click="showPreviousInstancesListDialog(userDialog.ref)">
                <div class="flex-1 overflow-hidden">
                    <div
                        class="block truncate font-medium leading-[18px]"
                        style="display: flex; justify-content: space-between; align-items: center">
                        <div>
                            {{ t('dialog.user.info.join_count') }}
                        </div>

                        <TooltipWrapper side="top" :content="t('dialog.user.info.open_previous_instance')">
                            <MoreHorizontal style="margin-right: 16px" />
                        </TooltipWrapper>
                    </div>
                    <span v-if="userDialog.joinCount === 0" class="block truncate text-xs">-</span>
                    <span v-else class="block truncate text-xs" v-text="userDialog.joinCount"></span>
                </div>
            </div>

            <div class="box-border flex items-center p-1.5 text-[13px] cursor-default w-[167px]">
                <div class="flex-1 overflow-hidden">
                    <span class="block truncate font-medium leading-[18px]">
                        {{ t('dialog.user.info.time_together') }}
                    </span>
                    <span v-if="userDialog.timeSpent === 0" class="block truncate text-xs">-</span>
                    <span v-else class="block truncate text-xs">{{ timeToText(userDialog.timeSpent) }}</span>
                </div>
            </div>
        </template>
        <template v-else>
            <TooltipWrapper
                :disabled="currentUser.id !== userDialog.id"
                side="top"
                :content="t('dialog.user.info.open_previous_instance')">
                <div
                    class="box-border flex items-center p-1.5 text-[13px] cursor-pointer w-[167px]"
                    @click="showPreviousInstancesListDialog(userDialog.ref)">
                    <div class="flex-1 overflow-hidden">
                        <span class="block truncate font-medium leading-[18px]">
                            {{ t('dialog.user.info.play_time') }}
                        </span>
                        <span v-if="userDialog.timeSpent === 0" class="block truncate text-xs">-</span>
                        <span v-else class="block truncate text-xs">{{ timeToText(userDialog.timeSpent) }}</span>
                    </div>
                </div>
            </TooltipWrapper>
        </template>
        <div class="box-border flex items-center p-1.5 text-[13px] cursor-default w-[167px]">
            <TooltipWrapper :side="currentUser.id !== userDialog.id ? 'bottom' : 'top'">
                <template #content>
                    <span>{{ formatDateFilter(userOnlineForTimestamp(userDialog), 'short') }}</span>
                </template>
                <div class="flex-1 overflow-hidden">
                    <span
                        v-if="userDialog.ref.state === 'online' && userDialog.ref.$online_for"
                        class="block truncate font-medium leading-[18px]">
                        {{ t('dialog.user.info.online_for') }}
                    </span>
                    <span v-else class="block truncate font-medium leading-[18px]">
                        {{ t('dialog.user.info.offline_for') }}
                    </span>
                    <span class="block truncate text-xs">{{ userOnlineFor(userDialog.ref) }}</span>
                </div>
            </TooltipWrapper>
        </div>
        <div class="box-border flex items-center p-1.5 text-[13px] cursor-default w-[167px]">
            <TooltipWrapper :side="currentUser.id !== userDialog.id ? 'bottom' : 'top'">
                <template #content>
                    <span
                        >{{ t('dialog.user.info.last_login') }}
                        {{ formatDateFilter(userDialog.ref.last_login, 'long') }}</span
                    >
                    <br />
                    <span
                        >{{ t('dialog.user.info.last_activity') }}
                        {{ formatDateFilter(userDialog.ref.last_activity, 'long') }}</span
                    >
                </template>
                <div class="flex-1 overflow-hidden">
                    <span class="block truncate font-medium leading-[18px]">{{
                        t('dialog.user.info.last_activity')
                    }}</span>
                    <span v-if="userDialog.ref.last_activity" class="block truncate text-xs">{{
                        timeToText(Date.now() - Date.parse(userDialog.ref.last_activity))
                    }}</span>
                    <span v-else class="block truncate text-xs">-</span>
                </div>
            </TooltipWrapper>
        </div>
        <div class="box-border flex items-center p-1.5 text-[13px] cursor-default w-[167px]">
            <div class="flex-1 overflow-hidden">
                <span class="block truncate font-medium leading-[18px]">{{ t('dialog.user.info.date_joined') }}</span>
                <span class="block truncate text-xs" v-text="userDialog.ref.date_joined"></span>
            </div>
        </div>
        <div
            v-if="currentUser.id !== userDialog.id"
            class="box-border flex items-center p-1.5 text-[13px] cursor-default w-[167px]">
            <TooltipWrapper side="top" :disabled="(userDialog.dateFriendedInfo || []).length < 2">
                <template #content>
                    <template v-for="ref in userDialog.dateFriendedInfo || []" :key="ref.type">
                        <span>{{ ref.type }}: {{ formatDateFilter(ref.created_at, 'long') }}</span
                        ><br />
                    </template>
                </template>
                <div class="flex-1 overflow-hidden">
                    <span v-if="userDialog.unFriended" class="block truncate font-medium leading-[18px]">
                        {{ t('dialog.user.info.unfriended') }}
                    </span>
                    <span v-else class="block truncate font-medium leading-[18px]">
                        {{ t('dialog.user.info.friended') }}
                    </span>
                    <span class="block truncate text-xs">{{ formatDateFilter(userDialog.dateFriended, 'long') }}</span>
                </div>
            </TooltipWrapper>
        </div>
        <template v-if="currentUser.id === userDialog.id">
            <div
                class="box-border flex items-center p-1.5 text-[13px] cursor-pointer w-[167px]"
                @click="toggleAvatarCopying">
                <div class="flex-1 overflow-hidden">
                    <span class="block truncate font-medium leading-[18px]">{{
                        t('dialog.user.info.avatar_cloning')
                    }}</span>
                    <span v-if="currentUser.allowAvatarCopying" class="block truncate text-xs">{{
                        t('dialog.user.info.avatar_cloning_allow')
                    }}</span>
                    <span v-else class="block truncate text-xs">{{ t('dialog.user.info.avatar_cloning_deny') }}</span>
                </div>
            </div>
            <div
                class="box-border flex items-center p-1.5 text-[13px] cursor-pointer w-[167px]"
                @click="toggleAllowBooping">
                <div class="flex-1 overflow-hidden">
                    <span class="block truncate font-medium leading-[18px]">{{ t('dialog.user.info.booping') }}</span>
                    <span v-if="currentUser.isBoopingEnabled" class="block truncate text-xs">{{
                        t('dialog.user.info.avatar_cloning_allow')
                    }}</span>
                    <span v-else class="block truncate text-xs">{{ t('dialog.user.info.avatar_cloning_deny') }}</span>
                </div>
            </div>
            <div
                class="box-border flex items-center p-1.5 text-[13px] cursor-pointer w-[167px]"
                @click="toggleSharedConnectionsOptOut">
                <div class="flex-1 overflow-hidden">
                    <span class="block truncate font-medium leading-[18px]">{{
                        t('dialog.user.info.show_mutual_friends')
                    }}</span>
                    <span v-if="!currentUser.hasSharedConnectionsOptOut" class="block truncate text-xs">{{
                        t('dialog.user.info.avatar_cloning_allow')
                    }}</span>
                    <span v-else class="block truncate text-xs">{{ t('dialog.user.info.avatar_cloning_deny') }}</span>
                </div>
            </div>
            <div
                class="box-border flex items-center p-1.5 text-[13px] cursor-pointer w-[167px]"
                @click="toggleDiscordFriendsOptOut">
                <div class="flex-1 overflow-hidden">
                    <span class="block truncate font-medium leading-[18px]">{{
                        t('dialog.user.info.show_discord_connections')
                    }}</span>
                    <span v-if="!currentUser.hasDiscordFriendsOptOut" class="block truncate text-xs">{{
                        t('dialog.user.info.avatar_cloning_allow')
                    }}</span>
                    <span v-else class="block truncate text-xs">{{ t('dialog.user.info.avatar_cloning_deny') }}</span>
                </div>
            </div>
        </template>
        <template v-else>
            <div class="box-border flex items-center p-1.5 text-[13px] cursor-default w-[167px]">
                <div class="flex-1 overflow-hidden">
                    <span class="block truncate font-medium leading-[18px]">{{
                        t('dialog.user.info.avatar_cloning')
                    }}</span>
                    <span v-if="userDialog.ref.allowAvatarCopying" class="block truncate text-xs">{{
                        t('dialog.user.info.avatar_cloning_allow')
                    }}</span>
                    <span v-else class="block truncate text-xs">{{ t('dialog.user.info.avatar_cloning_deny') }}</span>
                </div>
            </div>
        </template>
        <div
            v-if="userDialog.ref.id === currentUser.id"
            class="box-border flex items-center p-1.5 text-[13px] cursor-pointer w-[167px]"
            @click="getVRChatCredits()">
            <div class="flex-1 overflow-hidden">
                <span class="block truncate font-medium leading-[18px]">{{
                    t('view.profile.profile.vrchat_credits')
                }}</span>
                <span class="block truncate text-xs">{{ vrchatCredit ?? t('view.profile.profile.refresh') }}</span>
            </div>
        </div>
        <div
            v-if="userDialog.ref.id === currentUser.id && currentUser.homeLocation"
            class="user-info-card--wide box-border flex items-center p-1.5 text-[13px] w-full cursor-pointer"
            @click="showWorldDialog(currentUser.homeLocation)">
            <div class="flex-1 overflow-hidden">
                <span class="block truncate font-medium leading-[18px]">{{ t('dialog.user.info.home_location') }}</span>
                <span class="block truncate text-xs">
                    <span v-text="userDialog.$homeLocationName"></span>
                    <Button class="rounded-full ml-1 text-xs" size="icon-sm" variant="ghost" @click.stop="resetHome()"
                        ><Trash2 class="h-4 w-4" />
                    </Button>
                </span>
            </div>
        </div>
        <div class="user-info-card--wide box-border flex items-center p-1.5 text-[13px] w-full cursor-default">
            <div class="flex-1 overflow-hidden">
                <span class="block truncate font-medium leading-[18px]">{{ t('dialog.user.info.id') }}</span>
                <span class="block truncate text-xs">
                    {{ userDialog.id }}
                    <TooltipWrapper side="top" :content="t('dialog.user.info.id_tooltip')">
                        <DropdownMenu>
                            <DropdownMenuTrigger as-child>
                                <Button class="rounded-full ml-1 text-xs" size="icon-sm" variant="ghost" @click.stop
                                    ><Copy class="h-4 w-4" />
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent>
                                <DropdownMenuItem @click="copyUserId(userDialog.id)">
                                    {{ t('dialog.user.info.copy_id') }}
                                </DropdownMenuItem>
                                <DropdownMenuItem @click="copyUserURL(userDialog.id)">
                                    {{ t('dialog.user.info.copy_url') }}
                                </DropdownMenuItem>
                                <DropdownMenuItem @click="copyUserDisplayName(userDialog.ref.displayName)">
                                    {{ t('dialog.user.info.copy_display_name') }}
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </TooltipWrapper>
                </span>
            </div>
        </div>
    </div>
    <EditNoteAndMemoDialog v-model:visible="isEditNoteAndMemoDialogVisible" />
    <Dialog v-model:open="bioArchiveVisible">
        <DialogContent class="sm:max-w-2xl">
            <DialogHeader>
                <div class="flex items-center justify-between gap-3 pr-8">
                    <DialogTitle>{{ t('dialog.user.info.bio_archive') }}</DialogTitle>
                    <label class="flex items-center gap-2 text-sm text-muted-foreground">
                        <span>{{ t('dialog.user.info.bio_diff_toggle') }}</span>
                        <Switch v-model="bioArchiveDiffEnabled" />
                    </label>
                </div>
            </DialogHeader>
            <div class="max-h-[60vh] overflow-y-auto space-y-3 pr-1">
                <div v-if="bioArchiveLoading" class="text-sm text-muted-foreground">...</div>
                <div v-else-if="bioArchiveRecords.length === 0" class="text-sm text-muted-foreground">-</div>
                <div
                    v-for="(record, index) in bioArchiveRecords"
                    :key="`${record.createdAt}-${index}`"
                    class="bio-archive-record rounded-md border border-border/60 bg-card p-3 shadow-sm">
                    <div class="mb-2 text-xs text-muted-foreground">
                        {{ formatDateFilter(record.createdAt, 'long') }}
                    </div>
                    <pre
                        v-if="bioArchiveDiffEnabled"
                        class="text-xs leading-5.5 font-[inherit]"
                        style="white-space: pre-wrap; margin: 0"
                        v-html="bioArchiveDiff(record, index)"></pre>
                    <pre v-else class="text-xs leading-5.5 font-[inherit]" style="white-space: pre-wrap; margin: 0">{{
                        record.bio || '-'
                    }}</pre>
                </div>
            </div>
        </DialogContent>
    </Dialog>
</template>

<script setup>
    import { Archive, Copy, History, Languages, MoreHorizontal, Pencil, Trash2, User } from 'lucide-vue-next';
    import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
    import {
        DropdownMenu,
        DropdownMenuContent,
        DropdownMenuItem,
        DropdownMenuTrigger
    } from '@/components/ui/dropdown-menu';
    import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
    import { Switch } from '@/components/ui/switch';
    import { computed, ref, watch } from 'vue';
    import { Button } from '@/components/ui/button';
    import { Spinner } from '@/components/ui/spinner';
    import { storeToRefs } from 'pinia';
    import { toast } from 'vue-sonner';
    import { useI18n } from 'vue-i18n';

    import {
        copyToClipboard,
        formatDateFilter,
        getFaviconUrl,
        isFriendOnline,
        isRealInstance,
        openExternalLink,
        timeToText,
        userOnlineFor,
        userOnlineForTimestamp
    } from '../../../shared/utils';
    import { useUserDisplay } from '../../../composables/useUserDisplay';
    import { refreshInstancePlayerCount } from '../../../coordinators/instanceCoordinator';
    import {
        useAdvancedSettingsStore,
        useAppearanceSettingsStore,
        useInstanceStore,
        useLocationStore,
        useModalStore,
        useUserStore
    } from '../../../stores';
    import { showWorldDialog } from '../../../coordinators/worldCoordinator';
    import { queryRequest, userRequest } from '../../../api';

    import InstanceActionBar from '../../InstanceActionBar.vue';
    import { showUserDialog } from '../../../coordinators/userCoordinator';

    import EditNoteAndMemoDialog from './EditNoteAndMemoDialog.vue';
    import { database } from '../../../services/database';
    import { formatBioArchiveDiff, formatLatestBioDiff } from '../../../shared/utils/bioArchiveDiff';
    import { formatDifference } from '../../../views/Feed/columns.jsx';

    defineEmits(['showBioDialog']);

    const { t } = useI18n();

    const modalStore = useModalStore();
    const instanceStore = useInstanceStore();
    const { hideUserNotes, hideUserMemos } = storeToRefs(useAppearanceSettingsStore());
    const { bioLanguage, translationApi, translationApiType } = storeToRefs(useAdvancedSettingsStore());
    const { translateText } = useAdvancedSettingsStore();
    const { userDialog, currentUser } = storeToRefs(useUserStore());
    const { toggleSharedConnectionsOptOut, toggleDiscordFriendsOptOut } = useUserStore();

    const { lastLocation } = storeToRefs(useLocationStore());
    const { userImage, userStatusClass } = useUserDisplay();

    const bioCache = ref({
        userId: null,
        translated: null
    });
    // Public profile data is fetched separately from the legacy user payload.
    // Keep the old fields as a compatibility fallback for cached responses.
    const dialogBio = computed(() => {
        const publicBio = userDialog.value.publicProfileRef?.bio;
        return typeof publicBio === 'string' ? publicBio : userDialog.value.ref?.bio || '';
    });
    const dialogBioLinks = computed(() => {
        const publicLinks = userDialog.value.publicProfileRef?.bioLinks;
        return Array.isArray(publicLinks) ? publicLinks : userDialog.value.ref?.bioLinks || [];
    });

    const isEditNoteAndMemoDialogVisible = ref(false);
    const vrchatCredit = ref(null);
    const translateLoading = ref(false);

    const bioDiffEnabled = ref(true);
    const bioDiffHtml = ref('');
    const bioArchiveVisible = ref(false);
    const bioArchiveLoading = ref(false);
    const bioArchiveDiffEnabled = ref(true);
    const bioArchiveRecords = ref([]);

    async function loadBioDiff() {
        const dialogUserId = userDialog.value.id;
        if (!dialogUserId) {
            bioDiffHtml.value = '';
            return;
        }
        const records = await database.getRecentBioChangesForUser(dialogUserId, 50);
        if (!records || records.length === 0) {
            bioDiffHtml.value = '';
            return;
        }

        bioDiffHtml.value = formatLatestBioDiff(records[0], dialogBio.value, formatDifference);
    }

    function toggleBioDiff() {
        bioDiffEnabled.value = !bioDiffEnabled.value;
        if (bioDiffEnabled.value) {
            loadBioDiff();
        }
    }

    async function showBioArchive() {
        bioArchiveVisible.value = true;
        bioArchiveLoading.value = true;
        try {
            bioArchiveRecords.value = await database.getRecentBioChangesForUser(userDialog.value.id, 100);
        } finally {
            bioArchiveLoading.value = false;
        }
    }

    function bioArchiveDiff(record, index) {
        const previousArchiveRecord = bioArchiveRecords.value[index + 1];
        const previousBio = previousArchiveRecord?.bio ?? record.previousBio ?? '';
        const currentBio = record.bio || '';
        return formatBioArchiveDiff(previousBio, currentBio, formatDifference);
    }

    watch(
        () => ({
            loading: userDialog.value.loading,
            id: userDialog.value.id,
            bio: dialogBio.value
        }),
        () => {
            if (userDialog.value.visible) {
                if (userDialog.value.id !== bioCache.value.userId) {
                    bioCache.value = {
                        userId: null,
                        translated: null
                    };
                    bioDiffHtml.value = '';
                }
                if (bioDiffEnabled.value) {
                    loadBioDiff();
                }
            }
        }
    );

    /**
     *
     */
    function onTabActivated() {
        if (currentUser.value.id === userDialog.value.id && vrchatCredit.value === null) {
            getVRChatCredits();
        }
    }

    /**
     *
     */
    function showEditNoteAndMemoDialog() {
        isEditNoteAndMemoDialogVisible.value = true;
    }

    /**
     *
     */
    async function translateBio() {
        if (translateLoading.value) {
            return;
        }
        const bio = dialogBio.value;
        if (!bio) {
            return;
        }

        const targetLang = bioLanguage.value;

        if (bioCache.value.userId !== userDialog.value.id) {
            bioCache.value.userId = userDialog.value.id;
            bioCache.value.translated = null;
        }

        if (bioCache.value.translated) {
            bioCache.value.translated = null;
            return;
        }

        translateLoading.value = true;
        try {
            const providerLabel = { openai: 'OpenAI', claude: 'Claude' }[translationApiType.value] ?? 'Google';
            const translated = await translateText(`${bio}\n\nTranslated by ${providerLabel}`, targetLang);
            if (!translated) {
                throw new Error('No translation returned');
            }

            bioCache.value.translated = translated;
        } catch (err) {
            console.error('Translation failed:', err);
        } finally {
            translateLoading.value = false;
        }
    }

    /**
     *
     * @param userRef
     */
    function showPreviousInstancesListDialog(userRef) {
        instanceStore.showPreviousInstancesListDialog('user', userRef);
    }

    /**
     *
     */
    function toggleAvatarCopying() {
        userRequest.saveCurrentUser({
            allowAvatarCopying: !currentUser.value.allowAvatarCopying
        });
    }

    /**
     *
     */
    function toggleAllowBooping() {
        userRequest.saveCurrentUser({
            isBoopingEnabled: !currentUser.value.isBoopingEnabled
        });
    }

    /**
     *
     */
    function resetHome() {
        modalStore
            .confirm({
                description: t('confirm.command_question', {
                    command: t('dialog.user.actions.reset_home')
                }),
                title: t('confirm.title')
            })
            .then(({ ok }) => {
                if (!ok) return;
                userRequest
                    .saveCurrentUser({
                        homeLocation: ''
                    })
                    .then((args) => {
                        toast.success(t('message.user.home_reset'));
                        return args;
                    });
            })
            .catch(() => {});
    }

    /**
     *
     * @param userId
     */
    function copyUserId(userId) {
        copyToClipboard(userId, t('message.user.id_copied'));
    }

    /**
     *
     * @param userId
     */
    function copyUserURL(userId) {
        copyToClipboard(`https://vrchat.com/home/user/${userId}`, t('message.user.url_copied'));
    }

    /**
     *
     * @param displayName
     */
    function copyUserDisplayName(displayName) {
        copyToClipboard(displayName, t('message.user.display_name_copied'));
    }

    /**
     *
     */
    function getVRChatCredits() {
        queryRequest.fetch('vrchatCredits').then((args) => (vrchatCredit.value = args.json?.balance));
    }

    defineExpose({
        onTabActivated,
        showEditNoteAndMemoDialog
    });
</script>

<style scoped>
    .user-instance-creator {
        border: 0;
        border-radius: var(--radius-md);
        background: color-mix(in oklch, var(--primary) 6%, transparent);
        transition:
            background-color 140ms ease,
            box-shadow 140ms ease,
            transform 140ms ease;
    }

    .user-instance-creator:hover {
        background: var(--surface-hover);
        box-shadow: 0 2px 8px rgb(0 0 0 / 8%);
        transform: translateY(-1px);
    }

    .user-instance-creator:active {
        transform: scale(0.98);
    }

    :deep(.x-text-removed) {
        text-decoration: line-through;
        color: #ff0000;
        background-color: rgba(255, 0, 0, 0.2);
        padding: 2px 2px;
        border-radius: var(--radius-xs);
    }

    :deep(.x-text-added) {
        color: rgb(35, 188, 35);
        background-color: rgba(76, 255, 80, 0.2);
        padding: 2px 2px;
        border-radius: var(--radius-xs);
    }

    @media (prefers-reduced-motion: reduce) {
        .user-instance-creator {
            transition: none;
        }

        .user-instance-creator:hover,
        .user-instance-creator:active {
            transform: none;
        }
    }
</style>
