import { dbVars } from './index';
import sqliteService from '../sqlite';

export const friendLocationTime = {
    async saveFriendLocationTime(userId, location, arrivalTime) {
        if (!Number.isFinite(arrivalTime) || arrivalTime <= 0) return;
        await sqliteService.executeNonQuery(
            `INSERT INTO ${dbVars.userPrefix}_friend_location_time (user_id, location, arrival_at)
             VALUES (@userId, @location, @arrivalTime)
             ON CONFLICT(user_id) DO UPDATE SET location = excluded.location, arrival_at = excluded.arrival_at`,
            {
                '@userId': userId,
                '@location': location,
                '@arrivalTime': arrivalTime
            }
        );
    },

    async getFriendLocationTime(userId, location, displayName) {
        /** @type {[string, number][]} */
        const savedRows = [];
        await sqliteService.execute(
            (row) => {
                savedRows.push(row);
            },
            `SELECT location, arrival_at FROM ${dbVars.userPrefix}_friend_location_time WHERE user_id = @userId`,
            { '@userId': userId }
        );
        const [saved] = savedRows;
        // A saved different location invalidates older visits to this room.
        if (saved && saved[0] !== location) return null;
        let arrival = saved?.[0] === location ? Number(saved[1]) : null;
        let latestFeedTime = 0;
        await sqliteService.execute(
            (row) => {
                const time = Date.parse(row[0]);
                if (Number.isFinite(time)) {
                    latestFeedTime = time;
                    if (time > (arrival ?? 0)) {
                        arrival =
                            row[1] === location && row[2] !== 'Offline'
                                ? time
                                : null;
                    }
                }
            },
            `SELECT created_at, location, type FROM (
                SELECT created_at, location, 'GPS' AS type FROM ${dbVars.userPrefix}_feed_gps WHERE user_id = @userId
                UNION ALL
                SELECT created_at, location, type FROM ${dbVars.userPrefix}_feed_online_offline WHERE user_id = @userId
            ) ORDER BY created_at DESC LIMIT 1`,
            { '@userId': userId }
        );
        const localEvents = [];
        await sqliteService.execute(
            (row) => {
                localEvents.push(row);
            },
            `SELECT created_at, location, type FROM gamelog_join_leave
            WHERE user_id = @userId OR ((user_id IS NULL OR user_id = '') AND display_name = @displayName)
            ORDER BY created_at DESC, id DESC LIMIT 2`,
            { '@userId': userId, '@displayName': displayName }
        );
        const [last, previous] = localEvents;
        const joinedAt = Date.parse(last?.[0]);
        // A first local sighting cannot shorten a friend's earlier API timer.
        // A recorded departure followed by a new join is a genuine new visit.
        if (
            last?.[1] === location &&
            last[2] === 'OnPlayerJoined' &&
            Number.isFinite(joinedAt) &&
            joinedAt >= latestFeedTime &&
            (arrival === null ||
                (previous?.[2] === 'OnPlayerLeft' &&
                    Date.parse(previous[0]) >= arrival))
        ) {
            arrival = Math.max(arrival ?? 0, joinedAt);
        }
        return arrival;
    }
};
