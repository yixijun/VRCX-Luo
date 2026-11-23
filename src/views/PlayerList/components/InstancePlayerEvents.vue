<template>
    <section
        class="instance-player-events flex h-full min-h-0 flex-col overflow-hidden"
        data-testid="instance-player-events">
        <div
            class="instance-player-events__toolbar flex shrink-0 flex-nowrap items-center gap-0.5 overflow-hidden border-b border-border px-1.5 py-0.5"
            :aria-label="t('view.player_list.presence.filters_label')">
            <span class="shrink-0 text-[0.625rem] font-medium text-muted-foreground">
                {{ t('view.player_list.presence.title') }}
            </span>

            <div
                class="instance-player-events__filter-bar flex min-w-0 flex-1 flex-col justify-center gap-0 overflow-hidden whitespace-nowrap rounded-md border border-border/60 bg-muted/25 p-0.5"
                data-testid="presence-filter-bar">
                <div
                    class="grid min-w-0 grid-cols-[0.875rem_minmax(0,1fr)] items-center gap-1"
                    data-testid="presence-identity-row">
                    <UsersRound class="size-2.5 shrink-0 text-muted-foreground/80" aria-hidden="true" />
                    <ToggleGroup
                        type="single"
                        variant="outline"
                        size="sm"
                        :model-value="filter"
                        class="w-full min-w-0 shrink-0 overflow-hidden rounded-sm bg-background/25"
                        data-testid="presence-identity-filter"
                        @update:model-value="handleFilterChange">
                        <ToggleGroupItem
                            value="all"
                            class="h-3.5 min-w-0 flex-1 gap-0.5 px-1 text-[0.625rem] leading-none whitespace-nowrap data-[state=on]:bg-primary/20 data-[state=on]:font-semibold data-[state=on]:text-primary">
                            {{ t('view.player_list.presence.all') }}
                            <span class="text-[0.5625rem] tabular-nums text-muted-foreground">{{ allCount }}</span>
                        </ToggleGroupItem>
                        <ToggleGroupItem
                            value="friends"
                            class="h-3.5 min-w-0 flex-1 gap-0.5 px-1 text-[0.625rem] leading-none whitespace-nowrap data-[state=on]:bg-primary/20 data-[state=on]:font-semibold data-[state=on]:text-primary">
                            {{ t('view.player_list.presence.friends') }}
                            <span class="text-[0.5625rem] tabular-nums text-muted-foreground">{{ friendsCount }}</span>
                        </ToggleGroupItem>
                        <ToggleGroupItem
                            value="strangers"
                            class="h-3.5 min-w-0 flex-1 gap-0.5 px-1 text-[0.625rem] leading-none whitespace-nowrap data-[state=on]:bg-primary/20 data-[state=on]:font-semibold data-[state=on]:text-primary">
                            {{ t('view.player_list.presence.strangers') }}
                            <span class="text-[0.5625rem] tabular-nums text-muted-foreground">{{ strangersCount }}</span>
                        </ToggleGroupItem>
                    </ToggleGroup>
                </div>

                <span class="mx-1 h-px w-full shrink-0 bg-border/50" aria-hidden="true" />

                <div
                    class="grid min-w-0 grid-cols-[0.875rem_minmax(0,1fr)] items-center gap-1"
                    data-testid="presence-direction-row">
                    <ArrowRightLeft class="size-2.5 shrink-0 text-muted-foreground/80" aria-hidden="true" />
                    <ToggleGroup
                        type="single"
                        variant="outline"
                        size="sm"
                        :model-value="directionFilter"
                        class="w-full min-w-0 shrink-0 overflow-hidden rounded-sm bg-background/25"
                        data-testid="presence-direction-filter"
                        @update:model-value="handleDirectionFilterChange">
                        <ToggleGroupItem
                            value="all"
                            class="h-3.5 min-w-0 flex-1 gap-0.5 px-1 text-[0.625rem] leading-none whitespace-nowrap data-[state=on]:bg-primary/20 data-[state=on]:font-semibold data-[state=on]:text-primary">
                            {{ t('view.player_list.presence.all') }}
                            <span class="instance-player-events__direction-count text-[0.5625rem] tabular-nums text-muted-foreground">{{ allCount }}</span>
                        </ToggleGroupItem>
                        <ToggleGroupItem
                            value="joined"
                            class="h-3.5 min-w-0 flex-1 gap-0.5 px-1 text-[0.625rem] leading-none whitespace-nowrap data-[state=on]:bg-primary/20 data-[state=on]:font-semibold data-[state=on]:text-primary">
                            <LogIn class="size-2.5" aria-hidden="true" />
                            {{ t('view.player_list.presence.joined') }}
                            <span class="instance-player-events__direction-count text-[0.5625rem] tabular-nums text-muted-foreground">{{ joinedCount }}</span>
                        </ToggleGroupItem>
                        <ToggleGroupItem
                            value="left"
                            class="h-3.5 min-w-0 flex-1 gap-0.5 px-1 text-[0.625rem] leading-none whitespace-nowrap data-[state=on]:bg-primary/20 data-[state=on]:font-semibold data-[state=on]:text-primary">
                            <LogOut class="size-2.5" aria-hidden="true" />
                            {{ t('view.player_list.presence.left') }}
                            <span class="instance-player-events__direction-count text-[0.5625rem] tabular-nums text-muted-foreground">{{ leftCount }}</span>
                        </ToggleGroupItem>
                    </ToggleGroup>
                </div>
            </div>

            <Button
                variant="ghost"
                size="icon"
                class="size-5 shrink-0 rounded-md text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                :disabled="loading"
                :aria-label="t('view.player_list.presence.refresh')"
                :title="t('view.player_list.presence.refresh')"
                data-testid="refresh-player-events"
                @click="loadEvents()">
                <RefreshCw class="size-2.5" :class="loading && 'opacity-50'" />
            </Button>
        </div>

        <div
            ref="scrollViewportRef"
            class="instance-player-events__list min-h-0 flex-1 overflow-y-auto"
            role="list">
            <div v-if="loading" class="px-3 py-2 text-xs text-muted-foreground">
                {{ t('view.player_list.presence.loading') }}
            </div>
            <div v-else-if="loadError" class="px-3 py-2 text-xs text-destructive">
                {{ t('view.player_list.presence.load_failed') }}
            </div>
            <div v-else-if="filteredEvents.length === 0" class="px-3 py-2 text-xs text-muted-foreground">
                {{ t('view.player_list.presence.empty') }}
            </div>

            <div
                v-else
                class="relative w-full"
                :style="virtualContainerStyle"
                data-testid="presence-virtual-list">
                <button
                    v-for="item in virtualItems"
                    :key="item.virtualItem.key"
                    :ref="virtualizer.measureElement"
                    type="button"
                    class="instance-player-events__row group absolute left-0 top-0 flex w-full items-center gap-2 border-b border-border/60 px-2 py-1 text-left text-xs transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none"
                    :data-index="item.virtualItem.index"
                    :style="{ transform: `translateY(${item.virtualItem.start}px)` }"
                    role="listitem"
                    @click="lookupUser(item.event)">
                    <time
                        class="w-23 shrink-0 tabular-nums text-[0.6875rem] text-muted-foreground"
                        :datetime="item.event.created_at"
                        :title="formatDateFilter(item.event.created_at, 'long')">
                        {{ formatDateFilter(item.event.created_at, 'short') }}
                    </time>

                    <Badge
                        variant="outline"
                        class="h-5 w-13 shrink-0 justify-center gap-1 px-1 text-[0.6875rem]"
                        :class="item.event.type === 'OnPlayerJoined' ? 'text-emerald-400' : 'text-muted-foreground'">
                        <LogIn v-if="item.event.type === 'OnPlayerJoined'" class="size-3" />
                        <LogOut v-else class="size-3" />
                        {{ eventLabel(item.event) }}
                    </Badge>

                    <span class="flex min-w-0 flex-1 items-center gap-1.5 truncate">
                        <UserIdentityInline
                            :user-id="item.event.userId"
                            :display-name="item.event.displayName || t('view.player_list.presence.unknown_player')"
                            avatar-class="size-5"
                            :hydrate-missing="false"
                            name-class="truncate" />
                        <span
                            v-if="item.event.isFriend"
                            class="shrink-0 text-[0.6875rem] text-emerald-400"
                            :title="t('view.player_list.presence.friends')"
                            aria-hidden="true">
                            ●
                        </span>
                    </span>
                </button>
            </div>
        </div>
    </section>
