import { effectScope, watch } from 'vue';
import favoriteRequest, { refetchActiveFavoriteQueries } from '../api/favorite';
import { accountHub } from '../services/accountHub';
import { watchState } from '../services/watchState';
import { useFavoriteStore } from '../stores/favorite';
import { useUserStore } from '../stores/user';
import { handleFavoriteAdd, handleFavoriteDelete } from './favoriteCoordinator';

/** @typedef {{ key: string, name: string, type: string, count: number, capacity: number }} FavoriteGroup */
/** @typedef {{ id: string, favoriteId: string, type: string, tags: string[] }} Membership */
/** @typedef {{ id: string, reason?: string }} ItemResult */
/** @typedef {{ isCurrent: () => boolean, dispose: () => void }} AccountLifetime */
/** @typedef {{ kind: 'moved' | 'skipped' | 'restored' | 'failed', reason?: string, stop?: boolean }} MoveOutcome */

const favoriteCategories = new Map([
    ['world', 'world'],
    ['vrcPlusWorld', 'world'],
    ['avatar', 'avatar'],
    ['friend', 'friend']
]);
const accountChanged = Symbol('favorite batch account changed');
let moveInProgress = false;

/** @param {boolean} trackView */
function captureAccountLifetime(trackView) {
    const userStore = useUserStore();
    const userId = userStore.currentUser.id;
    const primarySession = accountHub.primarySession;
    const view = () => (trackView ? accountHub.viewMode : 'primary');
    const matches = () =>
        Boolean(
            userId &&
            watchState.isLoggedIn &&
            view() === 'primary' &&
            userStore.currentUser.id === userId &&
            accountHub.primarySession === primarySession &&
            (!accountHub.primaryId || accountHub.primaryId === userId)
        );
    let invalidated = !matches();
    const scope = effectScope(true);
    scope.run(() =>
        watch(
            matches,
            () => {
                invalidated = true;
            },
            { flush: 'sync' }
        )
    );
    return {
        isCurrent: () => matches() && !invalidated,
        dispose() {
            invalidated = true;
            scope.stop();
        }
    };
}

/** Capture the account and view for a dialog before it can submit. */
export function captureFavoriteBatchMoveAccount() {
    return captureAccountLifetime(true);
}

function compatibleGroups(source, target) {
    const category = favoriteCategories.get(source?.type);
    return Boolean(
        category &&
        category === favoriteCategories.get(target?.type) &&
        source.key === source.type + ':' + source.name &&
        target.key === target.type + ':' + target.name &&
        source.name &&
        target.name &&
        source.key !== target.key
    );
}

function inGroup(membership, group) {
    return (
        membership.type === group.type && membership.tags.includes(group.name)
    );
}

/** @param {Membership} membership */
function validMembership(membership) {
    return Boolean(
        typeof membership?.id === 'string' &&
        /^fvrt_[\w-]+$/.test(membership.id) &&
        typeof membership.favoriteId === 'string' &&
        typeof membership.type === 'string' &&
        Array.isArray(membership.tags) &&
        membership.tags.every((tag) => typeof tag === 'string')
    );
}

/** @param {string[]} ids */
function uniqueIds(ids) {
    return [
        ...new Set(ids.filter((id) => typeof id === 'string' && id.length))
    ];
}

function classify(memberships, source, target) {
    if (memberships.some((membership) => inGroup(membership, target))) {
        return 'alreadyInTarget';
    }
    if (
        memberships.length > 1 ||
        memberships.some(({ tags }) => new Set(tags).size > 1)
    ) {
        return 'duplicate';
    }
    if (!memberships.length || !inGroup(memberships[0], source)) {
        return 'sourceChanged';
    }
    return undefined;
}

/**
 * @param {{
 *     ids: string[],
 *     source: FavoriteGroup | undefined,
 *     target: FavoriteGroup | undefined,
 *     getFavorite: (id: string) => Membership | Membership[] | undefined
 * }} options
 */
