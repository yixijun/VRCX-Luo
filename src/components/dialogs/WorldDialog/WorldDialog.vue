<template>
    <div class="world-dialog flex min-h-0 min-w-0 flex-1 flex-col">
        <DialogHeader class="sr-only">
            <DialogTitle>{{ worldDialog.ref?.name || t('dialog.world.info.header') }}</DialogTitle>
            <DialogDescription>
                {{ worldDialog.ref?.description || worldDialog.ref?.name || t('dialog.world.info.header') }}
            </DialogDescription>
        </DialogHeader>
        <div class="world-dialog__layout">
            <aside class="world-dialog__summary">
                <div class="world-dialog__cover">
                    <button
                        v-if="!worldDialog.loading && !imageError && worldDialog.ref.thumbnailImageUrl"
                        type="button"
                        class="block size-full cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                        :aria-label="`${t('common.actions.open')} ${worldDialog.ref.name}`"
                        @click="
                            showFullscreenImageDialog(worldDialog.ref.imageUrl || worldDialog.ref.thumbnailImageUrl)
                        ">
                        <img
                            :src="worldDialog.ref.thumbnailImageUrl"
                            alt=""
                            class="block size-full object-cover"
                            @error="imageError = true"
                            loading="lazy" />
                    </button>
                    <Image v-else class="size-8 text-muted-foreground" aria-hidden="true" />
                </div>

                <div class="flex min-w-0 flex-col gap-2.5 p-3">
                    <button
                        v-if="worldDialog.ref.name"
                        type="button"
                        class="self-start cursor-pointer text-left font-bold leading-snug wrap-anywhere hover:text-primary focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
                        :title="t('dialog.world.info.copy_name')"
                        @click="copyWorldName">
                        <Home
                            v-if="currentUser.$homeLocation?.worldId === worldDialog.id"
                            class="mr-1 inline-block size-4 align-text-bottom" />
                        {{ worldDialog.ref.name }}
                    </button>
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <button
                            v-if="worldDialog.ref.authorName"
                            type="button"
                            class="max-w-full min-w-0 cursor-pointer truncate text-left font-mono text-xs text-muted-foreground hover:text-primary focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-ring"
                            :title="worldDialog.ref.authorName"
                            @click="showUserDialog(worldDialog.ref.authorId)">
                            {{ worldDialog.ref.authorName }}
                        </button>
                        <div class="ml-auto flex shrink-0 items-center gap-1.5">
                            <TooltipWrapper
                                v-if="worldDialog.inCache"
                                side="top"
                                :content="t('dialog.world.actions.delete_cache_tooltip')">
                                <Button
                                    class="rounded-full"
                                    size="icon-sm"
                                    variant="outline"
                                    :aria-label="t('dialog.world.actions.delete_cache_tooltip')"
                                    :disabled="isGameRunning && worldDialog.cacheLocked"
                                    @click="deleteVRChatCache(worldDialog.ref)"
                                    ><Trash2
                                /></Button>
                            </TooltipWrapper>
                            <TooltipWrapper side="top" :content="t('dialog.world.actions.favorites_tooltip')">
                                <Button
                                    class="rounded-full"
                                    size="icon-sm"
                                    :variant="worldDialog.isFavorite ? 'default' : 'outline'"
                                    :aria-label="t('dialog.world.actions.favorites_tooltip')"
                                    @click="worldDialogCommand('Add Favorite')"
                                    ><Star
                                /></Button>
                            </TooltipWrapper>
                            <DropdownMenu>
                                <DropdownMenuTrigger as-child>
                                    <Button
                                        variant="outline"
                                        size="icon-sm"
                                        class="rounded-full"
                                        :aria-label="t('table.previous_instances.action')">
                                        <Ellipsis />
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end">
                                    <DropdownMenuItem @click="worldDialogCommand('Refresh')">
                                        <RefreshCw class="size-4" />
                                        {{ t('dialog.world.actions.refresh') }}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem @click="worldDialogCommand('Share')">
                                        <Share2 class="size-4" />
                                        {{ t('dialog.world.actions.share') }}
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem @click="worldDialogCommand('New Instance and Self Invite')">
                                        <MessageSquare class="size-4" />
                                        {{
                                            canOpenInstanceInGame
                                                ? t('dialog.world.actions.new_instance_and_open_ingame')
                                                : t('dialog.world.actions.new_instance_and_self_invite')
                                        }}
                                    </DropdownMenuItem>
                                    <DropdownMenuSeparator />
                                    <DropdownMenuItem
                                        v-if="
                                            currentUser.$homeLocation &&
                                            currentUser.$homeLocation.worldId === worldDialog.id
                                        "
                                        @click="worldDialogCommand('Reset Home')">
                                        <Wand2 class="size-4" />
                                        {{ t('dialog.world.actions.reset_home') }}
                                    </DropdownMenuItem>
                                    <DropdownMenuItem v-else @click="worldDialogCommand('Make Home')">
                                        <Home class="size-4" />
                                        {{ t('dialog.world.actions.make_home') }}
                                    </DropdownMenuItem>
                                    <template v-if="currentUser.id !== worldDialog.ref.authorId">
                                        <DropdownMenuItem
                                            :disabled="!worldDialog.hasPersistData"
                                            @click="worldDialogCommand('Delete Persistent Data')">
                                            <Upload class="size-4" />
                                            {{ t('dialog.world.actions.delete_persistent_data') }}
                                        </DropdownMenuItem>
                                    </template>
                                    <template v-else>
                                        <DropdownMenuItem @click="worldDialogCommand('Rename')">
                                            <Pencil class="size-4" />
                                            {{ t('dialog.world.actions.rename') }}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem @click="worldDialogCommand('Change Description')">
                                            <Pencil class="size-4" />
                                            {{ t('dialog.world.actions.change_description') }}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem @click="worldDialogCommand('Change Capacity')">
                                            <Pencil class="size-4" />
                                            {{ t('dialog.world.actions.change_capacity') }}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem @click="worldDialogCommand('Change Recommended Capacity')">
                                            <Pencil class="size-4" />
                                            {{ t('dialog.world.actions.change_recommended_capacity') }}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem @click="worldDialogCommand('Change YouTube Preview')">
                                            <Pencil class="size-4" />
                                            {{ t('dialog.world.actions.change_preview') }}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem @click="worldDialogCommand('Change Tags')">
                                            <Pencil class="size-4" />
                                            {{ t('dialog.world.actions.change_warnings_settings_tags') }}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem @click="worldDialogCommand('Change Allowed Domains')">
                                            <Pencil class="size-4" />
                                            {{ t('dialog.world.actions.change_allowed_video_player_domains') }}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem @click="worldDialogCommand('Change Image')">
                                            <Image class="size-4" />
                                            {{ t('dialog.world.actions.change_image') }}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                            v-if="worldDialog.ref.unityPackageUrl"
                                            @click="worldDialogCommand('Download Unity Package')">
                                            <Download class="size-4" />
                                            {{ t('dialog.world.actions.download_package') }}
                                        </DropdownMenuItem>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem
                                            v-if="
                                                worldDialog.ref?.tags?.includes('system_approved') ||
                                                worldDialog.ref?.tags?.includes('system_labs')
                                            "
                                            @click="worldDialogCommand('Unpublish')">
                                            <Eye class="size-4" />
                                            {{ t('dialog.world.actions.unpublish') }}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem v-else @click="worldDialogCommand('Publish')">
                                            <Eye class="size-4" />
                                            {{ t('dialog.world.actions.publish_to_labs') }}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                            :disabled="!worldDialog.hasPersistData"
                                            @click="worldDialogCommand('Delete Persistent Data')">
                                            <Upload class="size-4" />
                                            {{ t('dialog.world.actions.delete_persistent_data') }}
                                        </DropdownMenuItem>
                                        <DropdownMenuItem variant="destructive" @click="worldDialogCommand('Delete')">
                                            <Trash2 class="size-4" />
                                            {{ t('dialog.world.actions.delete') }}
                                        </DropdownMenuItem>
                                    </template>
                                </DropdownMenuContent>
                            </DropdownMenu>
                        </div>
                    </div>
                    <div class="flex flex-wrap items-center gap-1.5">
                        <Badge v-if="worldDialog.ref.$isLabs" variant="outline">
                            {{ t('dialog.world.tags.labs') }}
                        </Badge>
                        <Badge v-else-if="worldDialog.ref.releaseStatus === 'public'" variant="outline">
                            {{ t('dialog.world.tags.public') }}
                        </Badge>
                        <Badge v-else variant="outline">
                            {{ t('dialog.world.tags.private') }}
                        </Badge>
                        <TooltipWrapper v-if="worldDialog.isPC" side="top" content="PC">
                            <Badge class="text-platform-pc border-platform-pc!" variant="outline">
                                <Monitor class="h-4 w-4 text-platform-pc" />
                                <span
                                    v-if="worldDialog.fileAnalysis.standalonewindows?._fileSize"
                                    class="x-grey text-platform-pc border-l-[0.8px] border-solid ml-1.5 pl-1.5">
                                    {{ worldDialog.fileAnalysis.standalonewindows._fileSize }}
                                </span>
                            </Badge>
                        </TooltipWrapper>

                        <TooltipWrapper v-if="worldDialog.isQuest" side="top" content="Quest">
                            <Badge class="text-platform-quest border-platform-quest!" variant="outline">
                                <Smartphone class="h-4 w-4 text-platform-quest" />
                                <span
                                    v-if="worldDialog.fileAnalysis.android?._fileSize"
                                    class="x-grey text-platform-quest border-l-[0.8px] border-solid ml-1.5 pl-1.5">
                                    {{ worldDialog.fileAnalysis.android._fileSize }}
                                </span>
                            </Badge>
                        </TooltipWrapper>

                        <TooltipWrapper v-if="worldDialog.isIos" side="top" content="iOS">
                            <Badge class="text-platform-ios border-platform-ios" variant="outline">
                                <Apple class="h-4 w-4 text-platform-ios" />
                                <span
                                    v-if="worldDialog.fileAnalysis.ios?._fileSize"
                                    class="x-grey text-platform-ios border-platform-ios border-l-[0.8px] border-solid ml-1.5 pl-1.5">
                                    {{ worldDialog.fileAnalysis.ios._fileSize }}
                                </span>
                            </Badge>
                        </TooltipWrapper>

                        <Badge v-if="worldDialog.avatarScalingDisabled" variant="outline">
                            {{ t('dialog.world.tags.avatar_scaling_disabled') }}
                        </Badge>
                        <Badge v-if="worldDialog.focusViewDisabled" variant="outline">
                            {{ t('dialog.world.tags.focus_view_disabled') }}
                        </Badge>
                        <Badge v-if="worldDialog.ref.unityPackageUrl" variant="outline">
                            {{ t('dialog.world.tags.future_proofing') }}
                        </Badge>
                        <Badge
                            v-if="worldDialog.inCache"
                            variant="outline"
                            class="cursor-pointer"
                            @click="openFolderGeneric(worldDialog.cachePath)">
                            <span v-text="worldDialog.cacheSize" />
                            | {{ t('dialog.world.tags.cache') }}
                        </Badge>
                        <template v-for="tag in worldDialog.ref.tags" :key="tag">
                            <Badge v-if="tag.startsWith('content_')" variant="outline">
                                <span v-if="tag === 'content_horror'">
                                    {{ t('dialog.world.tags.content_horror') }}
                                </span>
                                <span v-else-if="tag === 'content_gore'">
                                    {{ t('dialog.world.tags.content_gore') }}
                                </span>
                                <span v-else-if="tag === 'content_violence'">
                                    {{ t('dialog.world.tags.content_violence') }}
                                </span>
                                <span v-else-if="tag === 'content_adult'">
                                    {{ t('dialog.world.tags.content_adult') }}
                                </span>
                                <span v-else-if="tag === 'content_sex'">
                                    {{ t('dialog.world.tags.content_sex') }}
                                </span>
                                <span v-else>
                                    {{ tag.replace('content_', '') }}
                                </span>
                            </Badge>
                        </template>
                    </div>
                    <div
                        v-if="worldDialog.ref.description && worldDialog.ref.name !== worldDialog.ref.description"
                        class="flex min-w-0 items-start gap-1.5">
                        <p
                            class="min-w-0 flex-1 text-xs leading-relaxed whitespace-pre-wrap wrap-anywhere text-muted-foreground">
                            {{ translatedDescription || worldDialog.ref.description }}
                        </p>
                        <Button v-if="translationApi" size="icon-sm" variant="ghost" @click="translateDescription">
                            <Spinner v-if="isTranslating" class="size-3.5" />
                            <Languages v-else class="size-3.5" />
                        </Button>
                    </div>
                </div>
            </aside>
            <TabsUnderline
                class="world-dialog__tabs"
                v-model="worldDialog.activeTab"
                :items="worldDialogTabs"
                :unmount-on-hide="false"
                fill
                @update:modelValue="worldDialogTabClick">
                <template #actions>
                    <Popover v-if="isWorldHistoryActive">
                        <PopoverTrigger as-child>
                            <Button
                                size="icon-sm"
                                class="ml-1 shrink-0"
                                :variant="previousInstancesListState.world.search.trim() ? 'secondary' : 'ghost'"
                                :aria-label="t('dialog.previous_instances.search_placeholder')"
                                :title="t('dialog.previous_instances.search_placeholder')">
                                <Search class="size-4" aria-hidden="true" />
                            </Button>
                        </PopoverTrigger>
                        <PopoverContent align="end" class="w-64 p-2">
                            <InputGroupField
                                v-model="previousInstancesListState.world.search"
                                :aria-label="t('dialog.previous_instances.search_placeholder')"
                                :placeholder="t('dialog.previous_instances.search_placeholder')"
                                clearable />
                        </PopoverContent>
                    </Popover>
                </template>
                <template #Instances>
                    <WorldDialogInstancesTab @create-instance="worldDialogCommand('New Instance')" />
                </template>
                <template #Info>
                    <WorldDialogInfoTab @show-previous-instances="worldDialogCommand('Previous Instances')" />
                </template>
                <template #PreviousInstances>
                    <PreviousInstancesListDialog
                        v-if="isWorldHistoryActive"
                        class="h-full"
                        variant="world"
                        :world-id="worldDialog.id" />
                </template>
                <template #Store>
                    <WorldDialogStoreTab ref="storeTabRef" />
                </template>
                <template #JSON>
                    <DialogJsonTab
                        :tree-data="treeData"
                        :tree-data-key="treeData?.id"
                        :dialog-id="worldDialog.id"
                        :dialog-ref="worldDialog.ref"
                        :file-analysis="worldDialog.fileAnalysis"
                        @refresh="refreshWorldDialogTreeData()" />
                </template>
            </TabsUnderline>
        </div>

        <template v-if="isDialogVisible">
            <WorldAllowedDomainsDialog :world-allowed-domains-dialog="worldAllowedDomainsDialog" />
            <SetWorldTagsDialog
                v-model:is-set-world-tags-dialog-visible="isSetWorldTagsDialogVisible"
                :old-tags="worldDialog.ref?.tags"
                :world-id="worldDialog.id"
                :is-world-dialog-visible="worldDialog.visible" />
            <NewInstanceDialog
                :new-instance-dialog-location-tag="newInstanceDialogLocationTag"
                :last-location="lastLocation" />
            <input
                id="WorldImageUploadButton"
                type="file"
                accept="image/*"
                style="display: none"
                @change="onFileChangeWorldImage" />
            <ImageCropDialog
                :open="cropDialogOpen"
                :title="t('dialog.change_content_image.world')"
                :aspect-ratio="4 / 3"
                :file="cropDialogFile"
                @update:open="cropDialogOpen = $event"
                @confirm="onCropConfirmWorld" />
        </template>
    </div>
