<template>
    <div ref="albumElement" class="x-container flex flex-col gap-4" @dragover.prevent @drop.prevent="openDroppedPhoto">
        <header class="flex flex-wrap items-center gap-3">
            <Button variant="ghost" size="sm" @click="router.push({ name: 'tools' })">
                <ArrowLeft />
                {{ t('nav_tooltip.tools') }}
            </Button>
            <h1 class="header">{{ t('view.tools.pictures.screenshot_album') }}</h1>
        </header>

        <div class="rounded-xl border border-border/80 bg-card">
            <div class="flex flex-wrap items-center gap-2.5 px-3 py-2.5">
                <InputGroupSearch
                    v-model="search"
                    class="max-w-md flex-[1_1_16rem] bg-background/60 shadow-none"
                    input-class="min-w-0"
                    :clearable="false"
                    :placeholder="searchPlaceholder"
                    :aria-label="searchPlaceholder">
                    <template #trailing>
                        <Select v-model="searchMode">
                            <SelectTrigger
                                size="sm"
                                class="min-h-7! max-w-32 rounded-sm rounded-s-none border-0 border-s border-border/70 bg-transparent px-2 py-0 text-muted-foreground shadow-none hover:bg-accent hover:text-accent-foreground dark:bg-transparent"
                                :aria-label="t('dialog.screenshot_metadata.search_type_placeholder')">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="file">{{ t(key('file_name')) }}</SelectItem>
                                <SelectItem v-for="mode in metadataSearchModes" :key="mode" :value="mode">
                                    {{ t(`dialog.screenshot_metadata.search_types.${mode}`) }}
                                </SelectItem>
                            </SelectContent>
                        </Select>
                    </template>
                </InputGroupSearch>
                <div class="ms-auto flex items-center gap-1">
                    <Button
                        variant="ghost"
                        size="icon"
                        class="text-muted-foreground"
                        :aria-label="t(key('refresh'))"
                        :title="t(key('refresh'))"
                        :disabled="loading || exporting"
                        @click="loadPhotos">
                        <RefreshCw />
                    </Button>
                    <DropdownMenu>
                        <DropdownMenuTrigger as-child>
                            <Button
                                variant="ghost"
                                size="icon"
                                class="text-muted-foreground"
                                :aria-label="t(key('album_actions'))"
                                :title="t(key('album_actions'))">
                                <Ellipsis />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" :side-offset="6" class="min-w-40">
                            <DropdownMenuItem @select="openSource">
                                <FolderOpen />
                                {{ t(key('source')) }}
                            </DropdownMenuItem>
                            <DropdownMenuItem @select="browsePhoto">
                                <FolderSearch />
                                {{ t('dialog.screenshot_metadata.browse') }}
                            </DropdownMenuItem>
                            <DropdownMenuItem
                                :disabled="!photos.length || exporting"
                                @select="preview = orderedPhotos[0]">
                                <Image />
                                {{ t(key('latest_photo')) }}
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    <Button
                        class="ms-1"
                        :variant="selecting ? 'default' : 'outline'"
                        :aria-pressed="selecting"
                        :disabled="exporting || (!photos.length && !selecting)"
                        @click="toggleMode">
                        <ListChecks />
                        {{ t(key('select')) }}
                    </Button>
                </div>
            </div>

            <div class="flex flex-wrap items-center gap-x-2.5 gap-y-2 border-t border-border/60 px-3 py-2">
                <div
                    class="inline-flex items-center gap-0.5 rounded-lg bg-muted p-0.5"
                    role="group"
                    :aria-label="t(key('view_mode'))">
                    <Button
                        variant="ghost"
                        size="sm"
                        class="text-muted-foreground aria-pressed:bg-background aria-pressed:text-primary aria-pressed:shadow-xs"
                        :aria-pressed="viewMode === 'grid'"
                        @click="viewMode = 'grid'">
                        <LayoutGrid />
                        {{ t(key('grid')) }}
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        class="text-muted-foreground aria-pressed:bg-background aria-pressed:text-primary aria-pressed:shadow-xs"
                        :aria-pressed="viewMode === 'timeline'"
                        @click="viewMode = 'timeline'">
                        <CalendarDays />
                        {{ t(key('timeline')) }}
                    </Button>
                </div>
                <Button
                    variant="ghost"
                    size="sm"
                    class="text-muted-foreground aria-pressed:bg-primary/10 aria-pressed:text-primary aria-pressed:[&_svg]:fill-current"
                    :aria-pressed="starredOnly"
                    @click="starredOnly = !starredOnly">
                    <Star />
                    {{ t(key('starred_only')) }}
                </Button>
                <Select
                    v-if="viewMode === 'timeline' && months.size"
                    :model-value="''"
                    @update:model-value="jumpToMonth">
                    <SelectTrigger size="sm" class="bg-transparent shadow-none" :aria-label="t(key('jump_month'))">
                        <SelectValue :placeholder="t(key('jump_month'))" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem v-for="month in months.keys()" :key="month" :value="month">
                            {{ monthFormatter.format(new Date(`${month}-01T12:00:00`)) }}
                        </SelectItem>
                    </SelectContent>
                </Select>
                <Button v-if="missing.length" class="ms-auto" variant="ghost" size="sm" @click="showMissing = true">
                    {{ t(key('missing_stars'), { count: missing.length }) }}
                </Button>
            </div>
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
            <Button variant="ghost" size="sm" :disabled="!selected.size || exporting" @click="clearSelection">
                {{ t('view.favorite.clear') }}
            </Button>
            <Button
                class="ml-auto"
                variant="outline"
                size="sm"
                :disabled="!selected.size || exporting || loading"
                @click="exportPhotos('folder')">
                <Spinner v-if="exporting && !zipProgress" />
                <Download v-else />
                {{ t(key('export_folder')) }}
            </Button>
            <Button size="sm" :disabled="!selected.size || exporting || loading" @click="exportPhotos('zip')">
                <FileArchive />
                {{ t(key('export_zip')) }}
            </Button>
        </div>

        <div v-if="zipProgress" class="space-y-2 rounded-lg border p-3">
            <p role="status" class="text-sm tabular-nums">
                {{ t(key('zip_progress'), zipProgress) }}
            </p>
            <Progress
                :model-value="Math.round((zipProgress.processed / zipProgress.total) * 100)"
                :aria-label="t(key('export_zip'))" />
        </div>

        <div v-if="exportResult" class="flex flex-wrap items-center justify-between gap-2 rounded-lg border p-2 px-3">
            <div class="min-w-0">
                <p role="status" class="text-sm">
                    {{
                        t(key('export_result'), {
                            exported: exportResult.exported,
                            failed: exportResult.failedIds.length
                        })
                    }}
                </p>
                <p v-if="exportResult.archivePath" class="break-all text-xs text-muted-foreground">
                    {{ exportResult.archivePath.split(/[\\/]/).at(-1) }}
                </p>
            </div>
            <Button v-if="exportResult.exported" variant="outline" size="sm" @click="openDestination">
                <FolderOpen />
                {{ t(key('destination')) }}
            </Button>
            <details v-if="exportResult.failedIds.length" class="w-full text-xs text-muted-foreground">
                <summary class="cursor-pointer">{{ t(key('export_failures')) }}</summary>
                <ul class="mt-2 max-h-28 space-y-1 overflow-y-auto break-all">
                    <li v-for="id in exportResult.failedIds" :key="id">{{ id }}</li>
                </ul>
            </details>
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
            {{
                t(
                    key(
                        metadataPrompt
                            ? 'search_min_length'
                            : search.trim()
                              ? 'no_matches'
                              : starredOnly
                                ? 'no_starred'
                                : 'empty'
                    )
                )
            }}
        </p>
        <section v-for="group in photoGroups" :key="group.day" :data-album-day="group.day" class="space-y-2">
            <h2 v-if="viewMode === 'timeline'" class="border-b pb-1.5 text-sm font-semibold">
                {{ group.day ? dayFormatter.format(new Date(`${group.day}T12:00:00`)) : t(key('unknown_date')) }}
            </h2>
            <div class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,190px),1fr))] gap-3">
                <ScreenshotAlbumCard
                    v-for="photo in group.photos"
                    :key="photo.id"
                    :file-name="photo.fileName"
                    :date="formatPhotoDate(photo)"
                    :thumbnail="thumbnails.get(photo.id)"
                    :selecting="selecting"
                    :selected="selected.has(photo.id)"
                    :disabled="exporting"
                    :starred="starred.has(photo.id)"
                    :star-disabled="favoritesBusy"
                    :star-label="t(key(starred.has(photo.id) ? 'unstar_photo' : 'star_photo'))"
                    @activate="selecting ? togglePhoto(photo.id) : (preview = photo)"
                    @toggle-star="setFavorite(photo.id, !starred.has(photo.id))" />
            </div>
        </section>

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
            :starred="starred.has(preview.id)"
            :star-disabled="favoritesBusy"
            :metadata-date="metadataDates.get(preview.id)"
            @close="preview = null"
            @navigate="navigatePreview"
            @toggle-star="setFavorite(preview.id, !starred.has(preview.id))"
            @metadata-date="applyMetadataDate"
            @metadata-changed="handleMetadataChange" />

        <Dialog v-model:open="showMissing">
            <DialogContent class="sm:max-w-xl">
                <DialogHeader>
                    <DialogTitle>{{ t(key('missing_stars'), { count: missing.length }) }}</DialogTitle>
                    <DialogDescription>{{ t(key('resolve_description')) }}</DialogDescription>
                </DialogHeader>
                <ul class="max-h-80 divide-y overflow-y-auto text-sm">
                    <li v-for="item in missing" :key="item.id" class="space-y-2 py-2">
                        <p class="break-all font-medium">{{ item.id }}</p>
                        <div v-if="item.candidates.length" class="flex items-center gap-2">
                            <Select
                                :model-value="relinkChoices.get(item.id)"
                                @update:model-value="(value) => relinkChoices.set(item.id, value)">
                                <SelectTrigger class="min-w-0 flex-1" :aria-label="t(key('choose_match'))">
                                    <SelectValue :placeholder="t(key('choose_match'))" />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem
                                        v-for="candidate in item.candidates"
                                        :key="candidate"
                                        :value="candidate">
                                        {{ candidate }}
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                            <Button
                                variant="outline"
                                size="sm"
                                :disabled="favoritesBusy || !relinkChoices.get(item.id)"
                                @click="relinkFavorite(item.id, relinkChoices.get(item.id))">
                                {{ t(key('relink')) }}
                            </Button>
                        </div>
                        <p v-else class="text-muted-foreground">{{ t(key('no_match_to_relink')) }}</p>
                    </li>
                </ul>
            </DialogContent>
        </Dialog>
    </div>
