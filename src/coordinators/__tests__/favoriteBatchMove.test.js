import { beforeEach, describe, expect, it, vi } from 'vitest';
import { accountHub } from '../../services/accountHub';
import { watchState } from '../../services/watchState';
import {
    captureFavoriteBatchMoveAccount,
    moveFavoritesBatch,
    previewFavoriteBatchMove
} from '../favoriteBatchMove';

const mocks = vi.hoisted(() => ({
    add: vi.fn(),
    delete: vi.fn(),
    read: vi.fn(),
    limits: vi.fn(),
    invalidate: vi.fn(),
    projectAdd: vi.fn(),
    projectDelete: vi.fn(),
    cachedFavorite: vi.fn(),
    groups: vi.fn()
}));

vi.mock('../../api/favorite', () => ({
    default: {
        getFavorites: mocks.read,
        getFavoriteLimits: mocks.limits,
        addFavorite: mocks.add,
        deleteFavorite: mocks.delete
    },
    refetchActiveFavoriteQueries: mocks.invalidate
}));

vi.mock('../../services/accountHub', async () => {
    const { reactive } = await import('vue');
    return {
        accountHub: reactive({
            primaryId: 'usr_self',
            primarySession: {},
            viewMode: 'primary'
        })
    };
});

vi.mock('../../stores/user', () => ({
    useUserStore: () => ({ currentUser: { id: 'usr_self' } })
}));

vi.mock('../../stores/favorite', () => ({
    useFavoriteStore: () => ({
        getCachedFavoritesByObjectId: mocks.cachedFavorite,
        getCachedFavoriteGroupsByTypeName: mocks.groups
    })
}));

vi.mock('../favoriteCoordinator', () => ({
    handleFavoriteAdd: mocks.projectAdd,
    handleFavoriteDelete: mocks.projectDelete
}));

const source = {
    key: 'world:worlds1',
    type: 'world',
    name: 'worlds1',
    count: 2,
    capacity: 8
};
const target = {
    key: 'vrcPlusWorld:vrcPlusWorlds1',
    type: 'vrcPlusWorld',
    name: 'vrcPlusWorlds1',
    count: 0,
    capacity: 8
};
const firstId = 'wrld_1';
const secondId = 'wrld_2';

function member(id, group, recordId, tags = [group.name]) {
    return { id: recordId, favoriteId: id, type: group.type, tags };
}

function limits(targetCapacity = 8) {
    return {
        json: {
            maxFavoriteGroups: { world: 4, vrcPlusWorld: 4 },
            maxFavoritesPerGroup: { world: 8, vrcPlusWorld: targetCapacity }
        }
    };
}

