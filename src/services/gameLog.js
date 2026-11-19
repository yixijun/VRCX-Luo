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
