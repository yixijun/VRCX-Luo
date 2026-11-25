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
                            v-if="part.entity && part.entity.kind !== 'event'"
                            type="button"
                            class="inline break-all font-medium text-primary underline-offset-2 hover:underline focus-visible:underline"
                            :title="part.text"
                            @click="emit('open-entity', part.entity)">
                            {{ part.entity.label || part.text }}
                        </button>
                        <span v-else-if="part.entity" class="font-medium" :title="part.text">{{
                            eventLabel(part.entity, part.text)
                        }}</span>
                        <template v-else>{{ part.text }}</template>
                    </template>
                </p>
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
                                                        v-if="entity(cell) && entity(cell).kind !== 'event'"
                                                        type="button"
                                                        class="text-start text-primary hover:underline"
                                                        :title="cell"
                                                        @click="emit('open-entity', entity(cell))">
                                                        {{ entity(cell).label || cell }}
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
    const key = (name) => `view.tools.social_analysis.${name}`;
    const actionIds = computed(() => [...new Set(props.turn.records.filter((record) => record.type === 'action').map((record) => record.id))]);
    const auditRecords = computed(() => props.turn.records.filter((record) => !['action', 'public-worlds'].includes(record.type)));
    const publicWorlds = computed(() => {
        const worlds = new Map();
        for (const record of props.turn.records) {
            if (record.type !== 'public-worlds') continue;
            for (const world of record.data.worlds) worlds.set(world.worldId, { ...world, id: world.worldId });
        }
        return [...worlds.values()];
    });
    const answerParts = computed(() =>
        props.turn.answer
            .split(/(\b(?:person|world|group|event)_[a-f0-9]{12}\b)/g)
            .map((text) => ({ text, entity: props.entity(text) }))
    );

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
