import { analysisDay } from './socialAnalysisDates';
import { analysisSourceRange, selectAnalysisData } from './socialAnalysisData';
import { createSocialAnalysisSnapshot } from './socialAnalysisSnapshot';
import { readSocialAnalysisSource } from './database/socialAnalysisSource';

const dayMs = 86_400_000;
const printDay = (at) => new Date(at).toISOString().slice(0, 10);
function parseDay(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return NaN;
    const at = Date.parse(`${value}T00:00:00Z`);
    return Number.isFinite(at) && printDay(at) === value ? at : NaN;
}

export function reportCalendarPeriod(period, anchor, today) {
    const at = parseDay(anchor ?? today);
    if (!Number.isFinite(at) || (anchor && anchor > today)) return null;
    const date = new Date(at);
    let start;
    let end;
    if (period === 'week') {
        start = at - ((date.getUTCDay() + 6) % 7) * dayMs;
        end = start + 7 * dayMs;
        if (!anchor) {
            end = start;
            start -= 7 * dayMs;
        }
    } else if (period === 'month') {
        date.setUTCDate(1);
        start = date.getTime();
        date.setUTCMonth(date.getUTCMonth() + (anchor ? 1 : -1));
        if (anchor) end = date.getTime();
        else {
            end = start;
            start = date.getTime();
        }
    } else return null;
    return { from: printDay(start), through: printDay(Math.min(end - dayMs, parseDay(today))) };
}

export function equalAnalysisPeriods({ from, through }, today) {
    const start = parseDay(from);
    const end = parseDay(through);
    const days = (end - start) / dayMs + 1;
    if (!(days >= 1 && days <= 31) || through > today) return null;
    return {
        days,
        current: { from, through },
        previous: { from: printDay(start - days * dayMs), through: printDay(start - dayMs) }
    };
}

function totalsByEntity(rows, period, companion) {
    const totals = new Map();
    for (const [day, key, count, minutes, incomplete] of rows) {
        if (day < period.from || day > period.through) continue;
        if (!totals.has(key)) totals.set(key, {
            [companion ? 'meetings' : 'visits']: 0, recordedMinutes: null,
            ...(companion && { incompleteMeetings: 0 })
        });
        const item = totals.get(key);
        item[companion ? 'meetings' : 'visits'] += count;
        if (minutes !== null) item.recordedMinutes = (item.recordedMinutes ?? 0) + minutes;
        if (companion) item.incompleteMeetings += incomplete;
    }
    return totals;
}

function playSummary(rows, period) {
    const days = new Set();
    const total = { activeDays: 0, roomEntries: 0, recordedMinutes: 0, incompleteEntries: 0 };
    for (const [day, , entries, minutes, incomplete] of rows) {
        if (day < period.from || day > period.through) continue;
        days.add(day);
        total.roomEntries += entries;
        total.recordedMinutes += minutes;
        total.incompleteEntries += incomplete;
    }
    total.activeDays = days.size;
    return total;
}

function ranking(totals, key, countLabel) {
    return [...totals].map(([alias, row]) => ({ [key]: alias, ...row }))
        .sort((a, b) => (b.recordedMinutes ?? -1) - (a.recordedMinutes ?? -1) || b[countLabel] - a[countLabel])
        .slice(0, 8);
}

const changeMagnitude = (row) =>
    row.changeInRecordedMinutes === null ? -1 : Math.abs(row.changeInRecordedMinutes);

export function buildAnalysisPeriodResult(tables, coverage, ranges, report) {
    const { current, previous, days } = ranges;
    const now = totalsByEntity(tables.person_activity, current, true);
    const before = totalsByEntity(tables.person_activity, previous, true);
    const empty = { meetings: 0, recordedMinutes: 0, incompleteMeetings: 0 };
    const currentPlay = playSummary(tables.play_timeline, current);
    const previousPlay = playSummary(tables.play_timeline, previous);
    const changes = [...new Set([...now.keys(), ...before.keys()])].map((personKey) => {
        const current = now.get(personKey) ?? empty;
        const previous = before.get(personKey) ?? empty;
        const minutes = current.recordedMinutes === null || previous.recordedMinutes === null
            ? null : current.recordedMinutes - previous.recordedMinutes;
        return { personKey, current, previous, changeInRecordedMinutes: minutes };
    }).sort((a, b) => changeMagnitude(b) - changeMagnitude(a));
    return {
        days,
        current: { ...current, play: currentPlay },
        previous: { ...previous, play: previousPlay },
        changes: changes.slice(0, 12),
        ...(report && {
            topCompanions: ranking(now, 'personKey', 'meetings'),
            topWorlds: ranking(totalsByEntity(tables.world_activity, current, false), 'worldKey', 'visits')
        }),
        coverage: {
            ...coverage, scope: 'recorded_activity_with_current_friends',
            rankedPeople: changes.length,
            changeLimit: 12
        }
    };
}

export async function readAnalysisPeriod({ name, args, now, account, mode, catalog, friendIds, registry, signal }) {
    const today = analysisDay(now);
    const report = name === 'get_play_period_report';
    const period = report ? reportCalendarPeriod(args.period, args.anchor, today) : args;
    const ranges = period && equalAnalysisPeriods(period, today);
    if (!ranges) return { error: 'invalid_period' };
    const selection = selectAnalysisData(catalog, {
        datasets: ['time_together', 'play_timeline', ...(report ? ['world_visits'] : [])],
        from: ranges.previous.from, through: ranges.current.through
    }, now);
    if (!selection) return { error: 'period_outside_history_window' };
    const sourceRange = analysisSourceRange(selection, mode, now);
    const source = await readSocialAnalysisSource(account, sourceRange, selection.enabled, friendIds, signal, selection.range);
    const { payload, coverage } = createSocialAnalysisSnapshot(source, {
        mode, accountId: account.userId, range: selection.range, sourceRange,
        enabled: selection.enabled, friendIds, registry
    });
    return buildAnalysisPeriodResult(payload.tables, coverage, ranges, report);
}
