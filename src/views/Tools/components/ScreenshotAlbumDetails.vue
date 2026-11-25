<template>
    <Dialog :open="Boolean(photo)" @update:open="!$event && emit('close')">
        <DialogContent
            v-if="photo"
            class="sm:max-w-6xl"
            @keydown.left.prevent="navigate(-1)"
            @keydown.right.prevent="navigate(1)">
            <DialogHeader>
                <DialogTitle class="break-all pr-8">{{ photo.fileName }}</DialogTitle>
                <DialogDescription>{{ photoDate || t(key('section_file_info')) }}</DialogDescription>
            </DialogHeader>

            <div class="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
                <div class="min-w-0 space-y-2">
                    <div
                        class="relative grid h-[clamp(12rem,64dvh,52rem)] place-items-center overflow-hidden rounded-lg bg-muted">
                        <img
                            v-if="previewUrl"
                            :src="previewUrl"
                            :alt="photo.fileName"
                            class="absolute inset-0 size-full object-contain" />
                        <span v-if="previewFailed" role="status" class="text-sm text-muted-foreground">{{
                            t('view.tools.screenshot_album.preview_failed')
                        }}</span>
                        <Spinner v-else-if="!previewUrl" :aria-label="t('view.tools.screenshot_album.loading')" />
                    </div>
                    <div class="relative flex flex-wrap items-center justify-center gap-2">
                        <Button
                            variant="outline"
                            size="icon-sm"
                            :disabled="!previousTarget"
                            :aria-label="t('view.tools.screenshot_album.previous_photo')"
                            @click="navigate(-1)">
                            <ChevronLeft />
                        </Button>
                        <span v-if="position" class="text-sm tabular-nums text-muted-foreground">
                            {{ position }} / {{ total }}
                        </span>
                        <Button
                            variant="outline"
                            size="icon-sm"
                            :disabled="!nextTarget"
                            :aria-label="t('view.tools.screenshot_album.next_photo')"
                            @click="navigate(1)">
                            <ChevronRight />
                        </Button>
                        <Button
                            v-if="hasPaper"
                            class="basis-full sm:absolute sm:right-0 sm:w-auto"
                            variant="ghost"
                            size="sm"
                            :disabled="paperLoading"
                            @click="togglePaper">
                            <Scan />
                            {{
                                t(
                                    showingPaper
                                        ? 'view.tools.screenshot_album.show_photo_only'
                                        : 'view.tools.screenshot_album.show_full_paper'
                                )
                            }}
                        </Button>
                    </div>
                </div>

                <div class="min-w-0 space-y-4 rounded-md border p-3 text-sm">
                    <div v-if="detailsLoading" role="status" class="flex items-center gap-2 text-muted-foreground">
                        <Spinner />
                        {{ t('view.tools.screenshot_album.loading_details') }}
                    </div>
                    <p v-else-if="!hasMetadata" class="text-muted-foreground">
                        {{ t('view.tools.screenshot_album.no_metadata') }}
                    </p>
                    <div v-if="metadata?.world?.name || metadata?.author?.displayName" class="space-y-1">
                        <h3 class="font-medium">{{ t(key('section_location')) }}</h3>
                        <Location
                            v-if="metadata.world?.id || metadata.world?.instanceId"
                            :location="metadata.world.instanceId || metadata.world.id"
                            :hint="metadata.world.name" />
                        <p v-else-if="metadata.world?.name">{{ metadata.world.name }}</p>
                        <DisplayName
                            v-if="metadata.author?.id || metadata.author?.displayName"
                            :userid="metadata.author.id"
                            :hint="metadata.author.displayName" />
                    </div>
                    <div v-if="metadata?.players?.length" class="space-y-1 border-t pt-3">
                        <h3 class="font-medium">{{ t(key('section_players')) }} ({{ metadata.players.length }})</h3>
                        <ul class="flex max-h-32 flex-wrap gap-1 overflow-y-auto">
                            <li v-for="(player, index) in metadata.players" :key="player.id || index">
                                <button
                                    class="cursor-pointer rounded-full bg-muted px-2 py-0.5 text-xs hover:bg-accent"
                                    type="button"
                                    @click="lookupUser(player)">
                                    {{ player.displayName || player.id }}
                                </button>
                            </li>
                        </ul>
                    </div>
                    <div v-if="fileInfo" class="space-y-1 border-t pt-3">
                        <h3 class="font-medium">{{ t(key('section_file_info')) }}</h3>
                        <p class="text-muted-foreground">
                            {{ [fileInfo.fileResolution, fileInfo.fileSize].filter(Boolean).join(' · ') }}
                        </p>
                    </div>
                    <div v-if="metadata?.note" class="space-y-1 border-t pt-3">
                        <h3 class="font-medium">{{ t(key('section_note')) }}</h3>
                        <p class="break-words whitespace-pre-wrap text-muted-foreground">{{ metadata.note }}</p>
                    </div>
                    <div class="flex flex-wrap gap-2 border-t pt-3">
                        <Button
                            v-if="photo.id"
                            size="sm"
                            variant="outline"
                            :aria-pressed="starred"
                            :disabled="starDisabled"
                            @click="emit('toggle-star')">
                            <Star :class="starred ? 'fill-current text-amber-600 dark:text-amber-400' : ''" />
                            {{
                                t(
                                    starred
                                        ? 'view.tools.screenshot_album.unstar_photo'
                                        : 'view.tools.screenshot_album.star_photo'
                                )
                            }}
                        </Button>
                        <Button size="sm" variant="outline" @click="copyOriginal">
                            <Copy />
                            {{ t(key('copy_image')) }}
                        </Button>
                        <Button size="sm" variant="outline" @click="openFolder">
                            <FolderOpen />
                            {{ t(key('open_folder')) }}
                        </Button>
                        <Button
                            v-if="isLocalUserVrcPlusSupporter"
                            size="sm"
                            variant="outline"
                            :disabled="busy"
                            @click="upload">
                            <Upload />
                            {{ t('view.tools.screenshot_album.upload_to_gallery') }}
                        </Button>
                        <Button v-if="hasMetadata" size="sm" variant="outline" :disabled="busy" @click="removeMetadata">
                            <Trash2 />
                            {{ t(key('delete_metadata')) }}
                        </Button>
                    </div>
                </div>
            </div>
        </DialogContent>
    </Dialog>
