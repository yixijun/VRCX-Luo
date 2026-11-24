import { ref } from 'vue';
import configRepository from './config';
import sqliteService from './sqlite';
import { watchState } from './watchState';

export const accountDatabaseBackupRevision = ref(0);
const runningScopes = new Set();
const preferenceKey = (scope) => `VRCX_accountDatabaseAutoBackup_${scope}`;

export function getAccountDatabaseAutoBackup(scope) {
    return configRepository.getBool(preferenceKey(scope), false);
}

export function setAccountDatabaseAutoBackup(scope, enabled) {
    return configRepository.setBool(preferenceKey(scope), enabled);
}

export async function tryAutomaticAccountDatabaseBackup() {
    if (!watchState.isLoggedIn || !sqliteService.hasPrimaryScope) return;
    const scope = sqliteService.scope;
    try {
        if (!(await getAccountDatabaseAutoBackup(scope))) return;
        if (!watchState.isLoggedIn || sqliteService.scope !== scope || runningScopes.has(scope)) return;

        runningScopes.add(scope);
        try {
            if (await SQLite.RunAutomaticAccountDatabaseBackup(scope)) accountDatabaseBackupRevision.value++;
        } finally {
            runningScopes.delete(scope);
        }
    } catch (error) {
        console.error('[AccountDatabase] Automatic backup failed', error);
    }
}
