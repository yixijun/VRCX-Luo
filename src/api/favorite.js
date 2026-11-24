import { useFavoriteStore, useUserStore } from '../stores';
import {
    handleFavoriteAdd,
    handleFavoriteDelete,
    handleFavoriteGroupClear
} from '../coordinators/favoriteCoordinator';
import { queryCache, queryKeys } from '../queries';
import { request } from '../services/request';

/**
 *
 */
function getCurrentUserId() {
    return useUserStore().currentUser.id;
}

/**
 *
 */
export function refetchActiveFavoriteQueries() {
    queryCache.invalidateActive(queryKeys.favoriteScope()).catch((err) => {
        console.error('Failed to refresh favorite queries:', err);
    });
}

const favoriteReq = {
    getFavoriteLimits({ fresh = false } = {}) {
        return request('auth/user/favoritelimits', {
            method: 'GET',
            ...(fresh ? { dedupeGet: false } : {})
        }).then((json) => {
            const args = {
                json
            };
            return args;
        });
    },

    /**
     * @type {import('../types/api/favorite').GetFavorites}
     */
    getFavorites(params, { fresh = false } = {}) {
        return request('favorites', {
            method: 'GET',
            params,
            ...(fresh ? { dedupeGet: false } : {})
        }).then((json) => {
            const args = {
                json,
                params
            };
            return args;
        });
    },

    /**
     * @type {import('../types/api/favorite').AddFavorite}
     */
    addFavorite(params, { shouldApply, silentSuccess = false } = {}) {
        return request('favorites', {
            method: 'POST',
            params,
            ...(silentSuccess ? { silentSuccess } : {})
        }).then((json) => {
            const args = {
                json,
                params
            };
            if (!shouldApply || shouldApply(json)) {
                handleFavoriteAdd(args);
                refetchActiveFavoriteQueries();
            }
            return args;
        });
    },

    /**
     * @param {{ objectId: string }} params
     * @param {{ favoriteRecordId?: string, shouldApply?: (json: any) => boolean, refreshQueries?: boolean, silentSuccess?: boolean }} [options]
     * @returns { Promise<{json: any, params}> }
     */
    deleteFavorite(
        params,
        {
            favoriteRecordId,
            shouldApply,
            refreshQueries = true,
            silentSuccess = false
        } = {}
    ) {
        const deleteId = favoriteRecordId
            ? encodeURIComponent(favoriteRecordId)
            : params.objectId;
        return request(`favorites/${deleteId}`, {
            method: 'DELETE',
            ...(silentSuccess ? { silentSuccess } : {})
        }).then((json) => {
            const args = {
                json,
                params
            };
            if (!shouldApply || shouldApply(json)) {
                if (favoriteRecordId) {
                    handleFavoriteDelete(params.objectId, favoriteRecordId);
                } else {
                    handleFavoriteDelete(params.objectId);
                }
                if (refreshQueries) {
                    refetchActiveFavoriteQueries();
                }
            }
            return args;
        });
    },

    /**
     * @param {{ n: number, offset: number, type: string }} params
     * @returns { Promise<{json: any, params}> }
     */
    getFavoriteGroups(params) {
        return request('favorite/groups', {
            method: 'GET',
            params
        }).then((json) => {
            const args = {
                json,
                params
            };
            return args;
        });
    },

    /**
     *
     * @param {{ type: string, group: string, displayName?: string, visibility?: string }} params group is a name
     * @returns { Promise<{json: any, params}> }
     */
    saveFavoriteGroup(params) {
        return request(
            `favorite/group/${params.type}/${params.group}/${getCurrentUserId()}`,
            {
                method: 'PUT',
                params
            }
        ).then((json) => {
            const args = {
                json,
                params
            };
            refetchActiveFavoriteQueries();
            return args;
        });
    },

    /**
     * @param {{
     *    type: string,
     *    group: string
     * }} params
     * @returns { Promise<{json: any, params}> }
     */
    clearFavoriteGroup(params) {
        return request(
            `favorite/group/${params.type}/${params.group}/${getCurrentUserId()}`,
            {
                method: 'DELETE',
                params
            }
        ).then((json) => {
            const args = {
                json,
                params
            };
            handleFavoriteGroupClear(args);
            refetchActiveFavoriteQueries();
            return args;
        });
    },

    /**
     * @type {import('../types/api/favorite').GetFavoriteWorlds}
     */
    getFavoriteWorlds(params) {
        return request('worlds/favorites', {
            method: 'GET',
            params
        }).then((json) => {
            const args = {
                json,
                params
            };
            return args;
        });
    },

    /**
     * @type {import('../types/api/favorite').GetFavoriteAvatars}
     */
    getFavoriteAvatars(params) {
        return request('avatars/favorites', {
            method: 'GET',
            params
        }).then((json) => {
            const args = {
                json,
                params
            };
            return args;
        });
    }
};

export default favoriteReq;
