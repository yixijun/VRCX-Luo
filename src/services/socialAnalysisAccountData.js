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
    if (enabled.favoriteGroups) {
        const favorites = source.favoriteGroups;
        tables.favorite_groups = favorites?.ready ? favorites.rows.map((group) => [
            registry.entity('collection', `${group.kind}:${group.storage}:${group.key}`, group.label),
            group.kind, group.storage, group.count, group.capacity
        ]) : [];
        coverage.favoriteGroups = { status: favorites?.ready ? 'synced_local_cache' : 'not_ready' };
    }
    return { tables, coverage };
}
