<template>
    <article class="flex min-w-0 flex-col gap-3">
        <p
            class="max-w-[86%] self-end whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-muted px-3.5 py-2.5 text-sm">
            {{ turn.question }}
        </p>
        <div class="flex min-w-0 items-start gap-2.5">
            <span class="grid size-8 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                <Bot class="size-4" aria-hidden="true" />
            </span>
            <div class="min-w-0 flex-1 space-y-2">
                <p class="sr-only">{{ t(key('title')) }}</p>
                <SocialAnalysisActionResult v-for="id in actionIds" :key="id" :action-id="id" />
                <p v-if="turn.answer" class="whitespace-pre-wrap break-words text-sm leading-6">
                    <template v-for="(part, index) in answerParts" :key="index">
                        <button
                            v-if="canOpen(part.entity)"
                            type="button"
                            class="inline break-all font-medium text-primary underline-offset-2 hover:underline focus-visible:underline"
                            :title="part.text"
                            @click="emit('open-entity', part.entity)">
                            {{ entityLabel(part.entity, part.text) }}
                        </button>
                        <span v-else-if="part.entity" class="font-medium" :title="part.text">{{
                            eventLabel(part.entity, part.text)
                        }}</span>
                        <template v-else>{{ part.text }}</template>
                    </template>
                </p>
                <details v-for="timeline in visitTimelines" :key="timeline.visitKey" open class="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
                    <summary class="cursor-pointer font-medium">
                        {{ t(key('visit_timeline')) }}
                        <span v-if="entity(timeline.worldKey)?.label" class="text-muted-foreground">
                            · {{ entity(timeline.worldKey).label }}
                        </span>
                    </summary>
                    <p class="mt-1 text-xs text-muted-foreground">
                        {{ timelineTime.format(Date.parse(timeline.started.at)) }}
                        <template v-if="timeline.ended"> · {{ timelineTime.format(Date.parse(timeline.ended.at)) }}</template>
                    </p>
                    <p v-if="!timeline.events.length" class="mt-2 text-muted-foreground">{{ t(key('no_visit_events')) }}</p>
                    <ol v-else class="mt-2 max-h-72 divide-y overflow-y-auto">
                        <li v-for="(event, index) in timeline.events" :key="index" class="grid grid-cols-[auto_1fr] items-center gap-1 py-1.5 sm:grid-cols-[auto_1fr_auto] sm:gap-3">
                            <time :datetime="event.at" class="text-xs tabular-nums text-muted-foreground">{{ timelineTime.format(Date.parse(event.at)) }}</time>
                            <span class="min-w-0 break-words">{{ entity(event.personKey)?.label || event.personKey }}</span>
                            <span class="col-start-2 text-xs text-muted-foreground sm:col-start-auto">
                                {{ t(`view.game_log.filters.${event.type === 'join' ? 'OnPlayerJoined' : 'OnPlayerLeft'}`) }}
                            </span>
                        </li>
                    </ol>
                    <p v-if="timeline.coverage.nextOffset !== null || timeline.coverage.status === 'partial'" class="mt-2 text-xs text-muted-foreground">
                        {{ t(key('visit_timeline_partial')) }}
                    </p>
                </details>
                <details v-if="publicWorlds.length" open class="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
                    <summary class="cursor-pointer font-medium">{{ t(key('public_world_details')) }}</summary>
                    <div class="mt-2 grid gap-2 sm:grid-cols-2">
                        <div v-for="world in publicWorlds" :key="world.id" class="min-w-0">
                            <WorldSearchCard :world="world" class="w-full" @open="openWorld" />
                            <p v-if="world.description" class="mt-1 line-clamp-3 break-words px-2 text-xs text-muted-foreground">
                                {{ world.description }}
                            </p>
                        </div>
                    </div>
                </details>
                <details v-if="publicGroups.length" open class="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
                    <summary class="cursor-pointer font-medium">{{ t(key('public_group_details')) }}</summary>
                    <ul class="mt-2 grid gap-2 sm:grid-cols-2">
                        <li v-for="group in publicGroups" :key="group.groupKey" class="overflow-hidden rounded-md border bg-card">
                            <img v-if="group.bannerUrl" :src="group.bannerUrl" alt="" loading="lazy"
                                referrerpolicy="no-referrer" class="aspect-[4/1] w-full object-cover" />
                            <div class="space-y-1 px-2.5 py-2">
                                <button type="button" class="break-words text-start font-medium text-primary hover:underline"
                                    @click="openRegistered(group.groupKey)">{{ group.name }}</button>
                                <p v-if="group.description" class="line-clamp-3 break-words text-xs text-muted-foreground">{{ group.description }}</p>
                                <p v-if="group.languages.length" class="text-xs text-muted-foreground">{{ group.languages.join(' · ') }}</p>
                            </div>
                        </li>
                    </ul>
                </details>
                <details v-if="albumPhotos.length" class="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
                    <summary class="cursor-pointer font-medium">{{ t(key('album_search')) }}</summary>
                    <div class="mt-2 flex flex-wrap gap-2">
                        <Button v-for="photo in albumPhotos" :key="photo.photoKey" type="button" size="sm" variant="outline"
                            @click="openRegistered(photo.photoKey)">{{ photo.starred ? '★ ' : '' }}{{ photo.day }}</Button>
                    </div>
                </details>
                <details v-if="publicRooms.length" class="rounded-lg border bg-muted/30 px-3 py-2 text-sm">
                    <summary class="cursor-pointer font-medium">{{ t(key('public_world_rooms')) }}</summary>
                    <ul class="mt-2 divide-y">
                        <li v-for="room in publicRooms" :key="room.roomKey" class="flex flex-wrap items-center justify-between gap-2 py-2">
                            <div class="min-w-0 break-words">
                                <span class="font-medium">{{ entity(room.worldKey)?.label || room.worldKey }}</span>
                                <p class="text-xs text-muted-foreground">
                                    {{ t(`dialog.new_instance.region_${room.region === 'us' ? 'usw' : room.region}`) }}
                                    · {{ room.occupants ?? '—' }} / {{ room.capacity ?? '—' }}
                                </p>
                            </div>
                            <Button v-if="entity(room.roomKey)" type="button" size="sm" variant="outline"
                                @click="emit('open-entity', entity(room.roomKey))">
                                {{ t(key('actions.join_room')) }}
                            </Button>
                        </li>
                    </ul>
                </details>
                <p v-if="turn.pending" class="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                    <LoaderCircle class="size-4 animate-spin" aria-hidden="true" />{{ t(key('working')) }}
                </p>
                <div v-if="turn.error" class="flex flex-wrap items-center gap-2">
                    <p class="text-sm text-destructive" role="status">{{ turn.error }}</p>
                    <Button v-if="canRetry" type="button" size="sm" variant="outline" @click="emit('retry')">
                        <RefreshCw aria-hidden="true" />{{ t(key('retry')) }}
                    </Button>
                </div>
                <details v-if="auditRecords.length" class="rounded-md border bg-muted/30 px-3 py-2 text-sm">
                    <summary class="cursor-pointer font-medium">{{ t(key('activity')) }}</summary>
                    <div class="mt-2 space-y-2">
                        <template v-for="(record, index) in auditRecords" :key="index">
                            <details
                                v-if="record.type === 'request'"
                                class="rounded-md border bg-background px-2.5 py-2">
                                <summary class="cursor-pointer break-words">
                                    {{ t(key('request')) }} · {{ record.model }}
                                    <span v-if="record.tokens" class="ms-2 text-xs text-muted-foreground">
                                        {{
                                            t(key('tokens'), {
                                                input: record.tokens.input ?? '—',
                                                output: record.tokens.output ?? '—',
                                                total: record.tokens.total ?? '—'
                                            })
                                        }}
                                    </span>
                                </summary>
                                <pre class="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-all text-xs">{{
                                    JSON.stringify(record.body, null, 2)
                                }}</pre>
                            </details>
                            <details
                                v-else-if="record.type === 'query'"
                                class="rounded-md border bg-background px-2.5 py-2">
                                <summary class="cursor-pointer">
                                    {{ t(key('query')) }} ·
                                    {{
                                        record.data.error
                                            ? formatQueryError(record.data.error)
                                            : t(key('rows'), { count: record.data.rows.length })
                                    }}
                                </summary>
                                <pre class="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all text-xs">{{
                                    record.sql
                                }}</pre>
                                <p
                                    v-if="record.data.truncated || record.data.clippedCells"
                                    class="mt-2 text-xs text-muted-foreground">
                                    {{ t(key('query_limit')) }}
                                </p>
                                <div v-if="record.data.rows?.length" class="mt-2 max-h-72 overflow-auto" tabindex="0">
                                    <table class="w-full text-start text-xs">
                                        <thead class="sticky top-0 bg-muted">
                                            <tr>
                                                <th
                                                    v-for="(column, columnIndex) in record.data.columns"
                                                    :key="columnIndex"
                                                    scope="col"
                                                    class="px-2 py-1.5 text-start">
                                                    {{ column }}
                                                </th>
                                            </tr>
                                        </thead>
                                        <tbody>
                                            <tr
                                                v-for="(row, rowIndex) in record.data.rows"
                                                :key="rowIndex"
                                                class="border-t">
                                                <td
                                                    v-for="(cell, cellIndex) in row"
                                                    :key="cellIndex"
                                                    class="max-w-64 break-all px-2 py-1.5">
                                                    <button
                                                        v-if="canOpen(entity(cell))"
                                                        type="button"
                                                        class="text-start text-primary hover:underline"
                                                        :title="cell"
                                                        @click="emit('open-entity', entity(cell))">
                                                        {{ entityLabel(entity(cell), cell) }}
                                                    </button>
                                                    <span v-else-if="entity(cell)" :title="cell">{{
                                                        eventLabel(entity(cell), cell)
                                                    }}</span>
                                                    <template v-else>{{ cell ?? '—' }}</template>
                                                </td>
                                            </tr>
                                        </tbody>
                                    </table>
                                </div>
                            </details>
                            <details v-else-if="record.type === 'live-data'" class="rounded-md border bg-background px-2.5 py-2">
                                <summary class="cursor-pointer">
                                    {{ t(key(liveToolLabels[record.tool])) }}
                                </summary>
                                <pre class="mt-2 max-h-72 overflow-auto whitespace-pre-wrap break-all text-xs">{{
                                    JSON.stringify(record.data, null, 2)
                                }}</pre>
                            </details>
                            <p v-else class="px-2.5 text-xs text-muted-foreground">{{ t(key('schema')) }}</p>
                        </template>
                    </div>
                </details>
            </div>
        </div>
    </article>
