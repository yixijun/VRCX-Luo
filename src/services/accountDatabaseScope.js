export const unassignedDatabaseScope = 'unassigned';
export const deviceConfigDatabaseScope = 'device-config';

export function computeUserPrefix(userId) {
    if (typeof userId !== 'string' || !/^[a-z0-9_-]+$/i.test(userId)) {
        throw new Error('Invalid account ID');
    }
    const prefix = userId.replaceAll('-', '').replaceAll('_', '');
    if (!prefix) throw new Error('Invalid account database prefix');
    return /^\d/.test(prefix) ? `_${prefix}` : prefix;
}
