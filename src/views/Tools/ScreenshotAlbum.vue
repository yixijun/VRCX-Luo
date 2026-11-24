<template>
    <div class="x-container flex flex-col gap-4" @dragover.prevent @drop.prevent="openDroppedPhoto">
        <header class="flex flex-wrap items-center gap-3">
            <Button variant="ghost" size="sm" @click="router.push({ name: 'tools' })">
                <ArrowLeft />
                {{ t('nav_tooltip.tools') }}
            </Button>
            <h1 class="header">{{ t('view.tools.pictures.screenshot_album') }}</h1>
        </header>

        <div class="flex flex-wrap items-center gap-2">
            <div class="relative min-w-40 sm:w-64">
                <Search
                    class="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input v-model="search" class="pl-9" :placeholder="searchPlaceholder" :aria-label="searchPlaceholder" />
            </div>
            <Select v-model="searchMode">
                <SelectTrigger :aria-label="t('dialog.screenshot_metadata.search_type_placeholder')">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem value="file">{{ t(key('file_name')) }}</SelectItem>
                    <SelectItem v-for="mode in metadataSearchModes" :key="mode" :value="mode">
                        {{ t(`dialog.screenshot_metadata.search_types.${mode}`) }}
                    </SelectItem>
                </SelectContent>
            </Select>
            <Button variant="outline" size="sm" :disabled="loading || exporting" @click="loadPhotos">
                <RefreshCw />
                {{ t(key('refresh')) }}
            </Button>
            <Button variant="outline" size="sm" @click="openSource">
                <FolderOpen />
                {{ t(key('source')) }}
            </Button>
            <Button variant="outline" size="sm" @click="browsePhoto">
                <FolderSearch />
                {{ t('dialog.screenshot_metadata.browse') }}
            </Button>
            <Button variant="outline" size="sm" :disabled="!photos.length || exporting" @click="preview = photos[0]">
                <Image />
                {{ t('dialog.screenshot_metadata.last_screenshot') }}
            </Button>
            <Button
                class="sm:ml-auto"
                :variant="selecting ? 'default' : 'outline'"
                size="sm"
                :aria-pressed="selecting"
                :disabled="exporting || (!photos.length && !selecting)"
                @click="toggleMode">
                <ListChecks />
                {{ t(key('select')) }}
            </Button>
        </div>

        <div v-if="selecting" class="flex flex-wrap items-center gap-2 rounded-lg border bg-muted/30 p-2">
            <span class="px-2 text-sm text-muted-foreground">{{ t(key('selected'), { count: selected.size }) }}</span>
            <Button variant="outline" size="sm" :disabled="!pagePhotos.length || exporting" @click="togglePage">
                {{ t(key(pageSelected ? 'deselect_page' : 'select_page')) }}
            </Button>
            <Button
                v-if="pageCount > 1"
                variant="outline"
                size="sm"
                :disabled="exporting || resultsSelected"
                @click="selectResults">
                {{ t(key('select_results'), { count: filtered.length }) }}
            </Button>
            <Button variant="ghost" size="sm" :disabled="!selected.size || exporting" @click="selected.clear()">
                {{ t('view.favorite.clear') }}
            </Button>
            <Button class="ml-auto" size="sm" :disabled="!selected.size || exporting || loading" @click="exportPhotos">
                <Spinner v-if="exporting" />
                <Download v-else />
                {{ t(key(exporting ? 'exporting' : 'export')) }}
            </Button>
        </div>

        <div v-if="exportResult" class="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 px-3">
            <span role="status" class="text-sm">
                {{
                    t(key('export_result'), { exported: exportResult.exported, failed: exportResult.failedIds.length })
                }}
            </span>
            <Button v-if="exportResult.exported" variant="outline" size="sm" @click="openDestination">
                <FolderOpen />
                {{ t(key('destination')) }}
            </Button>
        </div>

        <p v-if="loadFailed" role="alert" class="text-sm text-destructive">{{ t(key('load_failed')) }}</p>
        <p v-if="searchFailed" role="alert" class="text-sm text-destructive">{{ t(key('search_failed')) }}</p>
        <div
            v-if="loading || searching"
            role="status"
            class="flex items-center gap-2 px-2 py-4 text-sm text-muted-foreground">
            <Spinner />
            {{ t(key(searching ? 'searching' : 'loading')) }}
        </div>
        <p
            v-else-if="!pagePhotos.length && !loadFailed && !searchFailed"
            class="rounded-lg border py-10 text-center text-sm text-muted-foreground">
            {{ t(key(metadataPrompt ? 'search_min_length' : search.trim() ? 'no_matches' : 'empty')) }}
        </p>
        <div class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,190px),1fr))] gap-3">
            <button
                v-for="photo in pagePhotos"
                :key="photo.id"
                type="button"
                class="group relative min-w-0 cursor-pointer overflow-hidden rounded-lg border bg-card text-left transition-colors hover:border-primary/60 focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-default"
                :class="{ 'border-primary ring-1 ring-primary': selected.has(photo.id) }"
                :aria-pressed="selecting ? selected.has(photo.id) : undefined"
                :disabled="exporting"
                @click="selecting ? togglePhoto(photo.id) : (preview = photo)">
                <div class="relative grid aspect-video w-full place-items-center overflow-hidden bg-muted">
                    <img
                        v-if="thumbnails.get(photo.id)"
                        :src="thumbnails.get(photo.id).url"
                        alt=""
                        decoding="async"
                        class="absolute inset-0 size-full"
                        :class="thumbnails.get(photo.id).portrait ? 'object-contain' : 'object-cover'" />
                    <Image v-else class="size-6 text-muted-foreground/55" />
                </div>
                <span
                    v-if="selecting"
                    aria-hidden="true"
                    class="absolute top-2 right-2 grid size-6 place-items-center rounded-md border shadow-sm"
                    :class="
                        selected.has(photo.id) ? 'border-primary bg-primary text-primary-foreground' : 'bg-background'
                    ">
                    <Check v-if="selected.has(photo.id)" class="size-4" />
                </span>
                <div class="min-w-0 space-y-1 p-2.5">
                    <p class="truncate text-sm font-medium" :title="photo.fileName">{{ photo.fileName }}</p>
                    <p class="text-xs text-muted-foreground">{{ dateFormatter.format(new Date(photo.modifiedUtc)) }}</p>
                </div>
            </button>
        </div>

        <nav v-if="pageCount > 1" class="flex items-center justify-center gap-3">
            <Button
                variant="outline"
                size="icon-sm"
                :disabled="page === 1"
                :aria-label="t(key('previous'))"
                @click="page--">
                <ChevronLeft />
            </Button>
            <span class="text-sm tabular-nums text-muted-foreground">{{ page }} / {{ pageCount }}</span>
            <Button
                variant="outline"
                size="icon-sm"
                :disabled="page === pageCount"
                :aria-label="t(key('next'))"
                @click="page++">
                <ChevronRight />
            </Button>
        </nav>

        <ScreenshotAlbumDetails
            v-if="preview"
            :photo="preview"
            :previous="previousPhoto"
            :next="nextPhoto"
            :position="previewIndex + 1"
            :total="previewPhotos.length"
            @close="preview = null"
            @navigate="navigatePreview"
            @metadata-changed="searchRevision++" />
    </div>
