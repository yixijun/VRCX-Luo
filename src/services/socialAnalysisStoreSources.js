import { useFavoriteStore } from '../stores/favorite';
import { useFriendStore } from '../stores/friend';
import { useGroupStore } from '../stores/group';
import { useUserStore } from '../stores/user';
import { useWorldStore } from '../stores/world';
import { watchState } from './watchState';
import { readCurrentFriendLocation } from './socialAnalysisFriendLocations';

export function analysisStoreSources(account) {
    const friends = useFriendStore();
    const groups = useGroupStore();
    const favorites = useFavoriteStore();
    const user = useUserStore();
    const worlds = useWorldStore();
    const friendIds = () =>
        user.currentUser.id === account.userId
            ? (user.currentUser.friends ?? []).filter(
                  (id) => id !== account.userId
              )
            : [];
    const friendName = (id) =>
        user.cachedUsers.get(id)?.displayName ?? friends.friends.get(id)?.name;
    const friendsReady = () => watchState.isFriendsLoaded && user.currentUser.id === account.userId;
    return {
        getFriendIds: friendIds,
        getKnownWorlds: () => worlds.cachedWorlds,
        getGroups: () => ({
            ready: groups.currentUserGroupsInit,
            groups: groups.currentUserGroups
        }),
        getFavoriteWorlds: () => ({
            ready: watchState.isFavoritesLoaded,
            ids: [
                ...favorites.localWorldFavoritesList,
                ...favorites.favoriteWorlds.map((item) => item.id)
            ]
        }),
        getKnownEvents: () =>
            groups.groupDialog.visible
                ? (groups.groupDialog.calendar ?? [])
                : [],
        getReferenceEntries(kind) {
            if (kind === 'group' && groups.currentUserGroupsInit)
                return [...groups.currentUserGroups].map(([id, group]) => [
                    id,
                    group.name
                ]);
            if (kind === 'person' && watchState.isFriendsLoaded)
                return friendIds().map((id) => [id, friendName(id)]);
            return [];
        },
        getPresence: (ids) => ({
            ready: friendsReady(),
            states: [...ids].map((id) => [id, friends.friends.get(id)?.state])
        }),
        getFriendLocations(ids) {
            const ready = friendsReady();
            const rows = ready ? [...ids].flatMap((id) => {
                const location = readCurrentFriendLocation(friends.friends.get(id));
                return location ? [[id, location]] : [];
            }) : [];
            return { ready, rows, sampledAt: new Date().toISOString() };
        },
        entityName: (kind, id) => {
            if (kind === 'person') return friendName(id);
            if (kind === 'group')
                return (
                    groups.currentUserGroups.get(id)?.name ??
                    groups.cachedGroups.get(id)?.name
                );
            if (kind === 'world') return worlds.cachedWorlds.get(id)?.name;
        }
    };
}
