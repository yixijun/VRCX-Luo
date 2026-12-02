import { useFavoriteStore } from '../stores/favorite';
import { useFriendStore } from '../stores/friend';
import { useGameStore } from '../stores/game';
import { useGroupStore } from '../stores/group';
import { useInstanceStore } from '../stores/instance';
import { useLocationStore } from '../stores/location';
import { useAdvancedSettingsStore } from '../stores/settings/advanced';
import { useUserStore } from '../stores/user';
import { useWorldStore } from '../stores/world';
import { watchState } from './watchState';
import { readCurrentFriendLocation } from './socialAnalysisFriendLocations';
import { readAnalysisCurrentRoom } from './socialAnalysisAccountData';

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
        getCurrentRoom(ids) {
            const location = useLocationStore();
            return readAnalysisCurrentRoom({
                gameRunning: useGameStore().isGameRunning,
                loggingDisabled: useAdvancedSettingsStore().gameLogDisabled,
                leaving: location.isLeavingInstance,
                currentTag: useInstanceStore().currentInstanceLocation?.tag,
                lastLocation: location.lastLocation,
                userId: account.userId,
                friendIds: friendsReady() ? ids : null
            });
        },
        getFavoriteGroups(includeEntries = false) {
            const ready = watchState.isFavoritesLoaded && user.currentUser.id === account.userId;
            if (!ready) return { ready, rows: [] };
            const entriesByGroup = new Map();
            if (includeEntries) {
                for (const entry of favorites.cachedFavorites.values()) {
                    if (!entriesByGroup.has(entry.$groupKey)) entriesByGroup.set(entry.$groupKey, []);
                    const label = favorites.state.favoriteObjects.get(entry.favoriteId)?.name;
                    entriesByGroup.get(entry.$groupKey).push({ id: entry.favoriteId, name: label });
                }
            }
            const sources = [
                { remote: favorites.favoriteFriendGroups, local: favorites.localFriendFavorites },
                { remote: favorites.favoriteWorldGroups, local: favorites.localWorldFavorites },
                { remote: favorites.favoriteAvatarGroups, local: favorites.localAvatarFavorites }
            ];
            return {
                ready,
                rows: sources.flatMap(({ remote, local }, kind) => [
                    ...remote.map((group) => ({
                        key: group.key,
                        label: group.displayName || group.name,
                        kind,
                        storage: 0,
                        count: group.count,
                        capacity: group.capacity,
                        ...(includeEntries && { entries: entriesByGroup.get(group.key) ?? [] })
                    })),
                    ...Object.entries(local).map(([label, items]) => ({
                        key: label,
                        label,
                        kind,
                        storage: 1,
                        count: items.length,
                        capacity: null,
                        ...(includeEntries && { entries: [...items] })
                    }))
                ])
            };
        },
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