</template>

<script setup>
    import {
        Apple,
        Download,
        Ellipsis,
        Eye,
        Home,
        Image,
        Languages,
        MessageSquare,
        Monitor,
        Pencil,
        RefreshCw,
        Search,
        Share2,
        Smartphone,
        Star,
        Trash2,
        Upload,
        Wand2
    } from 'lucide-vue-next';
    import { computed, ref, watch } from 'vue';
    import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
    import { Button } from '@/components/ui/button';
    import { InputGroupField } from '@/components/ui/input-group';
    import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
    import { Spinner } from '@/components/ui/spinner';
    import { TabsUnderline } from '@/components/ui/tabs';
    import { storeToRefs } from 'pinia';
    import { toast } from 'vue-sonner';
    import { useI18n } from 'vue-i18n';
    import {
        useAdvancedSettingsStore,
        useFavoriteStore,
        useGalleryStore,
        useGameStore,
        useInstanceStore,
        useInviteStore,
        useLocationStore,
        useModalStore,
        useUserStore,
        useWorldStore
    } from '../../../stores';
    import { showWorldDialog } from '../../../coordinators/worldCoordinator';
    import {
        DropdownMenu,
        DropdownMenuContent,
        DropdownMenuItem,
        DropdownMenuSeparator,
        DropdownMenuTrigger
    } from '../../ui/dropdown-menu';
    import { deleteVRChatCache, openFolderGeneric } from '../../../shared/utils';
    import { Badge } from '../../ui/badge';
    import { formatJsonVars } from '../../../shared/utils/base/ui';
    import { runNewInstanceSelfInviteFlow as newInstanceSelfInvite } from '../../../coordinators/inviteCoordinator';
    import { useWorldDialogCommands } from './useWorldDialogCommands';
    import DialogJsonTab from '../DialogJsonTab.vue';
    import ImageCropDialog from '../ImageCropDialog.vue';
    import PreviousInstancesListDialog from '../PreviousInstancesDialog/PreviousInstancesListDialog.vue';
    import WorldDialogInfoTab from './WorldDialogInfoTab.vue';
    import WorldDialogInstancesTab from './WorldDialogInstancesTab.vue';
    import WorldDialogStoreTab from './WorldDialogStoreTab.vue';
    import { showUserDialog } from '../../../coordinators/userCoordinator';
    import NewInstanceDialog from '../NewInstanceDialog/NewInstanceDialog.vue';
    import SetWorldTagsDialog from './SetWorldTagsDialog.vue';
    import WorldAllowedDomainsDialog from './WorldAllowedDomainsDialog.vue';
    const { currentUser, userDialog } = storeToRefs(useUserStore());
    const { worldDialog } = storeToRefs(useWorldStore());
    const { previousInstancesListState } = storeToRefs(useInstanceStore());
    const { cachedWorlds } = useWorldStore();
    const { lastLocation } = storeToRefs(useLocationStore());
    const { canOpenInstanceInGame } = useInviteStore();
    const { showFavoriteDialog } = useFavoriteStore();
    const { isGameRunning } = storeToRefs(useGameStore());
    const { showFullscreenImageDialog } = useGalleryStore();
    const { bioLanguage, translationApi } = storeToRefs(useAdvancedSettingsStore());
    const { translateText } = useAdvancedSettingsStore();
    const modalStore = useModalStore();

    const { t } = useI18n();

    const {
        worldAllowedDomainsDialog,
        isSetWorldTagsDialogVisible,
        newInstanceDialogLocationTag,
        cropDialogOpen,
        cropDialogFile,
        worldDialogCommand,
        onFileChangeWorldImage,
        onCropConfirmWorld,
        copyWorldName,
        showWorldAllowedDomainsDialog,
        registerCallbacks
    } = useWorldDialogCommands(worldDialog, {
        t,
        toast,
        modalStore,
        userDialog,
        cachedWorlds,
        showWorldDialog,
        showFavoriteDialog,
        newInstanceSelfInvite,
        showFullscreenImageDialog
    });

    registerCallbacks({
        showSetWorldTagsDialog: () => {
            isSetWorldTagsDialogVisible.value = true;
        },
        showWorldAllowedDomainsDialog: () => {
            showWorldAllowedDomainsDialog();
        },
        showChangeWorldImageDialog: () => {
            document.getElementById('WorldImageUploadButton').click();
        }
    });

    const worldDialogTabs = computed(() => [
        { value: 'Instances', label: t('dialog.world.instances.header') },
        { value: 'Info', label: t('dialog.world.info.header') },
        { value: 'PreviousInstances', label: t('dialog.previous_instances.header') },
        ...(worldDialog.value.ref.storeId ? [{ value: 'Store', label: t('dialog.world.store.header') }] : []),
        { value: 'JSON', label: t('dialog.world.json.header') }
    ]);
    const isWorldHistoryActive = computed(
        () => worldDialog.value.activeTab === 'PreviousInstances' && !!worldDialog.value.id && !worldDialog.value.loading
    );

    const treeData = ref({});
    const translatedDescription = ref('');
    const isTranslating = ref(false);
    const storeTabRef = ref(null);
    const imageError = ref(false);

    watch(
        () => [worldDialog.value.id, worldDialog.value.ref.thumbnailImageUrl],
        () => {
            imageError.value = false;
        }
    );

    const isDialogVisible = computed({
        get() {
            return worldDialog.value.visible;
        },
        set(value) {
            worldDialog.value.visible = value;
        }
    });

    watch(
        () => worldDialog.value.loading,
        () => {
            if (worldDialog.value.visible) {
                handleDialogOpen();
                !worldDialog.value.loading && loadLastActiveTab();
            }
        }
    );

    /**
     *
     * @param tabName
     */
    function handleWorldDialogTab(tabName) {
        worldDialog.value.lastActiveTab = tabName;
        if (tabName === 'Store') {
            storeTabRef.value?.getWorldListings();
        } else if (tabName === 'JSON') {
            refreshWorldDialogTreeData();
        }
    }

    /**
     *
     */
    function loadLastActiveTab() {
        if (worldDialog.value.lastActiveTab === 'Store' && !worldDialog.value.ref.storeId) {
            worldDialog.value.activeTab = 'Instances';
            worldDialog.value.lastActiveTab = 'Instances';
        }
        handleWorldDialogTab(worldDialog.value.lastActiveTab);
    }

    /**
     *
     * @param tabName
     */
    function worldDialogTabClick(tabName) {
        if (tabName === worldDialog.value.lastActiveTab) {
            if (tabName === 'JSON') {
                refreshWorldDialogTreeData();
            }
            return;
        }
        handleWorldDialogTab(tabName);
    }

    /**
     *
     */
    function handleDialogOpen() {
        treeData.value = {};
    }

    /**
     *
     */
    function refreshWorldDialogTreeData() {
        treeData.value = formatJsonVars(worldDialog.value.ref);
    }

    /**
     *
     */
    async function translateDescription() {
        if (isTranslating.value) return;

        const description = worldDialog.value.ref.description;
        if (!description) return;

        // Toggle: if already translated, clear to show original
        if (translatedDescription.value) {
            translatedDescription.value = '';
            return;
        }

        isTranslating.value = true;
        try {
            const translated = await translateText(description, bioLanguage.value);
            if (!translated) {
                throw new Error('No translation returned');
            }

            translatedDescription.value = translated;
        } catch (error) {
            console.error('Translation failed:', error);
        } finally {
            isTranslating.value = false;
        }
    }

    watch(
        () => [worldDialog.value.id, worldDialog.value.ref?.description],
        () => {
            translatedDescription.value = '';
        }
    );
