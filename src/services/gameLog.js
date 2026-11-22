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
        if (!room) return null;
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
        return logs[0]?.type === 'location' ? { source, logs } : null;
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
