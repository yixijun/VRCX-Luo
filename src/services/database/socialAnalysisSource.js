import sqliteService from '../sqlite';
import { computeUserPrefix } from '../accountDatabaseScope';
import { watchState } from '../watchState';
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

export async function readSocialAnalysisSource(
    account,
    range,
    enabled,
    friendIds,
    signal
) {
    const connection = sqliteService.forScope(account.scope);
    const prefix = computeUserPrefix(account.userId);
    const truncated = [];
    async function read(name, sql, params = {}) {
        signal.throwIfAborted();
        if (!isAnalysisAccountCurrent(account))
            throw new Error('account_changed');
        const rows = [];
        await connection.execute((row) => rows.push(row), sql, {
            '@from': range.from,
            '@to': range.to,
            '@limit': sourceLimit + 1,
            ...params
        });
        signal.throwIfAborted();
        if (!isAnalysisAccountCurrent(account))
            throw new Error('account_changed');
        if (rows.length > sourceLimit) {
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
                  { '@friendIds': selectedFriends }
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
                  { '@friendIds': selectedFriends }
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
    return { visits, encounters, friends, favorites, truncated };
}
