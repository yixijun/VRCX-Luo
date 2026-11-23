import { dbVars } from '../database';
import sqliteService from '../sqlite.js';
import {
    buildEscapedVipFilter,
    buildParameterizedVipFilter,
    GAME_LOG_LOCATION_FILTER_MAP,
    GAME_LOG_TABLE_FILTER_MAP,
    resolveGameLogFilterFlags
} from './gameLogQueryParameters.js';
import { projectGameLogRow } from './gameLogRowProjection.js';
import { collectRecordedRoomVisits } from './gameLogRoomActivity.js';
import {
    getSharedPlayPeriods,
    getSharedPlayVisits,
    isSharedPlayRoom,
    mergeSharedPlayPeriods,
    sumSharedPlayTime
} from './sharedPlayStats.js';

async function getSharedPlayEvents(userIds, displayNames, { location = '', all = false } = {}) {
    const events = [];
    const appendEvent = ([createdAt, userId, time, location, displayName, type, id]) => {
        events.push({ createdAt, userId, time, location, displayName, type, id });
    };
    const byUserIds = 'user_id IN (SELECT value FROM json_each(@userIds))';
    const byUserOrNames = `${byUserIds} OR ((user_id IS NULL OR user_id = '') AND display_name IN (SELECT value FROM json_each(@names)))`;
    let filter = byUserOrNames;
    let legacyFilter = byUserIds;
    let args = { '@userIds': JSON.stringify(userIds), '@names': JSON.stringify(displayNames) };
    let legacyArgs = { '@userIds': args['@userIds'] };
    if (location || all) {
        filter = location ? 'location = @location' : "user_id <> '' AND user_id <> @ownerId";
        legacyFilter = filter;
        args = location ? { '@location': location } : { '@ownerId': dbVars.userId };
        legacyArgs = args;
    }
    await sqliteService.execute(
        appendEvent,
        `SELECT created_at, user_id, time, location, display_name, type, id
         FROM gamelog_join_leave
         WHERE ${filter}
         ORDER BY created_at DESC, id DESC`,
        args
    );
    if ((userIds.length || location || all) && await hasGameLogTable('legacy_shared_play_v1')) {
        await sqliteService.execute((row) => appendEvent([
            ...row.slice(0, 6), row.slice(6)
        ]), `
            SELECT strftime('%Y-%m-%dT%H:%M:%fZ', ended_at / 1000.0, 'unixepoch'),
                   user_id, ended_at - started_at, location, display_name, 'LegacySharedPlay',
                   started_at, ended_at, display_name
            FROM legacy_shared_play_v1
            WHERE ${legacyFilter}`, legacyArgs);
        events.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    }
    return events;
}

function groupSharedPlayEvents(events) {
    const identities = new Map();
    for (const { userId, displayName } of events) {
        if (!userId || !displayName) continue;
        if (!identities.has(displayName)) identities.set(displayName, userId);
        else if (identities.get(displayName) !== userId) identities.set(displayName, '');
    }
    const byPlayer = new Map();
    for (const event of events) {
        const id = event.userId || identities.get(event.displayName) || '';
        const key = JSON.stringify([id, id ? '' : event.displayName]);
        if (!byPlayer.has(key)) byPlayer.set(key, { id, events: [] });
        byPlayer.get(key).events.push(event);
    }
    return byPlayer;
}

function countSharedPlayRooms(events) {
    return new Set(events.map(({ location }) => location).filter(isSharedPlayRoom)).size;
}

async function hasGameLogTable(name) {
    let exists = false;
    await sqliteService.execute(() => {
        exists = true;
    }, "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = @name", { '@name': name });
    return exists;
}

let journalVisitsCache;
async function getRecordedRoomVisits(userId) {
    const scope = sqliteService.scope;
    if (!userId || !(await hasGameLogTable('game_log_ingest'))) return [];
    let lastId;
    await sqliteService.execute(([id]) => { lastId = id; }, 'SELECT MAX(id) FROM game_log_ingest');
    if (!lastId) return [];
    if (scope && journalVisitsCache?.scope === scope && journalVisitsCache.userId === userId && journalVisitsCache.lastId === lastId) {
        return journalVisitsCache.visits;
    }
    const rows = [];
    await sqliteService.execute((row) => rows.push(row), `
        SELECT source, id, location, payload FROM game_log_ingest
        WHERE id <= @lastId AND (
            json_extract(payload, '$[2]') IN ('location', 'location-destination', 'vrc-quit')
            OR (json_extract(payload, '$[2]') IN ('player-joined', 'player-left')
                AND json_extract(payload, '$[4]') = @userId)
        )
        ORDER BY source, line_number, id`,
        { '@lastId': lastId, '@userId': userId });
    const visits = collectRecordedRoomVisits(rows, userId);
    journalVisitsCache = { scope, userId, lastId, visits };
    return visits;
}

export async function withRecordedRoomTimes(rows) {
    if (!rows.length) return rows;
    const visits = await getRecordedRoomVisits(dbVars.userId);
    if (!visits.length) return rows;
    const times = new Map();
    const key = (location, start) => JSON.stringify([location, start]);
    for (const [, date, , , location, , , , start] of visits) {
        times.set(key(location, start), Date.parse(date) - start);
    }
    return rows.map((row) => {
        const time = times.get(key(row.location, Date.parse(row.created_at)));
        return time > 0 ? { ...row, time } : row;
    });
}

async function getOwnCompletedRoomVisits(userId) {
    const visits = (await getRecordedRoomVisits(userId)).map(
        ([, date, , , location, , duration, , requestedAt]) => [date, duration, location, requestedAt]
    );
    await sqliteService.execute(
        (row) => visits.push(row),
        `SELECT created_at, time, location FROM gamelog_join_leave
         WHERE user_id = @userId AND type = 'OnPlayerLeft' AND time > 0
           AND location IS NOT NULL AND location NOT IN ('', 'traveling')`,
        { '@userId': userId }
    );
    if (await hasGameLogTable('legacy_instance_activity_v1')) {
        await sqliteService.execute(
            (row) => visits.push(row),
            'SELECT created_at, time, location FROM legacy_instance_activity_v1 WHERE user_id = @userId',
            { '@userId': userId }
        );
    }
    return visits;
}

async function getRelationshipPlayPeriodsByUser() {
    const events = await getSharedPlayEvents([], [], { all: true });
    const periodsByUser = new Map();
    if (!events.length) return periodsByUser;
    const visits = await getSharedPlayVisits(dbVars.userId);
    for (const { id, events: playerEvents } of groupSharedPlayEvents(events).values()) {
        const periods = mergeSharedPlayPeriods(getSharedPlayPeriods(playerEvents, visits, id)).filter(
            ({ event }) => isSharedPlayRoom(event.location)
        );
        if (periods.length) periodsByUser.set(id, periods);
    }
    return periodsByUser;
}

function summarizeRelationshipDays(periodsByUser) {
    const results = [];
    for (const [userId, periods] of periodsByUser) {
        const byDay = new Map();
        for (const { event, start, end } of periods) {
            const day = new Date(end).toISOString().slice(0, 10);
            if (!byDay.has(day)) {
                byDay.set(day, { time: 0, rooms: new Set(), end: 0, displayName: '' });
            }
            const entry = byDay.get(day);
            entry.time += end - start;
            entry.rooms.add(event.location);
            if (end >= entry.end) {
                entry.end = end;
                entry.displayName = event.displayName;
            }
        }
        for (const [day, { time, rooms, displayName }] of byDay) {
            results.push({ userId, displayName, day, totalTime: time, joinCount: rooms.size });
        }
    }
    return results.sort((a, b) => a.day.localeCompare(b.day));
}