</template>

<script setup>
    import { ChevronLeft, ChevronRight, Copy, FolderOpen, Scan, Star, Trash2, Upload } from 'lucide-vue-next';
    import { storeToRefs } from 'pinia';
    import { computed, ref, watch } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { toast } from 'vue-sonner';

    import { vrcPlusImageRequest } from '@/api';
    import { Button } from '@/components/ui/button';
    import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
    import { Spinner } from '@/components/ui/spinner';
    import { lookupUser } from '@/coordinators/userCoordinator';
    import { accountHub } from '@/services/accountHub';
    import { watchState } from '@/services/watchState';
    import { useGalleryStore, useModalStore, useUserStore } from '@/stores';
    import { screenshotCaptureTime } from '@/shared/utils/screenshotAlbumDates';

    const props = defineProps({
        photo: { type: Object, default: null },
        previous: { type: Object, default: null },
        next: { type: Object, default: null },
        position: { type: Number, default: 0 },
        total: { type: Number, default: 0 },
        starred: Boolean,
        starDisabled: Boolean,
        metadataDate: { type: String, default: undefined }
    });
    const emit = defineEmits(['close', 'navigate', 'metadata-changed', 'toggle-star', 'metadata-date']);
    const { t, locale } = useI18n();
    const key = (name) => `dialog.screenshot_metadata.${name}`;
    const { handleGalleryImageAdd } = useGalleryStore();
    const modal = useModalStore();
    const { isLocalUserVrcPlusSupporter } = storeToRefs(useUserStore());
    const photoUrl = ref('');
    const paperUrl = ref('');
    const hasPaper = ref(false);
    const showingPaper = ref(false);
    const paperLoading = ref(false);
    const previewUrl = computed(() => (showingPaper.value ? paperUrl.value : photoUrl.value));
    let previewGeneration = 0;
    const previewFailed = ref(false);
    const detailsLoading = ref(false);
    const metadata = ref(null);
    const fileInfo = ref(null);
    const busy = ref(false);
    const revision = ref(0);

    const isPng = computed(() => /\.png$/i.test(props.photo?.fileName || ''));
    const hasMetadata = computed(() => metadata.value && !metadata.value.error);
    const previousTarget = computed(() => props.previous || fileInfo.value?.previousFilePath);
    const nextTarget = computed(() => props.next || fileInfo.value?.nextFilePath);
    const photoDate = computed(() => {
        const photo = {
            ...props.photo,
            modifiedUtc: props.photo?.modifiedUtc || fileInfo.value?.creationDate?.replace(' ', 'T')
        };
        const timestamp = screenshotCaptureTime(photo, metadata.value?.timestamp ?? props.metadataDate);
        return timestamp === undefined
            ? ''
            : new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' }).format(timestamp);
    });

    watch(
        () => props.photo,
        async (photo, _oldPhoto, onCleanup) => {
            previewGeneration++;
            let current = true;
            onCleanup(() => (current = false));
            photoUrl.value = '';
            paperUrl.value = '';
            hasPaper.value = false;
            showingPaper.value = false;
            paperLoading.value = false;
            previewFailed.value = false;
            if (!photo) return;
            try {
                if (photo.id) {
                    const image = JSON.parse(await AppApi.GetScreenshotAlbumDisplay(photo.id, true));
                    if (current) {
                        photoUrl.value = image?.url || '';
                        hasPaper.value = Boolean(image?.hasPaper && photoUrl.value);
                    }
                } else {
                    const encoded = await AppApi.GetFileBase64(photo.sourceFile);
                    if (current && encoded) {
                        const mime = /\.png$/i.test(photo.fileName) ? 'image/png' : 'image/jpeg';
                        photoUrl.value = `data:${mime};base64,${encoded}`;
                    }
                }
            } catch {
                // Present an unavailable preview while keeping the other details.
            }
            if (current) previewFailed.value = !previewUrl.value;
        },
        { immediate: true }
    );

    async function togglePaper() {
        if (!hasPaper.value || paperLoading.value) return;
        if (showingPaper.value || paperUrl.value) {
            showingPaper.value = !showingPaper.value;
            return;
        }

        const photo = props.photo;
        const generation = previewGeneration;
        paperLoading.value = true;
        try {
            const url = await AppApi.GetScreenshotAlbumPreview(photo.id, true);
            if (generation !== previewGeneration) return;
            if (!url) throw new Error('Screenshot paper preview unavailable');
            paperUrl.value = url;
            showingPaper.value = true;
        } catch {
            if (generation === previewGeneration) toast.error(t('view.tools.screenshot_album.preview_failed'));
        } finally {
            if (generation === previewGeneration) paperLoading.value = false;
        }
    }

    watch(
        [() => props.photo, revision],
        async ([photo], _previous, onCleanup) => {
            let current = true;
            onCleanup(() => (current = false));
            metadata.value = null;
            fileInfo.value = null;
            detailsLoading.value = Boolean(photo?.sourceFile);
            if (!photo?.sourceFile) return;

            const [imageMetadata, imageFileInfo] = await Promise.all([
                isPng.value ? readJson(() => AppApi.GetScreenshotMetadata(photo.sourceFile)) : null,
                readJson(() => AppApi.GetExtraScreenshotData(photo.sourceFile, !photo.id))
            ]);
            if (!current) return;
            metadata.value = imageMetadata;
            fileInfo.value = imageFileInfo;
            detailsLoading.value = false;
            if (imageMetadata && photo.id) emit('metadata-date', photo.id, imageMetadata.timestamp);
        },
        { immediate: true }
    );

    async function readJson(read) {
        try {
            return JSON.parse(await read());
        } catch {
            return null;
        }
    }

    function navigate(direction) {
        const target = direction < 0 ? previousTarget.value : nextTarget.value;
        if (target) emit('navigate', target);
    }

    async function copyOriginal() {
        try {
            await AppApi.CopyImageToClipboard(props.photo.sourceFile);
            toast.success(t('view.tools.screenshot_album.copied'));
        } catch {
            toast.error(t('message.copy_failed'));
        }
    }

    async function openFolder() {
        try {
            await AppApi.OpenFolderAndSelectItem(props.photo.sourceFile);
        } catch {
            toast.error(t('message.file.folder_missing'));
        }
    }

    async function upload() {
        if (busy.value || !isLocalUserVrcPlusSupporter.value || !watchState.isLoggedIn) return;
        if (Number(fileInfo.value?.fileSizeBytes) > 10_000_000) {
            toast.error(t('message.file.too_large'));
            return;
        }
        const session = accountHub.primarySession;
        const sameAccount = () => watchState.isLoggedIn && accountHub.primarySession === session;
        const { sourceFile } = props.photo;
        busy.value = true;
        try {
            const encoded = await AppApi.GetFileBase64(sourceFile);
            if (!encoded || !sameAccount()) throw new Error('Screenshot upload unavailable');
            const args = await vrcPlusImageRequest.uploadGalleryImage(encoded);
            if (sameAccount()) {
                handleGalleryImageAdd(args);
                toast.success(t('message.gallery.uploaded'));
            }
        } catch {
            toast.error(t('message.gallery.failed'));
        } finally {
            busy.value = false;
        }
    }

    async function removeMetadata() {
        if (busy.value || !hasMetadata.value) return;
        const photo = props.photo;
        busy.value = true;
        try {
            const { ok } = await modal.confirm({
                title: t(key('delete_metadata')),
                description: t('view.tools.screenshot_album.confirm_delete_metadata', { name: photo.fileName }),
                destructive: true
            });
            if (!ok) return;
            if (!(await AppApi.DeleteScreenshotMetadata(photo.sourceFile))) {
                throw new Error('Could not remove screenshot metadata');
            }
            if (props.photo === photo) revision.value++;
            emit('metadata-changed', photo.id);
            toast.success(t('message.screenshot_metadata.deleted'));
        } catch {
            toast.error(t('message.screenshot_metadata.delete_failed'));
        } finally {
            busy.value = false;
        }
    }
</script>
