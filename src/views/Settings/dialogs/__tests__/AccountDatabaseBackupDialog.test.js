import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AccountDatabaseBackupDialog from '../AccountDatabaseBackupDialog.vue';
import { watchState } from '@/services/watchState';

const mocks = vi.hoisted(() => ({
    list: vi.fn(),
    backup: vi.fn(),
    prompt: vi.fn(),
    showFile: vi.fn(),
    success: vi.fn(),
    error: vi.fn()
}));

vi.mock('@/services/sqlite', () => ({
    default: { hasPrimaryScope: true, scope: 'account-a' }
}));
vi.mock('@/stores/modal', () => ({
    useModalStore: () => ({ prompt: mocks.prompt })
}));
vi.mock('@/shared/utils', () => ({
    openFolderGeneric: mocks.showFile
}));
vi.mock('vue-sonner', () => ({
    toast: { error: mocks.error, success: mocks.success }
}));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));
vi.mock('../registryBackupColumns.jsx', () => ({
    createColumns: (actions) => actions
}));
vi.mock('@/lib/table/useVrcxVueTable', () => ({
    useVrcxVueTable: (options) => ({ table: { options } })
}));
vi.mock('../BackupManagerDialog.vue', () => ({
    default: {
        props: ['open', 'table'],
        template: `
            <div v-if="open">
                <slot name="settings" />
                <button v-for="row of table.options.data" :key="row.path" @click="table.options.columns.onShowFile(row)">
                    {{ row.name }}
                </button>
                <slot name="secondary-actions" />
                <slot name="actions" />
            </div>`
    }
}));

const existing = {
    Name: 'Existing snapshot',
    Date: '2026-11-24T14:00:00Z',
    Path: 'C:/archive/backups/first.sqlite3'
};
const latest = {
    Name: 'New snapshot',
    Date: '2026-11-24T14:30:00Z',
    Path: 'C:/archive/backups/new.sqlite3'
};

beforeEach(() => {
    vi.resetAllMocks();
    watchState.isLoggedIn = true;
    vi.stubGlobal('SQLite', {
        ListAccountDatabaseBackups: mocks.list,
        BackupAccountDatabase: mocks.backup
    });
});

afterEach(() => {
    watchState.isLoggedIn = false;
    vi.unstubAllGlobals();
});

it('loads backups for the active account, opens a row, and refreshes after the named backup', async () => {
    mocks.list
        .mockResolvedValueOnce(JSON.stringify([existing]))
        .mockResolvedValueOnce(JSON.stringify([latest, existing]));
    mocks.prompt.mockResolvedValue({ ok: true, value: ' New snapshot ' });
    mocks.backup.mockResolvedValue(latest.Path);

    const wrapper = mount(AccountDatabaseBackupDialog, { props: { open: true } });
    await flushPromises();
    expect(mocks.list).toHaveBeenCalledWith('account-a');
    const existingRow = wrapper
        .findAll('button')
        .find((button) => button.text() === existing.Name);
    await existingRow.trigger('click');
    expect(mocks.showFile).toHaveBeenCalledWith(existing.Path);

    const backupButton = wrapper
        .findAll('button')
        .find((button) => button.text() === 'dialog.registry_backup.backup');
    await backupButton.trigger('click');
    await flushPromises();
    expect(mocks.prompt).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'prompt.backup_name.header' })
    );
    expect(mocks.backup).toHaveBeenCalledExactlyOnceWith(
        'account-a',
        latest.Name
    );
    expect(wrapper.text()).toContain(latest.Name);
    expect(mocks.list).toHaveBeenCalledTimes(2);
    wrapper.unmount();
});
