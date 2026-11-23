<template>
    <section class="@container mt-2 shrink-0 border-t px-2 pt-2 pb-1">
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
        <div v-else class="space-y-2">
            <div class="flex flex-wrap items-center gap-x-6 gap-y-3 @xl:gap-x-8">
                <div
                    class="size-40 shrink-0 rounded-full bg-muted @xl:size-44"
                    :class="{ 'cursor-pointer': pie.slices.length }"
                    :style="{ backgroundImage: pie.gradient }"
                    role="img"
                    :aria-label="t('view.charts.relationship_playtime.friend_durations')"
                    @click="selectPieSlice" />
                <div class="min-w-0 max-w-sm flex-[1_1_15rem]">
                    <dl class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-1.5 text-sm">
                        <dt class="font-semibold">{{ t('view.charts.relationship_playtime.total') }}</dt>
                        <dd class="text-right font-semibold tabular-nums">{{ timeToText(summary.total, true) }}</dd>
                        <dt class="text-muted-foreground">{{ t('view.charts.relationship_playtime.shared') }}</dt>
                        <dd class="text-right tabular-nums">{{ timeToText(summary.shared, true) }}</dd>
                        <dt class="text-muted-foreground">{{ t('view.charts.relationship_playtime.other') }}</dt>
                        <dd class="text-right tabular-nums">{{ timeToText(summary.total - summary.shared, true) }}</dd>
                    </dl>
                    <div class="mt-2 min-h-7" aria-live="polite">
                        <div
                            v-if="selectedFriend"
                            class="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-t pt-2 text-xs">
                            <span class="min-w-0 truncate font-semibold" :title="selectedFriend.displayName">
                                {{ selectedFriend.displayName }}
                            </span>
                            <span class="tabular-nums text-muted-foreground">
                                {{ timeToText(selectedFriend.time, true) }} ·
                                {{ percentFormat.format(selectedFriend.share) }}
                            </span>
                        </div>
                    </div>
                </div>
            </div>

            <div class="min-w-0">
                <p class="text-xs font-semibold">
                    {{ t('view.charts.relationship_playtime.friends', { count: summary.friends.length }) }}
                </p>
                <ul
                    v-if="summary.friends.length"
                    class="mt-0.5 flex max-h-16 flex-wrap gap-0.5 overflow-y-auto overscroll-contain p-0.5"
                    :aria-label="t('view.charts.relationship_playtime.friend_durations')">
                    <li v-for="friend in pie.slices" :key="friend.userId" class="max-w-full">
                        <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            class="h-7 max-w-full justify-start gap-1.5 rounded-full px-2 text-xs aria-pressed:bg-accent aria-pressed:text-accent-foreground"
                            :aria-pressed="selectedFriend?.userId === friend.userId"
                            :title="friend.displayName"
                            @click="toggleFriend(friend.userId)">
                            <span
                                class="size-2.5 shrink-0 rounded-full"
                                :style="{ backgroundColor: friend.color }"
                                aria-hidden="true" />
                            <span class="truncate">{{ friend.displayName }}</span>
                        </Button>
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
    const selectedFriendId = ref('');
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
    const pie = computed(() => buildFriendPie(summary.value?.friends ?? [], selectedFriendId.value));
    const selectedFriend = computed(() => pie.value.slices.find(({ userId }) => userId === selectedFriendId.value));
    const percentFormat = computed(
        () => new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 1 })
    );

    function toggleFriend(userId) {
        selectedFriendId.value = selectedFriendId.value === userId ? '' : userId;
    }

    function selectPieSlice(event) {
        const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
        if (!width || !height) return;
        const x = (event.clientX - left) / width - 0.5;
        const y = (event.clientY - top) / height - 0.5;
        const radiusSquared = x * x + y * y;
        if (radiusSquared === 0 || radiusSquared > 0.25) return;

        // Match the painted gradient, which starts at twelve o'clock and runs clockwise.
        const turn = Math.atan2(x, -y) / (2 * Math.PI);
        const position = turn < 0 ? turn + 1 : turn;
        const slice = pie.value.slices.find(({ endFraction }) => position < endFraction);
        if (slice) toggleFriend(slice.userId);
    }
</script>