</template>

<script setup>
    import {
        ArrowLeft,
        Check,
        ChevronLeft,
        ChevronRight,
        Download,
        FolderOpen,
        FolderSearch,
        Image,
        ListChecks,
        RefreshCw,
        Search
    } from 'lucide-vue-next';
    import { storeToRefs } from 'pinia';
    import { computed, onActivated, onMounted, ref, shallowReactive, watch } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { useRouter } from 'vue-router';
    import { toast } from 'vue-sonner';

    import { Button } from '@/components/ui/button';
    import { Input } from '@/components/ui/input';
    import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
    import { Spinner } from '@/components/ui/spinner';
    import { openDirectoryDialog, openFileDialog } from '@/services/fileDialogAdapter';
    import { useVrcxStore } from '@/stores';

    import ScreenshotAlbumDetails from './components/ScreenshotAlbumDetails.vue';

    const { t, locale } = useI18n();
    const router = useRouter();
    const key = (name) => `view.tools.screenshot_album.${name}`;
    const { currentlyDroppingFile } = storeToRefs(useVrcxStore());
    const pageSize = 36;
    const metadataSearchModes = ['player_name', 'player_id', 'world_name', 'world_id'];
    const photos = ref([]);
    const search = ref('');
    const searchMode = ref('file');
    const searchRevision = ref(0);
    const searchMatches = ref(new Set());
    const searching = ref(false);
    const searchFailed = ref(false);
    let searchQueue = Promise.resolve();
    const page = ref(1);
    const loading = ref(false);
    const loadFailed = ref(false);
    const selecting = ref(false);
    const selected = shallowReactive(new Set());
    const exporting = ref(false);
    const exportResult = ref(null);
    const preview = ref(null);
    const thumbnails = shallowReactive(new Map());
    const dateFormatter = computed(
        () => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' })
    );

    const query = computed(() => search.value.trim());
    const metadataPrompt = computed(
        () => searchMode.value !== 'file' && query.value.length > 0 && query.value.length < 3
    );
    const searchPlaceholder = computed(() =>
        searchMode.value === 'file'
            ? t(key('search'))
            : t(`dialog.screenshot_metadata.search_types.${searchMode.value}`)
    );
    const filtered = computed(() => {
        if (!query.value) return photos.value;
        if (searchMode.value !== 'file') {
            return photos.value.filter((photo) => searchMatches.value.has(photo.sourceFile));
        }
        const normalized = query.value.toLowerCase();
        return photos.value.filter((photo) => photo.fileName.toLowerCase().includes(normalized));
    });
    const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize)));
    const pagePhotos = computed(() => filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize));
    const pageSelected = computed(() => pagePhotos.value.every((photo) => selected.has(photo.id)));
    const resultsSelected = computed(() => filtered.value.every((photo) => selected.has(photo.id)));
    const previewPhotos = computed(() =>
        filtered.value.some((photo) => photo.id === preview.value?.id) ? filtered.value : photos.value
    );
    const previewIndex = computed(() => previewPhotos.value.findIndex((photo) => photo.id === preview.value?.id));
    const previousPhoto = computed(() => (previewIndex.value > 0 ? previewPhotos.value[previewIndex.value - 1] : null));
    const nextPhoto = computed(() => (previewIndex.value >= 0 ? previewPhotos.value[previewIndex.value + 1] : null));

    watch([query, searchMode], () => (page.value = 1));
    watch([query, searchMode, searchRevision, photos], ([term, mode], _previous, onCleanup) => {
        searchMatches.value = new Set();
        searchFailed.value = false;
        const modeIndex = metadataSearchModes.indexOf(mode);
        searching.value = modeIndex !== -1 && term.length >= 3;
        if (!searching.value) return;

        let current = true;
        const timer = setTimeout(() => {
            searchQueue = searchQueue.then(async () => {
                if (!current) return;
                try {
                    const matches = JSON.parse(await AppApi.FindScreenshotsBySearch(term, modeIndex));
                    if (current) searchMatches.value = new Set(matches);
                } catch {
                    if (current) searchFailed.value = true;
                } finally {
                    if (current) searching.value = false;
                }
            });
        }, 350);
        onCleanup(() => {
            current = false;
            clearTimeout(timer);
        });
    });
    watch(pageCount, (count) => (page.value = Math.min(page.value, count)));
    watch(pagePhotos, (items, _previous, onCleanup) => {
        let current = true;
        onCleanup(() => (current = false));
        thumbnails.clear();

        let index = 0;
        async function loadThumbnails() {
            while (current && index < items.length) {
                const { id } = items[index++];
                try {
                    const image = JSON.parse(await AppApi.GetScreenshotAlbumDisplay(id, false));
                    if (current && image?.url) thumbnails.set(id, image);
                } catch {
                    // Keep the placeholder when a photo is unreadable.
                }
            }
        }
        void loadThumbnails();
        void loadThumbnails();
    });

    onMounted(loadPhotos);
    onActivated(loadPhotos);

    async function loadPhotos() {
        if (loading.value) return;
        loading.value = true;
        loadFailed.value = false;
        try {
            photos.value = JSON.parse(await AppApi.ListScreenshotAlbum());
            const available = new Set(photos.value.map((photo) => photo.id));
            for (const id of selected) {
                if (!available.has(id)) selected.delete(id);
            }
        } catch {
            loadFailed.value = true;
        } finally {
            loading.value = false;
        }
    }

    async function browsePhoto() {
        try {
            const path = await openFileDialog({
                defaultPath: await AppApi.GetVRChatPhotosLocation(),
                defaultFilter: 'PNG/JPEG (*.png;*.jpg;*.jpeg)|*.png;*.jpg;*.jpeg',
                filters: [{ name: 'PNG/JPEG', extensions: ['png', 'jpg', 'jpeg'] }]
            });
            if (path) openPhotoPath(path);
        } catch {
            toast.error(t('dialog.screenshot_metadata.invalid_file'));
        }
    }

    function openDroppedPhoto(event) {
        const file = event.dataTransfer?.files?.[0];
        if (!file || event.dataTransfer.files.length !== 1) return;
        const path = currentlyDroppingFile.value;
        if (path?.split(/[\\/]/).at(-1) === file.name) openPhotoPath(path);
    }

    function openPhotoPath(sourceFile) {
        const fileName = sourceFile.split(/[\\/]/).at(-1);
        if (!/\.(png|jpe?g)$/i.test(fileName)) {
            toast.error(t('dialog.screenshot_metadata.invalid_file'));
            return;
        }
        preview.value = photos.value.find((photo) => photo.sourceFile === sourceFile) || { sourceFile, fileName };
    }

    function navigatePreview(target) {
        if (typeof target === 'string') {
            openPhotoPath(target);
        } else {
            preview.value = target;
        }
    }

    function toggleMode() {
        selecting.value = !selecting.value;
        if (!selecting.value) selected.clear();
    }

    function togglePhoto(id) {
        if (!selected.delete(id)) selected.add(id);
    }

    function togglePage() {
        const remove = pageSelected.value;
        for (const { id } of pagePhotos.value) {
            if (remove) selected.delete(id);
            else selected.add(id);
        }
    }

    function selectResults() {
        for (const { id } of filtered.value) selected.add(id);
    }

    async function openSource() {
        try {
            if (await AppApi.OpenVrcPhotosFolder()) return;
        } catch {
            // The configured directory may be unavailable.
        }
        toast.error(t('message.file.folder_missing'));
    }

    async function openDestination() {
        try {
            await AppApi.OpenFolderAndSelectItem(exportResult.value.destination, true);
        } catch {
            toast.error(t('message.file.folder_missing'));
        }
    }

    async function exportPhotos() {
        if (exporting.value || !selected.size) return;
        const ids = [...selected];
        exporting.value = true;
        try {
            const destination = await openDirectoryDialog();
            if (!destination) return;
            exportResult.value = null;
            const result = JSON.parse(await AppApi.ExportScreenshotAlbum(JSON.stringify(ids), destination));
            const failed = new Set(result.failedIds);
            for (const id of ids) {
                if (!failed.has(id)) selected.delete(id);
            }
            exportResult.value = { ...result, destination };
        } catch {
            toast.error(t(key('export_failed')));
        } finally {
            exporting.value = false;
        }
    }
</script>
