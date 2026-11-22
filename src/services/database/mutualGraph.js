import { dbVars } from '../database';

import sqliteService from '../sqlite.js';

export async function initMutualGraphHistory(connection, prefix) {
    const links = `${prefix}_mutual_graph_links_old`;
    const snapshots = `${prefix}_mutual_graph_friends_old`;
    await connection.executeNonQuery(`CREATE TABLE IF NOT EXISTS ${links} (
        friend_id TEXT NOT NULL, mutual_id TEXT NOT NULL, date TEXT NOT NULL, first_seen_at TEXT,
        PRIMARY KEY(friend_id, mutual_id)
    )`);
    await connection.executeNonQuery(`CREATE TABLE IF NOT EXISTS ${snapshots} (
        friend_id TEXT PRIMARY KEY, last_updated TEXT NOT NULL, mutual_ids TEXT
    )`);
    for (const [table, column] of [[links, 'first_seen_at'], [snapshots, 'mutual_ids']]) {
        let exists = false;
        await connection.execute((row) => { exists ||= row[1] === column; }, `PRAGMA table_info(${table})`);
        if (!exists) {
            try {
                await connection.executeNonQuery(`ALTER TABLE ${table} ADD ${column} TEXT`);
            } catch (error) {
                if (!String(error).includes('duplicate column name')) throw error;
            }
        }
    }

    // Keep membership and the corresponding history in the same SQLite statement.
    // A legacy snapshot has no membership payload and is copied without replaying it.
    await connection.executeNonQuery(`CREATE TRIGGER IF NOT EXISTS ${prefix}_record_mutual_graph_history
        AFTER INSERT ON ${snapshots} WHEN NEW.mutual_ids IS NOT NULL
        BEGIN
            INSERT INTO ${links} (friend_id, mutual_id, date, first_seen_at)
            SELECT NEW.friend_id, value, NEW.last_updated, NEW.last_updated
            FROM json_each(NEW.mutual_ids) WHERE type = 'text' AND value <> ''
            ON CONFLICT(friend_id, mutual_id) DO UPDATE SET
                date = excluded.date,
                first_seen_at = COALESCE(first_seen_at, date);
        END`);
}

