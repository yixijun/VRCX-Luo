<template>
    <div class="flex min-h-0 flex-1 flex-col">
        <DialogHeader v-if="!worldId">
            <DialogTitle>{{
                variant === 'user-created'
                    ? t('dialog.previous_instances.header_created_by_user')
                    : t('dialog.previous_instances.header')
            }}</DialogTitle>
        </DialogHeader>

        <DataTableLayout
            class="min-h-0 min-w-0 w-full flex-1"
            :table="table"
            :loading="loading"
            auto-height
            :page-sizes="pageSizes"
            :total-items="totalItems"
            :on-page-size-change="handlePageSizeChange"
            :on-page-change="handlePageChange"
            :on-sort-change="handleSortChange">
            <template v-if="!worldId" #toolbar>
                <div class="flex items-center gap-2">
                    <span class="text-sm" v-text="headerText"></span>
                    <InputGroupField
                        v-model="search"
                        :placeholder="t('dialog.previous_instances.search_placeholder')"
                        clearable
                        class="ml-auto w-1/3"
                        style="display: block" />
                </div>
            </template>
        </DataTableLayout>
    </div>
</template>

<script setup>
    import { computed, ref, watch } from 'vue';
    import { DialogHeader, DialogTitle } from '@/components/ui/dialog';
    import { InputGroupField } from '@/components/ui/input-group';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';
    import {
        useInstanceStore,
        useLaunchStore,
        useModalStore,
        useSearchStore,
        useUiStore,
        useUserStore,
        useVrcxStore
    } from '../../../stores';
    import {
        compareByCreatedAt,
        localeIncludes,
        parseLocation,
        removeFromArray,
        timeToText
    } from '../../../shared/utils';
    import { DataTableLayout } from '../../ui/data-table';
    import { createPreviousInstancesColumns } from './previousInstancesColumns.jsx';
    import { database } from '../../../services/database';
    import { queryRequest } from '../../../api';
    import { useVrcxVueTable } from '../../../lib/table/useVrcxVueTable';
    defineOptions({ name: 'PreviousInstancesListDialog' });

    const props = defineProps({
        variant: {
            type: String,
            required: true,
            validator: (value) => ['user', 'user-created', 'world', 'group'].includes(value)
        },
        worldId: { type: String, default: '' }
    });

    const instanceStore = useInstanceStore();
    const { showPreviousInstancesInfoDialog } = instanceStore;
    const { previousInstancesListState, previousInstancesListDialog } = storeToRefs(instanceStore);
    const { shiftHeld } = storeToRefs(useUiStore());
    const { stringComparer } = storeToRefs(useSearchStore());
    const { currentUser } = storeToRefs(useUserStore());
    const { showLaunchDialog } = useLaunchStore();
    const modalStore = useModalStore();
    const vrcxStore = useVrcxStore();
    const { t } = useI18n();

    const getListState = () => {
        const state = previousInstancesListState.value[props.variant];
        if (state) {
            return state;
        }
        previousInstancesListState.value[props.variant] = {
            lastId: '',
            sortBy: [{ id: 'created_at', desc: true }],
            search: '',
            pageSize: 10,
            pageIndex: 0
        };
        return previousInstancesListState.value[props.variant];
    };

    const loading = ref(false);
    const rawRows = ref([]);
    const pageSizes = [10, 25, 50, 100];
    const pageSize = computed({
        get: () => getListState().pageSize,
        set: (value) => {
            getListState().pageSize = value;
        }
    });
    const search = computed({
        get: () => getListState().search,
        set: (value) => {
            getListState().search = value;
        }
    });
    const sortBy = computed({
        get: () => getListState().sortBy,
        set: (value) => {
            getListState().sortBy = value;
        }
    });

    const headerText = computed(() => {
        const state = previousInstancesListDialog.value;
        if (props.variant === 'user' || props.variant === 'user-created') return state?.userRef?.displayName ?? '';
        if (props.variant === 'world') return state?.worldRef?.name ?? '';
        return state?.groupRef?.name ?? '';
    });

    const currentId = computed(() => {
        if (props.worldId) return props.worldId;
        const state = previousInstancesListDialog.value;
        if (!state.visible) return '';
        if (props.variant === 'user' || props.variant === 'user-created') return state.userRef?.id ?? '';
        if (props.variant === 'world') return state.worldRef?.id ?? '';
        return state.groupRef?.id ?? '';
    });

    const persistKey = computed(() => {
        if (props.variant === 'user') return 'previousInstancesUserDialog';
        if (props.variant === 'user-created') return 'previousInstancesUserCreatedDialog';
        if (props.variant === 'world') return 'previousInstancesWorldDialog';
        return 'previousInstancesGroupDialog';
    });

    const pageIndex = computed({
        get: () => getListState().pageIndex,
        set: (value) => {
            getListState().pageIndex = value;
        }
    });

    const displayRows = computed(() => {
        const q = String(search.value ?? '')
            .trim()
            .toLowerCase();
        const rows = Array.isArray(rawRows.value) ? rawRows.value : [];
        if (!q) return rows;
        return rows.filter((row) => {
            return (
                localeIncludes(row?.worldName ?? '', q, stringComparer.value) ||
                localeIncludes(row?.groupName ?? '', q, stringComparer.value) ||
                localeIncludes(row?.location ?? '', q, stringComparer.value)
            );
        });
    });

    function deleteGameLogInstance(row) {
        if (props.variant === 'user') {
            database.deleteGameLogInstance({
                id: previousInstancesListDialog.value.userRef.id,
                displayName: previousInstancesListDialog.value.userRef.displayName,
                location: row.location,
                events: row.events
            }).then(() => removeFromArray(rawRows.value, row)).catch((error) => {
                console.error('Failed to delete room history visit', error);
            });
            return;
        } else if (props.variant === 'user-created') {
            database.deleteGameLogInstanceByInstanceId({ location: row.location });
        } else {
            database.deleteGameLogInstanceByInstanceId({ location: row.location });
        }
        removeFromArray(rawRows.value, row);
    }

    function deleteGameLogInstancePrompt(row) {
        const description =
            props.variant === 'user' || props.variant === 'user-created'
                ? 'Continue? Delete User From GameLog Instance'
                : 'Continue? Delete GameLog Instance';
        modalStore
            .confirm({
                description,
                title: 'Confirm'
            })
            .then(({ ok }) => {
                if (!ok) return;
                deleteGameLogInstance(row);
            })
            .catch(() => {});
    }

    const handleShowInfo = (location) => {
        const instanceId = location ?? '';
        showPreviousInstancesInfoDialog(instanceId);
    };

    const columns = computed(() =>
        createPreviousInstancesColumns(props.variant, {
            compact: Boolean(props.worldId),
            shiftHeld,
            currentUserId: currentUser.value?.id,
            onLaunch: showLaunchDialog,
            onShowInfo: handleShowInfo,
            onDelete: deleteGameLogInstance,
            onDeletePrompt: deleteGameLogInstancePrompt
        })
    );

    const { table } = useVrcxVueTable({
        persistKey: persistKey.value,
        get data() {
            return displayRows.value;
        },
        columns: columns.value,
        getRowId: (row) => `${row?.location ?? ''}:${row?.created_at ?? ''}`,
        initialSorting: sortBy.value,
        initialPagination: {
            pageIndex: pageIndex.value,
            pageSize: pageSize.value
        },
        tableOptions: {
            autoResetPageIndex: false
        }
    });

    watch(
        columns,
        (next) => {
            table.setOptions((prev) => ({
                ...prev,
                columns: /** @type {any} */ (next)
            }));
        },
        { immediate: true }
    );

    const totalItems = computed(() => {
        return table.getFilteredRowModel().rows.length;
    });

    const handlePageSizeChange = (size) => {
        pageSize.value = size;
    };

    const handlePageChange = (page) => {
        pageIndex.value = Math.max(0, page - 1);
    };

    const handleSortChange = (sorting) => {
        sortBy.value = sorting;
    };

    watch(search, () => {
        table.setPageIndex(0);
        pageIndex.value = 0;
    });

    async function getCreatedWorldIds(userRef) {
        const worldIds = [];
        const params = {
            n: 50,
            offset: 0,
            sort: 'updated',
            order: 'descending',
            userId: userRef?.id ?? '',
            releaseStatus: 'public'
        };

        if (!params.userId) return worldIds;

        while (true) {
            const args = await queryRequest.fetch('worldsByUser', params);
            for (const world of args.json ?? []) {
                if (world?.id) worldIds.push(world.id);
            }
            if ((args.json ?? []).length < params.n) break;
            params.offset += params.n;
        }
        return [...new Set(worldIds)];
    }

    watch(
        currentId,
        async (id, _, onCleanup) => {
            if (!id) return;

            let cancelled = false;
            onCleanup(() => {
                cancelled = true;
            });

            const listState = getListState();
            if (id !== listState.lastId) {
                table.setPageIndex(0);
                pageIndex.value = 0;
                listState.lastId = id;
            }

            loading.value = true;
            rawRows.value = [];
            try {
                const { userRef } = previousInstancesListDialog.value;
                let data;
                if (props.variant === 'user') {
                    data = await database.getPreviousInstancesByUserId(userRef);
                } else if (props.variant === 'user-created') {
                    let worldIds = [];
                    try {
                        worldIds = await getCreatedWorldIds(userRef);
                    } catch (error) {
                        console.warn('Failed to load worlds created by user', error);
                    }
                    data = await database.getInstancesCreatedByUser(userRef, worldIds);
                } else if (props.variant === 'world') {
                    data = await database.getPreviousInstancesByWorldId({ id });
                } else {
                    data = await database.getPreviousInstancesByGroupId(id);
                }

                if (cancelled) return;
                const rows = Array.from(data.values(), (row) => {
                    row.$location = parseLocation(row.location);
                    row.timer = row.time > 0 ? timeToText(row.time) : '';
                    return row;
                });
                rawRows.value = rows.sort(compareByCreatedAt);
            } finally {
                if (!cancelled) loading.value = false;
            }
        },
        { immediate: true }
    );
</script>