</template>

<script setup>
    import { useLocalStorage } from '@vueuse/core';
    import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
    import { ArrowRightLeft, LogIn, LogOut, RefreshCw, UsersRound } from 'lucide-vue-next';
    import { useI18n } from 'vue-i18n';
    import { useVirtualizer } from '@tanstack/vue-virtual';

    import { database } from '../../../services/database';
    import { lookupUser } from '../../../coordinators/userCoordinator';
    import { formatDateFilter } from '../../../shared/utils';
    import { useFriendStore, useGameLogStore } from '../../../stores';
    import UserIdentityInline from '../../../components/UserIdentityInline.vue';
    import { Badge } from '../../../components/ui/badge';
    import { Button } from '../../../components/ui/button';
    import { ToggleGroup, ToggleGroupItem } from '../../../components/ui/toggle-group';

    const props = defineProps({
        location: {
            type: String,
            default: ''
        },
        instanceStartTime: {
            type: [Number, String],
            default: null
        }
    });

    const { t } = useI18n();
    const friendStore = useFriendStore();
    const gameLogStore = useGameLogStore();
    const presenceEventTypes = ['OnPlayerJoined', 'OnPlayerLeft'];
    const roomLocation = computed(() => props.location?.trim() || '');
    const PRESENCE_FILTER_STORAGE_KEY = 'VRCX_instancePlayerEventsFilters';
    const identityFilterValues = ['all', 'friends', 'strangers'];
    const directionFilterValues = ['all', 'joined', 'left'];
    const filterPreferences = useLocalStorage(PRESENCE_FILTER_STORAGE_KEY, {
        identity: 'all',
        direction: 'all'
    });

    function readFilterPreference(key, values) {
        const value = filterPreferences.value?.[key];
        return values.includes(value) ? value : 'all';
    }

    function writeFilterPreference(key, value) {
        const current =
            filterPreferences.value && typeof filterPreferences.value === 'object' ? filterPreferences.value : {};
        filterPreferences.value = { ...current, [key]: value };
    }

    const filter = computed({
        get: () => readFilterPreference('identity', identityFilterValues),
        set: (value) => {
            if (identityFilterValues.includes(value)) {
                writeFilterPreference('identity', value);
            }
        }
    });
    const directionFilter = computed({
        get: () => readFilterPreference('direction', directionFilterValues),
        set: (value) => {
            if (directionFilterValues.includes(value)) {
                writeFilterPreference('direction', value);
            }
        }
    });
    const events = ref([]);
    const loading = ref(false);
    const loadError = ref(false);
    const scrollViewportRef = ref(null);
    let requestId = 0;
    let fetching = false;
    let refreshPending = false;
    let refreshTimer;

    function parseTimestamp(value) {
        if (typeof value === 'number') {
            return Number.isFinite(value) ? value : null;
        }
        if (typeof value !== 'string' || !value.trim()) {
            return null;
        }
        const timestamp = Date.parse(value);
        return Number.isFinite(timestamp) ? timestamp : null;
    }

    const eventRows = computed(() => {
        const sessionStartTime = parseTimestamp(props.instanceStartTime);
        const rows =
            sessionStartTime === null
                ? events.value
                : events.value.filter((event) => {
                      const eventTime = parseTimestamp(event?.created_at);
                      return eventTime !== null && eventTime >= sessionStartTime;
                  });

        return rows.map((event) => ({
            ...event,
            isFriend: isFriend(event)
        }));
    });

    const allCount = computed(() => eventRows.value.length);
    const joinedCount = computed(() => eventRows.value.filter((event) => event.type === 'OnPlayerJoined').length);
    const leftCount = computed(() => eventRows.value.filter((event) => event.type === 'OnPlayerLeft').length);
    const friendsCount = computed(() => eventRows.value.filter((event) => event.isFriend).length);
    const strangersCount = computed(() => eventRows.value.filter((event) => !event.isFriend).length);
    const filteredEvents = computed(() => {
        let rows = eventRows.value;
        if (directionFilter.value === 'joined') {
            rows = rows.filter((event) => event.type === 'OnPlayerJoined');
        } else if (directionFilter.value === 'left') {
            rows = rows.filter((event) => event.type === 'OnPlayerLeft');
        }

        if (filter.value === 'friends') {
            return rows.filter((event) => event.isFriend);
        }
        if (filter.value === 'strangers') {
            return rows.filter((event) => !event.isFriend);
        }
        return rows;
    });

    const virtualizer = useVirtualizer(
        computed(() => ({
            count: filteredEvents.value.length,
            getScrollElement: () => scrollViewportRef.value,
            estimateSize: () => 32,
            getItemKey: (index) => `${eventKey(filteredEvents.value[index])}:${index}`,
            overscan: 8
        }))
    );

    const virtualItems = computed(() => {
        const items = virtualizer.value?.getVirtualItems?.() ?? [];
        return items.map((virtualItem) => ({
            virtualItem,
            event: filteredEvents.value[virtualItem.index]
        }));
    });

    const virtualContainerStyle = computed(() => ({
        height: `${virtualizer.value?.getTotalSize?.() ?? 0}px`
    }));

    function isFriend(event) {
        return Boolean(event?.userId && friendStore.friends?.has?.(event.userId));
    }

    function eventLabel(event) {
        return event?.type === 'OnPlayerJoined'
            ? t('view.player_list.presence.joined')
            : t('view.player_list.presence.left');
    }

    function eventKey(event) {
        return event?.rowId ?? `${event?.created_at ?? ''}:${event?.userId ?? ''}:${event?.type ?? ''}`;
    }

    function handleFilterChange(value) {
        if (['all', 'friends', 'strangers'].includes(value)) {
            filter.value = value;
        }
    }

    function handleDirectionFilterChange(value) {
        if (['all', 'joined', 'left'].includes(value)) {
            directionFilter.value = value;
        }
    }

    function queueLiveRefresh() {
        refreshPending = true;
        if (!fetching && refreshTimer === undefined) {
            refreshTimer = setTimeout(() => loadEvents({ background: true }), 100);
        }
    }

    async function loadEvents({ background = false } = {}) {
        clearTimeout(refreshTimer);
        refreshTimer = undefined;
        refreshPending = false;
        const currentRequestId = ++requestId;
        const location = roomLocation.value;

        if (!location) {
            fetching = false;
            events.value = [];
            loadError.value = false;
            loading.value = false;
            return;
        }

        fetching = true;
        if (!background) {
            loading.value = true;
            loadError.value = false;
        }
        try {
            const rows = await database.getGameLogByLocation(location, presenceEventTypes);
            if (currentRequestId !== requestId) {
                return;
            }
            events.value = Array.isArray(rows)
                ? rows.filter((event) => presenceEventTypes.includes(event?.type))
                : [];
            loadError.value = false;
        } catch (error) {
            if (currentRequestId !== requestId) {
                return;
            }
            if (!background) {
                events.value = [];
                loadError.value = true;
            }
            console.error('[InstancePlayerEvents] Failed to load room activity', error);
        } finally {
            if (currentRequestId === requestId) {
                fetching = false;
                loading.value = false;
                if (refreshPending) queueLiveRefresh();
            }
        }
    }

    watch(roomLocation, () => loadEvents(), { immediate: true });

    watch(
        () => gameLogStore.latestGameLogEntry,
        (entry) => {
            if (roomLocation.value && entry?.location === roomLocation.value && presenceEventTypes.includes(entry.type)) {
                queueLiveRefresh();
            }
        },
        // Inspect every persisted event before the store receives the next one.
        { flush: 'sync' }
    );

    onBeforeUnmount(() => {
        requestId++;
        clearTimeout(refreshTimer);
    });

    watch(filteredEvents, () => {
        nextTick(() => {
            virtualizer.value?.measure?.();
        });
    });

    defineExpose({ loadEvents });
</script>

<style scoped>
    .instance-player-events__toolbar {
        background: color-mix(in srgb, var(--background) 82%, var(--muted));
    }

    .instance-player-events__filter-bar {
        container-type: inline-size;
    }

    @container (max-width: 18rem) {
        .instance-player-events__direction-count {
            display: none;
        }
    }

    .instance-player-events__row:last-child {
        border-bottom-color: transparent;
    }

    .instance-player-events__row:active {
        background: var(--accent);
    }
</style>