const mutualGraph = {
    async getMutualGraphSnapshot() {
        const snapshot = new Map();
        if (!dbVars.userPrefix) {
            return snapshot;
        }
        const friendTable = `${dbVars.userPrefix}_mutual_graph_friends`;
        const linkTable = `${dbVars.userPrefix}_mutual_graph_links`;
        await sqliteService.execute((dbRow) => {
            const friendId = dbRow[0];
            if (friendId && !snapshot.has(friendId)) {
                snapshot.set(friendId, []);
            }
        }, `SELECT friend_id FROM ${friendTable}`);
        await sqliteService.execute((dbRow) => {
            const friendId = dbRow[0];
            const mutualId = dbRow[1];
            if (!friendId || !mutualId) {
                return;
            }
            let list = snapshot.get(friendId);
            if (!list) {
                list = [];
                snapshot.set(friendId, list);
            }
            list.push(mutualId);
        }, `SELECT friend_id, mutual_id FROM ${linkTable}`);
        return snapshot;
    },

    async saveMutualGraphSnapshot(entries) {
        if (!dbVars.userPrefix) {
            return;
        }
        const friendTable = `${dbVars.userPrefix}_mutual_graph_friends`;
        const linkTable = `${dbVars.userPrefix}_mutual_graph_links`;
        const metaTable = `${dbVars.userPrefix}_mutual_graph_meta`;
        const pairs = entries instanceof Map ? entries : new Map();
        await sqliteService.executeNonQuery('BEGIN');
        try {
            await sqliteService.executeNonQuery(
                `DELETE FROM ${linkTable} WHERE friend_id NOT IN (SELECT friend_id FROM ${metaTable} WHERE opted_out = 1)`
            );
            await sqliteService.executeNonQuery(
                `DELETE FROM ${friendTable} WHERE friend_id NOT IN (SELECT friend_id FROM ${metaTable} WHERE opted_out = 1)`
            );
            if (pairs.size === 0) {
                await sqliteService.executeNonQuery('COMMIT');
                return;
            }
            // Also clean links for friends in the new entries even if they
            // were previously opted_out. We have fresh data for them now so
            // old links must not linger.
            let idsToClean = '';
            pairs.forEach((_, friendId) => {
                if (!friendId) return;
                const safe = friendId.replace(/'/g, "''");
                idsToClean += `'${safe}',`;
            });
            if (idsToClean) {
                idsToClean = idsToClean.slice(0, -1);
                await sqliteService.executeNonQuery(
                    `DELETE FROM ${linkTable} WHERE friend_id IN (${idsToClean})`
                );
            }
            let friendValues = '';
            let edgeValues = '';
            pairs.forEach((mutualIds, friendId) => {
                if (!friendId) {
                    return;
                }
                const safeFriendId = friendId.replace(/'/g, "''");
                friendValues += `('${safeFriendId}'),`;
                let collection = [];
                if (Array.isArray(mutualIds)) {
                    collection = mutualIds;
                } else if (mutualIds instanceof Set) {
                    collection = Array.from(mutualIds);
                }
                for (const mutual of collection) {
                    if (!mutual) {
                        continue;
                    }
                    const safeMutualId = String(mutual).replace(/'/g, "''");
                    edgeValues += `('${safeFriendId}', '${safeMutualId}'),`;
                }
            });
            if (friendValues) {
                friendValues = friendValues.slice(0, -1);
                await sqliteService.executeNonQuery(
                    `INSERT OR REPLACE INTO ${friendTable} (friend_id) VALUES ${friendValues}`
                );
            }
            if (edgeValues) {
                edgeValues = edgeValues.slice(0, -1);
                await sqliteService.executeNonQuery(
                    `INSERT OR REPLACE INTO ${linkTable} (friend_id, mutual_id) VALUES ${edgeValues}`
                );
            }
            await sqliteService.executeNonQuery('COMMIT');
        } catch (err) {
            await sqliteService.executeNonQuery('ROLLBACK');
            throw err;
        }
    },

    async updateMutualsForFriend(friendId, mutualIds) {
        if (!dbVars.userPrefix || !friendId) {
            return;
        }
        const friendTable = `${dbVars.userPrefix}_mutual_graph_friends`;
        const linkTable = `${dbVars.userPrefix}_mutual_graph_links`;
        const safeFriendId = friendId.replace(/'/g, "''");
        await sqliteService.executeNonQuery(
            `INSERT OR REPLACE INTO ${friendTable} (friend_id) VALUES ('${safeFriendId}')`
        );
        await sqliteService.executeNonQuery(
            `DELETE FROM ${linkTable} WHERE friend_id='${safeFriendId}'`
        );
        let edgeValues = '';
        for (const mutual of mutualIds) {
            if (!mutual) {
                continue;
            }
            const safeMutualId = String(mutual).replace(/'/g, "''");
            edgeValues += `('${safeFriendId}', '${safeMutualId}'),`;
        }
        if (edgeValues) {
            edgeValues = edgeValues.slice(0, -1);
            await sqliteService.executeNonQuery(
                `INSERT OR REPLACE INTO ${linkTable} (friend_id, mutual_id) VALUES ${edgeValues}`
            );
        }
    },

    async getMutualCountForAllUsers() {
        const mutualCountMap = new Map();
        if (!dbVars.userPrefix) {
            return mutualCountMap;
        }
        const linkTable = `${dbVars.userPrefix}_mutual_graph_links`;
        await sqliteService.execute((dbRow) => {
            const mutualId = dbRow[0];
            const count = dbRow[1];
            if (mutualId) {
                mutualCountMap.set(mutualId, count);
            }
        }, `SELECT mutual_id, COUNT(*) FROM ${linkTable} GROUP BY mutual_id`);
        return mutualCountMap;
    },

    async getMutualGraphSnapshotFromOld() {
        const snapshot = new Map();
        if (!dbVars.userPrefix) {
            return snapshot;
        }
        const oldTable = `${dbVars.userPrefix}_mutual_graph_links_old`;
        await sqliteService.execute((dbRow) => {
            const friendId = dbRow[0];
            const mutualId = dbRow[1];
            if (!friendId || !mutualId) {
                return;
            }
            let list = snapshot.get(friendId);
            if (!list) {
                list = [];
                snapshot.set(friendId, list);
            }
            list.push(mutualId);
        }, `SELECT friend_id, mutual_id FROM ${oldTable}`);
        return snapshot;
    },

    async getMutualsForFriendWithDateFromOld(friendId) {
        const results = [];
        if (!dbVars.userPrefix || !friendId) {
            return results;
        }
        const prefix = dbVars.userPrefix;
        await sqliteService.execute((dbRow) => {
            const [mutualId, date, firstSeenAt, isCurrent] = dbRow;
            if (mutualId) {
                results.push({ id: mutualId, date: date || null, firstSeenAt: firstSeenAt || null, isCurrent: Boolean(isCurrent) });
            }
        }, `WITH latest AS (
                SELECT last_updated, mutual_ids FROM ${prefix}_mutual_graph_friends_old WHERE friend_id = @friendId
            ), present AS (
                SELECT value AS mutual_id FROM json_each((SELECT mutual_ids FROM latest))
            )
            SELECT history.mutual_id, history.date, COALESCE(history.first_seen_at, history.date),
                CASE WHEN latest.mutual_ids IS NOT NULL THEN history.mutual_id IN (SELECT mutual_id FROM present)
                     WHEN EXISTS (SELECT 1 FROM ${prefix}_mutual_graph_friends WHERE friend_id = @friendId)
                         THEN EXISTS (SELECT 1 FROM ${prefix}_mutual_graph_links
                                      WHERE friend_id = @friendId AND mutual_id = history.mutual_id)
                     ELSE NOT COALESCE(julianday(latest.last_updated) - julianday(history.date) > 1, 0)
                END
            FROM ${prefix}_mutual_graph_links_old history LEFT JOIN latest ON 1 = 1
            WHERE history.friend_id = @friendId`, { '@friendId': friendId });
        return results;
    },

    async mergeMutualLinksToOld(entries, fetchedAtByFriend = new Map()) {
        if (!dbVars.userPrefix || !(entries instanceof Map) || !entries.size) return;
        const snapshots = `${dbVars.userPrefix}_mutual_graph_friends_old`;
        const now = new Date().toISOString();
        const rows = [];
        for (const [friendId, mutualIds] of entries) {
            if (!friendId || (!Array.isArray(mutualIds) && !(mutualIds instanceof Set))) continue;
            const ids = [...new Set([...mutualIds].filter((id) => typeof id === 'string' && id))];
            rows.push([friendId, ids, fetchedAtByFriend.get(friendId) || now]);
        }
        if (!rows.length) return;
        await sqliteService.executeNonQuery(
            `WITH incoming AS (
                SELECT json_extract(value, '$[0]') AS friend_id,
                    json_extract(value, '$[1]') AS mutual_ids,
                    json_extract(value, '$[2]') AS fetched_at
                FROM json_each(@snapshots)
            )
            INSERT OR REPLACE INTO ${snapshots} (friend_id, last_updated, mutual_ids)
            SELECT incoming.friend_id, incoming.fetched_at, incoming.mutual_ids
            FROM incoming LEFT JOIN ${snapshots} previous ON previous.friend_id = incoming.friend_id
            WHERE previous.mutual_ids IS NULL OR incoming.fetched_at >= previous.last_updated`,
            { '@snapshots': JSON.stringify(rows) }
        );
    },

    updateMutualsForFriendInOld(friendId, mutualIds, fetchedAt = new Date().toISOString()) {
        return this.mergeMutualLinksToOld(new Map([[friendId, mutualIds]]), new Map([[friendId, fetchedAt]]));
    },

    async getFriendLastFetchedFromOld(friendId) {
        if (!dbVars.userPrefix || !friendId) {
            return null;
        }
        const friendsOldTable = `${dbVars.userPrefix}_mutual_graph_friends_old`;
        const safeFriendId = friendId.replace(/'/g, "''");
        let result = null;
        await sqliteService.execute((dbRow) => {
            result = dbRow[0] || null;
        }, `SELECT last_updated FROM ${friendsOldTable} WHERE friend_id='${safeFriendId}'`);
        return result;
    },

    /**
     * @param {string} friendId
     * @param {{ lastFetchedAt?: string, optedOut: boolean }} meta
     */
    async upsertMutualGraphMeta(friendId, { lastFetchedAt, optedOut }) {
        if (!dbVars.userPrefix || !friendId) {
            return;
        }
        const metaTable = `${dbVars.userPrefix}_mutual_graph_meta`;
        const escapedId = friendId.replace(/'/g, "''");
        const time = (lastFetchedAt || new Date().toISOString()).replace(
            /'/g,
            "''"
        );
        const optedOutInt = optedOut ? 1 : 0;
        await sqliteService.executeNonQuery(
            `INSERT OR REPLACE INTO ${metaTable} (friend_id, last_fetched_at, opted_out) VALUES ('${escapedId}', '${time}', ${optedOutInt})`
        );
    },

    async bulkUpsertMutualGraphMeta(entries) {
        if (!dbVars.userPrefix || !entries || entries.size === 0) {
            return;
        }
        const metaTable = `${dbVars.userPrefix}_mutual_graph_meta`;
        let values = '';
        const now = new Date().toISOString();
        entries.forEach(({ optedOut }, friendId) => {
            if (!friendId) return;
            const escapedId = friendId.replace(/'/g, "''");
            const optedOutInt = optedOut ? 1 : 0;
            values += `('${escapedId}', '${now}', ${optedOutInt}),`;
        });
        if (values) {
            values = values.slice(0, -1);
            await sqliteService.executeNonQuery(
                `INSERT OR REPLACE INTO ${metaTable} (friend_id, last_fetched_at, opted_out) VALUES ${values}`
            );
        }
    },

    async getMutualGraphMeta() {
        const metaMap = new Map();
        if (!dbVars.userPrefix) {
            return metaMap;
        }
        const metaTable = `${dbVars.userPrefix}_mutual_graph_meta`;
        await sqliteService.execute((dbRow) => {
            const friendId = dbRow[0];
            if (friendId) {
                metaMap.set(friendId, {
                    lastFetchedAt: dbRow[1] || null,
                    optedOut: dbRow[2] === 1
                });
            }
        }, `SELECT friend_id, last_fetched_at, opted_out FROM ${metaTable}`);
        return metaMap;
    }
};

export { mutualGraph };
