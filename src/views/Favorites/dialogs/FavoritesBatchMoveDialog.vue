<template>
    <Dialog :open="true" @update:open="requestClose">
        <DialogContent
            :show-close-button="!running"
            class="sm:max-w-md"
            @escape-key-down="keepOpenWhileRunning"
            @interact-outside="keepOpenWhileRunning">
            <DialogHeader>
                <DialogTitle>{{ t('view.favorite.batch_move.title') }}</DialogTitle>
                <DialogDescription>
                    {{ t('view.favorite.batch_move.description', { count: ids.length }) }}
                </DialogDescription>
            </DialogHeader>

            <dl class="flex items-center justify-between gap-3 rounded-lg bg-muted/50 px-3 py-2.5 text-sm">
                <dt class="shrink-0 text-muted-foreground">{{ t('view.favorite.batch_move.source') }}</dt>
                <dd class="min-w-0 text-right">
                    <p class="truncate font-medium" :title="sourceName">{{ sourceName }}</p>
                    <p v-if="source" class="text-xs text-muted-foreground">
                        {{ t('view.favorite.batch_move.capacity', { count: source.count, capacity: source.capacity }) }}
                    </p>
                </dd>
            </dl>

            <div class="grid gap-2 text-sm">
                <label :for="targetInputId" class="font-medium">{{ t('view.favorite.batch_move.target') }}</label>
                <Select v-if="targetGroups.length" v-model="targetKey" :disabled="running || !!result">
                    <SelectTrigger :id="targetInputId" class="w-full">
                        <SelectValue :placeholder="t('view.favorite.batch_move.placeholder')" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem v-for="group in targetGroups" :key="group.key" :value="group.key">
                            {{ group.displayName || group.name }}
                            <span class="text-xs text-muted-foreground">
                                {{
                                    t('view.favorite.batch_move.capacity', {
                                        count: group.count,
                                        capacity: group.capacity
                                    })
                                }}
                            </span>
                        </SelectItem>
                    </SelectContent>
                </Select>
                <p v-else class="text-muted-foreground">{{ t('view.favorite.batch_move.no_targets') }}</p>
            </div>

            <div v-if="running" class="grid gap-2">
                <p role="status" class="flex items-center gap-2 text-sm">
                    <Spinner aria-hidden="true" />
                    {{ t('view.favorite.batch_move.progress', progress) }}
                </p>
                <Progress
                    :model-value="progress.total ? (progress.completed / progress.total) * 100 : 0"
                    :aria-label="t('view.favorite.batch_move.title')" />
            </div>
            <div v-else-if="result" role="status" class="grid gap-1.5 text-sm">
                <p class="font-medium">
                    {{
                        t('view.favorite.batch_move.summary', {
                            moved: result.moved.length,
                            skipped: result.skipped.length,
                            restored: result.restored.length,
                            failed: result.failed.length
                        })
                    }}
                </p>
                <p v-if="result.status !== 'complete'" class="text-muted-foreground">
                    {{ t(`view.favorite.batch_move.statuses.${result.status}`) }}
                </p>
            </div>
            <div v-else-if="preview" role="status" class="grid gap-1.5 text-sm">
                <p v-if="preview.status === 'invalidGroup'" class="text-destructive">
                    {{ t('view.favorite.batch_move.statuses.invalidGroup') }}
                </p>
                <template v-else>
                    <p class="text-muted-foreground">
                        {{
                            t('view.favorite.batch_move.preview', {
                                count: preview.entries.length,
                                free: preview.freeSlots
                            })
                        }}
                    </p>
                    <p v-if="preview.status === 'capacity'" class="text-destructive">
                        {{
                            t('view.favorite.batch_move.insufficient_capacity', {
                                count: preview.entries.length - preview.freeSlots
                            })
                        }}
                    </p>
                    <p v-if="preview.skipped.length" class="text-muted-foreground">
                        {{ t('view.favorite.batch_move.skipped', { count: preview.skipped.length }) }}
                    </p>
                </template>
            </div>

            <ul v-if="!running && details.length" class="max-h-36 divide-y overflow-y-auto rounded-lg border text-xs">
                <li
                    v-for="{ id, reason } in details"
                    :key="id"
                    class="flex flex-wrap justify-between gap-x-3 gap-y-1 px-3 py-2">
                    <span class="min-w-0 break-all font-medium">{{ itemNames.get(id) || id }}</span>
                    <span class="text-muted-foreground">{{ t(`view.favorite.batch_move.reasons.${reason}`) }}</span>
                </li>
            </ul>
            <p v-if="unexpectedError" role="alert" class="text-sm text-destructive">
                {{ t('view.favorite.batch_move.error') }}
            </p>

            <DialogFooter v-if="!running">
                <Button variant="outline" @click="requestClose(false)">
                    {{ result ? t('dialog.close') : t('confirm.cancel_button') }}
                </Button>
                <Button v-if="!result" :disabled="!preview?.canMove || !account.isCurrent()" @click="startMove">
                    {{ t('view.favorite.batch_move.confirm', { count: preview?.entries.length ?? ids.length }) }}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>

