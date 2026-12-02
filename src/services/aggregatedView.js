/**
 * aggregatedView – utilities for building the merged cross-account view.
 *
 * Provides:
 *  - mergeFriends(sessions, primaryFriends)  →  Map of merged friend ctx objects
 *  - lookupAggregatedFeed(prefixes, filters, vipList, limit)  →  merged feed rows
 */

import { accountHub } from './accountHub.js';
import sqliteService from './sqlite.js';
import { parseLocation } from '../shared/utils/locationParser.js';

function presencePriority(friend) {
    if (friend.state === 'online') {
        const ref = friend.ref;
        const location = parseLocation(ref?.location === 'traveling' ? ref.travelingToLocation : ref?.location);
        return friend.pendingOffline ? 2 : location.worldId ? 4 : 3;
    }
    return friend.state === 'active' ? 1 : 0;
}

// ── Merged friends list ────────────────────────────────────────────────────────

/**
 * Build a merged Map of friend context objects from all active sessions.
 * For each userId, prefer confirmed online presence and a visible world.
 * The resulting ctx objects include a `$accountIds` array indicating which
 * accounts consider this person a friend.
 *
 * @param {{ id: string }[]} primarySortedFriends
 *   The `sortedFriends` array from the primary account's FriendStore.
 * @returns {Map<string, object>}
 */
export function mergeFriends(primarySortedFriends) {
    const merged = new Map();

    // 1. Start with the primary account's friends
    for (const ctx of primarySortedFriends) {
        if (!ctx || !ctx.id) continue;
        const entry = {
            ...ctx,
            $accountId: accountHub.primaryId,
            $accountIds: [accountHub.primaryId],
            $accountColor: accountHub.getAccountColor(accountHub.primaryId)
        };
        merged.set(ctx.id, entry);
    }

    // 2. Overlay secondary accounts
    for (const session of accountHub.secondarySessions) {
        for (const [userId, ctx] of session.friendsCache) {
            if (merged.has(userId)) {
                const existing = merged.get(userId);
                if (!existing.$accountIds.includes(session.userId)) {
                    existing.$accountIds.push(session.userId);
                }
                if (presencePriority(ctx) > presencePriority(existing)) {
                    merged.set(userId, {
                        ...ctx,
                        $accountId: session.userId,
                        $accountIds: existing.$accountIds,
                        $accountColor: accountHub.getAccountColor(session.userId)
                    });
                }
            } else {
                merged.set(userId, {
                    ...ctx,
                    $accountId: session.userId,
                    $accountIds: [session.userId],
                    $accountColor: accountHub.getAccountColor(session.userId)
                });
            }
        }
    }

    return merged;
}

// ── Aggregated feed ────────────────────────────────────────────────────────────

const BASE_COLUMNS = [
    '_prefix', 'id', 'created_at', 'user_id', 'display_name', 'type',
    'location', 'world_name', 'previous_location', 'time', 'group_name',
    'status', 'status_description', 'previous_status', 'previous_status_description',
    'bio', 'previous_bio',
    'owner_id', 'avatar_name',
    'current_avatar_image_url', 'current_avatar_thumbnail_image_url',
    'previous_current_avatar_image_url', 'previous_current_avatar_thumbnail_image_url'
].join(', ');

