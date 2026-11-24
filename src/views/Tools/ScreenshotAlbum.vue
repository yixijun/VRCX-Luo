<template>
    <div class="x-container flex flex-col gap-4">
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
                <Input v-model="search" class="pl-9" :placeholder="t(key('search'))" :aria-label="t(key('search'))" />
            </div>
            <Button variant="outline" size="sm" :disabled="loading || exporting" @click="loadPhotos">
                <RefreshCw />
                {{ t(key('refresh')) }}
            </Button>
            <Button variant="outline" size="sm" @click="openSource">
                <FolderOpen />
                {{ t(key('source')) }}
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
        <div v-if="loading" role="status" class="flex items-center gap-2 px-2 py-4 text-sm text-muted-foreground">
            <Spinner />
            {{ t(key('loading')) }}
        </div>
        <p
            v-else-if="!pagePhotos.length && !loadFailed"
            class="rounded-lg border py-10 text-center text-sm text-muted-foreground">
            {{ t(key(search.trim() ? 'no_matches' : 'empty')) }}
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
                <div class="grid aspect-video place-items-center bg-muted">
                    <img
                        v-if="thumbnails.get(photo.id)"
                        :src="thumbnails.get(photo.id)"
                        alt=""
                        decoding="async"
                        class="size-full object-cover" />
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

        <Dialog :open="Boolean(preview)" @update:open="!$event && (preview = null)">
            <DialogContent class="sm:max-w-4xl">
                <DialogHeader>
                    <DialogTitle class="break-all pr-8">{{ preview?.fileName }}</DialogTitle>
                    <DialogDescription v-if="preview">
                        {{ dateFormatter.format(new Date(preview.modifiedUtc)) }}
                    </DialogDescription>
                </DialogHeader>
                <img
                    v-if="previewUrl"
                    :src="previewUrl"
                    :alt="preview?.fileName"
                    class="max-h-[70vh] w-full rounded-md bg-muted object-contain" />
                <div v-else class="grid min-h-44 place-items-center rounded-md bg-muted">
                    <span v-if="previewFailed" role="status" class="text-sm text-muted-foreground">{{
                        t(key('preview_failed'))
                    }}</span>
                    <Spinner v-else :aria-label="t(key('loading'))" />
                </div>
            </DialogContent>
        </Dialog>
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
        Image,
        ListChecks,
        RefreshCw,
        Search
    } from 'lucide-vue-next';
    import { computed, onActivated, onMounted, ref, shallowReactive, watch } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { useRouter } from 'vue-router';
    import { toast } from 'vue-sonner';

    import { Button } from '@/components/ui/button';
    import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
    import { Input } from '@/components/ui/input';
    import { Spinner } from '@/components/ui/spinner';
    import { openDirectoryDialog } from '@/services/fileDialogAdapter';

    const { t, locale } = useI18n();
    const router = useRouter();
    const key = (name) => `view.tools.screenshot_album.${name}`;
    const pageSize = 36;
    const photos = ref([]);
    const search = ref('');
    const page = ref(1);
    const loading = ref(false);
    const loadFailed = ref(false);
    const selecting = ref(false);
    const selected = shallowReactive(new Set());
    const exporting = ref(false);
    const exportResult = ref(null);
    const preview = ref(null);
    const previewUrl = ref('');
    const previewFailed = ref(false);
    const thumbnails = shallowReactive(new Map());
    const dateFormatter = computed(
        () => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' })
    );

    const filtered = computed(() => {
        const query = search.value.trim().toLowerCase();
        return query ? photos.value.filter((photo) => photo.fileName.toLowerCase().includes(query)) : photos.value;
    });
    const pageCount = computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize)));
    const pagePhotos = computed(() => filtered.value.slice((page.value - 1) * pageSize, page.value * pageSize));
    const pageSelected = computed(() => pagePhotos.value.every((photo) => selected.has(photo.id)));
    const resultsSelected = computed(() => filtered.value.every((photo) => selected.has(photo.id)));

    watch(search, () => (page.value = 1));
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
                    const url = await AppApi.GetScreenshotAlbumPreview(id, false);
                    if (current) thumbnails.set(id, url);
                } catch {
                    // Keep the placeholder when a photo is unreadable.
                }
            }
        }
        void loadThumbnails();
        void loadThumbnails();
    });

    watch(preview, async (photo, _previous, onCleanup) => {
        let current = true;
        onCleanup(() => (current = false));
        previewUrl.value = '';
        previewFailed.value = false;
        if (!photo) return;
        try {
            const url = await AppApi.GetScreenshotAlbumPreview(photo.id, true);
            if (current) previewUrl.value = url;
        } catch {
            if (current) previewFailed.value = true;
        }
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