export function previewFavoriteBatchMove({ ids, source, target, getFavorite }) {
    /** @type {ItemResult[]} */
    const entries = [];
    /** @type {ItemResult[]} */
    const skipped = [];
    if (!compatibleGroups(source, target)) {
        return {
            entries,
            skipped,
            freeSlots: 0,
            canMove: false,
            status: 'invalidGroup'
        };
    }
    const freeSlots = Math.max(0, target.capacity - target.count);
    for (const id of uniqueIds(ids)) {
        const cached = getFavorite(id);
        const memberships = (Array.isArray(cached) ? cached : [cached]).filter(
            validMembership
        );
        const reason = classify(memberships, source, target);
        if (reason) {
            skipped.push({ id, reason });
        } else {
            entries.push({ id });
        }
    }
    const status =
        entries.length === 0
            ? 'empty'
            : entries.length > freeSlots
              ? 'capacity'
              : 'ready';
    return { entries, skipped, freeSlots, canMove: status === 'ready', status };
}

/** @param {AccountLifetime} account */
function assertCurrent(account) {
    if (!account.isCurrent()) {
        throw accountChanged;
    }
}

/** A recovery read must start after the mutation, independently of background refreshes. */
async function readMemberships(account) {
    /** @type {Membership[]} */
    const memberships = [];
    const recordIds = new Set();
    while (true) {
        assertCurrent(account);
        const { json } = await favoriteRequest.getFavorites(
            { n: 100, offset: memberships.length },
            { fresh: true }
        );
        assertCurrent(account);
        if (!Array.isArray(json) || !json.every(validMembership)) {
            throw new Error('Invalid favorite membership list');
        }
        if (!json.length) {
            return memberships;
        }
        for (const membership of json) {
            if (recordIds.has(membership.id)) {
                throw new Error(
                    'Favorite memberships changed during pagination'
                );
            }
            recordIds.add(membership.id);
            memberships.push(membership);
        }
    }
}

function activeGroups(source, target, limits, groups) {
    const groupValues = Object.values(groups);
    return [source, target].every((group) => {
        const typeGroups = groupValues.filter(
            ({ type }) => type === group.type
        );
        const index = typeGroups.findIndex(({ key }) => key === group.key);
        return index >= 0 && index < limits.maxFavoriteGroups[group.type];
    });
}

function payloadFor(id, group) {
    return { type: group.type, favoriteId: id, tags: [group.name] };
}

/** Update a single verified membership using the same projections as ordinary favorites. */
function reconcileMembership(id, membership, account) {
    assertCurrent(account);
    const favoriteStore = useFavoriteStore();
    const cached = favoriteStore.getCachedFavoritesByObjectId(id);
    if (
        cached?.id === membership?.id &&
        cached?.$groupKey ===
            (membership && membership.type + ':' + membership.tags[0])
    ) {
        return;
    }
    if (cached) {
        handleFavoriteDelete(id, cached.id);
    }
    if (membership) {
        const { type, favoriteId, tags } = membership;
        handleFavoriteAdd({
            json: membership,
            params: { type, favoriteId, tags }
        });
    }
}

async function addToGroup(id, group, account) {
    assertCurrent(account);
    // Apply only a response that confirms the intended membership and account.
    const { json } = await favoriteRequest.addFavorite(payloadFor(id, group), {
        shouldApply: () => false,
        silentSuccess: true
    });
    assertCurrent(account);
    if (
        !validMembership(json) ||
        json.favoriteId !== id ||
        !inGroup(json, group) ||
        new Set(json.tags).size !== 1
    ) {
        throw new Error('Unconfirmed favorite membership');
    }
    reconcileMembership(id, json, account);
}

async function readItem(id, account) {
    return (await readMemberships(account)).filter(
        ({ favoriteId }) => favoriteId === id
    );
}

function stopsBatch(error) {
    return error?.status === 401 || error?.status === 429;
}

function uncertainDelete(error) {
    return !error?.status || error.status >= 500;
}

