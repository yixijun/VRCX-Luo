import { parseRawGameLog } from './gameLogParser';
import sqliteService from './sqlite';
// requires binding of LogWatcher

class GameLogService {
    drainTail = Promise.resolve();

    enqueueDrain(process) {
        const next = this.drainTail.then(process);
        this.drainTail = next.catch((error) => console.error('[GameLog] Account journal processing failed', error));
        return next;
    }

    parseRawGameLog(dt, type, args) {
        return parseRawGameLog(dt, type, args);
    }

    async getCurrentRoomLogs(scope, userId, { processedOnly = true } = {}) {
        const room = await LogWatcher.GetCurrentRoomLog(userId);
        if (!room) return this.getCurrentRoomState(userId);
        const { source, line, lastLine } = JSON.parse(room);
        const logs = [];
        const connection = sqliteService.forScope(scope);
        let hasJournal = false;
        await connection.execute(() => { hasJournal = true; }, "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'game_log_ingest'");
        if (!hasJournal) return null;

        await connection.execute(([payload]) => {
            const [, dt, type, ...args] = JSON.parse(payload);
            logs.push(this.parseRawGameLog(dt, type, args));
        }, `SELECT payload FROM game_log_ingest
            WHERE source = @source AND line_number BETWEEN @line AND @lastLine${processedOnly ? ' AND processed = 1' : ''}
                AND json_extract(payload, '$[2]') IN ('location', 'player-joined', 'player-left')
            ORDER BY line_number, id`, {
            '@source': source, '@line': line, '@lastLine': lastLine
        });
        if (logs[0]?.type === 'location' && logs.some((entry) => entry.type.startsWith('player-'))) {
            return { source, logs };
        }
        return this.getCurrentRoomState(userId, source);
    }

    async getCurrentRoomState(userId, source = '') {
        if (typeof LogWatcher.GetCurrentRoomState !== 'function') return null;
        const state = await LogWatcher.GetCurrentRoomState(userId);
        if (!state) return null;
        const parsed = typeof state === 'string' ? JSON.parse(state) : state;
        if (!parsed?.location || (source && parsed.source !== source)) return null;
        const date = parsed.date || new Date().toISOString();
        return {
            source: parsed.source || source || 'live-room-state',
            logs: [
                {
                    type: 'location',
                    dt: date,
                    location: parsed.location,
                    worldName: parsed.worldName || ''
                },
                ...(Array.isArray(parsed.players) ? parsed.players : []).map((player) => ({
                    type: 'player-joined',
                    dt: player.joinTime || date,
                    displayName: player.displayName || '',
                    userId: player.userId || ''
                }))
            ]
        };
    }

    async listPending(scope) {
        const connection = sqliteService.forScope(scope);
        const rows = [];
        let hasJournal = false;
        await connection.execute(() => { hasJournal = true; }, "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'game_log_ingest'");
        if (!hasJournal) return rows;
        await connection.execute(([id, source, location, payload, liveRun]) => {
            rows.push({ id, source, location, payload, liveRun });
        }, 'SELECT id, source, location, payload, live_run FROM game_log_ingest WHERE processed = 0 ORDER BY id LIMIT 500');
        return rows;
    }

    markProcessed(scope, id) {
        return sqliteService.forScope(scope).executeNonQuery(
            'UPDATE game_log_ingest SET processed = 1 WHERE id = @id', { '@id': id }
        );
    }

    async startRecording(config) {
        const disabled = await config.getBool('VRCX_gameLogDisabled');
        if (disabled === true) return;
        if (disabled === null) {
            // A default-enabled installation may have an old automatic 24-hour cutoff.
            await this.setDateTill(new Date(0).toISOString());
            return;
        }

        const key = 'VRCX_gameLogRecordingResumeAt';
        const savedResume = Date.parse((await config.getString(key)) || '');
        const start = new Date(Number.isFinite(savedResume) ? savedResume : Date.now()).toISOString();
        if (!Number.isFinite(savedResume)) await config.setString(key, start);
        await this.setDateTill(start);
    }

    async setDateTill(dateTill) {
        await LogWatcher.SetDateTill(dateTill);
    }

    async stopRecording() {
        await LogWatcher.StopRecording();
    }

    async reset() {
        await LogWatcher.Reset();
    }
}

var self = new GameLogService();
window.gameLogService = self;

export { self as default, GameLogService as LogWatcherService };
