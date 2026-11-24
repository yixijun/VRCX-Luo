<template>
    <BackupManagerDialog v-model:open="open" :title="t(key('account_backup'))" :table="table" :loading="loading">
        <template #settings>
            <p class="text-sm text-muted-foreground">{{ t(key('account_backup_description')) }}</p>
        </template>
        <template #secondary-actions>
            <Button size="sm" variant="outline" @click="emit('open-archive')">
                {{ t(key('account_archive_open')) }}
            </Button>
        </template>
        <template #actions>
            <Button size="sm" variant="outline" :disabled="busy" :aria-busy="busy" @click="createBackup">
                <LoaderCircle v-if="busy" class="motion-safe:animate-spin" aria-hidden="true" />
                {{ t(busy ? key('account_backup_progress') : 'dialog.registry_backup.backup') }}
            </Button>
        </template>
    </BackupManagerDialog>
</template>

<script setup>
    import { LoaderCircle } from 'lucide-vue-next';
    import { ref, watch } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { toast } from 'vue-sonner';
    import { Button } from '@/components/ui/button';
    import { useVrcxVueTable } from '@/lib/table/useVrcxVueTable';
    import sqliteService from '@/services/sqlite';
    import { watchState } from '@/services/watchState';
    import { openFolderGeneric } from '@/shared/utils';
    import { useModalStore } from '@/stores/modal';
    import BackupManagerDialog from './BackupManagerDialog.vue';
    import { createColumns } from './registryBackupColumns.jsx';

    const open = defineModel('open', { type: Boolean, default: false });
    const emit = defineEmits(['open-archive']);
    const { t } = useI18n();
    const key = (name) => `view.settings.advanced.advanced.sqlite_table_size.${name}`;
    const modalStore = useModalStore();
    const rows = ref([]);
    const loading = ref(false);
    const busy = ref(false);
    let listRevision = 0;

    const { table } = useVrcxVueTable({
        persistKey: 'accountDatabaseBackupDialog',
        get data() {
            return rows.value;
        },
        columns: createColumns({ onShowFile: (row) => openFolderGeneric(row.path) }),
        getRowId: (row) => row.path,
        enablePagination: false,
        initialSorting: [{ id: 'date', desc: true }]
    });

    function isCurrentAccount(scope) {
        return watchState.isLoggedIn && sqliteService.hasPrimaryScope && scope === sqliteService.scope;
    }

    async function loadBackups() {
        const scope = sqliteService.scope;
        if (!open.value || !isCurrentAccount(scope)) return;
        const revision = ++listRevision;
        loading.value = true;
        try {
            const result = await SQLite.ListAccountDatabaseBackups(scope);
            if (revision === listRevision && open.value && isCurrentAccount(scope)) {
                rows.value = JSON.parse(result).map(({ Name, Date, Path }) => ({ name: Name, date: Date, path: Path }));
            }
        } catch (error) {
            if (revision === listRevision && open.value) {
                console.error('[AccountDatabase] Could not list backups', error);
                toast.error(t(key('account_backup_list_failed')));
            }
        } finally {
            if (revision === listRevision) loading.value = false;
        }
    }

    watch(
        open,
        (visible) => {
            if (visible) {
                void loadBackups();
            } else {
                listRevision++;
                rows.value = [];
                loading.value = false;
            }
        },
        { immediate: true }
    );

    watch(
        () => watchState.isLoggedIn,
        (loggedIn) => {
            if (!loggedIn) open.value = false;
        }
    );

    async function createBackup() {
        const scope = sqliteService.scope;
        if (!open.value || !isCurrentAccount(scope) || busy.value) return;
        busy.value = true;
        try {
            const { ok, value } = await modalStore.prompt({
                title: t('prompt.backup_name.header'),
                description: t(key('account_backup_name_hint')),
                inputValue: t(key('account_backup')),
                pattern: /^(?=.*\S)[\p{L}\p{M}\p{N} _.()-]{1,80}$/u,
                errorMessage: t(key('account_backup_name_hint'))
            });
            if (!ok || !open.value) return;
            if (!isCurrentAccount(scope)) {
                toast.error(t(key('account_backup_account_changed')));
                return;
            }
            const path = await SQLite.BackupAccountDatabase(scope, value.trim());
            toast.success(t(key('account_backup_success')), {
                action: { label: t(key('account_backup_show')), onClick: () => openFolderGeneric(path) }
            });
            await loadBackups();
        } catch (error) {
            console.error('[AccountDatabase] Could not create backup', error);
            toast.error(t(key('account_backup_failed')));
        } finally {
            busy.value = false;
        }
    }
</script>
