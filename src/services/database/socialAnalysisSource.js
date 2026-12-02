import sqliteService from '../sqlite';
import { computeUserPrefix } from '../accountDatabaseScope';
import { watchState } from '../watchState';
import { analysisDay } from '../socialAnalysisDates';
import { projectPlayTimeline } from '../socialAnalysisExtra';
import { dbVars } from './index';

const sourceLimit = 35_000;

export function activeAnalysisAccount() {
    return watchState.isLoggedIn &&
        sqliteService.hasPrimaryScope &&
        dbVars.userId
        ? { userId: dbVars.userId, scope: sqliteService.scope }
        : null;
}

export function isAnalysisAccountCurrent(account) {
    const current = activeAnalysisAccount();
    return (
        current?.scope === account?.scope &&
        current?.userId === account?.userId &&
        current !== null
    );
}

export async function readAnalysisVisitEvents(account, id, signal, now) {
    const connection = sqliteService.forScope(account.scope);
    function assertCurrent() {
        signal.throwIfAborted();
        if (!isAnalysisAccountCurrent(account)) throw new Error('account_changed');
    }
    /** @type {[string, string, string, string, number|null, string|null][]} */
    const visits = [];
    assertCurrent();
    await connection.execute((row) => visits.push(row), `
        SELECT v.created_at, v.location, v.world_id, v.world_name, v.time, (
            SELECT n.created_at FROM gamelog_location n
            WHERE (n.created_at, n.id) > (v.created_at, v.id)
            ORDER BY n.created_at, n.id LIMIT 1
        )
        FROM gamelog_location v WHERE v.id = @id`, { '@id': id });
    assertCurrent();
    const [visit] = visits;
    if (!visit) return null;
    const [startedAt, location, world, worldName, duration, nextAt] = visit;
    if (typeof location !== 'string' || !location.startsWith(`${world}:`)) return null;
    const start = Date.parse(startedAt);
    const next = Date.parse(nextAt || '');
    const end = duration !== null && Number.isFinite(duration) && duration > 0 ? start + duration : null;
    const through = Math.min(now, end ?? now, Number.isFinite(next) ? next - 1 : now);
    if (!Number.isFinite(start) || through < start) return null;

    const events = [];
    await connection.execute((row) => events.push(row), `
        SELECT created_at, type, user_id, display_name
        FROM gamelog_join_leave
        WHERE location = @location AND created_at >= @from AND created_at <= @through
          AND type IN ('OnPlayerJoined', 'OnPlayerLeft')
        ORDER BY created_at, id LIMIT 4001`,
    { '@location': location, '@from': startedAt, '@through': new Date(through).toISOString() });
    assertCurrent();
    const limited = events.length > 4000;
    if (limited) events.pop();
    const recordedEnd = end !== null && end <= now && (!Number.isFinite(next) || end <= next) ? end : null;
    return { world, worldName, events, limited, start, recordedEnd };
}