</template>

<script setup>
    import { Bot, LoaderCircle, RefreshCw } from 'lucide-vue-next';
    import { computed } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { Button } from '@/components/ui/button';
    import WorldSearchCard from '@/views/Search/components/WorldSearchCard.vue';
    import SocialAnalysisActionResult from './SocialAnalysisActionResult.vue';

    const props = defineProps({
        turn: { type: Object, required: true },
        entity: { type: Function, required: true },
        canRetry: Boolean
    });
    const emit = defineEmits(['open-entity', 'retry']);
    const { t, locale } = useI18n();
    const eventTime = computed(() => new Intl.DateTimeFormat(locale.value, { timeStyle: 'short' }));
    const timelineTime = computed(() => new Intl.DateTimeFormat(locale.value, { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }));
    const key = (name) => `view.tools.social_analysis.${name}`;
    const liveToolLabels = {
        get_public_world_rooms: 'public_world_rooms',
        get_public_group_details: 'public_group_details',
        get_group_announcements: 'group_announcements',
        find_screenshot_album: 'album_search',
        get_room_visit_timeline: 'visit_timeline',
        compare_shared_time: 'period_comparison',
        get_play_period_report: 'period_report'
    };
    const actionIds = computed(() => [...new Set(props.turn.records.filter((record) => record.type === 'action').map((record) => record.id))]);
    const auditRecords = computed(() => props.turn.records.filter((record) => !['action', 'public-worlds', 'visit-timeline'].includes(record.type)));
    const visitTimelines = computed(() => {
        const visits = new Map();
        for (const record of props.turn.records) {
            if (record.type !== 'visit-timeline') continue;
            const { visitKey } = record.data;
            if (!visits.has(visitKey)) visits.set(visitKey, new Map());
            visits.get(visitKey).set(record.offset, record.data);
        }
        return [...visits.values()].map((byOffset) => {
            const pages = [...byOffset].sort(([a], [b]) => a - b).map(([, data]) => data);
            return { ...pages.at(-1), events: pages.flatMap((page) => page.events) };
        });
    });
    const publicWorlds = computed(() => {
        const worlds = new Map();
        for (const record of props.turn.records) {
            if (record.type !== 'public-worlds') continue;
            for (const world of record.data.worlds) worlds.set(world.worldId, { ...world, id: world.worldId });
        }
        return [...worlds.values()];
    });
    const publicRooms = computed(() => {
        const rooms = new Map();
        for (const record of props.turn.records) {
            if (record.tool === 'get_public_world_rooms') {
                for (const room of record.data.rooms ?? [])
                    rooms.set(room.roomKey, { ...room, worldKey: record.data.worldKey });
            }
            if (record.tool === 'get_public_group_details') {
                for (const group of record.data.groups ?? []) {
                    for (const room of group.activity?.rooms ?? [])
                        rooms.set(room.roomKey, { ...room, worldKey: group.groupKey });
                }
            }
        }
        return [...rooms.values()];
    });
    const publicGroups = computed(() => liveResults('get_public_group_details', 'groups', 'groupKey'));
    const albumPhotos = computed(() => liveResults('find_screenshot_album', 'photos', 'photoKey'));
    const answerParts = computed(() =>
        props.turn.answer
            .split(/(\b(?:person|world|group|event|room|avatar|collection|media|photo)_[a-f0-9]{12}\b)/g)
            .map((text) => ({ text, entity: props.entity(text) }))
    );

    function liveResults(tool, property, alias) {
        const items = new Map();
        for (const record of props.turn.records) {
            if (record.tool !== tool) continue;
            for (const item of record.data[property] ?? []) items.set(item[alias], item);
        }
        return [...items.values()];
    }

    function openRegistered(alias) {
        const entity = props.entity(alias);
        if (entity) emit('open-entity', entity);
    }

    function canOpen(entity) {
        return entity && !['event', 'collection', 'visit', 'visit_participant'].includes(entity.kind) &&
            (entity.kind !== 'media' || entity.url);
    }

    function entityLabel(entity, alias) {
        if (entity.kind === 'room') return t(key('actions.join_room'));
        if (entity.kind === 'photo') return t(key('open_photo'), { day: entity.label });
        if (entity.kind === 'media') return entity.label || t(key('open_playback'));
        return entity.label || alias;
    }

    function eventLabel(event, alias) {
        const label = event.label || alias;
        return Number.isFinite(event.startsAt) ? `${label} · ${eventTime.value.format(event.startsAt)}` : label;
    }

    function openWorld(id) {
        emit('open-entity', { kind: 'world', id });
    }

    function formatQueryError(code) {
        return t(key(code === 'query_timeout' ? 'query_timeout' : 'query_rejected'));
    }
</script>
