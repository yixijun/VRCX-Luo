import { analysisDay } from './socialAnalysisDates';

const userId = /^usr_[a-z0-9-]+$/i;
const pageSize = 60;

function clock(at, exact) {
    if (at === null) return null;
    const time = new Date(at);
    const minute = time.getHours() * 60 + time.getMinutes();
    return exact
        ? { day: analysisDay(at), at: time.toISOString() }
        : { day: analysisDay(at), minuteBandStart: Math.floor(minute / 15) * 15 };
}

export function projectVisitTimeline(source, { visit, world, accountId, register, local, offset = 0 }) {
    const events = source.events.flatMap(([when, kind, id, displayName]) => {
        const at = Date.parse(when);
        if (!Number.isFinite(at) || id === accountId ||
            (kind !== 'OnPlayerJoined' && kind !== 'OnPlayerLeft')) return [];
        const validId = userId.test(id ?? '') ? id : null;
        const label = typeof displayName === 'string' ? displayName.trim().slice(0, 120) : '';
        if (!validId && !label) return [];
        return [{ at, type: kind === 'OnPlayerJoined' ? 'join' : 'leave', id: validId, label }];
    });
    const page = events.slice(offset, offset + pageSize).map((event) => ({
        ...event, personKey: register(visit, event.id, event.label)
    }));
    const coverage = {
        status: source.limited ? 'partial' : 'observed_log',
        nextOffset: offset + pageSize < events.length ? offset + pageSize : null,
        loggedEvents: events.length,
        recordedEndKnown: source.recordedEnd !== null
    };
    function result(exact) {
        return {
            visitKey: visit,
            worldKey: world,
            started: clock(source.start, exact),
            ended: clock(source.recordedEnd, exact),
            events: page.map(({ at, type, personKey }) => ({ ...clock(at, exact), type, personKey })),
            coverage
        };
    }
    const deviceView = result(true);
    return { data: local ? deviceView : result(false), deviceView };
}
