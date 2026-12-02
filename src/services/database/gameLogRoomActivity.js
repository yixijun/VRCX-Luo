import { parseLocation } from '../../shared/utils/locationParser.js';

/** Extract the current account's own join from a room verified by the host. */
export function getCurrentRoomVisit(verifiedRoom, userId) {
    if (!verifiedRoom || !userId) return null;
    const [room, ...events] = verifiedRoom.logs;
    if (room?.type !== 'location') return null;
    const location = parseLocation(room.location);
    if (!location.worldId.startsWith('wrld_') || !location.instanceId) return null;

    const roomStart = Date.parse(room.dt);
    let joinedAt;
    for (const event of events) {
        if (event.userId !== userId) continue;
        const time = Date.parse(event.dt);
        if (time < roomStart || !Number.isFinite(time)) continue;
        if (event.type === 'player-joined') joinedAt ??= time;
        if (event.type === 'player-left') joinedAt = undefined;
    }
    if (!Number.isFinite(roomStart) || joinedAt === undefined) return null;
    return {
        id: `active:${verifiedRoom.source}:${joinedAt}`,
        user_id: userId,
        location: room.location,
        world_name: room.worldName || '',
        joinedAt
    };
}

/** Reconstruct completed visits from ordered events in one account's journal. */
export function collectRecordedRoomVisits(rows, userId) {
    const visits = [];
    let currentSource;
    /** @type {{location: string, worldName: string, requestedAt: number, joinedAt?: number, displayName?: string} | undefined} */
    let room;
    for (const [source, id, location, payload] of rows) {
        if (source !== currentSource) {
            currentSource = source;
            room = undefined;
        }
        const [, dt, type, value, playerIdOrWorldName] = JSON.parse(payload);
        const timestamp = Date.parse(dt);
        if (type === 'location') {
            const parsed = parseLocation(value);
            room = parsed.worldId.startsWith('wrld_') && parsed.instanceId && value === location
                ? { location, worldName: playerIdOrWorldName || '', requestedAt: timestamp }
                : undefined;
            continue;
        }
        if (!room) continue;

        if (type === 'player-joined' && playerIdOrWorldName === userId &&
            room.location === location && timestamp >= room.requestedAt) {
            room.joinedAt ??= timestamp;
            room.displayName = value || '';
            continue;
        }

        const roomEnded = type === 'vrc-quit' || type === 'location-destination';
        const selfLeft = type === 'player-left' && playerIdOrWorldName === userId;
        if (!roomEnded && !selfLeft) continue;
        if (location === room.location && room.joinedAt !== undefined && timestamp > room.joinedAt) {
            visits.push([
                `journal:${id}`, dt, 'OnPlayerLeft', room.displayName, location,
                userId, timestamp - room.joinedAt, room.worldName, room.requestedAt
            ]);
        }
        room = undefined;
    }
    return visits;
}