/** @returns {Promise<MoveOutcome>} */
async function restoreAfterAddFailure(id, source, target, account, error) {
    const memberships = await readItem(id, account);
    if (
        memberships.length > 1 ||
        memberships.some(({ tags }) => new Set(tags).size > 1)
    ) {
        return { kind: 'failed', reason: 'unverified', stop: true };
    }
    const [membership] = memberships;
    if (membership) {
        reconcileMembership(id, membership, account);
        if (inGroup(membership, target)) {
            return { kind: 'moved', stop: stopsBatch(error) };
        }
        if (inGroup(membership, source)) {
            return {
                kind: 'restored',
                reason: 'addFailed',
                stop: stopsBatch(error)
            };
        }
        return { kind: 'failed', reason: 'sourceChanged', stop: true };
    }
    try {
        await addToGroup(id, source, account);
        return {
            kind: 'restored',
            reason: 'addFailed',
            stop: stopsBatch(error)
        };
    } catch {
        const recovered = await readItem(id, account);
        if (recovered.length === 1 && new Set(recovered[0].tags).size === 1) {
            const [favorite] = recovered;
            reconcileMembership(id, favorite, account);
            if (inGroup(favorite, source)) {
                return {
                    kind: 'restored',
                    reason: 'addFailed',
                    stop: stopsBatch(error)
                };
            }
            if (inGroup(favorite, target)) {
                return { kind: 'moved', stop: stopsBatch(error) };
            }
            return { kind: 'failed', reason: 'sourceChanged', stop: true };
        }
        return {
            kind: 'failed',
            reason: recovered.length ? 'unverified' : 'restoreFailed',
            stop: true
        };
    }
}

/** @returns {Promise<MoveOutcome>} */
async function moveOne(membership, source, target, account) {
    const { favoriteId: id, id: favoriteRecordId } = membership;
    assertCurrent(account);
    try {
        await favoriteRequest.deleteFavorite(
            { objectId: id },
            {
                favoriteRecordId,
                shouldApply: account.isCurrent,
                refreshQueries: false,
                silentSuccess: true
            }
        );
    } catch (error) {
        if (stopsBatch(error)) {
            return { kind: 'failed', reason: 'deleteFailed', stop: true };
        }
        const current = await readItem(id, account);
        if (
            current.length === 1 &&
            current[0].id === favoriteRecordId &&
            !classify(current, source, target)
        ) {
            return {
                kind: 'failed',
                reason: 'deleteFailed',
                stop: uncertainDelete(error)
            };
        }
        if (current.length || !uncertainDelete(error)) {
            if (current.length <= 1) {
                reconcileMembership(id, current[0], account);
            }
            return {
                kind: 'skipped',
                reason: classify(current, source, target) || 'sourceChanged'
            };
        }
        reconcileMembership(id, undefined, account);
    }
    try {
        await addToGroup(id, target, account);
        return { kind: 'moved' };
    } catch (error) {
        return restoreAfterAddFailure(id, source, target, account, error);
    }
}

/**
 * @param {{
 *   ids: string[],
 *   source: FavoriteGroup,
 *   target: FavoriteGroup,
 *   account?: AccountLifetime,
 *   onProgress?: (progress: { completed: number, total: number }) => void
 * }} options
 */