export async function readSocialAnalysisSource(
    account,
    range,
    enabled,
    friendIds,
    signal,
    requestedRange = range,
    favoriteAvatars = []
) {
    const connection = sqliteService.forScope(account.scope);
    const prefix = computeUserPrefix(account.userId);
    const truncated = [];
    const sourceDates = { '@from': range.from, '@to': range.to };
    /** @param {Record<string, string>} [params] */
    async function read(name, sql, params = sourceDates, limit = sourceLimit) {
        signal.throwIfAborted();
        if (!isAnalysisAccountCurrent(account))
            throw new Error('account_changed');
        const rows = [];
        await connection.execute((row) => rows.push(row), sql, {
            '@limit': limit + 1,
            ...params
        });
        signal.throwIfAborted();
        if (!isAnalysisAccountCurrent(account))
            throw new Error('account_changed');
        if (rows.length > limit) {
            truncated.push(name);
            rows.pop();
        }
        return rows.reverse();
    }

    const hasSelectedFriends = friendIds.size > 0;
    const visits =
        enabled.visits || (enabled.encounters && hasSelectedFriends)
            ? await read(
                  'visits',
                  `
        SELECT created_at, location, world_id, world_name, time
        FROM gamelog_location
        WHERE created_at >= @from AND created_at < @to
        ORDER BY created_at DESC, id DESC LIMIT @limit`
              )
            : [];
    const selectedFriends = JSON.stringify([...friendIds]);
    const encounters =
        enabled.encounters && hasSelectedFriends
            ? await read(
                  'encounters',
                  `
        SELECT created_at, type, user_id, display_name, location
        FROM gamelog_join_leave
        WHERE created_at >= @from AND created_at < @to
          AND type IN ('OnPlayerJoined', 'OnPlayerLeft')
          AND user_id IN (SELECT value FROM json_each(@friendIds))
        ORDER BY created_at DESC, id DESC LIMIT @limit`,
                  { ...sourceDates, '@friendIds': selectedFriends }
              )
            : [];
    const friends =
        enabled.friends && hasSelectedFriends
            ? await read(
                  'friends',
                  `
        SELECT created_at, user_id, display_name, type
        FROM ${prefix}_feed_online_offline
        WHERE created_at >= @from AND created_at < @to
          AND type IN ('Online', 'Offline')
          AND user_id IN (SELECT value FROM json_each(@friendIds))
        ORDER BY created_at DESC, id DESC LIMIT @limit`,
                  { ...sourceDates, '@friendIds': selectedFriends }
              )
            : [];
    const favorites = enabled.favorites
        ? await read(
              'favorites',
              `
        SELECT DISTINCT world_id, created_at
        FROM favorite_world
        WHERE created_at >= @from AND created_at < @to AND world_id != ''
        ORDER BY created_at DESC, world_id DESC LIMIT @limit`
          )
        : [];
    const extra = { coverage: {} };
    const avatarUsage = enabled.avatarUsage ? await read('avatarUsage', `
        SELECT h.avatar_id, h.created_at, h.time, c.name
        FROM ${prefix}_avatar_history h
        LEFT JOIN cache_avatar c ON c.id = h.avatar_id
        ORDER BY h.created_at DESC, h.avatar_id LIMIT @limit`, {}, 500) : [];
    const requestDates = { '@from': requestedRange.from, '@to': requestedRange.to };
    const usedFavoriteAvatars = enabled.favoriteEntries && favoriteAvatars.length > 0
        ? new Set((await read('favoriteAvatarUsage', `
            SELECT avatar_id FROM ${prefix}_avatar_history
            WHERE avatar_id IN (SELECT value FROM json_each(@avatars))
            LIMIT @limit`, { '@avatars': JSON.stringify(favoriteAvatars) }))
            .map(([id]) => id))
        : null;
    if (enabled.timeline) {
        const locations = await read('playTimeline', `
            SELECT created_at, time FROM gamelog_location
            WHERE created_at < @to AND (created_at >= @from OR id = (
                SELECT id FROM gamelog_location WHERE created_at < @from ORDER BY created_at DESC, id DESC LIMIT 1
            ))
            ORDER BY created_at DESC, id DESC LIMIT @limit`, requestDates);
        extra.playTimeline = projectPlayTimeline(locations, requestedRange);
        extra.coverage.playTimeline = { status: truncated.includes('playTimeline') ? 'partial' : 'recorded_logs' };
    }
    if (enabled.gameSessions) {
        const locations = await read('gameSessionVisits', `
            SELECT id, created_at, location, world_id, world_name, time
            FROM gamelog_location
            WHERE created_at < @to AND (created_at >= @from OR id = (
                SELECT id FROM gamelog_location WHERE created_at < @from
                ORDER BY created_at DESC, id DESC LIMIT 1
            ))
            ORDER BY created_at DESC, id DESC LIMIT @limit`, requestDates, 5000);
        const events = await read('gameSessionEvents', `
            SELECT kind, id, created_at, location, title, url FROM (
                SELECT 0 AS kind, id, created_at, location, NULL AS title, NULL AS url
                FROM gamelog_portal_spawn WHERE created_at >= @from AND created_at < @to
                UNION ALL
                SELECT 1 AS kind, id, created_at, location, video_name, video_url
                FROM gamelog_video_play WHERE created_at >= @from AND created_at < @to
            ) ORDER BY created_at DESC, kind DESC, id DESC LIMIT @limit`, requestDates, 5000);
        extra.gameSessions = { locations, events };
        extra.coverage.gameSessions = {
            status: truncated.some((name) => name === 'gameSessionVisits' || name === 'gameSessionEvents')
                ? 'partial' : 'recorded_logs'
        };
    }
    if (enabled.socialCounts) {
        const history = await read('friendChanges', `
            SELECT created_at, CASE type WHEN 'Friend' THEN 0 ELSE 1 END
            FROM ${prefix}_friend_log_history
            WHERE created_at >= @from AND created_at < @to AND type IN ('Friend', 'Unfriend')
            ORDER BY created_at DESC, id DESC LIMIT @limit`, requestDates);
        const notifications = await read('notificationCounts', `
            SELECT created_at, CASE type
                WHEN 'group.invite' THEN 2 WHEN 'friendRequest' THEN 3
                WHEN 'invite' THEN 4 WHEN 'requestInvite' THEN 5 ELSE 6 END
            FROM (
                SELECT n.created_at, n.type FROM ${prefix}_notifications n
                WHERE n.created_at >= @from AND n.created_at < @to AND NOT EXISTS (
                    SELECT 1 FROM ${prefix}_notifications_v2 v2 WHERE v2.id = n.id
                )
                UNION ALL
                SELECT created_at, type FROM ${prefix}_notifications_v2 WHERE created_at >= @from AND created_at < @to
            ) ORDER BY created_at DESC LIMIT @limit`, requestDates);
        const totals = new Map();
        for (const [when, kind] of [...history, ...notifications]) {
            const week = new Date(when);
            if (!Number.isFinite(week.getTime())) continue;
            week.setDate(week.getDate() - (week.getDay() + 6) % 7);
            const start = analysisDay(week.getTime());
            const key = start + kind;
            if (!totals.has(key)) totals.set(key, [start, kind, 0]);
            totals.get(key)[2]++;
        }
        extra.socialCounts = [...totals.values()];
        extra.coverage.socialCounts = {
            status: truncated.some((name) => ['friendChanges', 'notificationCounts'].includes(name))
                ? 'partial' : 'recorded_logs'
        };
    }
    return {
        visits, encounters, friends, favorites, truncated, extra,
        avatarUsage, avatarUsageLimited: truncated.includes('avatarUsage'),
        usedFavoriteAvatars: truncated.includes('favoriteAvatarUsage') ? null : usedFavoriteAvatars
    };
}