function buildUnionSelectsForPrefix(prefix, filters, options) {
    let gps = true, status = true, bio = true, avatar = true, online = true, offline = true;

    if (filters.length > 0) {
        gps = status = bio = avatar = online = offline = false;
        for (const f of filters) {
            if (f === 'GPS') gps = true;
            else if (f === 'Status') status = true;
            else if (f === 'Bio') bio = true;
            else if (f === 'Avatar') avatar = true;
            else if (f === 'Online') online = true;
            else if (f === 'Offline') offline = true;
        }
    }

    const selects = [];
    // Substring matches can be sparse. Keep an unbounded text search in
    // table order instead of following the chronological index to each row.
    const textScan = options.search && !options.dateFrom && !options.dateTo ? ' NOT INDEXED' : '';
    const addSelect = (select) => {
        selects.push(options.search ? `SELECT * FROM (${select} ORDER BY created_at DESC, id DESC LIMIT @perTable)` : select);
    };
    const dateFilter = [options.dateFrom && 'created_at >= @dateFrom', options.dateTo && 'created_at <= @dateTo'].filter(Boolean);
    const filterRows = (...fields) => {
        const conditions = [...dateFilter];
        if (options.search) {
            const searchFields = /^(wrld_|grp_)/i.test(options.search) ? fields.filter((field) => field === 'location') : fields;
            conditions.push(searchFields.length ? `(${searchFields.map((field) => `${field} LIKE @search`).join(' OR ')})` : '0');
        }
        return conditions.length ? `AND ${conditions.join(' AND ')}` : '';
    };

    if (gps) {
        addSelect(
            `SELECT '${prefix}' AS _prefix, id, created_at, user_id, display_name, 'GPS' AS type, location, world_name, previous_location, time, group_name, NULL AS status, NULL AS status_description, NULL AS previous_status, NULL AS previous_status_description, NULL AS bio, NULL AS previous_bio, NULL AS owner_id, NULL AS avatar_name, NULL AS current_avatar_image_url, NULL AS current_avatar_thumbnail_image_url, NULL AS previous_current_avatar_image_url, NULL AS previous_current_avatar_thumbnail_image_url FROM ${prefix}_feed_gps${textScan} WHERE 1=1 ${filterRows('display_name', 'world_name', 'group_name', 'location')}`
        );
    }
    if (status) {
        addSelect(
            `SELECT '${prefix}' AS _prefix, id, created_at, user_id, display_name, 'Status' AS type, NULL AS location, NULL AS world_name, NULL AS previous_location, NULL AS time, NULL AS group_name, status, status_description, previous_status, previous_status_description, NULL AS bio, NULL AS previous_bio, NULL AS owner_id, NULL AS avatar_name, NULL AS current_avatar_image_url, NULL AS current_avatar_thumbnail_image_url, NULL AS previous_current_avatar_image_url, NULL AS previous_current_avatar_thumbnail_image_url FROM ${prefix}_feed_status${textScan} WHERE 1=1 ${filterRows('display_name', 'status', 'status_description', 'previous_status_description')}`
        );
    }
    if (bio) {
        addSelect(
            `SELECT '${prefix}' AS _prefix, id, created_at, user_id, display_name, 'Bio' AS type, NULL AS location, NULL AS world_name, NULL AS previous_location, NULL AS time, NULL AS group_name, NULL AS status, NULL AS status_description, NULL AS previous_status, NULL AS previous_status_description, bio, previous_bio, NULL AS owner_id, NULL AS avatar_name, NULL AS current_avatar_image_url, NULL AS current_avatar_thumbnail_image_url, NULL AS previous_current_avatar_image_url, NULL AS previous_current_avatar_thumbnail_image_url FROM ${prefix}_feed_bio${textScan} WHERE 1=1 ${filterRows('display_name', 'bio', 'previous_bio')}`
        );
    }
    if (avatar) {
        addSelect(
            `SELECT '${prefix}' AS _prefix, id, created_at, user_id, display_name, 'Avatar' AS type, NULL AS location, NULL AS world_name, NULL AS previous_location, NULL AS time, NULL AS group_name, NULL AS status, NULL AS status_description, NULL AS previous_status, NULL AS previous_status_description, NULL AS bio, NULL AS previous_bio, owner_id, avatar_name, current_avatar_image_url, current_avatar_thumbnail_image_url, previous_current_avatar_image_url, previous_current_avatar_thumbnail_image_url FROM ${prefix}_feed_avatar${textScan} WHERE 1=1 ${filterRows('display_name', 'avatar_name')}`
        );
    }
    if (online || offline) {
        let typeFilter = '';
        if (online && !offline) typeFilter = "AND type = 'Online'";
        else if (offline && !online) typeFilter = "AND type = 'Offline'";
        addSelect(
            `SELECT '${prefix}' AS _prefix, id, created_at, user_id, display_name, type, location, world_name, NULL AS previous_location, time, group_name, NULL AS status, NULL AS status_description, NULL AS previous_status, NULL AS previous_status_description, NULL AS bio, NULL AS previous_bio, NULL AS owner_id, NULL AS avatar_name, NULL AS current_avatar_image_url, NULL AS current_avatar_thumbnail_image_url, NULL AS previous_current_avatar_image_url, NULL AS previous_current_avatar_thumbnail_image_url FROM ${prefix}_feed_online_offline${textScan} WHERE 1=1 ${filterRows('display_name', 'world_name', 'group_name', 'location')} ${typeFilter}`
        );
    }

    return selects;
}