export async function moveFavoritesBatch({
    ids,
    source,
    target,
    account,
    onProgress
}) {
    const selected = uniqueIds(ids);
    const total = selected.length;
    const result = {
        status: 'complete',
        /** @type {ItemResult[]} */
        moved: [],
        /** @type {ItemResult[]} */
        skipped: [],
        /** @type {ItemResult[]} */
        restored: [],
        /** @type {ItemResult[]} */
        failed: []
    };
    let completed = 0;
    function record(kind, id, reason) {
        result[kind].push(reason ? { id, reason } : { id });
        onProgress?.({ completed: ++completed, total });
    }
    function finish(status, pending = selected, reason = 'notAttempted') {
        for (const id of pending) {
            record('skipped', id, reason);
        }
        result.status = status;
        return result;
    }
    if (moveInProgress) {
        return finish('busy');
    }
    if (!total) {
        return result;
    }
    if (!compatibleGroups(source, target)) {
        return finish('invalidGroup');
    }
    if (account?.isCurrent() === false || accountHub.viewMode !== 'primary') {
        return finish('accountChanged');
    }
    // An item that started on the same account can finish even if its dialog closes.
    const operationAccount = captureAccountLifetime(false);
    const favoriteStore = useFavoriteStore();
    let attemptedMutation = false;
    moveInProgress = true;
    try {
        let memberships;
        let limits;
        try {
            assertCurrent(operationAccount);
            const [records, response] = await Promise.all([
                readMemberships(operationAccount),
                favoriteRequest.getFavoriteLimits({ fresh: true })
            ]);
            assertCurrent(operationAccount);
            memberships = records;
            limits = response.json;
            if (!limits?.maxFavoriteGroups || !limits?.maxFavoritesPerGroup) {
                return finish('preflightFailed');
            }
        } catch (error) {
            return finish(
                error === accountChanged ? 'accountChanged' : 'preflightFailed'
            );
        }
        if (
            account?.isCurrent() === false ||
            accountHub.viewMode !== 'primary'
        ) {
            return finish('accountChanged');
        }
        if (
            !activeGroups(
                source,
                target,
                limits,
                favoriteStore.getCachedFavoriteGroupsByTypeName()
            )
        ) {
            return finish('invalidGroup');
        }
        const targetCapacity = limits.maxFavoritesPerGroup[target.type];
        const sourceCapacity = limits.maxFavoritesPerGroup[source.type];
        if (
            !Number.isInteger(targetCapacity) ||
            !Number.isInteger(sourceCapacity)
        ) {
            return finish('preflightFailed');
        }
        const targetCount = memberships.filter((membership) =>
            inGroup(membership, target)
        ).length;
        const sourceCount = memberships.filter((membership) =>
            inGroup(membership, source)
        ).length;
        if (sourceCount > sourceCapacity) {
            return finish('invalidGroup');
        }
        const byObjectId = Map.groupBy(
            memberships,
            ({ favoriteId }) => favoriteId
        );
        /** @type {Membership[]} */
        const entries = [];
        for (const id of selected) {
            const current = byObjectId.get(id) ?? [];
            const reason = classify(current, source, target);
            if (reason) {
                if (
                    current.length === 0 ||
                    (current.length === 1 &&
                        new Set(current[0].tags).size === 1)
                ) {
                    reconcileMembership(id, current[0], operationAccount);
                }
                record('skipped', id, reason);
            } else {
                entries.push(current[0]);
            }
        }
        if (entries.length > targetCapacity - targetCount && entries.length) {
            return finish(
                'capacity',
                entries.map(({ favoriteId }) => favoriteId),
                'capacity'
            );
        }
        for (const [index, membership] of entries.entries()) {
            const pending = () =>
                entries.slice(index + 1).map(({ favoriteId }) => favoriteId);
            if (
                !operationAccount.isCurrent() ||
                account?.isCurrent() === false ||
                accountHub.viewMode !== 'primary'
            ) {
                return finish('accountChanged', [
                    membership.favoriteId,
                    ...pending()
                ]);
            }
            let outcome;
            try {
                attemptedMutation = true;
                outcome = await moveOne(
                    membership,
                    source,
                    target,
                    operationAccount
                );
            } catch {
                outcome = {
                    kind: 'failed',
                    reason: operationAccount.isCurrent()
                        ? 'unverified'
                        : 'accountChanged',
                    stop: true
                };
            }
            record(outcome.kind, membership.favoriteId, outcome.reason);
            if (outcome.stop) {
                return finish(
                    operationAccount.isCurrent() ? 'stopped' : 'accountChanged',
                    pending()
                );
            }
        }
        return result;
    } finally {
        if (attemptedMutation && operationAccount.isCurrent()) {
            refetchActiveFavoriteQueries();
        }
        operationAccount.dispose();
        moveInProgress = false;
    }
}
