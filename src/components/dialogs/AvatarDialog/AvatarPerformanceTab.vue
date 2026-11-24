<template>
    <section class="space-y-3 px-2.5 pt-2 pb-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
            <div
                v-if="platforms.length"
                class="inline-flex gap-0.5 rounded-lg bg-muted p-0.5"
                role="group"
                :aria-label="t('dialog.avatar.info.platform')">
                <Button
                    v-for="platform in platforms"
                    :key="platform.key"
                    size="sm"
                    variant="ghost"
                    class="aria-pressed:bg-background aria-pressed:text-primary aria-pressed:shadow-xs"
                    :aria-pressed="activePlatform?.key === platform.key"
                    @click="selectedPlatform = platform.key">
                    {{ platform.label }}
                </Button>
            </div>
            <Select v-if="groups.length" v-model="referenceRank">
                <SelectTrigger size="sm" :aria-label="t(key('reference_rank'))">
                    <SelectValue />
                </SelectTrigger>
                <SelectContent>
                    <SelectItem v-for="rank in referenceRanks" :key="rank" :value="rank">{{
                        rankLabel(rank)
                    }}</SelectItem>
                </SelectContent>
            </Select>
        </div>

        <dl v-if="summary.length" class="grid grid-cols-[repeat(auto-fit,minmax(min(8rem,100%),1fr))] gap-2">
            <div v-for="item in summary" :key="item.key" class="rounded-lg border bg-card px-3 py-2">
                <dt class="text-xs text-muted-foreground">{{ t(key(item.key)) }}</dt>
                <dd class="mt-0.5 text-sm font-medium tabular-nums" :class="item.tone">{{ item.value }}</dd>
            </div>
        </dl>

        <p
            v-if="!groups.length"
            role="status"
            class="rounded-lg border border-dashed px-3 py-4 text-sm text-muted-foreground">
            {{ t(key(loading ? 'loading' : 'unavailable')) }}
        </p>
        <div v-else class="overflow-x-auto rounded-lg border bg-card">
            <table class="w-full text-sm">
                <thead class="border-b bg-muted/50 text-xs text-muted-foreground">
                    <tr>
                        <th scope="col" class="px-3 py-2 text-start font-medium">{{ t(key('metric')) }}</th>
                        <th scope="col" class="px-3 py-2 text-end font-medium">{{ t(key('value')) }}</th>
                        <th scope="col" class="px-3 py-2 text-end font-medium">
                            {{ t(key('limit'), { rank: rankLabel(referenceRank) }) }}
                        </th>
                        <th scope="col" class="px-3 py-2 text-end font-medium">{{ t(key('rating')) }}</th>
                    </tr>
                </thead>
                <tbody v-for="group in groups" :key="group.category">
                    <tr class="border-b bg-muted/35">
                        <th scope="rowgroup" colspan="4" class="px-3 py-2 text-start text-xs font-semibold">
                            {{ t(key(group.category)) }}
                        </th>
                    </tr>
                    <tr v-for="row in group.rows" :key="row.key" class="border-b border-border/60 last:border-b-0">
                        <th scope="row" class="px-3 py-1.5 text-start font-normal">
                            {{ t(key(`metrics.${row.key}`)) }}
                        </th>
                        <td class="px-3 py-1.5 text-end whitespace-nowrap tabular-nums">
                            {{ formatValue(row.value, row.type) }}
                        </td>
                        <td class="px-3 py-1.5 text-end whitespace-nowrap tabular-nums text-muted-foreground">
                            {{ formatValue(row.limit, row.type) }}
                        </td>
                        <td class="px-3 py-1.5 text-end whitespace-nowrap" :class="rankTone[row.rank]">
                            {{ row.rank ? rankLabel(row.rank) : '—' }}
                        </td>
                    </tr>
                </tbody>
            </table>
        </div>
        <Button v-if="groups.length" variant="link" size="sm" class="h-auto min-h-0 px-0" @click="openLimits">
            {{ t(key('official_limits')) }}
            <ExternalLink />
        </Button>
    </section>
</template>

<script setup>
    import { ExternalLink } from 'lucide-vue-next';
    import { computed, ref } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { Button } from '@/components/ui/button';
    import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
    import { openExternalLink } from '@/shared/utils';
    import {
        avatarPerformanceGroups,
        avatarPerformancePlatforms,
        megabytes,
        performanceRankName,
        performanceRanks
    } from './avatarPerformance';

    const props = defineProps({
        analysis: { type: Object, required: true },
        platformInfo: { type: Object, required: true },
        loading: Boolean
    });
    const { t, locale } = useI18n();
    const key = (name) => `dialog.avatar.performance.${name}`;
    const rankLabel = (rank) => t(`dialog.avatar.tags.performanceRating.${rank}`);
    const referenceRanks = performanceRanks.slice(0, -1);
    const referenceRank = ref('Good');
    const selectedPlatform = ref('');
    const rankTone = {
        Excellent: 'text-green-700 dark:text-green-300',
        Good: 'text-green-700 dark:text-green-300',
        Medium: 'text-amber-700 dark:text-amber-300',
        Poor: 'text-orange-700 dark:text-orange-300',
        VeryPoor: 'text-destructive'
    };
    const numberFormat = computed(() => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 2 }));
    const platforms = computed(() =>
        avatarPerformancePlatforms.filter(
            ({ key, bundle }) => props.platformInfo[key]?.platform === bundle || props.analysis[bundle]
        )
    );
    const activePlatform = computed(
        () => platforms.value.find(({ key }) => selectedPlatform.value === key) ?? platforms.value[0]
    );
    const bundle = computed(() => props.analysis[activePlatform.value?.bundle]);
    const groups = computed(() =>
        avatarPerformanceGroups(bundle.value?.avatarStats, activePlatform.value?.key, referenceRank.value)
    );
    const summary = computed(() => {
        const rank =
            performanceRankName(bundle.value?.performanceRating) ||
            performanceRankName(props.platformInfo[activePlatform.value?.key]?.performanceRating);
        const fileSize = megabytes(bundle.value?.fileSize);
        const uncompressedSize = megabytes(bundle.value?.uncompressedSize);
        const items = [];
        if (rank) items.push({ key: 'overall', value: rankLabel(rank), tone: rankTone[rank] });
        if (fileSize !== null) items.push({ key: 'download_size', value: formatValue(fileSize, 'memory') });
        if (uncompressedSize !== null)
            items.push({ key: 'uncompressed_size', value: formatValue(uncompressedSize, 'memory') });
        return items;
    });

    function formatValue(value, type) {
        if (value == null) return '—';
        if (type === 'boolean') return t(key(value ? 'enabled' : 'disabled'));
        if (type === 'bounds') return `${value.map((size) => numberFormat.value.format(size)).join(' × ')} m`;
        const formatted = numberFormat.value.format(value);
        return type === 'memory' ? `${formatted} MB` : formatted;
    }

    function openLimits() {
        openExternalLink('https://creators.vrchat.com/avatars/avatar-performance-ranking-system/');
    }
</script>
