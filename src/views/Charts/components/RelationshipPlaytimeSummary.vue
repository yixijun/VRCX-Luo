<template>
    <section class="@container mt-1 shrink-0 rounded-xl border bg-card px-3 py-2.5 text-card-foreground">
        <header class="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5">
            <h2 class="text-sm font-semibold">{{ t('view.charts.relationship_playtime.title') }}</h2>
            <p class="text-xs tabular-nums text-muted-foreground">
                {{ range.from === range.to ? range.from : `${range.from} — ${range.to}` }} · UTC
            </p>
        </header>

        <p v-if="!summary" class="py-3 text-sm text-muted-foreground" role="status">
            {{ t('view.charts.relationship_playtime.load_failed') }}
        </p>
        <div v-else class="grid gap-3 @xl:grid-cols-[minmax(0,23rem)_minmax(0,1fr)]">
            <div class="flex min-w-0 items-center gap-3">
                <div
                    class="playtime-ring grid size-17 shrink-0 place-items-center rounded-full p-1.5"
                    :style="{ '--shared-arc': `${sharedRatio * 100}%` }"
                    role="img"
                    :aria-label="t('view.charts.relationship_playtime.shared_share', { percent })">
                    <span
                        class="grid size-full place-items-center rounded-full bg-card text-xs font-semibold tabular-nums">
                        {{ percent }}
                    </span>
                </div>
                <dl class="grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-1 text-xs">
                    <dt class="font-semibold">{{ t('view.charts.relationship_playtime.total') }}</dt>
                    <dd class="text-right font-semibold tabular-nums">{{ timeToText(summary.total, true) }}</dd>
                    <dt class="flex items-center gap-1.5 text-muted-foreground">
                        <span class="size-2 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                        {{ t('view.charts.relationship_playtime.shared') }}
                    </dt>
                    <dd class="text-right tabular-nums">{{ timeToText(summary.shared, true) }}</dd>
                    <dt class="flex items-center gap-1.5 text-muted-foreground">
                        <span class="size-2 shrink-0 rounded-full bg-muted" aria-hidden="true" />
                        {{ t('view.charts.relationship_playtime.other') }}
                    </dt>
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
                        v-for="friend in summary.friends"
                        :key="friend.userId"
                        class="flex min-w-0 items-baseline justify-between gap-3 py-0.5 text-xs">
                        <span class="truncate" :title="friend.displayName">{{ friend.displayName }}</span>
                        <span class="shrink-0 tabular-nums text-muted-foreground">
                            {{ timeToText(friend.time, true) }}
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
    import { computed } from 'vue';
    import { useI18n } from 'vue-i18n';

    import { timeToText } from '../../../shared/utils/base/format';

    const props = defineProps({
        range: { type: Object, required: true },
        summary: { type: Object, default: null }
    });
    const { locale, t } = useI18n();
    const sharedRatio = computed(() => (props.summary?.total ? props.summary.shared / props.summary.total : 0));
    const percent = computed(() =>
        new Intl.NumberFormat(locale.value, { style: 'percent', maximumFractionDigits: 1 }).format(sharedRatio.value)
    );
</script>

<style scoped>
    .playtime-ring {
        background: conic-gradient(var(--primary) var(--shared-arc), var(--muted) 0);
    }
</style>
