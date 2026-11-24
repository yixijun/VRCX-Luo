import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import AccountDatabaseBackupDialog from '../AccountDatabaseBackupDialog.vue';
import { watchState } from '@/services/watchState';

const mocks = vi.hoisted(() => ({
    list: vi.fn(),
    backup: vi.fn(),
    autoBackup: vi.fn(),
    getBool: vi.fn(),
    setBool: vi.fn(),
    prompt: vi.fn(),
    showFile: vi.fn(),
    success: vi.fn(),
    error: vi.fn()
}));

vi.mock('@/services/sqlite', () => ({
    default: { hasPrimaryScope: true, scope: 'account-a' }
}));
vi.mock('@/services/config', () => ({
    default: { getBool: mocks.getBool, setBool: mocks.setBool }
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
const autoPreference = 'VRCX_accountDatabaseAutoBackup_account-a';

beforeEach(() => {
    vi.resetAllMocks();
    watchState.isLoggedIn = true;
    let autoBackupEnabled = false;
    mocks.getBool.mockImplementation(async () => autoBackupEnabled);
    mocks.setBool.mockImplementation(async (_key, enabled) => { autoBackupEnabled = enabled; });
    vi.stubGlobal('SQLite', {
        ListAccountDatabaseBackups: mocks.list,
        BackupAccountDatabase: mocks.backup,
        RunAutomaticAccountDatabaseBackup: mocks.autoBackup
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
    expect(mocks.showFile).toHaveBeenCalledWith(existing.Path, false);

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
    mocks.success.mock.calls[0][1].action.onClick();
    expect(mocks.showFile).toHaveBeenLastCalledWith(latest.Path, false);
    wrapper.unmount();
});

it('remembers the account’s automatic backup preference and refreshes after the first backup', async () => {
    mocks.list.mockResolvedValueOnce(JSON.stringify([existing])).mockResolvedValue(JSON.stringify([
        { ...latest, Automatic: true }, existing
    ]));
    mocks.autoBackup.mockResolvedValue(latest.Path);
    const wrapper = mount(AccountDatabaseBackupDialog, { props: { open: true } });
    await flushPromises();

    const getSwitch = () => wrapper.get('[role="switch"]');
    expect(getSwitch().attributes('aria-checked')).toBe('false');
    expect(mocks.autoBackup).not.toHaveBeenCalled();
    await getSwitch().trigger('click');
    await flushPromises();

    expect(mocks.getBool).toHaveBeenCalledWith(autoPreference, false);
    expect(mocks.setBool).toHaveBeenCalledExactlyOnceWith(autoPreference, true);
    expect(mocks.autoBackup).toHaveBeenCalledExactlyOnceWith('account-a');
    expect(wrapper.text()).toContain('sqlite_table_size.account_backup_auto_name');
    expect(getSwitch().attributes('aria-checked')).toBe('true');

    await wrapper.setProps({ open: false });
    await wrapper.setProps({ open: true });
    await flushPromises();
    expect(getSwitch().attributes('aria-checked')).toBe('true');
    await getSwitch().trigger('click');
    await flushPromises();
    expect(mocks.setBool).toHaveBeenLastCalledWith(autoPreference, false);
    expect(mocks.autoBackup).toHaveBeenCalledTimes(1);
    wrapper.unmount();
});
