import { beforeEach, describe, expect, test, vi } from 'vitest';

const mockRequest = vi.fn();
const mockInvalidateActive = vi.fn().mockResolvedValue();
const mockHandleFavoriteAdd = vi.fn();
const mockHandleFavoriteDelete = vi.fn();
const mockHandleFavoriteGroupClear = vi.fn();

vi.mock('../../services/request', () => ({
    request: (...args) => mockRequest(...args)
}));

vi.mock('../../stores', () => ({
    useUserStore: () => ({
        currentUser: { id: 'usr_me' }
    })
}));

vi.mock('../../coordinators/favoriteCoordinator', () => ({
    handleFavoriteAdd: (...args) => mockHandleFavoriteAdd(...args),
    handleFavoriteDelete: (...args) => mockHandleFavoriteDelete(...args),
    handleFavoriteGroupClear: (...args) => mockHandleFavoriteGroupClear(...args)
}));

vi.mock('../../queries', () => ({
    queryCache: {
        invalidateActive: (...args) => mockInvalidateActive(...args)
    },
    queryKeys: {
        favoriteScope: () => ['favorite']
    }
}));

import favoriteRequest from '../favorite';

describe('favorite query sync', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    test('favorite mutations invalidate active favorite queries', async () => {
        mockRequest.mockResolvedValue({ ok: true });

        await favoriteRequest.addFavorite({
            type: 'world',
            favoriteId: 'wrld_1'
        });
        await favoriteRequest.deleteFavorite({ objectId: 'fav_1' });
        await favoriteRequest.saveFavoriteGroup({
            type: 'world',
            group: 'worlds1',
            displayName: 'Worlds'
        });
        await favoriteRequest.clearFavoriteGroup({
            type: 'world',
            group: 'worlds1'
        });

        expect(mockInvalidateActive).toHaveBeenCalledTimes(4);
        expect(mockInvalidateActive).toHaveBeenCalledWith(['favorite']);
    });

    test('batch deletion uses the selected favorite record in the request', async () => {
        mockRequest.mockResolvedValue({ ok: true });

        await favoriteRequest.deleteFavorite(
            { objectId: 'wrld_1' },
            { favoriteRecordId: 'fvrt_1', shouldApply: () => true }
        );

        expect(mockRequest).toHaveBeenCalledWith(
            'favorites/fvrt_1',
            expect.objectContaining({ method: 'DELETE' })
        );
        expect(mockHandleFavoriteDelete).toHaveBeenCalledWith(
            'wrld_1',
            'fvrt_1'
        );
        expect(mockInvalidateActive).toHaveBeenCalledWith(['favorite']);
    });

    test('batch preflight requests bypass in-flight GET reuse', async () => {
        mockRequest.mockResolvedValue([]);
        const params = { n: 100, offset: 0 };

        await favoriteRequest.getFavorites(params, { fresh: true });
        await favoriteRequest.getFavoriteLimits({ fresh: true });

        expect(mockRequest).toHaveBeenCalledWith('favorites', {
            method: 'GET',
            params,
            dedupeGet: false
        });
        expect(mockRequest).toHaveBeenCalledWith('auth/user/favoritelimits', {
            method: 'GET',
            dedupeGet: false
        });
    });

    test.each(['add', 'delete'])(
        'a late batch %s response leaves the active account cache untouched',
        async (mutation) => {
            let finishRequest;
            mockRequest.mockImplementationOnce(
                () =>
                    new Promise((resolve) => {
                        finishRequest = resolve;
                    })
            );
            let isCurrent = true;
            const options = {
                favoriteRecordId: 'fvrt_1',
                shouldApply: () => isCurrent
            };

            const response =
                mutation === 'add'
                    ? favoriteRequest.addFavorite(
                          {
                              type: 'world',
                              favoriteId: 'wrld_1',
                              tags: 'worlds2'
                          },
                          options
                      )
                    : favoriteRequest.deleteFavorite(
                          { objectId: 'wrld_1' },
                          options
                      );
            isCurrent = false;
            finishRequest({ ok: true });
            await response;

            expect(mockHandleFavoriteAdd).not.toHaveBeenCalled();
            expect(mockHandleFavoriteDelete).not.toHaveBeenCalled();
            expect(mockInvalidateActive).not.toHaveBeenCalled();
        }
    );
});
