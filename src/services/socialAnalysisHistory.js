import { deviceConfigDatabaseScope } from './accountDatabaseScope';
import sqliteService from './sqlite';

export function createSocialAnalysisHistory() {
    const connection = sqliteService.forScope(deviceConfigDatabaseScope);
    let initialized;

    function ready() {
        initialized ??= connection
            .executeNonQuery(`
            CREATE TABLE IF NOT EXISTS ai_conversations (
                account_scope TEXT NOT NULL,
                id TEXT NOT NULL,
                mode TEXT NOT NULL,
                title TEXT NOT NULL,
                updated_at INTEGER NOT NULL,
                turns TEXT NOT NULL,
                PRIMARY KEY (account_scope, id)
            ) WITHOUT ROWID`)
            .catch((error) => {
                initialized = null;
                throw error;
            });
        return initialized;
    }

    async function list(scope) {
        await ready();
        const rows = [];
        await connection.execute(
            ([id, mode, title, updatedAt]) =>
                rows.push({ id, mode, title, updatedAt }),
            `
            SELECT id, mode, title, updated_at FROM ai_conversations
            WHERE account_scope = @scope ORDER BY updated_at DESC, id DESC`,
            { '@scope': scope }
        );
        return rows;
    }

    async function load(scope, id) {
        await ready();
        let chat = null;
        await connection.execute(
            ([mode, turns]) => {
                chat = { id, mode, turns: JSON.parse(turns) };
            },
            `
            SELECT mode, turns FROM ai_conversations WHERE account_scope = @scope AND id = @id`,
            { '@scope': scope, '@id': id }
        );
        return chat;
    }

    async function saveTurn(scope, chat, { question, answer }) {
        await ready();
        const params = {
            '@scope': scope,
            '@id': chat.id,
            '@mode': chat.mode,
            '@updated': Date.now()
        };
        const turn = { question, answer };
        if (!chat.saved) {
            await connection.executeNonQuery(
                `
                INSERT INTO ai_conversations (account_scope, id, mode, title, updated_at, turns)
                VALUES (@scope, @id, @mode, @title, @updated, @turns)`,
                {
                    ...params,
                    '@title': Array.from(question.trim().replace(/\s+/g, ' '))
                        .slice(0, 80)
                        .join(''),
                    '@turns': JSON.stringify([turn])
                }
            );
            return;
        }
        const updated = await connection.executeNonQuery(
            `
            UPDATE ai_conversations
            SET turns = json_insert(turns, '$[#]', json(@turn)), updated_at = MAX(updated_at, @updated)
            WHERE account_scope = @scope AND id = @id AND mode = @mode`,
            { ...params, '@turn': JSON.stringify(turn) }
        );
        if (updated === 0) throw new Error('history_removed');
    }

    async function remove(scope, id) {
        await ready();
        await connection.executeNonQuery(
            'DELETE FROM ai_conversations WHERE account_scope = @scope AND id = @id',
            {
                '@scope': scope,
                '@id': id
            }
        );
    }

    return { list, load, saveTurn, remove };
}