<script setup>
    import { computed, onScopeDispose, ref, useId, watch } from 'vue';
    import { useI18n } from 'vue-i18n';

    import { Button } from '@/components/ui/button';
    import {
        Dialog,
        DialogContent,
        DialogDescription,
        DialogFooter,
        DialogHeader,
        DialogTitle
    } from '@/components/ui/dialog';
    import { Progress } from '@/components/ui/progress';
    import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
    import { Spinner } from '@/components/ui/spinner';
    import {
        captureFavoriteBatchMoveAccount,
        moveFavoritesBatch,
        previewFavoriteBatchMove
    } from '@/coordinators/favoriteBatchMove';
    import { useFavoriteStore } from '@/stores/favorite';

    const props = defineProps({
        source: { type: Object, default: null },
        groups: { type: Array, required: true },
        items: { type: Array, required: true },
        selectedIds: { type: Array, required: true }
    });
    const emit = defineEmits(['close', 'update:selectedIds']);
    const { t } = useI18n();
    const { cachedFavorites, getCachedFavoritesByObjectId: getFavorite } = useFavoriteStore();
    const account = captureFavoriteBatchMoveAccount();
    const sourceKey = props.source?.key;
    const sourceName = props.source?.displayName || props.source?.name;
    const ids = [...new Set(props.selectedIds)];
    const selectedIdSet = new Set(ids);
    const itemNames = new Map(
        props.items
            .filter((item) => selectedIdSet.has(item.id))
            .map((item) => [item.id, item.ref?.displayName || item.ref?.name || item.name])
    );

    const targetInputId = useId();
    const targetKey = ref('');
    const running = ref(false);
    const result = ref(null);
    const unexpectedError = ref(false);
    const progress = ref({ completed: 0, total: 0 });
    let unmounted = false;

    const source = computed(() => props.groups.find((group) => group.key === sourceKey));
    const targetGroups = computed(() => props.groups.filter(({ key }) => key !== sourceKey));
    const target = computed(() => targetGroups.value.find(({ key }) => key === targetKey.value));
    const membershipsByObjectId = computed(() =>
        Map.groupBy(
            [...cachedFavorites.values()].filter(({ favoriteId }) => selectedIdSet.has(favoriteId)),
            ({ favoriteId }) => favoriteId
        )
    );
    const preview = computed(() =>
        target.value
            ? previewFavoriteBatchMove({
                  ids,
                  source: source.value,
                  target: target.value,
                  getFavorite: (id) => membershipsByObjectId.value.get(id)
              })
            : null
    );
    const details = computed(() =>
        result.value
            ? [...result.value.skipped, ...result.value.restored, ...result.value.failed]
            : preview.value?.skipped || []
    );

    watch(
        () => props.source?.key === sourceKey && account.isCurrent(),
        (valid) => {
            if (!valid) emit('close');
        },
        { flush: 'sync' }
    );
    onScopeDispose(() => {
        unmounted = true;
        account.dispose();
    });

    function requestClose(open) {
        if (!open && !running.value) emit('close');
    }

    function keepOpenWhileRunning(event) {
        if (running.value) event.preventDefault();
    }

    function syncSelectionAfterMove(outcome) {
        const completed = new Set(outcome.moved.map(({ id }) => id));
        for (const { id, reason } of [...outcome.skipped, ...outcome.failed]) {
            if (['alreadyInTarget', 'sourceChanged', 'duplicate', 'restoreFailed', 'unverified'].includes(reason)) {
                completed.add(id);
            }
        }
        const remaining = props.selectedIds.filter((id) => !selectedIdSet.has(id));
        for (const id of ids) {
            if (!completed.has(id) && getFavorite(id)?.$groupKey === sourceKey) {
                remaining.push(id);
            }
        }
        emit('update:selectedIds', remaining);
    }

    async function startMove() {
        const confirmed = preview.value;
        if (running.value || result.value || !confirmed?.canMove || !account.isCurrent()) return;
        const confirmedIds = confirmed.entries.map(({ id }) => id);
        progress.value = { completed: 0, total: confirmedIds.length };
        running.value = true;
        unexpectedError.value = false;
        try {
            const outcome = await moveFavoritesBatch({
                ids: confirmedIds,
                source: source.value,
                target: target.value,
                account,
                onProgress: (value) => {
                    if (!unmounted) progress.value = value;
                }
            });
            if (!unmounted && account.isCurrent() && props.source?.key === sourceKey) {
                result.value = { ...outcome, skipped: [...confirmed.skipped, ...outcome.skipped] };
                if (outcome.status === 'complete' || outcome.status === 'stopped') {
                    syncSelectionAfterMove(result.value);
                }
            }
        } catch (error) {
            console.error('Unable to move favorites', error);
            if (!unmounted) unexpectedError.value = true;
        } finally {
            if (!unmounted) running.value = false;
        }
    }
</script>