const gameLog = {
    async getGamelogDatabase() {
        var gamelogDatabase = [];
        var date = new Date();
        date.setDate(date.getDate() - 1); // 24 hour limit
        var dateOffset = date.toJSON();
        await sqliteService.execute((dbRow) => {
            var row = {
                rowId: dbRow[0],
                created_at: dbRow[1],
                type: 'Location',
                location: dbRow[2],
                worldId: dbRow[3],
                worldName: dbRow[4],
                time: dbRow[5],
                groupName: dbRow[6]
            };
            gamelogDatabase.push(row);
        }, `SELECT * FROM gamelog_location WHERE created_at >= date('${dateOffset}') ORDER BY created_at DESC, id DESC LIMIT ${dbVars.maxTableSize}`);
        await sqliteService.execute((dbRow) => {
            var row = {
                rowId: dbRow[0],
                created_at: dbRow[1],
                type: dbRow[2],
                displayName: dbRow[3],
                location: dbRow[4],
                userId: dbRow[5],
                time: dbRow[6]
            };
            gamelogDatabase.push(row);
        }, `SELECT * FROM gamelog_join_leave WHERE created_at >= date('${dateOffset}') ORDER BY created_at DESC, id DESC LIMIT ${dbVars.maxTableSize}`);
        await sqliteService.execute((dbRow) => {
            var row = {
                rowId: dbRow[0],
                created_at: dbRow[1],
                type: 'PortalSpawn',
                displayName: dbRow[2],
                location: dbRow[3],
                userId: dbRow[4],
                instanceId: dbRow[5],
                worldName: dbRow[6]
            };
            gamelogDatabase.push(row);
        }, `SELECT * FROM gamelog_portal_spawn WHERE created_at >= date('${dateOffset}') ORDER BY created_at DESC, id DESC LIMIT ${dbVars.maxTableSize}`);
        await sqliteService.execute((dbRow) => {
            var row = {
                rowId: dbRow[0],
                created_at: dbRow[1],
                type: 'VideoPlay',
                videoUrl: dbRow[2],
                videoName: dbRow[3],
                videoId: dbRow[4],
                location: dbRow[5],
                displayName: dbRow[6],
                userId: dbRow[7]
            };
            gamelogDatabase.push(row);
        }, `SELECT * FROM gamelog_video_play WHERE created_at >= date('${dateOffset}') ORDER BY created_at DESC, id DESC LIMIT ${dbVars.maxTableSize}`);
        await sqliteService.execute((dbRow) => {
            var row = {
                rowId: dbRow[0],
                created_at: dbRow[1],
                type: dbRow[3],
                resourceUrl: dbRow[2],
                location: dbRow[4]
            };
            gamelogDatabase.push(row);
        }, `SELECT * FROM gamelog_resource_load WHERE created_at >= date('${dateOffset}') ORDER BY created_at DESC, id DESC LIMIT ${dbVars.maxTableSize}`);
        await sqliteService.execute((dbRow) => {
            var row = {
                rowId: dbRow[0],
                created_at: dbRow[1],
                type: 'Event',
                data: dbRow[2]
            };
            gamelogDatabase.push(row);
        }, `SELECT * FROM gamelog_event WHERE created_at >= date('${dateOffset}') ORDER BY created_at DESC, id DESC LIMIT ${dbVars.maxTableSize}`);
        await sqliteService.execute((dbRow) => {
            var row = {
                rowId: dbRow[0],
                created_at: dbRow[1],
                type: 'External',
                message: dbRow[2],
                displayName: dbRow[3],
                userId: dbRow[4],
                location: dbRow[5]
            };
            gamelogDatabase.push(row);
        }, `SELECT * FROM gamelog_external WHERE created_at >= date('${dateOffset}') ORDER BY created_at DESC, id DESC LIMIT ${dbVars.maxTableSize}`);
        var compareByCreatedAt = function (a, b) {
            var A = a.created_at;
            var B = b.created_at;
            if (A < B) {
                return -1;
            }
            if (A > B) {
                return 1;
            }
            return 0;
        };
        gamelogDatabase.sort(compareByCreatedAt);
        if (gamelogDatabase.length > dbVars.maxTableSize) {
            gamelogDatabase.splice(
                0,
                gamelogDatabase.length - dbVars.maxTableSize
            );
        }
        return gamelogDatabase;
    },

    async addGamelogLocationToDatabase(entry) {
        const rowId = await sqliteService.executeInsert(
            `INSERT OR IGNORE INTO gamelog_location (created_at, location, world_id, world_name, time, group_name) VALUES (@created_at, @location, @world_id, @world_name, @time, @group_name)`,
            {
                '@created_at': entry.created_at,
                '@location': entry.location,
                '@world_id': entry.worldId,
                '@world_name': entry.worldName,
                '@time': entry.time,
                '@group_name': entry.groupName
            }
        );
        return rowId ? { ...entry, rowId } : undefined;
    },

    updateGamelogLocationTimeToDatabase(entry) {
        return sqliteService.executeNonQuery(
            `UPDATE gamelog_location SET time = @time
             WHERE created_at = @created_at AND @time > 0
               AND (time IS NULL OR time = 0 OR @time < time)`,
            {
                '@created_at': entry.created_at,
                '@time': entry.time
            }
        );
    },

    async addGamelogJoinLeaveToDatabase(entry) {
        const rowId = await sqliteService.executeInsert(
            `INSERT OR IGNORE INTO gamelog_join_leave (created_at, type, display_name, location, user_id, time) VALUES (@created_at, @type, @display_name, @location, @user_id, @time)`,
            {
                '@created_at': entry.created_at,
                '@type': entry.type,
                '@display_name': entry.displayName,
                '@location': entry.location,
                '@user_id': entry.userId,
                '@time': entry.time
            }
        );
        return rowId ? { ...entry, rowId } : undefined;
    },

    async addGamelogJoinLeaveBulk(inputData) {
        if (inputData.length === 0) {
            return [];
        }
        const entries = await Promise.all(
            inputData.map((entry) => this.addGamelogJoinLeaveToDatabase(entry))
        );
        return entries.filter(Boolean);
    },

    async addGamelogPortalSpawnToDatabase(entry) {
        const rowId = await sqliteService.executeInsert(
            `INSERT OR IGNORE INTO gamelog_portal_spawn (created_at, display_name, location, user_id, instance_id, world_name) VALUES (@created_at, @display_name, @location, @user_id, @instance_id, @world_name)`,
            {
                '@created_at': entry.created_at,
                '@display_name': entry.displayName,
                '@location': entry.location,
                '@user_id': entry.userId,
                '@instance_id': entry.instanceId,
                '@world_name': entry.worldName
            }
        );
        return rowId ? { ...entry, rowId } : undefined;
    },

    async addGamelogVideoPlayToDatabase(entry) {
        const rowId = await sqliteService.executeInsert(
            `INSERT OR IGNORE INTO gamelog_video_play (created_at, video_url, video_name, video_id, location, display_name, user_id) VALUES (@created_at, @video_url, @video_name, @video_id, @location, @display_name, @user_id)`,
            {
                '@created_at': entry.created_at,
                '@video_url': entry.videoUrl,
                '@video_name': entry.videoName,
                '@video_id': entry.videoId,
                '@location': entry.location,
                '@display_name': entry.displayName,
                '@user_id': entry.userId
            }
        );
        return rowId ? { ...entry, rowId } : undefined;
    },

    updateGamelogVideoPlayName(rowId, videoName) {
        return sqliteService.executeNonQuery(
            `UPDATE gamelog_video_play SET video_name = @video_name WHERE id = @id`,
            {
                '@video_name': videoName,
                '@id': rowId
            }
        );
    },

    async addGamelogResourceLoadToDatabase(entry) {
        const rowId = await sqliteService.executeInsert(
            `INSERT OR IGNORE INTO gamelog_resource_load (created_at, resource_url, resource_type, location) VALUES (@created_at, @resource_url, @resource_type, @location)`,
            {
                '@created_at': entry.created_at,
                '@resource_url': entry.resourceUrl,
                '@resource_type': entry.type,
                '@location': entry.location
            }
        );
        return rowId ? { ...entry, rowId } : undefined;
    },

    async addGamelogEventToDatabase(entry) {
        const rowId = await sqliteService.executeInsert(
            `INSERT OR IGNORE INTO gamelog_event (created_at, data) VALUES (@created_at, @data)`,
            {
                '@created_at': entry.created_at,
                '@data': entry.data
            }
        );
        return rowId ? { ...entry, rowId } : undefined;
    },

    async addGamelogExternalToDatabase(entry) {
        const rowId = await sqliteService.executeInsert(
            `INSERT OR IGNORE INTO gamelog_external (created_at, message, display_name, user_id, location) VALUES (@created_at, @message, @display_name, @user_id, @location)`,
            {
                '@created_at': entry.created_at,
                '@message': entry.message,
                '@display_name': entry.displayName,
                '@user_id': entry.userId,
                '@location': entry.location
            }
        );
        return rowId ? { ...entry, rowId } : undefined;
    },

    async getLastVisit(worldId, currentWorldMatch) {
        var count = currentWorldMatch ? 2 : 1;
        var ref = {
            created_at: '',
            worldId: ''
        };
        await sqliteService.execute(
            (row) => {
                ref = {
                    created_at: row[0],
                    worldId: row[1]
                };
            },
            `SELECT created_at, world_id FROM gamelog_location WHERE world_id = @worldId ORDER BY created_at DESC, id DESC LIMIT @count`,
            {
                '@worldId': worldId,
                '@count': count
            }
        );
        return ref;
    },

    async getVisitCount(worldId) {
        var ref = {
            visitCount: 0,
            worldId: ''
        };
        await sqliteService.execute(
            (row) => {
                ref = {
                    visitCount: row[0],
                    worldId
                };
            },
            `SELECT COUNT(DISTINCT location) FROM gamelog_location WHERE world_id = @worldId`,
            {
                '@worldId': worldId
            }
        );
        return ref;
    },

    async getTimeSpentInWorld(worldId) {
        var ref = {
            timeSpent: 0,
            worldId
        };
        await sqliteService.execute(
            (row) => {
                if (typeof row[0] === 'number') {
                    ref.timeSpent += row[0];
                }
            },
            `SELECT time FROM gamelog_location WHERE world_id = @worldId`,
            {
                '@worldId': worldId
            }
        );
        return ref;
    },

    async getLastGroupVisit(groupId) {
        var ref = {
            created_at: ''
        };
        await sqliteService.execute(
            (row) => {
                ref = {
                    created_at: row[0]
                };
            },
            `SELECT created_at FROM gamelog_location WHERE location LIKE @groupId ORDER BY created_at DESC, id DESC LIMIT 1`,
            {
                '@groupId': `%${groupId}%`
            }
        );
        return ref;
    },

    async getPreviousInstancesByGroupId(groupId) {
        const data = new Map();
        await sqliteService.execute(
            (dbRow) => {
                let time = 0;
                if (dbRow[2]) {
                    time = dbRow[2];
                }
                var ref = data.get(dbRow[1]);
                if (typeof ref !== 'undefined') {
                    time += ref.time;
                }
                var row = {
                    created_at: dbRow[0],
                    location: dbRow[1],
                    time,
                    worldName: dbRow[3],
                    groupName: dbRow[4]
                };
                data.set(row.location, row);
            },
            `SELECT created_at, location, time, world_name, group_name
             FROM gamelog_location
             WHERE location LIKE @groupId
             ORDER BY created_at DESC, id DESC`,
            {
                '@groupId': `%${groupId}%`
            }
        );
        return data;
    },

    async getLastSeen(input, inCurrentWorld) {
        const count = inCurrentWorld ? 2 : 1;
        let ref = {
            created_at: '',
            userId: ''
        };
        await sqliteService.execute(
            (row) => {
                if (row[1]) {
                    ref = {
                        created_at: row[0],
                        userId: row[1]
                    };
                } else {
                    ref = {
                        created_at: row[0],
                        userId: input.id
                    };
                }
            },
            `SELECT created_at, user_id FROM gamelog_join_leave WHERE user_id = @userId OR display_name = @displayName ORDER BY created_at DESC, id DESC LIMIT @count`,
            {
                '@userId': input.id,
                '@displayName': input.displayName,
                '@count': count
            }
        );
        return ref;
    },

    async getLastJoinTimeForUserAtLocation(input, location) {
        let joinTime = null;
        await sqliteService.execute(
            (row) => {
                const ts = Date.parse(row[0]);
                if (!isNaN(ts)) {
                    joinTime = ts;
                }
            },
            `SELECT created_at FROM gamelog_join_leave WHERE type = 'OnPlayerJoined' AND (user_id = @userId OR display_name = @displayName) AND location = @location ORDER BY created_at DESC, id DESC LIMIT 1`,
            {
                '@userId': input.id,
                '@displayName': input.displayName,
                '@location': location
            }
        );
        return joinTime;
    },

    async getRecentlyMetUsers(currentUserId, limit = 8) {
        const results = [];
        await sqliteService.execute(
            (row) => {
                results.push({
                    displayName: row[0],
                    userId: row[1],
                    lastSeen: row[2]
                });
            },
            `SELECT display_name, user_id, MAX(created_at) AS last_seen
             FROM gamelog_join_leave
             WHERE (type = 'OnPlayerJoined' OR type = 'OnPlayerLeft')
               AND user_id != @currentUserId
               AND user_id IS NOT NULL
               AND user_id != ''
             GROUP BY user_id
             ORDER BY MAX(created_at) DESC, MAX(id) DESC
             LIMIT @limit`,
            {
                '@currentUserId': currentUserId,
                '@limit': limit
            }
        );
        return results;
    },

    async getRecentlyJoinedLocations(limit = 10) {
        const results = [];
        await sqliteService.execute(
            (row) => {
                results.push({
                    worldId: row[0],
                    worldName: row[1],
                    location: row[2],
                    lastVisited: row[3]
                });
            },
            `SELECT world_id, world_name, location, MAX(created_at) AS last_visited
             FROM gamelog_location
             WHERE world_id IS NOT NULL AND world_id != ''
             GROUP BY world_id
             ORDER BY MAX(created_at) DESC, MAX(id) DESC
             LIMIT @limit`,
            { '@limit': limit }
        );
        return results;
    },

    async getJoinCount(input) {
        const events = await getSharedPlayEvents(
            [input.id].filter(Boolean),
            [input.displayName].filter(Boolean)
        );
        const encounters = events.filter(({ type }) =>
            type === 'OnPlayerJoined' || type === 'LegacySharedPlay'
        );
        return { joinCount: countSharedPlayRooms(encounters), userId: input.id };
    },

    async getTimeSpent(input) {
        const { timeSpent, userId } = await this.getUserStats(input, false);
        return { timeSpent, userId };
    },

    async getUserStats(input, inCurrentWorld) {
        const events = await getSharedPlayEvents(
            [input.id].filter(Boolean),
            [input.displayName].filter(Boolean)
        );
        const previousDisplayNames = new Map();
        for (const { displayName, createdAt } of events) {
            if (displayName !== input.displayName && !previousDisplayNames.has(displayName)) {
                previousDisplayNames.set(displayName, createdAt);
            }
        }
        let lastSeen = events[0]?.createdAt || '';
        if (inCurrentWorld && events.length > 1) lastSeen = events[1].createdAt;
        return {
            timeSpent: events.length ? sumSharedPlayTime(events, await getSharedPlayVisits(dbVars.userId), input.id) : 0,
            lastSeen,
            joinCount: countSharedPlayRooms(events),
            userId: input.id,
            previousDisplayNames
        };
    },

    async getAllUserStats(userIds, displayNames) {
        if (!userIds.length && !displayNames.length) return [];
        const events = await getSharedPlayEvents(userIds, displayNames);
        if (!events.length) return [];
        const visits = await getSharedPlayVisits(dbVars.userId);
        return Array.from(groupSharedPlayEvents(events).values(), ({ id, events: playerEvents }) => ({
            lastSeen: playerEvents[0].createdAt,
            userId: id,
            timeSpent: sumSharedPlayTime(playerEvents, visits, id),
            joinCount: countSharedPlayRooms(playerEvents),
            displayName: playerEvents[0].displayName
        }));
    },

    async getGameLogByLocation(instanceId, filters, vipList = []) {
        const { query: vipQuery, args: vipArgs } =
            buildParameterizedVipFilter(vipList);
        const {
            location,
            onplayerjoined,
            onplayerleft,
            portalspawn,
            videoplay,
            resourceload_string,
            resourceload_image
        } = resolveGameLogFilterFlags(filters, GAME_LOG_LOCATION_FILTER_MAP);

        const baseColumns = [
            'id',
            'created_at',
            'type',
            'display_name',
            'location',
            'user_id',
            'time',
            'world_id',
            'world_name',
            'group_name',
            'instance_id',
            'video_url',
            'video_name',
            'video_id',
            'resource_url',
            'resource_type'
        ].join(', ');

        const selects = [];
        if (location) {
            selects.push(
                `SELECT * FROM (SELECT id, created_at, 'Location' AS type, NULL AS display_name, location, NULL AS user_id, time, world_id, world_name, group_name, NULL AS instance_id, NULL AS video_url, NULL AS video_name, NULL AS video_id, NULL AS resource_url, NULL AS resource_type FROM gamelog_location WHERE location LIKE @locationLike ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }
        if (onplayerjoined || onplayerleft) {
            let query = '';
            if (!onplayerjoined || !onplayerleft) {
                if (onplayerjoined) {
                    query = "AND type = 'OnPlayerJoined'";
                } else if (onplayerleft) {
                    query = "AND type = 'OnPlayerLeft'";
                }
            }
            selects.push(
                `SELECT * FROM (SELECT id, created_at, type, display_name, location, user_id, time, NULL AS world_id, NULL AS world_name, NULL AS group_name, NULL AS instance_id, NULL AS video_url, NULL AS video_name, NULL AS video_id, NULL AS resource_url, NULL AS resource_type FROM gamelog_join_leave WHERE (location LIKE @locationLike AND user_id != '${dbVars.userId}') ${vipQuery} ${query} ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }
        if (portalspawn) {
            selects.push(
                `SELECT * FROM (SELECT id, created_at, 'PortalSpawn' AS type, display_name, location, user_id, NULL AS time, NULL AS world_id, world_name, NULL AS group_name, instance_id, NULL AS video_url, NULL AS video_name, NULL AS video_id, NULL AS resource_url, NULL AS resource_type FROM gamelog_portal_spawn WHERE location LIKE @locationLike ${vipQuery} ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }
        if (videoplay) {
            selects.push(
                `SELECT * FROM (SELECT id, created_at, 'VideoPlay' AS type, display_name, location, user_id, NULL AS time, NULL AS world_id, NULL AS world_name, NULL AS group_name, NULL AS instance_id, video_url, video_name, video_id, NULL AS resource_url, NULL AS resource_type FROM gamelog_video_play WHERE location LIKE @locationLike ${vipQuery} ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }
        if (resourceload_string || resourceload_image) {
            let checkString = '';
            let checkImage = '';
            if (!resourceload_string) {
                checkString = `AND resource_type != 'StringLoad'`;
            }
            if (!resourceload_image) {
                checkImage = `AND resource_type != 'ImageLoad'`;
            }
            selects.push(
                `SELECT * FROM (SELECT id, created_at, resource_type AS type, NULL AS display_name, location, NULL AS user_id, NULL AS time, NULL AS world_id, NULL AS world_name, NULL AS group_name, NULL AS instance_id, NULL AS video_url, NULL AS video_name, NULL AS video_id, resource_url, resource_type FROM gamelog_resource_load WHERE location LIKE @locationLike ${checkString} ${checkImage} ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }

        if (selects.length === 0) {
            return [];
        }

        const gamelogDatabase = [];
        const args = {
            '@locationLike': `%${instanceId}%`,
            '@limit': dbVars.searchTableSize,
            '@perTable': dbVars.searchTableSize,
            ...vipArgs
        };
        await sqliteService.execute(
            (dbRow) => {
                gamelogDatabase.push(projectGameLogRow(dbRow));
            },
            `SELECT ${baseColumns} FROM (${selects.join(' UNION ALL ')}) ORDER BY created_at DESC, id DESC LIMIT @limit`,
            args
        );
        return gamelogDatabase;
    },

    async lookupGameLogDatabase(
        filters,
        vipList,
        maxEntries = dbVars.maxTableSize
    ) {
        const baseColumns = [
            'id',
            'created_at',
            'type',
            'display_name',
            'location',
            'user_id',
            'time',
            'world_id',
            'world_name',
            'group_name',
            'instance_id',
            'video_url',
            'video_name',
            'video_id',
            'resource_url',
            'resource_type',
            'data',
            'message'
        ].join(', ');
        const vipQuery = buildEscapedVipFilter(vipList);
        const {
            location,
            onplayerjoined,
            onplayerleft,
            portalspawn,
            msgevent,
            external,
            videoplay,
            resourceload_string,
            resourceload_image
        } = resolveGameLogFilterFlags(filters, GAME_LOG_TABLE_FILTER_MAP);
        const selects = [];
        if (location) {
            selects.push(
                `SELECT * FROM (SELECT id, created_at, 'Location' AS type, NULL AS display_name, location, NULL AS user_id, time, world_id, world_name, group_name, NULL AS instance_id, NULL AS video_url, NULL AS video_name, NULL AS video_id, NULL AS resource_url, NULL AS resource_type, NULL AS data, NULL AS message FROM gamelog_location ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }
        if (onplayerjoined || onplayerleft) {
            let query = '';
            if (!onplayerjoined || !onplayerleft) {
                if (onplayerjoined) {
                    query = "AND type = 'OnPlayerJoined'";
                } else if (onplayerleft) {
                    query = "AND type = 'OnPlayerLeft'";
                }
            }
            selects.push(
                `SELECT * FROM (SELECT id, created_at, type, display_name, location, user_id, time, NULL AS world_id, NULL AS world_name, NULL AS group_name, NULL AS instance_id, NULL AS video_url, NULL AS video_name, NULL AS video_id, NULL AS resource_url, NULL AS resource_type, NULL AS data, NULL AS message FROM gamelog_join_leave WHERE 1=1 ${vipQuery} ${query} ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }
        if (portalspawn) {
            selects.push(
                `SELECT * FROM (SELECT id, created_at, 'PortalSpawn' AS type, display_name, location, user_id, NULL AS time, NULL AS world_id, world_name, NULL AS group_name, instance_id, NULL AS video_url, NULL AS video_name, NULL AS video_id, NULL AS resource_url, NULL AS resource_type, NULL AS data, NULL AS message FROM gamelog_portal_spawn WHERE 1=1 ${vipQuery} ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }
        if (msgevent) {
            selects.push(
                `SELECT * FROM (SELECT id, created_at, 'Event' AS type, NULL AS display_name, NULL AS location, NULL AS user_id, NULL AS time, NULL AS world_id, NULL AS world_name, NULL AS group_name, NULL AS instance_id, NULL AS video_url, NULL AS video_name, NULL AS video_id, NULL AS resource_url, NULL AS resource_type, data, NULL AS message FROM gamelog_event ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }
        if (external) {
            selects.push(
                `SELECT * FROM (SELECT id, created_at, 'External' AS type, display_name, location, user_id, NULL AS time, NULL AS world_id, NULL AS world_name, NULL AS group_name, NULL AS instance_id, NULL AS video_url, NULL AS video_name, NULL AS video_id, NULL AS resource_url, NULL AS resource_type, NULL AS data, message FROM gamelog_external WHERE 1=1 ${vipQuery} ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }
        if (videoplay) {
            selects.push(
                `SELECT * FROM (SELECT id, created_at, 'VideoPlay' AS type, display_name, location, user_id, NULL AS time, NULL AS world_id, NULL AS world_name, NULL AS group_name, NULL AS instance_id, video_url, video_name, video_id, NULL AS resource_url, NULL AS resource_type, NULL AS data, NULL AS message FROM gamelog_video_play WHERE 1=1 ${vipQuery} ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }
        if (resourceload_string || resourceload_image) {
            let checkString = '';
            let checkImage = '';
            if (!resourceload_string) {
                checkString = `AND resource_type != 'StringLoad'`;
            }
            if (!resourceload_image) {
                checkImage = `AND resource_type != 'ImageLoad'`;
            }
            selects.push(
                `SELECT * FROM (SELECT id, created_at, resource_type AS type, NULL AS display_name, location, NULL AS user_id, NULL AS time, NULL AS world_id, NULL AS world_name, NULL AS group_name, NULL AS instance_id, NULL AS video_url, NULL AS video_name, NULL AS video_id, resource_url, resource_type, NULL AS data, NULL AS message FROM gamelog_resource_load WHERE 1=1 ${checkString} ${checkImage} ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }
        if (selects.length === 0) {
            return [];
        }
        const gamelogDatabase = [];
        const args = {
            '@limit': maxEntries,
            '@perTable': maxEntries
        };
        await sqliteService.execute(
            (dbRow) => {
                gamelogDatabase.push(projectGameLogRow(dbRow));
            },
            `SELECT ${baseColumns} FROM (${selects.join(' UNION ALL ')}) ORDER BY created_at DESC, id DESC LIMIT @limit`,
            args
        );
        return gamelogDatabase;
    },

    /**
     * Lookup the game log database for a specific search term
     * @param {string} search The search term
     * @param {Array} filters The filters to apply
     * @param {Array} [vipList] The list of VIP users
     * @returns {Promise<any[]>} The game log data
     */

    async searchGameLogDatabase(
        search,
        filters,
        vipList,
        maxEntries = dbVars.searchTableSize
    ) {
        if (search.startsWith('wrld_') || search.startsWith('grp_')) {
            return this.getGameLogByLocation(search, filters, vipList);
        }
        const { query: vipQuery, args: vipArgs } =
            buildParameterizedVipFilter(vipList);
        const {
            location,
            onplayerjoined,
            onplayerleft,
            portalspawn,
            msgevent,
            external,
            videoplay,
            resourceload_string,
            resourceload_image
        } = resolveGameLogFilterFlags(filters, GAME_LOG_TABLE_FILTER_MAP);
        const searchLike = `%${search}%`;
        const selects = [];
        const baseColumns = [
            'id',
            'created_at',
            'type',
            'display_name',
            'location',
            'user_id',
            'time',
            'world_id',
            'world_name',
            'group_name',
            'instance_id',
            'video_url',
            'video_name',
            'video_id',
            'resource_url',
            'resource_type',
            'data',
            'message'
        ].join(', ');
        if (location) {
            selects.push(
                `SELECT * FROM (SELECT id, created_at, 'Location' AS type, NULL AS display_name, location, NULL AS user_id, time, world_id, world_name, group_name, NULL AS instance_id, NULL AS video_url, NULL AS video_name, NULL AS video_id, NULL AS resource_url, NULL AS resource_type, NULL AS data, NULL AS message FROM gamelog_location WHERE (world_name LIKE @searchLike OR group_name LIKE @searchLike) ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }
        if (onplayerjoined || onplayerleft) {
            let query = '';
            if (!onplayerjoined || !onplayerleft) {
                if (onplayerjoined) {
                    query = "AND type = 'OnPlayerJoined'";
                } else if (onplayerleft) {
                    query = "AND type = 'OnPlayerLeft'";
                }
            }
            selects.push(
                `SELECT * FROM (SELECT id, created_at, type, display_name, location, user_id, time, NULL AS world_id, NULL AS world_name, NULL AS group_name, NULL AS instance_id, NULL AS video_url, NULL AS video_name, NULL AS video_id, NULL AS resource_url, NULL AS resource_type, NULL AS data, NULL AS message FROM gamelog_join_leave WHERE (display_name LIKE @searchLike AND user_id != '${dbVars.userId}') ${vipQuery} ${query} ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }
        if (portalspawn) {
            selects.push(
                `SELECT * FROM (SELECT id, created_at, 'PortalSpawn' AS type, display_name, location, user_id, NULL AS time, NULL AS world_id, world_name, NULL AS group_name, instance_id, NULL AS video_url, NULL AS video_name, NULL AS video_id, NULL AS resource_url, NULL AS resource_type, NULL AS data, NULL AS message FROM gamelog_portal_spawn WHERE (display_name LIKE @searchLike OR world_name LIKE @searchLike) ${vipQuery} ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }
        if (msgevent) {
            selects.push(
                `SELECT * FROM (SELECT id, created_at, 'Event' AS type, NULL AS display_name, NULL AS location, NULL AS user_id, NULL AS time, NULL AS world_id, NULL AS world_name, NULL AS group_name, NULL AS instance_id, NULL AS video_url, NULL AS video_name, NULL AS video_id, NULL AS resource_url, NULL AS resource_type, data, NULL AS message FROM gamelog_event WHERE data LIKE @searchLike ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }
        if (external) {
            selects.push(
                `SELECT * FROM (SELECT id, created_at, 'External' AS type, display_name, location, user_id, NULL AS time, NULL AS world_id, NULL AS world_name, NULL AS group_name, NULL AS instance_id, NULL AS video_url, NULL AS video_name, NULL AS video_id, NULL AS resource_url, NULL AS resource_type, NULL AS data, message FROM gamelog_external WHERE (display_name LIKE @searchLike OR message LIKE @searchLike) ${vipQuery} ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }
        if (videoplay) {
            selects.push(
                `SELECT * FROM (SELECT id, created_at, 'VideoPlay' AS type, display_name, location, user_id, NULL AS time, NULL AS world_id, NULL AS world_name, NULL AS group_name, NULL AS instance_id, video_url, video_name, video_id, NULL AS resource_url, NULL AS resource_type, NULL AS data, NULL AS message FROM gamelog_video_play WHERE (video_url LIKE @searchLike OR video_name LIKE @searchLike OR display_name LIKE @searchLike) ${vipQuery} ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }
        if (resourceload_string || resourceload_image) {
            let checkString = '';
            let checkImage = '';
            if (!resourceload_string) {
                checkString = `AND resource_type != 'StringLoad'`;
            }
            if (!resourceload_image) {
                checkImage = `AND resource_type != 'ImageLoad'`;
            }
            selects.push(
                `SELECT * FROM (SELECT id, created_at, resource_type AS type, NULL AS display_name, location, NULL AS user_id, NULL AS time, NULL AS world_id, NULL AS world_name, NULL AS group_name, NULL AS instance_id, NULL AS video_url, NULL AS video_name, NULL AS video_id, resource_url, resource_type, NULL AS data, NULL AS message FROM gamelog_resource_load WHERE resource_url LIKE @searchLike ${checkString} ${checkImage} ORDER BY created_at DESC, id DESC LIMIT @perTable)`
            );
        }
        if (selects.length === 0) {
            return [];
        }
        const gamelogDatabase = [];
        const args = {
            '@searchLike': searchLike,
            '@limit': maxEntries,
            '@perTable': maxEntries,
            ...vipArgs
        };
        await sqliteService.execute(
            (dbRow) => {
                gamelogDatabase.push(projectGameLogRow(dbRow));
            },
            `SELECT ${baseColumns} FROM (${selects.join(' UNION ALL ')}) ORDER BY created_at DESC, id DESC LIMIT @limit`,
            args
        );
        return gamelogDatabase;
    },

    async getLastDateGameLogDatabase() {
        var gamelogDatabase = [];
        var date = new Date().toJSON();
        var dateOffset = new Date(Date.now() - 86400000).toJSON(); // 24 hours
        await sqliteService.execute((dbRow) => {
            gamelogDatabase.push(dbRow[0]);
        }, 'SELECT created_at FROM gamelog_location ORDER BY created_at DESC, id DESC LIMIT 1');
        await sqliteService.execute((dbRow) => {
            gamelogDatabase.push(dbRow[0]);
        }, 'SELECT created_at FROM gamelog_join_leave ORDER BY created_at DESC, id DESC LIMIT 1');
        await sqliteService.execute((dbRow) => {
            gamelogDatabase.push(dbRow[0]);
        }, 'SELECT created_at FROM gamelog_portal_spawn ORDER BY created_at DESC, id DESC LIMIT 1');
        await sqliteService.execute((dbRow) => {
            gamelogDatabase.push(dbRow[0]);
        }, 'SELECT created_at FROM gamelog_event ORDER BY created_at DESC, id DESC LIMIT 1');
        await sqliteService.execute((dbRow) => {
            gamelogDatabase.push(dbRow[0]);
        }, 'SELECT created_at FROM gamelog_video_play ORDER BY created_at DESC, id DESC LIMIT 1');
        await sqliteService.execute((dbRow) => {
            gamelogDatabase.push(dbRow[0]);
        }, 'SELECT created_at FROM gamelog_resource_load ORDER BY created_at DESC, id DESC LIMIT 1');
        if (gamelogDatabase.length > 0) {
            gamelogDatabase.sort();
            var newDate = gamelogDatabase[gamelogDatabase.length - 1];
            if (newDate > dateOffset && newDate < date) {
                date = newDate;
            }
        }
        return date;
    },

    async getGameLogWorldNameByWorldId(worldId) {
        var worldName = '';
        await sqliteService.execute(
            (dbRow) => {
                worldName = dbRow[0];
            },
            'SELECT world_name FROM gamelog_location WHERE world_id = @worldId ORDER BY created_at DESC, id DESC LIMIT 1',
            {
                '@worldId': worldId
            }
        );
        return worldName;
    },

    async getPreviousInstancesByUserId(input) {
        const events = (await getSharedPlayEvents(
            [input.id].filter(Boolean),
            [input.displayName].filter(Boolean)
        )).filter(({ location }) => isSharedPlayRoom(location));
        if (!events.length) return new Set();
        const locations = new Set(events.map(({ location }) => location));
        const metadata = new Map();
        await sqliteService.execute(
            ([location, worldName, groupName]) => metadata.set(location, { worldName, groupName }),
            `SELECT location, world_name, group_name FROM (
                SELECT location, world_name, group_name, ROW_NUMBER() OVER (
                    PARTITION BY location ORDER BY COALESCE(world_name, '') <> '' DESC, created_at DESC, id DESC
                ) AS rank
                FROM gamelog_location WHERE location IN (SELECT value FROM json_each(@locations))
             ) WHERE rank = 1`,
            { '@locations': JSON.stringify([...locations]) }
        );
        const visits = await getSharedPlayVisits(dbVars.userId);
        const periods = getSharedPlayPeriods(events, visits, input.id).sort((a, b) => a.start - b.start);
        const groups = [];
        const groupingTimeTolerance = 60 * 60 * 1000;
        let current;
        for (const period of periods) {
            const { location } = period.event;
            if (!current || current.location !== location || period.start - current.end > groupingTimeTolerance) {
                current = { location, start: period.start, end: period.end, periods: [] };
                groups.push(current);
            }
            current.end = Math.max(current.end, period.end);
            current.periods.push(period);
        }
        return new Set(groups.map(({ location, start, end, periods: groupPeriods }) => {
            const room = metadata.get(location);
            const time = mergeSharedPlayPeriods(groupPeriods)
                .reduce((total, period) => total + period.end - period.start, 0);
            return {
                created_at: new Date(start).toISOString(),
                location,
                time,
                worldName: room?.worldName || location.split(':')[0],
                groupName: room?.groupName || '',
                events: groupPeriods.map(({ event }) => event.id),
                last_ts: end
            };
        }));
    },

    /**
     * Get instances where the current user visited worlds created by the target user.
     * @param {{id: string}} input - Target user reference.
     * @param {string[]} [worldIds] - World IDs fetched from the target user's profile.
     */
    async getInstancesCreatedByUser(input, worldIds = []) {
        const data = new Set();
        const ids = [...new Set(worldIds.filter(Boolean))];
        const params = {};
        let source = 'INNER JOIN cache_world cw ON gl.world_id = cw.id';
        let where = 'cw.author_id = @authorId';

        if (ids.length > 0) {
            source = '';
            const placeholders = ids.map((_, index) => `@worldId${index}`);
            where = `gl.world_id IN (${placeholders.join(', ')})`;
            ids.forEach((worldId, index) => {
                params[`@worldId${index}`] = worldId;
            });
        }

        params['@authorId'] = input.id;
        await sqliteService.execute(
            (dbRow) => {
                const [created_at, location, time, world_name, group_name] =
                    dbRow;
                data.add({
                    created_at,
                    location,
                    time: time || 0,
                    worldName: world_name || '',
                    groupName: group_name || '',
                    events: []
                });
            },
            `SELECT gl.created_at, gl.location, gl.time, gl.world_name, gl.group_name
             FROM gamelog_location gl
             ${source}
             WHERE ${where}
             ORDER BY gl.created_at DESC`,
            params
        );
        return data;
    },

    async getPreviousInstancesByWorldId(input) {
        const rows = [];
        await sqliteService.execute(
            ([created_at, location, time, worldName, groupName]) => {
                rows.push({ created_at, location, time, worldName, groupName });
            },
            `SELECT created_at, location, time, world_name, group_name
            FROM gamelog_location
            WHERE world_id = @worldId
            ORDER BY created_at DESC, id DESC`,
            {
                '@worldId': input.id
            }
        );
        const data = new Map();
        for (const row of await withRecordedRoomTimes(rows)) {
            const previous = data.get(row.location);
            data.set(row.location, { ...row, time: (row.time || 0) + (previous?.time || 0) });
        }
        return data;
    },

    async getPlayersFromInstance(location) {
        if (!location) return new Map();
        const events = await getSharedPlayEvents([], [], { location });
        const visits = events.length ? await getSharedPlayVisits(dbVars.userId) : new Map();
        const players = new Map();
        for (const [key, { id, events: playerEvents }] of groupSharedPlayEvents(events)) {
            const periods = getSharedPlayPeriods(playerEvents, visits, id);
            if (!periods.length) continue;
            const merged = mergeSharedPlayPeriods(periods);
            const joins = new Set(periods.filter(({ event }) => event.type === 'OnPlayerJoined' || event.type === 'LegacySharedPlay')
                .map(({ start }) => merged.find((period) => start >= period.start && start <= period.end)?.start ?? start));
            const first = periods.reduce((start, period) => Math.min(start, period.start), Infinity);
            players.set(key, {
                created_at: new Date(first).toISOString(),
                displayName: playerEvents[0].displayName,
                userId: id,
                time: merged.reduce((total, period) => total + period.end - period.start, 0),
                count: joins.size
            });
        }
        return players;
    },

    /**
     * @param {string} location
     * @returns {Promise<Array<{created_at: string, display_name: string, user_id: string, time: number}>>}
     */
    async getPlayerDetailFromInstance(location) {
        if (!location) return [];
        const events = await getSharedPlayEvents([], [], { location });
        if (!events.length) return [];
        const visits = await getSharedPlayVisits(dbVars.userId);
        const entries = [];
        for (const { id, events: playerEvents } of groupSharedPlayEvents(events).values()) {
            const periods = getSharedPlayPeriods(playerEvents, visits, id);
            for (const { event, start, end } of mergeSharedPlayPeriods(periods)) {
                entries.push({
                    created_at: new Date(end).toISOString(),
                    display_name: event.displayName,
                    user_id: id,
                    time: end - start
                });
            }
        }
        return entries.sort((a, b) => a.created_at.localeCompare(b.created_at));
    },

    async getPreviousDisplayNamesByUserId(ref) {
        var data = new Map();
        await sqliteService.execute(
            (dbRow) => {
                var row = {
                    created_at: dbRow[0],
                    displayName: dbRow[1]
                };
                if (ref.displayName !== row.displayName) {
                    data.set(row.displayName, row.created_at);
                }
            },
            `SELECT created_at, display_name
            FROM gamelog_join_leave
            WHERE user_id = @userId
            ORDER BY created_at DESC, id DESC`,
            {
                '@userId': ref.id
            }
        );
        return data;
    },

    async getGameLogInstancesTime() {
        var instances = new Map();
        await sqliteService.execute((dbRow) => {
            var time = 0;
            var location = dbRow[0];
            if (dbRow[1]) {
                time = dbRow[1];
            }
            var ref = instances.get(location);
            if (typeof ref !== 'undefined') {
                time += ref;
            }
            instances.set(location, time);
        }, 'SELECT location, time FROM gamelog_location');
        return instances;
    },

    /**
     * Get current user's online sessions from gamelog_location
     * Each row has created_at (leave time) and time (duration in ms)
     * Session start = created_at - time, Session end = created_at
     * @param {number} [fromDays=0] - How many days back to start (0 = all time)
     * @param {number} [toDays=0] - How many days back to stop (0 = now)
     * @returns {Promise<Array<{created_at: string, time: number}>>}
     */
    async getCurrentUserOnlineSessions(fromDays = 0, toDays = 0) {
        const data = [];
        const now = new Date();
        const params = {};
        const where = [];

        if (fromDays > 0) {
            const fromDate = new Date(
                now.getTime() - fromDays * 86400000
            ).toISOString();
            params['@fromDate'] = fromDate;
            where.push('created_at >= @fromDate');

            await sqliteService.execute(
                (dbRow) => {
                    data.push({ created_at: dbRow[0], time: dbRow[1] || 0 });
                },
                'SELECT created_at, time FROM gamelog_location WHERE created_at < @fromDate ORDER BY created_at DESC LIMIT 1',
                { '@fromDate': fromDate }
            );
        }
        if (toDays > 0) {
            const toDate = new Date(
                now.getTime() - toDays * 86400000
            ).toISOString();
            params['@toDate'] = toDate;
            where.push('created_at < @toDate');
        }

        const dateClause =
            where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
        await sqliteService.execute(
            (dbRow) => {
                data.push({ created_at: dbRow[0], time: dbRow[1] || 0 });
            },
            `SELECT created_at, time FROM gamelog_location ${dateClause} ORDER BY created_at`,
            params
        );
        return data;
    },

    /**
     * Get current user's online sessions after a given timestamp (incremental).
     * @param {string} afterCreatedAt - Only return rows created after this timestamp
     * @param {boolean} [inclusive=false] - If true, use >= instead of > to re-read the last record
     * @returns {Promise<Array<{created_at: string, time: number}>>}
     */
    async getCurrentUserOnlineSessionsAfter(afterCreatedAt, inclusive = false) {
        const data = [];
        const op = inclusive ? '>=' : '>';
        await sqliteService.execute(
            (dbRow) => {
                data.push({ created_at: dbRow[0], time: dbRow[1] || 0 });
            },
            `SELECT created_at, time FROM gamelog_location WHERE created_at ${op} @after ORDER BY created_at`,
            { '@after': afterCreatedAt }
        );
        return data;
    },

    /**
     * Get current user's top visited worlds from gamelog_location.
     * Groups by world_id and aggregates visit count and total time.
     * @param {number} [days] - Number of days to look back. Omit or 0 for all time.
     * @param {number} [limit=5] - Maximum number of worlds to return.
     * @param {'time'|'count'} [sortBy='time'] - Sort by total time or visit count.
     * @param {string} [excludeWorldId=''] - Optional world ID to exclude from results.
     * @returns {Promise<Array<{worldId: string, worldName: string, visitCount: number, totalTime: number}>>}
     */
    async getMyTopWorlds(
        days = 0,
        limit = 5,
        sortBy = 'time',
        excludeWorldId = ''
    ) {
        const results = [];
        const whereClause =
            days > 0 ? `AND created_at >= datetime('now', @daysOffset)` : '';
        const excludeClause = excludeWorldId
            ? 'AND world_id != @excludeWorldId'
            : '';
        const orderBy =
            sortBy === 'count' ? 'visit_count DESC' : 'total_time DESC';
        const params = { '@limit': limit };
        if (days > 0) {
            params['@daysOffset'] = `-${days} days`;
        }
        if (excludeWorldId) {
            params['@excludeWorldId'] = excludeWorldId;
        }
        await sqliteService.execute(
            (dbRow) => {
                results.push({
                    worldId: dbRow[0],
                    worldName: dbRow[1] || dbRow[0],
                    visitCount: dbRow[2],
                    totalTime: dbRow[3] || 0
                });
            },
            `SELECT
                world_id,
                world_name,
                COUNT(*) AS visit_count,
                SUM(time) AS total_time
            FROM gamelog_location
            WHERE world_id IS NOT NULL
                AND world_id != ''
                AND world_id LIKE 'wrld_%'
                ${whereClause}
                ${excludeClause}
            GROUP BY world_id
            ORDER BY ${orderBy}
            LIMIT @limit`,
            params
        );
        return results;
    },

    /**
     * Get most visited worlds for a specific friend from feed_gps data.
     * @param {string} userId - VRChat user ID of the friend.
     * @param {number} [days=0] - Number of days to look back (0 = all time).
     * @param {number} [limit=5] - Maximum number of worlds to return.
     * @param {'time'|'count'} [sortBy='time'] - Sort by total time or visit count.
     * @returns {Promise<Array<{worldId: string, worldName: string, visitCount: number, totalTime: number}>>}
     */
    async getFriendTopWorlds(userId, days = 0, limit = 5, sortBy = 'time') {
        const results = [];
        const whereClause =
            days > 0 ? `AND created_at >= datetime('now', @daysOffset)` : '';
        const orderBy =
            sortBy === 'count' ? 'visit_count DESC' : 'total_time DESC';
        const params = {
            '@userId': userId,
            '@limit': limit
        };
        if (days > 0) {
            params['@daysOffset'] = `-${days} days`;
        }
        await sqliteService.execute(
            (dbRow) => {
                results.push({
                    worldId: dbRow[0],
                    worldName: dbRow[1] || dbRow[0],
                    visitCount: dbRow[2],
                    totalTime: dbRow[3] || 0
                });
            },
            `WITH visits AS (
                SELECT
                    SUBSTR(location, 1, INSTR(location || ':', ':') - 1) AS wid,
                    world_name,
                    COUNT(*) AS visit_count
                FROM ${dbVars.userPrefix}_feed_gps
                WHERE user_id = @userId
                    AND location LIKE 'wrld_%'
                    ${whereClause}
                GROUP BY wid
            ),
            durations AS (
                SELECT
                    SUBSTR(previous_location, 1, INSTR(previous_location || ':', ':') - 1) AS wid,
                    SUM(time) AS total_time
                FROM ${dbVars.userPrefix}_feed_gps
                WHERE user_id = @userId
                    AND previous_location LIKE 'wrld_%'
                    AND time > 0
                    ${whereClause}
                GROUP BY wid
            )
            SELECT
                v.wid,
                v.world_name,
                v.visit_count,
                COALESCE(d.total_time, 0) AS total_time
            FROM visits v
            LEFT JOIN durations d ON v.wid = d.wid
            ORDER BY ${orderBy}
            LIMIT @limit`,
            params
        );
        return results;
    },

    async getUserIdFromDisplayName(displayName) {
        var userId = '';
        await sqliteService.execute(
            (row) => {
                userId = row[0];
            },
            `SELECT user_id FROM gamelog_join_leave WHERE display_name = @displayName AND user_id != '' ORDER BY created_at DESC, id DESC LIMIT 1`,
            {
                '@displayName': displayName
            }
        );
        return userId;
    },

    /**
     *
     * @param {string} startDate: utc string of startOfDay
     * @param {string} endDate: utc string endOfDay
     * @param startDate
     * @param endDate
     * @returns
     */
    async getInstanceActivity(startDate, endDate) {
        const currentUserData = [];
        const detailData = new Map();
        const userId = dbVars.userId;
        const appendRow = (row, migrated = false) => {
            const rowData = {
                id: row[0],
                created_at: row[1],
                type: row[2],
                display_name: row[3],
                location: row[4],
                user_id: row[5],
                time: row[6],
                world_name: row[7] || '',
                migrated
            };

            // skip dirty data
            if (!rowData.location || rowData.location === 'traveling') return;
            if (rowData.user_id === userId) currentUserData.push(rowData);
            if (!detailData.has(rowData.location)) detailData.set(rowData.location, []);
            detailData.get(rowData.location).push(rowData);
        };

        const liveRows = [];
        const dateParameters = {
            '@utc_start_date': startDate,
            '@utc_end_date': endDate
        };
        await sqliteService.execute(
            (row) => liveRows.push(row),
            `SELECT
                     *
                FROM
                    gamelog_join_leave
                WHERE type = 'OnPlayerLeft' AND time > 0
                  AND julianday(created_at) > julianday(@utc_start_date)
                  AND julianday(created_at) - time / 86400000.0 <= julianday(@utc_end_date)`,
            dateParameters
        );

        const recorded = new Set();
        const visitKeys = (row) => {
            const end = Date.parse(row[1]);
            return [`${row[4]}:start:${end - row[6]}`, `${row[4]}:end:${end}`];
        };
        function addOwnVisit(row, migrated = false) {
            const keys = visitKeys(row);
            if (keys.some((key) => recorded.has(key))) return;
            keys.forEach((key) => recorded.add(key));
            appendRow(row, migrated);
        }
        const dayStart = Date.parse(startDate);
        const dayEnd = Date.parse(endDate);
        for (const row of await getRecordedRoomVisits(userId)) {
            const leave = Date.parse(row[1]);
            if (leave > dayStart && leave - row[6] <= dayEnd) addOwnVisit(row);
        }
        for (const row of liveRows) {
            if (row[5] === userId) addOwnVisit(row);
            else appendRow(row);
        }

        if (await hasGameLogTable('legacy_instance_activity_v1')) {
            await sqliteService.execute((row) => addOwnVisit(row, true), `SELECT -source_id, created_at, 'OnPlayerLeft', display_name, location, user_id, time, world_name
                FROM legacy_instance_activity_v1
                WHERE user_id = @userId AND julianday(created_at) > julianday(@utc_start_date)
                  AND julianday(created_at) - time / 86400000.0 <= julianday(@utc_end_date)
                ORDER BY created_at, time DESC, source_id`,
                { ...dateParameters, '@userId': userId });
        }
        currentUserData.sort((a, b) => Date.parse(a.created_at) - a.time - (Date.parse(b.created_at) - b.time));
        return { currentUserData, detailData };
    },

    /**
     * @returns {Promise<[string, number][]>} Completed visits as end time and duration.
     */
    async getDateOfInstanceActivity() {
        return (await getOwnCompletedRoomVisits(dbVars.userId)).map(([end, time]) => [end, time]);
    },

    /**
     * Get shared instance history between two friends
     * @param {string} friendAUserId - The first friend's user ID
     * @param {string} friendBUserId - The second friend's user ID
     * @returns {Promise<Array<{location: string, friendALeave: string, friendATime: number, friendBLeave: string, friendBTime: number}>>}
     */
    async getCoInstanceHistoryBetweenFriends(friendAUserId, friendBUserId) {
        const results = [];
        const dedupeKeys = new Set();
        const appendResult = (row) => {
            const key = `${row.location}|${row.friendALeave}|${row.friendATime}|${row.friendBLeave}|${row.friendBTime}`;
            if (dedupeKeys.has(key)) {
                return;
            }
            dedupeKeys.add(key);
            results.push(row);
        };
        await sqliteService.execute(
            (row) => {
                appendResult({
                    location: row[0],
                    friendALeave: row[1],
                    friendATime: row[2],
                    friendBLeave: row[3],
                    friendBTime: row[4]
                });
            },
            `SELECT
                a.location,
                a.created_at AS friend_a_leave,
                a.time AS friend_a_time,
                b.created_at AS friend_b_leave,
                b.time AS friend_b_time
            FROM gamelog_join_leave a
            INNER JOIN gamelog_join_leave b
                ON a.location = b.location
            WHERE a.type = 'OnPlayerLeft'
                AND b.type = 'OnPlayerLeft'
                AND a.user_id = @friendAUserId
                AND b.user_id = @friendBUserId
                AND a.location NOT IN ('', 'traveling', 'private', 'private:private')
                AND b.location NOT IN ('', 'traveling', 'private', 'private:private')
                AND a.time > 0
                AND b.time > 0
                AND strftime('%Y-%m-%dT%H:%M:%SZ', a.created_at, '-' || (a.time * 1.0 / 1000) || ' seconds') < b.created_at
                AND strftime('%Y-%m-%dT%H:%M:%SZ', b.created_at, '-' || (b.time * 1.0 / 1000) || ' seconds') < a.created_at
            ORDER BY a.created_at DESC`,
            {
                '@friendAUserId': friendAUserId,
                '@friendBUserId': friendBUserId
            }
        );

        const getInferredLocationSessions = async (userId) => {
            const sessions = [];
            await sqliteService.execute(
                (row) => {
                    sessions.push({
                        location: row[0],
                        // feed rows only store the end timestamp and duration
                        // (ms), so created_at is treated as leaveAt.
                        leaveAt: row[1],
                        // `time` in feed rows is duration in milliseconds.
                        time: row[2]
                    });
                },
                `SELECT location, created_at, time
                 FROM (
                     SELECT previous_location AS location, created_at, time
                     FROM ${dbVars.userPrefix}_feed_gps
                     WHERE user_id = @userId
                       AND previous_location NOT IN ('', 'offline', 'traveling', 'private', 'private:private')
                       AND time > 0
                     UNION ALL
                     SELECT location, created_at, time
                     FROM ${dbVars.userPrefix}_feed_online_offline
                     WHERE user_id = @userId
                       AND type = 'Offline'
                       AND location NOT IN ('', 'offline', 'traveling', 'private', 'private:private')
                       AND time > 0
                 )
                 ORDER BY created_at DESC`,
                {
                    '@userId': userId
                }
            );
            return sessions;
        };

        const [friendASessions, friendBSessions] = await Promise.all([
            getInferredLocationSessions(friendAUserId),
            getInferredLocationSessions(friendBUserId)
        ]);

        const sessionsBByLocation = new Map();
        for (const session of friendBSessions) {
            if (!sessionsBByLocation.has(session.location)) {
                sessionsBByLocation.set(session.location, []);
            }
            sessionsBByLocation.get(session.location).push(session);
        }

        for (const sessionA of friendASessions) {
            const sessionBList = sessionsBByLocation.get(sessionA.location);
            if (!sessionBList || sessionBList.length === 0) {
                continue;
            }
            const sessionALeaveMs = new Date(sessionA.leaveAt).getTime();
            const sessionAJoinMs = sessionALeaveMs - sessionA.time;
            for (const sessionB of sessionBList) {
                const sessionBLeaveMs = new Date(sessionB.leaveAt).getTime();
                const sessionBJoinMs = sessionBLeaveMs - sessionB.time;
                if (
                    sessionAJoinMs < sessionBLeaveMs &&
                    sessionBJoinMs < sessionALeaveMs
                ) {
                    appendResult({
                        location: sessionA.location,
                        friendALeave: sessionA.leaveAt,
                        friendATime: sessionA.time,
                        friendBLeave: sessionB.leaveAt,
                        friendBTime: sessionB.time
                    });
                }
            }
        }

        results.sort((a, b) => {
            if (a.friendALeave < b.friendALeave) return 1;
            if (a.friendALeave > b.friendALeave) return -1;
            return 0;
        });
        return results;
    },

    /**
     * Get a paged world ranking for the shared instances of two friends.
     *
     * The aggregation happens in SQLite so the renderer receives only one
     * page of world-level rows instead of the full instance history.
     * @param {string} friendAUserId - The first friend's user ID
     * @param {string} friendBUserId - The second friend's user ID
     * @param {number} limit - Number of worlds to return
     * @param {number} offset - Number of worlds to skip
     * @returns {Promise<{items: Array<{worldId: string, latestLocation: string, visitCount: number, totalCoexistenceTime: number}>, total: number, hasMore: boolean}>}
     */
    async getCoInstanceWorldRankingPageBetweenFriends(
        friendAUserId,
        friendBUserId,
        limit = 30,
        offset = 0
    ) {
        const pageLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
        const pageOffset = Math.max(Number(offset) || 0, 0);
        const items = [];
        let total = 0;

        await sqliteService.execute(
            (row) => {
                const rowTotal = Number(row[4]);
                if (Number.isFinite(rowTotal)) {
                    total = rowTotal;
                }
                items.push({
                    worldId: row[0],
                    latestLocation: row[1],
                    visitCount: Number(row[2]) || 0,
                    totalCoexistenceTime: Number(row[3]) || 0
                });
            },
            `WITH direct_sessions AS (
                SELECT
                    a.location,
                    a.created_at AS friend_a_leave,
                    a.time AS friend_a_time,
                    b.created_at AS friend_b_leave,
                    b.time AS friend_b_time
                FROM gamelog_join_leave a
                INNER JOIN gamelog_join_leave b
                    ON a.location = b.location
                WHERE a.type = 'OnPlayerLeft'
                    AND b.type = 'OnPlayerLeft'
                    AND a.user_id = @friendAUserId
                    AND b.user_id = @friendBUserId
                    AND a.location NOT IN ('', 'traveling', 'private', 'private:private')
                    AND b.location NOT IN ('', 'traveling', 'private', 'private:private')
                    AND a.time > 0
                    AND b.time > 0
                    AND strftime('%Y-%m-%dT%H:%M:%SZ', a.created_at, '-' || (a.time * 1.0 / 1000) || ' seconds') < b.created_at
                    AND strftime('%Y-%m-%dT%H:%M:%SZ', b.created_at, '-' || (b.time * 1.0 / 1000) || ' seconds') < a.created_at
            ),
            friend_a_inferred AS (
                SELECT location, created_at, time
                FROM (
                    SELECT previous_location AS location, created_at, time
                    FROM ${dbVars.userPrefix}_feed_gps
                    WHERE user_id = @friendAUserId
                        AND previous_location NOT IN ('', 'offline', 'traveling', 'private', 'private:private')
                        AND time > 0
                    UNION ALL
                    SELECT location, created_at, time
                    FROM ${dbVars.userPrefix}_feed_online_offline
                    WHERE user_id = @friendAUserId
                        AND type = 'Offline'
                        AND location NOT IN ('', 'offline', 'traveling', 'private', 'private:private')
                        AND time > 0
                )
            ),
            friend_b_inferred AS (
                SELECT location, created_at, time
                FROM (
                    SELECT previous_location AS location, created_at, time
                    FROM ${dbVars.userPrefix}_feed_gps
                    WHERE user_id = @friendBUserId
                        AND previous_location NOT IN ('', 'offline', 'traveling', 'private', 'private:private')
                        AND time > 0
                    UNION ALL
                    SELECT location, created_at, time
                    FROM ${dbVars.userPrefix}_feed_online_offline
                    WHERE user_id = @friendBUserId
                        AND type = 'Offline'
                        AND location NOT IN ('', 'offline', 'traveling', 'private', 'private:private')
                        AND time > 0
                )
            ),
            inferred_sessions AS (
                SELECT
                    a.location,
                    a.created_at AS friend_a_leave,
                    a.time AS friend_a_time,
                    b.created_at AS friend_b_leave,
                    b.time AS friend_b_time
                FROM friend_a_inferred a
                INNER JOIN friend_b_inferred b
                    ON a.location = b.location
                WHERE strftime('%s', a.created_at) * 1000 - a.time < strftime('%s', b.created_at) * 1000
                    AND strftime('%s', b.created_at) * 1000 - b.time < strftime('%s', a.created_at) * 1000
            ),
            all_sessions AS (
                SELECT location, friend_a_leave, friend_a_time, friend_b_leave, friend_b_time
                FROM direct_sessions
                UNION
                SELECT location, friend_a_leave, friend_a_time, friend_b_leave, friend_b_time
                FROM inferred_sessions
            ),
            session_times AS (
                SELECT
                    location,
                    friend_a_leave,
                    MIN(
                        strftime('%s', friend_a_leave) * 1000,
                        strftime('%s', friend_b_leave) * 1000
                    ) AS overlap_end_ms,
                    MAX(
                        strftime('%s', friend_a_leave) * 1000 - friend_a_time,
                        strftime('%s', friend_b_leave) * 1000 - friend_b_time
                    ) AS overlap_start_ms
                FROM all_sessions
                WHERE instr(location, ':') > 0
            ),
            scored_sessions AS (
                SELECT
                    location,
                    substr(location, 1, instr(location, ':') - 1) AS world_id,
                    friend_a_leave,
                    CASE
                        WHEN overlap_end_ms > overlap_start_ms
                        THEN overlap_end_ms - overlap_start_ms
                        ELSE 0
                    END AS coexistence_time
                FROM session_times
            ),
            worlds AS (
                SELECT
                    world_id,
                    COUNT(*) AS visit_count,
                    SUM(coexistence_time) AS total_coexistence_time,
                    MAX(friend_a_leave) AS latest_visited_at,
                    COUNT(*) OVER () AS total_count
                FROM scored_sessions
                GROUP BY world_id
            ),
            latest_locations AS (
                SELECT
                    world_id,
                    location,
                    ROW_NUMBER() OVER (
                        PARTITION BY world_id
                        ORDER BY friend_a_leave DESC
                    ) AS row_number
                FROM scored_sessions
            )
            SELECT
                worlds.world_id,
                latest_locations.location,
                worlds.visit_count,
                worlds.total_coexistence_time,
                worlds.total_count
            FROM worlds
            INNER JOIN latest_locations
                ON latest_locations.world_id = worlds.world_id
                AND latest_locations.row_number = 1
            ORDER BY worlds.visit_count DESC,
                worlds.total_coexistence_time DESC,
                worlds.latest_visited_at DESC
            LIMIT @limit OFFSET @offset`,
            {
                '@friendAUserId': friendAUserId,
                '@friendBUserId': friendBUserId,
                '@limit': pageLimit,
                '@offset': pageOffset
            }
        );

        return {
            items,
            total,
            hasMore: pageOffset + items.length < total
        };
    },

    /**
     * Get self (current user) presence records for a list of locations.
     * Returns a map from location → array of { selfLeave: string, selfTime: number }.
     * @param {string} userId - The current user's ID
     * @param {string[]} locations - Array of location strings
     * @returns {Promise<Map<string, Array<{selfLeave: string, selfTime: number}>>>}
     */
    async getSelfPresenceForLocations(userId, locations) {
        if (!locations || locations.length === 0) return new Map();
        const result = new Map();
        const params = { '@userId': userId };
        const placeholders = locations.map((loc, i) => {
            params[`@loc${i}`] = loc;
            return `@loc${i}`;
        });
        await sqliteService.execute(
            (row) => {
                const loc = row[0];
                if (!result.has(loc)) result.set(loc, []);
                result
                    .get(loc)
                    .push({ selfLeave: row[1], selfTime: row[2] || 0 });
            },
            `SELECT location, created_at, time
             FROM gamelog_join_leave
             WHERE user_id = @userId
               AND location IN (${placeholders.join(', ')})
               AND type = 'OnPlayerLeft'
               AND time > 0`,
            params
        );
        return result;
    },

    /**
     * Get maximum concurrent player count for a list of locations using
     * a sweep-line algorithm over all OnPlayerLeft records.
     * @param {string[]} locations - Array of location strings
     * @returns {Promise<Map<string, number>>}
     */
    async getMaxPlayerCountForLocations(locations) {
        if (!locations || locations.length === 0) return new Map();
        const entries = [];
        const params = {};
        const placeholders = locations.map((loc, i) => {
            params[`@loc${i}`] = loc;
            return `@loc${i}`;
        });
        await sqliteService.execute(
            (row) => {
                entries.push({
                    location: row[0],
                    createdAt: row[1],
                    time: row[2] || 0
                });
            },
            `SELECT location, created_at, time
             FROM gamelog_join_leave
             WHERE location IN (${placeholders.join(', ')})
               AND type = 'OnPlayerLeft'
               AND time > 0
             ORDER BY location`,
            params
        );

        // Group by location
        const byLocation = new Map();
        for (const entry of entries) {
            if (!byLocation.has(entry.location))
                byLocation.set(entry.location, []);
            byLocation.get(entry.location).push(entry);
        }

        // Sweep-line: find peak concurrent count per location
        const result = new Map();
        for (const [location, playerEntries] of byLocation.entries()) {
            const events = [];
            for (const entry of playerEntries) {
                const leaveMs = new Date(entry.createdAt).getTime();
                const joinMs = leaveMs - entry.time;
                events.push([joinMs, 1]); // player joins
                events.push([leaveMs, -1]); // player leaves
            }
            // Sort by time ascending; ties: joins (+1) before leaves (-1) so that
            // a player arriving at the exact moment another departs still counts.
            events.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
            let current = 0;
            let max = 0;
            for (const [, delta] of events) {
                current += delta;
                if (current > max) max = current;
            }
            result.set(location, max);
        }
        return result;
    },

    async getInstanceJoinHistory() {
        var oneWeekAgo = new Date(Date.now() - 604800000).toJSON();
        var instances = new Map();
        await sqliteService.execute(
            (row) => {
                if (!instances.has(row[1])) {
                    var epoch = new Date(row[0]).getTime();
                    instances.set(row[1], epoch);
                }
            },
            `SELECT created_at, location FROM gamelog_join_leave WHERE user_id = @userId AND created_at > @created_at ORDER BY created_at DESC`,
            {
                '@userId': dbVars.userId,
                '@created_at': oneWeekAgo
            }
        );
        return instances;
    },

    deleteGameLogInstanceByInstanceId(input) {
        sqliteService.executeNonQuery(
            `DELETE FROM gamelog_location WHERE location = @location`,
            {
                '@location': input.location
            }
        );
    },

    async deleteGameLogInstance(input) {
        const ids = input.events.filter(Number.isInteger);
        const legacy = input.events.filter(Array.isArray);
        const args = { '@userId': input.id, '@location': input.location };
        if (ids.length) {
            await sqliteService.executeNonQuery(
                `DELETE FROM gamelog_join_leave
                 WHERE (user_id = @userId OR ((user_id IS NULL OR user_id = '') AND display_name = @name))
                   AND location = @location AND id IN (SELECT value FROM json_each(@ids))`,
                { ...args, '@name': input.displayName, '@ids': JSON.stringify(ids) }
            );
        }
        if (legacy.length && await hasGameLogTable('legacy_shared_play_v1')) {
            await sqliteService.executeNonQuery(
                `DELETE FROM legacy_shared_play_v1
                 WHERE user_id = @userId AND location = @location AND
                    (started_at, ended_at, display_name) IN (
                        SELECT json_extract(value, '$[0]'), json_extract(value, '$[1]'), json_extract(value, '$[2]')
                        FROM json_each(@events)
                    )`,
                { ...args, '@events': JSON.stringify(legacy) }
            );
        }
    },

    deleteGameLogEntry(input) {
        switch (input.type) {
            case 'VideoPlay':
                this.deleteGameLogVideoPlay(input);
                break;
            case 'Event':
                this.deleteGameLogEvent(input);
                break;
            case 'External':
                this.deleteGameLogExternal(input);
                break;
            case 'StringLoad':
            case 'ImageLoad':
                this.deleteGameLogResourceLoad(input);
                break;
        }
    },

    deleteGameLogVideoPlay(input) {
        sqliteService.executeNonQuery(
            `DELETE FROM gamelog_video_play WHERE created_at = @created_at AND video_url = @video_url AND location = @location`,
            {
                '@created_at': input.created_at,
                '@video_url': input.videoUrl,
                '@location': input.location
            }
        );
    },

    deleteGameLogEvent(input) {
        sqliteService.executeNonQuery(
            `DELETE FROM gamelog_event WHERE created_at = @created_at AND data = @data`,
            {
                '@created_at': input.created_at,
                '@data': input.data
            }
        );
    },

    deleteGameLogExternal(input) {
        sqliteService.executeNonQuery(
            `DELETE FROM gamelog_external WHERE created_at = @created_at AND message = @message`,
            {
                '@created_at': input.created_at,
                '@message': input.message
            }
        );
    },

    deleteGameLogResourceLoad(input) {
        sqliteService.executeNonQuery(
            `DELETE FROM gamelog_resource_load WHERE created_at = @created_at AND resource_url = @resource_url AND location = @location`,
            {
                '@created_at': input.created_at,
                '@resource_url': input.resourceUrl,
                '@type': input.type,
                '@location': input.location
            }
        );
    },

    /**
     * Get per-friend per-day relationship data for the relationship timeline chart.
     * Returns rows of (userId, displayName, day, totalTimeMs, joinCount) for all friends
     * the current user has co-existed with in any logged instance.
     * @returns {Promise<Array<{userId: string, displayName: string, day: string, totalTime: number, joinCount: number}>>}
     */
    async getRelationshipTimelineData() {
        return summarizeRelationshipDays(await getRelationshipPlayPeriodsByUser());
    },

    /** Keep exact timestamps alongside the daily scores for range summaries. */
    async getRelationshipTimelineReport() {
        const periodsByUser = await getRelationshipPlayPeriodsByUser();
        return { rows: summarizeRelationshipDays(periodsByUser), periodsByUser };
    },

    async getRelationshipOwnPlayPeriods() {
        const userId = dbVars.userId;
        if (!userId) return [];
        const periods = [];
        const journalRooms = new Set();
        const key = (location, start) => JSON.stringify([location, start]);
        for (const [date, duration, location, requestedAt] of await getOwnCompletedRoomVisits(userId)) {
            if (requestedAt != null) journalRooms.add(key(location, requestedAt));
            if (!isSharedPlayRoom(location) || !(duration > 0)) continue;
            const end = Date.parse(date);
            if (Number.isFinite(end)) periods.push({ start: end - duration, end });
        }
        await sqliteService.execute(
            ([date, duration, location]) => {
                const start = Date.parse(date);
                // The location row starts at the room request. Prefer the verified join.
                if (isSharedPlayRoom(location) && Number.isFinite(start) && !journalRooms.has(key(location, start))) {
                    periods.push({ start, end: start + duration });
                }
            },
            'SELECT created_at, time, location FROM gamelog_location WHERE time > 0'
        );
        return periods;
    },

    // ── Sessions view queries (read-only, no existing behavior changed) ──

    /**
     * Get location segments by visit time, using the row ID to resolve the cursor.
     * @param {number|null} beforeId - row ID of the previous page boundary. null = latest.
     * @param {number} limit - how many segments to fetch.
     * @returns {Promise<Array<{id: number, created_at: string, location: string, worldId: string, worldName: string, time: number, groupName: string}>>}
     */
    async getSessionsLocationSegments(beforeId, limit) {
        const data = [];
        const cursorClause = beforeId != null
            ? 'AND (created_at, id) < (SELECT created_at, id FROM gamelog_location WHERE id = @beforeId)'
            : '';
        const args = { '@limit': limit };
        if (beforeId != null) {
            args['@beforeId'] = beforeId;
        }
        await sqliteService.execute(
            (dbRow) => {
                data.push({
                    id: dbRow[0],
                    created_at: dbRow[1],
                    location: dbRow[2],
                    worldId: dbRow[3],
                    worldName: dbRow[4],
                    time: dbRow[5],
                    groupName: dbRow[6]
                });
            },
            `SELECT id, created_at, location, world_id, world_name, time, group_name
             FROM gamelog_location
             WHERE 1=1 ${cursorClause}
             ORDER BY created_at DESC, id DESC
             LIMIT @limit`,
            args
        );
        return data;
    },

    /**
     * Get join/leave and video_play events for a set of location tags within a date range.
     * Excludes the current user's own join/leave.
     * @param {string[]} locationTags - location values to match
     * @param {string} afterDate - ISO date (inclusive lower bound)
     * @param {string} beforeDate - ISO date (inclusive upper bound, with padding)
     * @returns {Promise<Array<object>>}
     */
    async getSessionsEventsForSegments(locationTags, afterDate, beforeDate) {
        if (!locationTags || locationTags.length === 0) return [];

        const data = [];
        const placeholders = [];
        const args = {
            '@afterDate': afterDate,
            '@beforeDate': beforeDate
        };

        locationTags.forEach((loc, i) => {
            const key = `@loc_${i}`;
            args[key] = loc;
            placeholders.push(key);
        });

        const locIn = placeholders.join(', ');

        // join/leave events
        await sqliteService.execute(
            (dbRow) => {
                data.push({
                    type: dbRow[0],
                    created_at: dbRow[1],
                    displayName: dbRow[2],
                    userId: dbRow[3],
                    location: dbRow[4]
                });
            },
            `SELECT type, created_at, display_name, user_id, location
             FROM gamelog_join_leave
             WHERE location IN (${locIn})
               AND user_id != @selfId
               AND created_at >= @afterDate
               AND created_at <= @beforeDate
             ORDER BY created_at ASC`,
            { ...args, '@selfId': dbVars.userId }
        );

        // video_play events
        await sqliteService.execute(
            (dbRow) => {
                data.push({
                    type: 'VideoPlay',
                    created_at: dbRow[0],
                    videoUrl: dbRow[1],
                    videoName: dbRow[2],
                    videoId: dbRow[3],
                    displayName: dbRow[4],
                    userId: dbRow[5],
                    location: dbRow[6]
                });
            },
            `SELECT created_at, video_url, video_name, video_id, display_name, user_id, location
             FROM gamelog_video_play
             WHERE location IN (${locIn})
               AND created_at >= @afterDate
               AND created_at <= @beforeDate
             ORDER BY created_at ASC`,
            args
        );

        return data;
    },

    /**
     * Get Location segments from a given date onwards (for anchor jumps).
     * Returns segments with created_at >= sinceDate, capped by limit, newest visit first.
     * @param {string} sinceDate - ISO date string
     * @param {number} limit - max segments to return
     * @returns {Promise<Array<object>>}
     */
    async getSessionsLocationSegmentsByAnchor(sinceDate, limit) {
        const data = [];
        await sqliteService.execute(
            (dbRow) => {
                data.push({
                    id: dbRow[0],
                    created_at: dbRow[1],
                    location: dbRow[2],
                    worldId: dbRow[3],
                    worldName: dbRow[4],
                    time: dbRow[5],
                    groupName: dbRow[6]
                });
            },
            `SELECT id, created_at, location, world_id, world_name, time, group_name
             FROM gamelog_location
             WHERE created_at >= @sinceDate
             ORDER BY created_at DESC, id DESC
             LIMIT @limit`,
            {
                '@sinceDate': sinceDate,
                '@limit': limit
            }
        );
        return data;
    }
};

export { gameLog };
