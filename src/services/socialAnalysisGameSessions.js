import { parseLocation } from '../shared/utils/locationParser';
import { analysisDay } from './socialAnalysisDates';

function playableUrl(value) {
    if (typeof value !== 'string' || value.length > 2048) return '';
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
    } catch {
        return '';
    }
}

export function projectAnalysisGameSessions(source, range, { entity, registerMedia }) {
    const from = Date.parse(range.from);
    const to = Date.parse(range.to);
    const visits = source.locations.map(([id, when, tag, worldId, label, duration]) => ({
        id, start: Date.parse(when), tag, worldId, label, duration, events: []
    })).filter((visit) => Number.isFinite(visit.start));
    for (const [index, visit] of visits.entries()) {
        const boundary = Math.min(visits[index + 1]?.start ?? to, to);
        const known = Number.isFinite(visit.duration) && visit.duration > 0;
        visit.end = known ? Math.min(visit.start + visit.duration, boundary) : boundary;
        visit.minutes = known
            ? Math.round(Math.max(0, visit.end - Math.max(from, visit.start)) / 60_000)
            : null;
        const location = parseLocation(visit.tag);
        visit.room = /^wrld_[a-z0-9-]+$/i.test(visit.worldId) &&
            visit.worldId === location.worldId && Boolean(location.instanceName);
    }

    let next = 0;
    let skipped = 0;
    for (const [kind, id, when, tag, title, url] of source.events) {
        const at = Date.parse(when);
        if (!Number.isFinite(at) || at < from || at >= to) continue;
        while (next + 1 < visits.length && visits[next + 1].start <= at) next++;
        const visit = visits[next];
        if (!visit?.room || visit.tag !== tag || at < visit.start || at >= visit.end) {
            skipped++;
            continue;
        }
        visit.events.push({ kind, id, day: analysisDay(at), title, url });
    }

    const sessions = [];
    const events = [];
    for (const visit of visits) {
        if (!visit.room || (visit.start < from && !(visit.minutes > 0 || visit.events.length)))
            continue;
        const key = entity('visit', `game-session:${visit.id}`);
        const inRange = Math.max(from, visit.start);
        sessions.push([
            key, entity('world', visit.worldId, visit.label), analysisDay(inRange),
            Math.floor(new Date(inRange).getHours() / 6),
            sessions.length + 1, visit.minutes, Number(visit.start < from)
        ]);
        for (const [index, event] of visit.events.entries()) {
            const title = typeof event.title === 'string' ? event.title.trim().slice(0, 300) : '';
            const url = playableUrl(event.url);
            events.push([key, event.day, index + 1, event.kind,
                event.kind === 1 && (title || url) ? registerMedia(event.id, title, url) : null]);
        }
    }
    return { sessions, events, skipped };
}