</script>

<style scoped>
    .world-dialog {
        container: world-dialog / inline-size;
    }

    .world-dialog__layout {
        display: grid;
        flex: 1;
        min-height: 0;
        grid-template-columns: 18rem minmax(0, 1fr);
        grid-template-rows: minmax(0, 1fr);
        gap: 1rem;
    }

    .world-dialog__summary {
        min-width: 0;
        min-height: 0;
        overflow-y: auto;
        padding-right: 0.75rem;
        border-right: 1px solid var(--border);
        scrollbar-width: thin;
    }

    .world-dialog__cover {
        display: grid;
        aspect-ratio: 4 / 3;
        place-items: center;
        overflow: hidden;
        border-radius: var(--radius-xl);
        background: var(--muted);
    }

    .world-dialog__tabs :deep(.tabs-underline-header) {
        padding: 0.25rem 0.375rem;
        border: 1px solid color-mix(in srgb, var(--border) 65%, transparent);
        border-radius: var(--radius-xl);
        background: color-mix(in srgb, var(--background) 94%, var(--foreground) 6%);
    }

    .world-dialog__tabs :deep([role='tablist']) {
        padding: 0;
        border: 0;
    }

    .world-dialog__tabs :deep([role='tab']) {
        min-height: 2.375rem;
        padding-inline: 0.75rem;
        border-radius: var(--radius-md);
    }

    .world-dialog__tabs :deep([role='tab'][data-state='active']) {
        background: color-mix(in srgb, var(--primary) 10%, transparent);
    }

    .world-dialog__tabs :deep([role='tabpanel']) {
        padding-top: 0.75rem;
        scrollbar-width: thin;
    }

    @container world-dialog (max-width: 58rem) {
        .world-dialog__layout {
            grid-template-columns: minmax(0, 1fr);
            grid-template-rows: auto minmax(0, 1fr);
            gap: 0.75rem;
        }

        .world-dialog__summary {
            display: grid;
            max-height: min(38dvh, 14rem);
            grid-template-columns: clamp(5rem, 25%, 9rem) minmax(0, 1fr);
            align-items: start;
            padding-right: 0;
            border-right: 0;
        }

        .world-dialog__cover {
            margin: 0.75rem 0 0.75rem 0.75rem;
            border-radius: var(--radius-md);
        }
    }
</style>
