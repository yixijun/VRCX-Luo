import { parseLocation } from '../shared/utils/locationParser';
import { analysisDay } from './socialAnalysisDates';
import { analysisRoomType } from './socialAnalysisFriendLocations';

export function readAnalysisCurrentRoom(
    { gameRunning, loggingDisabled, leaving, currentTag, lastLocation, userId, friendIds },
    now = Date.now()
) {
    if (loggingDisabled) return { status: 'logging_disabled' };
    if (!gameRunning) return { status: 'game_not_running' };
    if (leaving || !currentTag || currentTag !== lastLocation?.location)
        return { status: 'room_not_verified' };
    const location = parseLocation(currentTag);
    if (!/^wrld_[a-z0-9-]+$/i.test(location.worldId) || !location.instanceName ||
        !Number.isFinite(lastLocation.date) || lastLocation.date <= 0 || lastLocation.date > now ||
        !lastLocation.playerList.has(userId))
        return { status: 'room_not_verified' };
    return {
        status: 'observed_on_device',
        world: location.worldId,
        label: lastLocation.name,
        roomType: analysisRoomType(location),
        players: lastLocation.playerList.size,
        friends: friendIds
            ? [...lastLocation.playerList.keys()].filter((id) => id !== userId && friendIds.has(id)).length
            : null,
        minutes: Math.floor((now - lastLocation.date) / 60_000),
        sampledAt: new Date(now).toISOString()
    };
}

export function projectAnalysisAccountData(source, enabled, registry) {
    const tables = {};
    const coverage = {};
    if (enabled.currentRoom) {
        const room = source.currentRoom;
        tables.current_room = room?.world ? [[
            registry.registerLocationWorld(room.world, room.label),
            room.roomType, room.players, room.friends, room.minutes
        ]] : [];
        coverage.currentRoom = { status: room?.status ?? 'room_not_verified', sampledAt: room?.sampledAt };
    }
    if (enabled.avatarUsage) {
        const { avatarUsage, avatarUsageLimited } = source;
        tables.avatar_usage = avatarUsage.flatMap(([id, used, ms, label]) => {
            const date = Date.parse(used);
            if (!/^avtr_[a-z0-9-]+$/i.test(id) || !Number.isFinite(date)) return [];
            return [[registry.entity('avatar', id, label), analysisDay(date),
                Number.isFinite(ms) && ms >= 0 ? Math.round(ms / 60_000) : null]];
        });
        coverage.avatarUsage = { status: 'recorded_totals', limited: avatarUsageLimited };
    }
    if (enabled.favoriteGroups || enabled.favoriteEntries) {
        const favorites = source.favoriteGroups;
        const groups = favorites?.ready ? favorites.rows : [];
        const collection = (group) =>
            registry.entity('collection', `${group.kind}:${group.storage}:${group.key}`, group.label);
        if (enabled.favoriteGroups) tables.favorite_groups = groups.map((group) => [
            collection(group),
            group.kind, group.storage, group.count, group.capacity
        ]);
        if (enabled.favoriteEntries) {
            const kinds = ['person', 'world', 'avatar'];
            tables.favorite_entries = groups.flatMap((group) => {
                const entities = new Map();
                for (const entry of group.entries ?? []) {
                    const id = favoriteEntryId(entry);
                    if (!validFavoriteId(id, group.kind) || entities.has(id)) continue;
                    entities.set(id, registry.entity(kinds[group.kind], id, entry?.ref?.name ?? entry?.name));
                }
                return [...entities].map(([id, key]) => [
                    collection(group),
                    group.kind === 1 ? key : null,
                    group.kind === 2 ? key : null,
                    group.kind === 0 ? key : null,
                    group.kind === 2 && source.usedFavoriteAvatars ? Number(source.usedFavoriteAvatars.has(id)) : null
                ]);
            });
        }
        coverage.favoriteGroups = { status: favorites?.ready ? 'synced_local_cache' : 'not_ready' };
    }
    return { tables, coverage };
}

function validFavoriteId(id, kind) {
    return typeof id === 'string' && [/^usr_[a-z0-9-]+$/i, /^wrld_[a-z0-9-]+$/i, /^avtr_[a-z0-9-]+$/i][kind]?.test(id);
}

function favoriteEntryId(entry) {
    return typeof entry === 'string' ? entry : entry?.id;
}

export function favoriteAvatarIds(groups) {
    if (!groups?.ready) return [];
    return [...new Set(groups.rows.filter((group) => group.kind === 2).flatMap((group) =>
        (group.entries ?? []).map(favoriteEntryId).filter((id) => validFavoriteId(id, 2))
    ))];
}