describe('favorite batch move', () => {
    let remote;
    let cached;
    let nextRecord;
    beforeEach(() => {
        vi.resetAllMocks();
        accountHub.primaryId = 'usr_self';
        accountHub.primarySession = {};
        accountHub.viewMode = 'primary';
        watchState.isLoggedIn = true;
        remote = [
            member(firstId, source, 'fvrt_source1'),
            member(secondId, source, 'fvrt_source2')
        ];
        cached = new Map(
            remote.map((record) => [
                record.favoriteId,
                { ...record, $groupKey: source.key }
            ])
        );
        nextRecord = 1;
        mocks.cachedFavorite.mockImplementation((id) => cached.get(id));
        mocks.groups.mockReturnValue({
            [source.key]: source,
            [target.key]: target
        });
        // The endpoint may return fewer records than requested on any page.
        mocks.read.mockImplementation(async ({ offset }) => ({
            json: remote.slice(offset, offset + 1)
        }));
        mocks.limits.mockResolvedValue(limits());
        mocks.projectAdd.mockImplementation(({ json }) => {
            cached.set(json.favoriteId, {
                ...json,
                $groupKey: json.type + ':' + json.tags[0]
            });
        });
        mocks.projectDelete.mockImplementation((id, recordId) => {
            if (cached.get(id)?.id === recordId) {
                cached.delete(id);
            }
        });
        mocks.delete.mockImplementation(
            async ({ objectId }, { favoriteRecordId, shouldApply }) => {
                remote = remote.filter(({ id }) => id !== favoriteRecordId);
                if (shouldApply()) {
                    mocks.projectDelete(objectId, favoriteRecordId);
                }
            }
        );
        mocks.add.mockImplementation(async (payload) => {
            const json = { id: 'fvrt_added' + nextRecord++, ...payload };
            remote.push(json);
            return { json };
        });
    });

    it('previews only unique selected source favorites and accounts for a full target', () => {
        const preview = previewFavoriteBatchMove({
            ids: [firstId, secondId, firstId, 'wrld_missing'],
            source,
            target: { ...target, count: 7 },
            getFavorite: (id) => cached.get(id)
        });
        expect(preview).toEqual({
            entries: [{ id: firstId }, { id: secondId }],
            skipped: [{ id: 'wrld_missing', reason: 'sourceChanged' }],
            freeSlots: 1,
            canMove: false,
            status: 'capacity'
        });
    });

    it('rechecks server capacity and starts zero writes when the selection no longer fits', async () => {
        mocks.limits.mockResolvedValue(limits(1));
        const result = await moveFavoritesBatch({
            ids: [firstId, secondId],
            source,
            target
        });
        expect(result.status).toBe('capacity');
        expect(result.skipped).toEqual([
            { id: firstId, reason: 'capacity' },
            { id: secondId, reason: 'capacity' }
        ]);
        expect(mocks.read.mock.calls).toEqual(
            [0, 1, 2].map((offset) => [{ n: 100, offset }, { fresh: true }])
        );
        expect(mocks.delete).not.toHaveBeenCalled();
        expect(mocks.add).not.toHaveBeenCalled();
    });

    it('moves only a single-group membership and deletes by verified server record ID', async () => {
        remote.push(
            member(secondId, target, 'fvrt_existing'),
            member('wrld_3', source, 'fvrt_manytags', [source.name, 'worlds2'])
        );
        const progress = vi.fn();
        const result = await moveFavoritesBatch({
            ids: [firstId, secondId, 'wrld_3'],
            source,
            target,
            onProgress: progress
        });
        expect(result.moved).toEqual([{ id: firstId }]);
        expect(result.skipped).toEqual([
            { id: secondId, reason: 'alreadyInTarget' },
            { id: 'wrld_3', reason: 'duplicate' }
        ]);
        expect(mocks.delete).toHaveBeenCalledTimes(1);
        expect(mocks.delete).toHaveBeenCalledWith(
            { objectId: firstId },
            expect.objectContaining({ favoriteRecordId: 'fvrt_source1' })
        );
        expect(mocks.add).toHaveBeenCalledWith(
            { favoriteId: firstId, type: target.type, tags: [target.name] },
            expect.objectContaining({ silentSuccess: true })
        );
        expect(progress).toHaveBeenLastCalledWith({ completed: 3, total: 3 });
        expect(cached.get(firstId).$groupKey).toBe(target.key);
        expect(mocks.invalidate).toHaveBeenCalledTimes(1);
    });

    it('restores an item using its source group after a rejected target add', async () => {
        mocks.add.mockRejectedValueOnce(
            Object.assign(new Error('rejected'), { status: 400 })
        );
        const result = await moveFavoritesBatch({
            ids: [firstId, secondId],
            source,
            target
        });
        expect(result.restored).toEqual([{ id: firstId, reason: 'addFailed' }]);
        expect(result.moved).toEqual([{ id: secondId }]);
        expect(cached.get(firstId).$groupKey).toBe(source.key);
        expect(mocks.add.mock.calls.map(([payload]) => payload.tags)).toEqual([
            [target.name],
            [source.name],
            [target.name]
        ]);
    });

    it('projects a target membership confirmed after its response was lost without writing it again', async () => {
        mocks.add.mockImplementationOnce(async (payload) => {
            remote.push({ id: 'fvrt_lost', ...payload });
            throw new Error('response lost');
        });
        const result = await moveFavoritesBatch({
            ids: [firstId],
            source,
            target
        });
        expect(result.moved).toEqual([{ id: firstId }]);
        expect(mocks.add).toHaveBeenCalledTimes(1);
        expect(cached.get(firstId).id).toBe('fvrt_lost');
    });

    it('stops after a lost DELETE response when the original source membership is still present', async () => {
        mocks.delete.mockRejectedValueOnce(new Error('response lost'));
        const result = await moveFavoritesBatch({
            ids: [firstId, secondId],
            source,
            target
        });
        expect(result.status).toBe('stopped');
        expect(result.failed).toEqual([
            { id: firstId, reason: 'deleteFailed' }
        ]);
        expect(result.skipped).toEqual([
            { id: secondId, reason: 'notAttempted' }
        ]);
        expect(mocks.delete).toHaveBeenCalledTimes(1);
        expect(mocks.add).not.toHaveBeenCalled();
    });

    it('stops when the original group cannot be restored and reports the affected ID', async () => {
        mocks.add.mockRejectedValue(new Error('write failed'));
        const result = await moveFavoritesBatch({
            ids: [firstId, secondId],
            source,
            target
        });
        expect(result.status).toBe('stopped');
        expect(result.failed).toEqual([
            { id: firstId, reason: 'restoreFailed' }
        ]);
        expect(result.skipped).toEqual([
            { id: secondId, reason: 'notAttempted' }
        ]);
        expect(mocks.delete).toHaveBeenCalledTimes(1);
    });

    it('finishes the current item on the same account after its dialog closes', async () => {
        const account = captureFavoriteBatchMoveAccount();
        mocks.delete.mockImplementationOnce(async () => {
            remote.shift();
            account.dispose();
        });
        const result = await moveFavoritesBatch({
            ids: [firstId, secondId],
            source,
            target,
            account
        });
        expect(result.moved).toEqual([{ id: firstId }]);
        expect(result.skipped).toEqual([
            { id: secondId, reason: 'notAttempted' }
        ]);
        expect(mocks.add).toHaveBeenCalledTimes(1);
    });

    it('does not project a response or write again after the primary session changes', async () => {
        mocks.delete.mockImplementationOnce(async (_params, options) => {
            remote.shift();
            // Replacing the session is observable even when this is the same user.
            accountHub.primarySession = {};
            expect(options.shouldApply()).toBe(false);
        });
        const result = await moveFavoritesBatch({
            ids: [firstId, secondId],
            source,
            target
        });
        expect(result.status).toBe('accountChanged');
        expect(result.failed).toEqual([
            { id: firstId, reason: 'accountChanged' }
        ]);
        expect(mocks.add).not.toHaveBeenCalled();
        expect(mocks.projectAdd).not.toHaveBeenCalled();
        expect(mocks.invalidate).not.toHaveBeenCalled();
    });
});
