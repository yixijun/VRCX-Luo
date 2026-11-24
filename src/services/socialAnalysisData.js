import { analysisDay, recentAnalysisRange } from './socialAnalysisDates';
import { analysisSchemas } from './socialAnalysisSnapshot';

const datasets = {
    world_visits: {
        flag: 'visits',
        tables: ['world_activity'],
        localTables: ['room_visits'],
        description: 'Visits and recorded minutes by world and local date.'
    },
    time_together: {
        flag: 'encounters',
        tables: ['person_activity', 'shared_activity'],
        localTables: ['room_encounters'],
        description:
            'Observed meetings and recorded time with friends, including cross-world totals. On-device room_encounters requires world_visits in the same query.'
    },
    friend_history: {
        flag: 'friends',
        tables: ['friend_activity'],
        description:
            'Historical counts of sign-in and sign-out events by friend and local date. These are events, not continuous online durations or current status.'
    },
    friend_presence: {
        flag: 'presence',
        tables: ['friend_presence', 'friend_presence_totals'],
        description:
            'Current friend status from the app cache at the time of the query. state: 0 offline, 1 online, 2 web-active, 3 unknown. Cloud individual rows only include online and web-active; totals include every state. Do not infer individual offline status from an absent row.'
    },
    world_favorites: {
        flag: 'favorites',
        tables: ['world_favorites'],
        localOnly: true,
        description:
            'Current saved worlds with a save date in the selected range.'
    }
};

export function analysisDataCatalog(mode) {
    const entries = Object.entries(datasets).filter(
        ([, entry]) => !entry.localOnly || mode === 'local'
    );
    return Object.fromEntries(
        entries.map(([name, entry]) => {
            const tables = [
                ...entry.tables,
                ...(mode === 'local' ? (entry.localTables ?? []) : [])
            ];
            return [
                name,
                {
                    description: entry.description,
                    tables: Object.fromEntries(
                        tables.map((table) => [table, analysisSchemas[table]])
                    )
                }
            ];
        })
    );
}

export function selectAnalysisData(
    catalog,
    { datasets: requested, from, through },
    now = Date.now()
) {
    if (
        !Array.isArray(requested) ||
        !requested.length ||
        requested.length > Object.keys(catalog).length ||
        requested.some(
            (name) => typeof name !== 'string' || !Object.hasOwn(catalog, name)
        )
    )
        return null;
    const names = [...new Set(requested)].sort();
    const enabled = Object.fromEntries(
        names.map((name) => [datasets[name].flag, true])
    );
    const bounds = recentAnalysisRange(now);

    function parseDay(value) {
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
            return null;
        const date = new Date(`${value}T00:00:00`);
        return analysisDay(date.getTime()) === value ? date : null;
    }

    // Current presence always reflects the device cache. Historical date limits apply only to historical datasets.
    if (names.length === 1 && enabled.presence) {
        if (from !== undefined || through !== undefined) return null;
        return { enabled, range: bounds, key: names[0] };
    }
    const start = from === undefined ? new Date(bounds.from) : parseDay(from);
    const lastDay = through === undefined ? new Date(now) : parseDay(through);
    if (!start || !lastDay) return null;
    lastDay.setHours(0, 0, 0, 0);
    if (start > lastDay || start.getTime() < Date.parse(bounds.from))
        return null;
    lastDay.setDate(lastDay.getDate() + 1);
    if (lastDay.getTime() > Date.parse(bounds.to)) return null;
    const range = { from: start.toISOString(), to: lastDay.toISOString() };
    return { enabled, range, key: JSON.stringify([names, range]) };
}

export function analysisSourceRange(selection, mode, now) {
    const { enabled, range } = selection;
    const bounds = recentAnalysisRange(now);
    // Qualify repeated identities across the local lookback, then publish only the requested dates.
    if (mode === 'cloud') return bounds;
    if (!enabled.encounters) return range;
    const from = new Date(range.from);
    const to = new Date(range.to);
    from.setDate(from.getDate() - 1);
    to.setDate(to.getDate() + 1);
    return {
        from: new Date(
            Math.max(from.getTime(), Date.parse(bounds.from))
        ).toISOString(),
        to: new Date(
            Math.min(to.getTime(), Date.parse(bounds.to))
        ).toISOString()
    };
}