</template>

<script setup>
    import {
        ArrowLeft,
        CalendarDays,
        ChevronLeft,
        ChevronRight,
        Download,
        Ellipsis,
        FileArchive,
        FolderOpen,
        FolderSearch,
        Image,
        LayoutGrid,
        ListChecks,
        RefreshCw,
        Star
    } from 'lucide-vue-next';
    import { storeToRefs } from 'pinia';
    import { computed, nextTick, onActivated, onMounted, onScopeDispose, ref, shallowReactive, watch } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { useRouter } from 'vue-router';
    import { toast } from 'vue-sonner';

    import { Button } from '@/components/ui/button';
    import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
    import {
        DropdownMenu,
        DropdownMenuContent,
        DropdownMenuItem,
        DropdownMenuTrigger
    } from '@/components/ui/dropdown-menu';
    import { InputGroupSearch } from '@/components/ui/input-group';
    import { Progress } from '@/components/ui/progress';
    import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
    import { Spinner } from '@/components/ui/spinner';
    import { openDirectoryDialog, openFileDialog } from '@/services/fileDialogAdapter';
    import { useVrcxStore } from '@/stores';

    import ScreenshotAlbumCard from './components/ScreenshotAlbumCard.vue';
    import ScreenshotAlbumDetails from './components/ScreenshotAlbumDetails.vue';
    import { screenshotCaptureTime, screenshotDayKey, screenshotFileTime } from './screenshotAlbumDates';
    import { useScreenshotAlbumFavorites } from './useScreenshotAlbumFavorites';

    const { t, locale } = useI18n();
    const router = useRouter();
    const key = (name) => `view.tools.screenshot_album.${name}`;
    const { currentlyDroppingFile } = storeToRefs(useVrcxStore());
    const pageSize = 36;
    const metadataSearchModes = ['player_name', 'player_id', 'world_name', 'world_id'];
    const photos = ref([]);
    const albumElement = ref(null);
    const viewMode = ref('grid');
    const starredOnly = ref(false);
    const showMissing = ref(false);
    const relinkChoices = shallowReactive(new Map());
    const { starred, missing, favoritesBusy, refreshFavorites, setFavorite, relinkFavorite } =
        useScreenshotAlbumFavorites(() => toast.error(t(key('favorites_failed'))));
    const metadataDates = shallowReactive(new Map());
    let loadRevision = 0;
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
    const retainedFailures = new Set();
    const exporting = ref(false);
    const exportResult = ref(null);
    const zipProgress = ref(null);
    let stopZipPolling;
    const preview = ref(null);
    const thumbnails = shallowReactive(new Map());
    const dateFormatter = computed(
        () => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' })
    );
    const timeFormatter = computed(() => new Intl.DateTimeFormat(locale.value, { timeStyle: 'short' }));
    const dayFormatter = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'full' }));
    const monthFormatter = computed(() => new Intl.DateTimeFormat(locale.value, { year: 'numeric', month: 'long' }));
    const captureTimes = computed(
        () =>
            new Map(photos.value.map((photo) => [photo.id, screenshotCaptureTime(photo, metadataDates.get(photo.id))]))
    );
    const timeOf = (photo) => captureTimes.value.get(photo.id);
    const orderedPhotos = computed(() =>
        photos.value.toSorted((first, second) => (timeOf(second) ?? 0) - (timeOf(first) ?? 0))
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
        const items = starredOnly.value
            ? orderedPhotos.value.filter((photo) => starred.value.has(photo.id))
            : orderedPhotos.value;
        if (!query.value) return items;
        if (searchMode.value !== 'file') {
            return items.filter((photo) => searchMatches.value.has(photo.sourceFile));
        }
        const normalized = query.value.toLowerCase();
        return items.filter((photo) => photo.fileName.toLowerCase().includes(normalized));
    });
    const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize)));
    const pagePhotos = computed(() => filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize));
    const photoGroups = computed(() => {
        if (viewMode.value === 'grid') return [{ day: '', photos: pagePhotos.value }];
        const grouped = Map.groupBy(pagePhotos.value, (photo) => screenshotDayKey(timeOf(photo)));
        return [...grouped].map(([day, photos]) => ({ day, photos }));
    });
    const months = computed(() => {
        const firstPages = new Map();
        filtered.value.forEach((photo, index) => {
            const day = screenshotDayKey(timeOf(photo));
            const month = day.slice(0, 7);
            if (month && !firstPages.has(month)) firstPages.set(month, { day, page: Math.floor(index / pageSize) + 1 });
        });
        return firstPages;
    });
    const pageSelected = computed(() => pagePhotos.value.every((photo) => selected.has(photo.id)));
    const resultsSelected = computed(() => filtered.value.every((photo) => selected.has(photo.id)));
    const previewPhotos = computed(() =>
        filtered.value.some((photo) => photo.id === preview.value?.id) ? filtered.value : orderedPhotos.value
    );
    const previewIndex = computed(() => previewPhotos.value.findIndex((photo) => photo.id === preview.value?.id));
    const previousPhoto = computed(() => (previewIndex.value > 0 ? previewPhotos.value[previewIndex.value - 1] : null));
    const nextPhoto = computed(() => (previewIndex.value >= 0 ? previewPhotos.value[previewIndex.value + 1] : null));

    watch([query, searchMode, starredOnly], () => (page.value = 1));
    watch(missing, (items) => {
        if (!items.length) showMissing.value = false;
    });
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
    onScopeDispose(() => loadRevision++);
    onScopeDispose(() => stopZipPolling?.());

    async function loadPhotos() {
        if (loading.value) return;
        loading.value = true;
        loadFailed.value = false;
        try {
            photos.value = JSON.parse(await AppApi.ListScreenshotAlbum());
            const revision = ++loadRevision;
            void loadMetadataDates(photos.value, revision);
            void refreshFavorites();
            const available = new Set(photos.value.map((photo) => photo.id));
            for (const id of selected) {
                if (!available.has(id) && !retainedFailures.has(id)) selected.delete(id);
            }
        } catch {
            loadFailed.value = true;
        } finally {
            loading.value = false;
        }
    }

    async function loadMetadataDates(items, revision) {
        const ids = items
            .filter((photo) => /\.png$/i.test(photo.fileName) && !Number.isFinite(screenshotFileTime(photo.fileName)))
            .map((photo) => photo.id);
        const found = new Map();
        for (let index = 0; index < ids.length && revision === loadRevision; index += 48) {
            try {
                const batch = JSON.parse(
                    await AppApi.GetScreenshotAlbumDates(JSON.stringify(ids.slice(index, index + 48)))
                );
                for (const [id, date] of Object.entries(batch)) found.set(id, date);
            } catch {
                // File modification dates remain visible.
            }
        }
        if (revision !== loadRevision) return;
        for (const id of ids) {
            if (found.has(id)) metadataDates.set(id, found.get(id));
            else metadataDates.delete(id);
        }
    }

    function applyMetadataDate(id, date) {
        if (!id) return;
        if (date) metadataDates.set(id, date);
        else metadataDates.delete(id);
    }

    function handleMetadataChange(id) {
        searchRevision.value++;
        if (id) {
            metadataDates.delete(id);
            void loadMetadataDates(photos.value, ++loadRevision);
        }
        if (starred.value.has(id)) void setFavorite(id, true);
    }

    function formatPhotoDate(photo) {
        const time = timeOf(photo);
        const formatter = viewMode.value === 'timeline' ? timeFormatter.value : dateFormatter.value;
        return Number.isFinite(time) ? formatter.format(time) : '';
    }

    async function jumpToMonth(month) {
        const target = months.value.get(month);
        if (!target) return;
        page.value = target.page;
        await nextTick();
        albumElement.value?.querySelector(`[data-album-day="${target.day}"]`)?.scrollIntoView?.({ block: 'start' });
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
        if (!selecting.value) clearSelection();
    }

    function clearSelection() {
        selected.clear();
        retainedFailures.clear();
    }

    function togglePhoto(id) {
        if (selected.delete(id)) retainedFailures.delete(id);
        else selected.add(id);
    }

    function togglePage() {
        const remove = pageSelected.value;
        for (const { id } of pagePhotos.value) {
            if (remove) {
                selected.delete(id);
                retainedFailures.delete(id);
            } else selected.add(id);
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
            const { archivePath, destination } = exportResult.value;
            if (archivePath) await AppApi.OpenFolderAndSelectItem(archivePath);
            else await AppApi.OpenFolderAndSelectItem(destination, true);
        } catch {
            toast.error(t('message.file.folder_missing'));
        }
    }

    function watchZipProgress(jobId, total) {
        zipProgress.value = { processed: 0, total };
        let active = true;
        let reading = false;
        const timer = setInterval(async () => {
            if (!active || reading) return;
            reading = true;
            try {
                const processed = await AppApi.GetScreenshotAlbumZipProgress(jobId);
                if (active && processed >= 0) zipProgress.value = { processed: Math.min(processed, total), total };
            } catch {
                // Archive completion is reported by the export request itself.
            } finally {
                reading = false;
            }
        }, 250);
        stopZipPolling = () => {
            active = false;
            clearInterval(timer);
        };
    }

    function createZipJobId() {
        if (crypto.randomUUID) return crypto.randomUUID();
        const bytes = crypto.getRandomValues(new Uint8Array(16));
        const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }

    async function exportPhotos(mode) {
        if (exporting.value || !selected.size) return;
        const ids = [...selected];
        exporting.value = true;
        let started = false;
        try {
            const destination = await openDirectoryDialog();
            if (!destination) return;
            exportResult.value = null;
            const payload = JSON.stringify(ids);
            started = true;
            let response;
            if (mode === 'zip') {
                const jobId = createZipJobId();
                watchZipProgress(jobId, ids.length);
                response = await AppApi.ExportScreenshotAlbumZip(payload, destination, jobId);
            } else {
                response = await AppApi.ExportScreenshotAlbum(payload, destination);
            }
            const result = JSON.parse(response);
            const failed = new Set(result.failedIds);
            retainedFailures.clear();
            for (const id of ids) {
                if (failed.has(id)) {
                    retainedFailures.add(id);
                    selected.add(id);
                } else {
                    selected.delete(id);
                }
            }
            exportResult.value = { ...result, destination };
        } catch {
            if (started) {
                for (const id of ids) {
                    retainedFailures.add(id);
                    selected.add(id);
                }
            }
            toast.error(t(key('export_failed')));
        } finally {
            stopZipPolling?.();
            stopZipPolling = undefined;
            zipProgress.value = null;
            exporting.value = false;
        }
    }
</script>
