<template>
    <section class="@container mt-1 shrink-0 rounded-xl border bg-card px-3 py-2.5 text-card-foreground">
        <header class="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
            <h2 class="text-sm font-semibold">{{ t('view.charts.relationship_playtime.title') }}</h2>
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <p class="text-xs tabular-nums text-muted-foreground">
                    {{ range.from === range.to ? range.from : `${range.from} — ${range.to}` }} · UTC
                </p>
                <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    :model-value="rangeMode"
                    :aria-label="t('view.charts.relationship_playtime.title')"
                    @update:model-value="setRangeMode">
                    <ToggleGroupItem value="timeline" class="h-7 text-xs">
                        {{ t('view.charts.relationship_playtime.follow_timeline') }}
                    </ToggleGroupItem>
                    <ToggleGroupItem value="custom" class="h-7 text-xs">
                        {{ t('view.charts.relationship_playtime.custom_range') }}
                    </ToggleGroupItem>
                </ToggleGroup>
            </div>
        </header>

        <form
            v-if="rangeMode === 'custom'"
            class="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 border-b pb-2 text-xs"
            @submit.prevent="applyCustomRange">
            <label class="flex items-center gap-1.5">
                {{ t('view.charts.relationship_playtime.start_date') }}
                <Input
                    v-model="draftRange.from"
                    type="date"
                    required
                    :max="today"
                    class="h-7 min-h-7 w-36 px-1.5 py-0 text-xs md:text-xs dark:[color-scheme:dark]" />
            </label>
            <label class="flex items-center gap-1.5">
                {{ t('view.charts.relationship_playtime.end_date') }}
                <Input
                    v-model="draftRange.to"
                    type="date"
                    required
                    :max="today"
                    class="h-7 min-h-7 w-36 px-1.5 py-0 text-xs md:text-xs dark:[color-scheme:dark]" />
            </label>
            <Button type="submit" size="sm" class="h-7 text-xs" :disabled="!canApplyCustomRange">
                {{ t('common.actions.confirm') }}
            </Button>
            <p v-if="draftRange.from && draftRange.to && !canApplyCustomRange" class="text-destructive" role="status">
                {{ t('view.charts.relationship_playtime.invalid_range') }}
            </p>
        </form>

        <p v-if="!summary" class="py-3 text-sm text-muted-foreground" role="status">
            {{ t('view.charts.relationship_playtime.load_failed') }}
        </p>
        <div v-else class="grid gap-3 @xl:grid-cols-[minmax(0,23rem)_minmax(0,1fr)]">
            <div class="flex min-w-0 items-center gap-3">
                <div
                    class="size-21 shrink-0 rounded-full bg-muted"
                    :style="{ backgroundImage: pie.gradient }"
                    role="img"
                    :aria-label="t('view.charts.relationship_playtime.friend_durations')" />
                <dl class="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1 text-xs">
                    <dt class="font-semibold">{{ t('view.charts.relationship_playtime.total') }}</dt>
                    <dd class="text-right font-semibold tabular-nums">{{ timeToText(summary.total, true) }}</dd>
                    <dt class="text-muted-foreground">{{ t('view.charts.relationship_playtime.shared') }}</dt>
                    <dd class="text-right tabular-nums">{{ timeToText(summary.shared, true) }}</dd>
                    <dt class="text-muted-foreground">{{ t('view.charts.relationship_playtime.other') }}</dt>
                    <dd class="text-right tabular-nums">{{ timeToText(summary.total - summary.shared, true) }}</dd>
                </dl>
            </div>

            <div class="min-w-0 border-t pt-2 @xl:border-t-0 @xl:border-s @xl:ps-3 @xl:pt-0">
                <p class="text-xs font-semibold">
                    {{ t('view.charts.relationship_playtime.friends', { count: summary.friends.length }) }}
                </p>
                <ul
                    v-if="summary.friends.length"
                    class="mt-1 max-h-18 divide-y overflow-y-auto overscroll-contain pr-1"
                    :tabindex="summary.friends.length > 3 ? 0 : undefined"
                    :aria-label="t('view.charts.relationship_playtime.friend_durations')">
                    <li
                        v-for="friend in pie.slices"
                        :key="friend.userId"
                        class="grid grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-2 py-0.5 text-xs">
                        <span class="flex min-w-0 items-center gap-1.5">
                            <span
                                class="size-2 shrink-0 rounded-full"
                                :style="{ backgroundColor: friend.color }"
                                aria-hidden="true" />
                            <span class="truncate" :title="friend.displayName">{{ friend.displayName }}</span>
                        </span>
                        <span class="shrink-0 tabular-nums text-muted-foreground">
                            {{ timeToText(friend.time, true) }}
                        </span>
                        <span class="w-[8ch] text-right tabular-nums text-muted-foreground">
                            {{ percentFormat.format(friend.share) }}
                        </span>
                    </li>
                </ul>
                <p v-else class="mt-1 text-xs text-muted-foreground">
                    {{ t('view.charts.relationship_playtime.no_friends') }}
                </p>
            </div>
        </div>
    </section>
</template>

<script setup>
    import { computed, ref, shallowRef } from 'vue';
    import { useI18n } from 'vue-i18n';

    import { Button } from '@/components/ui/button';
    import { Input } from '@/components/ui/input';
    import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

    import { timeToText } from '../../../shared/utils/base/format';
    import { buildFriendPie, getTimelinePlaytimeRange, summarizeTimelinePlaytime } from './relationshipPlaytime';

    const props = defineProps({
        timelineRange: { type: Object, required: true },
        data: { type: Object, default: null },
        friends: { type: Map, required: true }
    });
    const { locale, t } = useI18n();
    const rangeMode = ref('timeline');
    const customRange = shallowRef(null);
    const draftRange = ref({ from: '', to: '' });
    const today = ref(getTimelinePlaytimeRange().to);
    const range = computed(() => (rangeMode.value === 'custom' ? customRange.value : props.timelineRange));
    const canApplyCustomRange = computed(() => {
        const { from, to } = draftRange.value;
        return Boolean(from && to && from <= to && to <= today.value);
    });

    function setRangeMode(mode) {
        if (mode === 'custom') {
            today.value = getTimelinePlaytimeRange().to;
            customRange.value ??= { ...props.timelineRange };
            draftRange.value = { ...customRange.value };
        }
        rangeMode.value = mode;
    }

    function applyCustomRange() {
        if (canApplyCustomRange.value) customRange.value = { ...draftRange.value };
    }

    const summary = computed(() => {
        const data = props.data;
        return data && summarizeTimelinePlaytime(data.own, data.periodsByUser, props.friends, range.value);
    });
    const pie = computed(() => buildFriendPie(summary.value?.friends ?? []));
    const percentFormat = computed(
        () => new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 1 })
    );
</script>