function parseDbRow(dbRow, account) {
    const prefix = dbRow[0];
    const type = dbRow[5];
    const row = {
        _prefix: prefix,
        rowId: dbRow[1],
        created_at: dbRow[2],
        userId: dbRow[3],
        displayName: dbRow[4],
        type
    };

    // Attempt to map prefix to an accountId if it belongs to one of our sessions
    row.$accountId = account.userId;
    row.$accountColor = accountHub.getAccountColor(account.userId);
    row.$accountLabel = account.label || account.userInfo?.displayName || account.userId;

    switch (type) {
        case 'GPS':
            row.location = dbRow[6];
            row.worldName = dbRow[7];
            row.previousLocation = dbRow[8];
            row.time = dbRow[9];
            row.groupName = dbRow[10];
            break;
        case 'Status':
            row.status = dbRow[11];
            row.statusDescription = dbRow[12];
            row.previousStatus = dbRow[13];
            row.previousStatusDescription = dbRow[14];
            break;
        case 'Bio':
            row.bio = dbRow[15];
            row.previousBio = dbRow[16];
            break;
        case 'Avatar':
            row.ownerId = dbRow[17];
            row.avatarName = dbRow[18];
            row.currentAvatarImageUrl = dbRow[19];
            row.currentAvatarThumbnailImageUrl = dbRow[20];
            row.previousCurrentAvatarImageUrl = dbRow[21];
            row.previousCurrentAvatarThumbnailImageUrl = dbRow[22];
            break;
        case 'Online':
        case 'Offline':
            row.location = dbRow[6];
            row.worldName = dbRow[7];
            row.time = dbRow[9];
            row.groupName = dbRow[10];
            break;
    }
    return row;
}

/**
 * Read each account from its own SQLite file, then project a combined view.
 * @param {{userId: string, userPrefix: string, databaseScope: string, label?: string, userInfo?: {displayName?: string}}[]} accounts
 * @param {string[]} filters   Feed type filters ([], ['GPS'], ['Online','Offline'], ...)
 * @param {number}   [limit=500]
 * @param {{ search?: string, dateFrom?: string, dateTo?: string }} [options]
 * @returns {Promise<object[]>}
 */
export async function lookupAggregatedFeed(accounts, filters = [], limit = 500, options = {}) {
    const byScope = new Map(accounts.map((account) => [account.databaseScope, account]));
    const args = {
        '@limit': limit,
        ...(options.search ? { '@perTable': limit, '@search': `%${options.search}%` } : {}),
        ...(options.dateFrom ? { '@dateFrom': options.dateFrom } : {}),
        ...(options.dateTo ? { '@dateTo': options.dateTo } : {})
    };
    const results = await Promise.all([...byScope.values()].map(async (account) => {
        if (!/^[a-z_][a-z0-9_]*$/i.test(account.userPrefix)) throw new Error('Invalid account database prefix');
        if (!account.databaseScope) throw new Error('No account database is bound');
        const selects = buildUnionSelectsForPrefix(account.userPrefix, filters, options);
        if (!selects.length) return [];
        const union = selects.join(' UNION ALL ');
        const select = options.search ? `SELECT ${BASE_COLUMNS} FROM (${union})` : union;
        const rows = [];
        await sqliteService.forScope(account.databaseScope).execute(
            (dbRow) => { rows.push(parseDbRow(dbRow, account)); },
            `${select} ORDER BY created_at DESC, id DESC LIMIT @limit`,
            args
        );
        return rows;
    }));
    return results.flat().sort((a, b) => b.created_at.localeCompare(a.created_at) || b.rowId - a.rowId).slice(0, limit);
}
