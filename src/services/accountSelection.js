const pendingPrimarySwitchKey = 'VRCX_pendingPrimaryAccountSwitch';

export function queuePrimaryAccountSwitch(accountIds) {
    sessionStorage.setItem(pendingPrimarySwitchKey, JSON.stringify(accountIds));
}

export function takePrimaryAccountSwitch() {
    const pending = sessionStorage.getItem(pendingPrimarySwitchKey);
    if (!pending) return [];
    sessionStorage.removeItem(pendingPrimarySwitchKey);
    try {
        const ids = JSON.parse(pending);
        return Array.isArray(ids) && ids.every(
            (id) => typeof id === 'string' && /^[a-z0-9_-]+$/i.test(id)
        ) ? ids : [];
    } catch {
        return [];
    }
}

export async function loginAccountSelection(accountIds, credentials, {
    accountHub, relogin, waitForLoginComplete, resolvePassword, onSecondaryFailure
}) {
    const [primaryId, ...secondaryIds] = accountIds;
    const primary = credentials[primaryId];
    if (!primary) return false;

    await relogin(primary);
    if (!(await waitForLoginComplete(primaryId))) return false;
    const primarySession = accountHub.primarySession;
    for (const id of secondaryIds) {
        if (accountHub.primarySession !== primarySession) return false;
        const entry = credentials[id];
        if (!entry) continue;
        try {
            await accountHub.addSession(entry, resolvePassword);
        } catch {
            if (accountHub.primarySession !== primarySession) return false;
            onSecondaryFailure(entry);
        }
    }
    return accountHub.primarySession === primarySession;
}
