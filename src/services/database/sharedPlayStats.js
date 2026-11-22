import { parseLocation } from '../../shared/utils/locationParser.js';
import sqliteService from '../sqlite.js';

export function isSharedPlayRoom(location) {
    const { worldId, instanceId } = parseLocation(location);
    return worldId.startsWith('wrld_') && Boolean(instanceId);
}

const joinKey = (location, start, name) =>
    JSON.stringify([location, start, name]);
const playerKey = (id, name) => id || name;
const timelineTypes =
    "('location', 'location-destination', 'vrc-quit', 'player-joined', 'player-left')";

function collectCompletedVisits(rows, ownerId) {
    const visits = new Map();
    let source;
    let room;

    function closeVisit(player, end) {
        if (end <= player.start) return;
        visits.set(joinKey(room.location, player.start, player.name), {
            userId: player.userId,
            end
        });
    }

    function closeRoom(end) {
        for (const player of room.players.values()) closeVisit(player, end);
        room = undefined;
    }

    for (const [file, location, payload] of rows) {
        if (source !== file) {
            source = file;
            room = undefined;
        }
        const [, dt, type, name, playerId = ''] = JSON.parse(payload);
        const timestamp = Date.parse(dt);
        if (!Number.isFinite(timestamp)) continue;

        if (type === 'location') {
            room =
                name === location && isSharedPlayRoom(location)
                    ? { location, start: timestamp, players: new Map() }
                    : undefined;
            continue;
        }
        if (!room || location !== room.location || timestamp < room.start)
            continue;
        if (
            type === 'location-destination' ||
            type === 'vrc-quit' ||
            (type === 'player-left' && playerId && playerId === ownerId)
        ) {
            closeRoom(timestamp);
            continue;
        }

        let key = playerKey(playerId, name);
        if (!key) continue;
        const players = room.players;
        if (!players.has(key) && name) {
            const matches = [...players].filter(
                ([, player]) =>
                    player.name === name && (!playerId || !player.userId)
            );
            if (matches.length === 1) key = matches[0][0];
        }
        if (type === 'player-joined') {
            if (!players.has(key)) {
                players.set(key, { start: timestamp, name, userId: playerId });
            } else if (playerId && key !== playerId) {
                const player = players.get(key);
                players.delete(key);
                players.set(playerId, { ...player, userId: playerId });
            }
        } else if (type === 'player-left' && players.has(key)) {
            closeVisit(players.get(key), timestamp);
            players.delete(key);
        }
    }
    return visits;
}

let journalCache;

export async function getSharedPlayVisits(ownerId) {
    if (!ownerId) return new Map();
    const scope = sqliteService.scope;
    const connection = scope ? sqliteService.forScope(scope) : sqliteService;
    let exists = false;
    await connection.execute(() => {
        exists = true;
    }, "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'game_log_ingest'");
    if (!exists) return new Map();

    let lastId;
    await connection.execute(
        ([id]) => {
            lastId = id;
        },
        `SELECT id FROM game_log_ingest
        WHERE json_extract(payload, '$[2]') IN ${timelineTypes} ORDER BY id DESC LIMIT 1`
    );
    if (lastId === undefined) return new Map();
    if (
        scope &&
        journalCache?.scope === scope &&
        journalCache.ownerId === ownerId &&
        journalCache.lastId === lastId
    ) {
        return journalCache.visits;
    }
    const visits = readSharedPlayVisits(connection, lastId, ownerId);
    const cached = { scope, ownerId, lastId, visits };
    journalCache = cached;
    try {
        return await visits;
    } catch (error) {
        if (journalCache === cached) journalCache = undefined;
        throw error;
    }
}

async function readSharedPlayVisits(connection, lastId, ownerId) {
    const rows = [];
    await connection.execute(
        (row) => rows.push(row),
        `
        SELECT source, location, payload FROM game_log_ingest
        WHERE id <= @lastId AND json_extract(payload, '$[2]') IN ${timelineTypes}
        ORDER BY source, line_number, id`,
        { '@lastId': lastId }
    );
    return collectCompletedVisits(rows, ownerId);
}

/** Resolve each observation against completed visits from the account journal. */
export function getSharedPlayPeriods(events, visits, userId) {
    const recoveredStarts = new Map();
    const recoveredEnds = new Map();
    const key = (event, timestamp) =>
        JSON.stringify([
            event.location,
            userId || playerKey(event.userId, event.displayName),
            timestamp
        ]);
    for (const event of events) {
        if (event.type !== 'OnPlayerJoined') continue;
        const start = Date.parse(event.createdAt);
        const visit = visits.get(
            joinKey(event.location, start, event.displayName)
        );
        const id = event.userId || userId;
        if (!visit || (visit.userId && id && visit.userId !== id)) continue;
        const interval = { start, end: visit.end };
        recoveredStarts.set(key(event, start), interval);
        recoveredEnds.set(key(event, visit.end), interval);
    }

    const periods = [];
    for (const event of events) {
        const end = Date.parse(event.createdAt);
        if (!Number.isFinite(end)) continue;
        const duration =
            Number.isFinite(event.time) &&
            event.time > 0 &&
            (event.type === 'OnPlayerLeft' || event.type === 'LegacySharedPlay')
                ? event.time
                : 0;
        const start = end - duration;
        let interval;
        if (event.type === 'OnPlayerJoined') {
            interval = recoveredStarts.get(key(event, start));
        } else if (event.type === 'OnPlayerLeft') {
            interval =
                recoveredEnds.get(key(event, end)) ||
                recoveredStarts.get(key(event, start));
        }
        periods.push({ event, ...(interval || { start, end }) });
    }
    return periods;
}

/** Merge overlapping durations for one player, keeping exact room identity. */
export function mergeSharedPlayPeriods(periods) {
    const byRoom = new Map();
    for (const period of periods) {
        if (period.start >= period.end) continue;
        const { location } = period.event;
        if (!byRoom.has(location)) byRoom.set(location, []);
        byRoom.get(location).push(period);
    }

    const merged = [];
    for (const roomPeriods of byRoom.values()) {
        roomPeriods.sort((a, b) => a.start - b.start);
        let current;
        for (const period of roomPeriods) {
            if (!current || period.start > current.end) {
                current = { ...period };
                merged.push(current);
            } else if (period.end > current.end) {
                current.end = period.end;
                current.event = period.event;
            }
        }
    }
    return merged;
}

export function sumSharedPlayTime(events, visits, userId) {
    return mergeSharedPlayPeriods(
        getSharedPlayPeriods(events, visits, userId)
    ).reduce((total, { start, end }) => total + end - start, 0);
}
