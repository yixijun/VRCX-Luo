import { analysisDay } from './socialAnalysisDates';

export const analysisSchemas = Object.freeze({
    world_activity: 'day TEXT, world_key TEXT, visits INTEGER, minutes INTEGER',
    shared_activity:
        'day TEXT, person_key TEXT, world_key TEXT, meetings INTEGER, minutes INTEGER',
    person_activity:
        'day TEXT, person_key TEXT, meetings INTEGER, minutes INTEGER, incomplete_meetings INTEGER',
    friend_activity:
        'day TEXT, person_key TEXT, online_events INTEGER, offline_events INTEGER',
    friend_presence: 'person_key TEXT, state INTEGER',
    friend_presence_totals: 'state INTEGER, friends INTEGER',
    world_favorites: 'world_key TEXT, saved_day TEXT',
    room_visits:
        'visit_key TEXT, world_key TEXT, day TEXT, started_at TEXT, minutes INTEGER',
    room_encounters: 'visit_key TEXT, person_key TEXT, minutes INTEGER'
});

const minutes = (ms) => Math.round(ms / 60_000);

function alias(kind) {
    const bytes = crypto.getRandomValues(new Uint8Array(6));
    return `${kind}_${Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')}`;
}

function addTotals(map, keys, counts) {
    const key = keys.join('|');
    const row = map.get(key);
    if (!row) {
        map.set(key, [...keys, ...counts]);
        return;
    }
    counts.forEach((value, index) => {
        if (value !== null)
            row[keys.length + index] = (row[keys.length + index] ?? 0) + value;
    });
}

function repeatedDays(rows, groupIndexes, observed = null) {
    const groups = new Map();
    for (const row of rows) {
        if (observed?.(row) === false) continue;
        const key = groupIndexes.map((index) => row[index]).join('|');
        if (!groups.has(key)) groups.set(key, new Set());
        groups.get(key).add(row[0]);
    }
    return rows.filter(
        (row) =>
            (groups.get(groupIndexes.map((index) => row[index]).join('|'))
                ?.size ?? 0) >= 2
    );
}

function addSharedDuration(totals, person, start, end) {
    if (start === end)
        addTotals(totals, [analysisDay(start), person], [0, 0, 0]);
    for (let from = start; from < end; ) {
        const midnight = new Date(from);
        const through = Math.min(end, midnight.setHours(24, 0, 0, 0));
        addTotals(totals, [analysisDay(from), person], [0, through - from, 0]);
        from = through;
    }
}

export function createAnalysisEntities(entityName) {
    const entities = new Map();
    const keys = new Map();
    const exposedAliases = new Set();
    const referenceAliases = new Set();
    const issued = new Set();
    function newAlias(kind) {
        let token;
        do {
            token = alias(kind);
        } while (issued.has(token));
        issued.add(token);
        return token;
    }
    function entity(kind, id, label = '') {
        const key = kind + id;
        if (!keys.has(key)) {
            const token = newAlias(kind);
            keys.set(key, token);
            const currentLabel = entityName?.(kind, id);
            entities.set(token, {
                kind,
                id,
                label: currentLabel,
                labels: new Set(currentLabel ? [currentLabel] : [])
            });
        }
        const token = keys.get(key);
        if (label) {
            const info = entities.get(token);
            if (!info.label) info.label = label;
            info.labels.add(label);
        }
        return token;
    }

    return { entities, exposedAliases, referenceAliases, entity, newAlias };
}

export function createSocialAnalysisSnapshot(
    source,
    {
        mode,
        accountId,
        range,
        sourceRange = range,
        enabled,
        friendIds,
        entityName = null,
        registry = createAnalysisEntities(entityName)
    }
) {
    const { entities, exposedAliases, entity, newAlias } = registry;
    const visitTotals = new Map();
    const sharedTotals = new Map();
    const personTotals = new Map();
    const friendTotals = new Map();
    const roomEncounters = [];
    const local = mode === 'local';
    let omitted = 0;

    const visits = source.visits.flatMap(
        ([date, location, worldId, label, duration]) => {
            const start = Date.parse(date);
            if (!Number.isFinite(start) || !worldId || !location) return [];
            const world = entity('world', worldId, label);
            return [
                {
                    key: local && enabled.visits ? newAlias('visit') : null,
                    start,
                    location,
                    world,
                    duration:
                        Number.isFinite(duration) && duration > 0
                            ? duration
                            : null,
                    meetings: new Map()
                }
            ];
        }
    );
    const rangeEnd = Date.parse(sourceRange.to);
    const fromDay = analysisDay(Date.parse(range.from));
    const throughDay = analysisDay(Date.parse(range.to) - 1);
    const includesDay = (day) => day >= fromDay && day <= throughDay;
    for (let i = 0; i < visits.length; i++) {
        const visit = visits[i];
        visit.next = Math.min(visits[i + 1]?.start ?? rangeEnd, rangeEnd);
        visit.end =
            visit.duration === null
                ? visit.next
                : Math.min(visit.start + visit.duration, visit.next);
        visit.minutes =
            visit.duration === null
                ? null
                : minutes(Math.max(0, visit.end - visit.start));
        visit.day = analysisDay(visit.start);
        if (enabled.visits)
            addTotals(
                visitTotals,
                [visit.day, visit.world],
                [1, visit.minutes]
            );
    }

    let visitIndex = 0;
    for (const [date, kind, id, label, location] of source.encounters) {
        const at = Date.parse(date);
        if (
            !id ||
            id === accountId ||
            !friendIds.has(id) ||
            !Number.isFinite(at)
        )
            continue;
        while (
            visitIndex + 1 < visits.length &&
            visits[visitIndex + 1].start <= at
        )
            visitIndex++;
        const visit = visits[visitIndex];
        if (
            !visit ||
            visit.location !== location ||
            at < visit.start ||
            at >= visit.next
        ) {
            if (includesDay(analysisDay(at))) omitted++;
            continue;
        }
        const person = entity('person', id, label);
        const meeting = visit.meetings.get(person);
        if (kind === 'OnPlayerJoined' && at <= visit.end) {
            if (!meeting)
                visit.meetings.set(person, {
                    firstJoined: at,
                    joined: at,
                    duration: null
                });
            else if (meeting.joined === null) meeting.joined = at;
        } else if (kind === 'OnPlayerLeft' && meeting?.joined != null) {
            const end = Math.min(at, visit.end);
            meeting.duration =
                (meeting.duration ?? 0) + Math.max(0, end - meeting.joined);
            addSharedDuration(personTotals, person, meeting.joined, end);
            meeting.joined = null;
        }
    }
    for (const visit of visits) {
        for (const [person, meeting] of visit.meetings) {
            const duration =
                meeting.duration === null ? null : minutes(meeting.duration);
            addTotals(
                sharedTotals,
                [visit.day, person, visit.world],
                [1, duration]
            );
            addTotals(
                personTotals,
                [analysisDay(meeting.firstJoined), person],
                [
                    1,
                    null,
                    Number(meeting.duration === null || meeting.joined !== null)
                ]
            );
            if (visit.key && includesDay(visit.day))
                roomEncounters.push([visit.key, person, duration]);
        }
    }

    for (const [date, id, label, kind] of source.friends) {
        const timestamp = Date.parse(date);
        if (
            !id ||
            id === accountId ||
            !friendIds.has(id) ||
            !Number.isFinite(timestamp)
        )
            continue;
        const person = entity('person', id, label);
        addTotals(
            friendTotals,
            [analysisDay(timestamp), person],
            [Number(kind === 'Online'), Number(kind === 'Offline')]
        );
    }

    const tables = {};
    const suppressedRows = {};
    function addActivity(name, rows, groupIndexes, observed) {
        const included = local
            ? rows
            : repeatedDays(rows, groupIndexes, observed);
        tables[name] = included.filter((row) => includesDay(row[0]));
        if (!local)
            suppressedRows[name] =
                rows.filter((row) => includesDay(row[0])).length -
                tables[name].length;
    }
    if (enabled.visits) {
        addActivity('world_activity', [...visitTotals.values()], [1]);
        if (local) {
            tables.room_visits = visits
                .filter((visit) => includesDay(visit.day))
                .map(({ key, world, day, start, minutes: duration }) => [
                    key,
                    world,
                    day,
                    new Date(start).toISOString().slice(0, 16) + 'Z',
                    duration
                ]);
        }
    }
    if (enabled.encounters) {
        addActivity('shared_activity', [...sharedTotals.values()], [1, 2]);
        const byPerson = [...personTotals.values()].map(
            ([day, person, meetings, duration, incomplete]) => [
                day,
                person,
                meetings,
                duration === null ? null : minutes(duration),
                incomplete
            ]
        );
        addActivity('person_activity', byPerson, [1], (row) => row[2] > 0);
        if (local && enabled.visits) tables.room_encounters = roomEncounters;
    }
    if (enabled.friends) {
        addActivity('friend_activity', [...friendTotals.values()], [1]);
    }
    if (enabled.presence) {
        const counts = [0, 0, 0, 0];
        const rows = [];
        const states = source.presence?.states ?? new Map();
        if (source.presence?.ready) {
            for (const id of friendIds) {
                const state = states.get(id) ?? 3;
                counts[state]++;
                if (local || state === 1 || state === 2)
                    rows.push([entity('person', id), state]);
            }
        }
        tables.friend_presence = rows;
        tables.friend_presence_totals = source.presence?.ready
            ? counts.map((count, state) => [state, count])
            : [];
    }
    if (enabled.favorites && local) {
        tables.world_favorites = source.favorites.flatMap(([id, date]) => {
            const timestamp = Date.parse(date);
            const day = analysisDay(timestamp);
            return id && Number.isFinite(timestamp) && includesDay(day)
                ? [[entity('world', id), day]]
                : [];
        });
    }

    const catalog = Object.fromEntries(
        Object.entries(tables).map(([name, rows]) => [
            name,
            { columns: analysisSchemas[name], rows: rows.length }
        ])
    );
    const coverage = {
        ...((enabled.visits ||
            enabled.encounters ||
            enabled.friends ||
            enabled.favorites) && {
            fromDay,
            throughDay
        }),
        timezone: 'device-local calendar days',
        skippedEvents: omitted,
        truncatedSources: source.truncated,
        suppressedRows,
        ...(enabled.presence && {
            presence: source.presence?.ready
                ? 'synced_local_cache'
                : 'not_ready'
        })
    };
    for (const rows of Object.values(tables)) {
        for (const row of rows) {
            for (const cell of row) {
                if (entities.has(cell)) exposedAliases.add(cell);
            }
        }
    }
    return {
        payload: { mode, tables },
        catalog,
        coverage,
        entities,
        exposedAliases
    };
}

const ordinaryWords = new Set([
    '我',
    '自己',
    '我们',
    '我們',
    '你',
    '你们',
    '你們',
    '他',
    '她',
    '他们',
    '他們',
    '谁',
    '誰',
    '和谁',
    '和誰',
    '昨天',
    '今天',
    '前天',
    '明天',
    '昨晚',
    '今晚',
    '前晚',
    '最近',
    '上周',
    '本周',
    '这周',
    '這週',
    '上週',
    '本週',
    '最多',
    '最久',
    '玩的',
    '玩得',
    '好友',
    '世界',
    '房间',
    '房間',
    '时间',
    '時間',
    '多少',
    'i',
    'me',
    'my',
    'myself',
    'we',
    'us',
    'our',
    'you',
    'who',
    'whom',
    'which',
    'yesterday',
    'today',
    'tonight',
    'tomorrow',
    'last',
    'week',
    'recent',
    'friend',
    'friends',
    'world',
    'worlds',
    'with',
    'played',
    'play',
    'most',
    'longest',
    'time'
]);
const closingQuote = {
    '「': '」',
    '『': '』',
    '“': '”',
    '‘': '’',
    '《': '》',
    '"': '"',
    "'": "'"
};

export function redactAnalysisQuestion(text, snapshot, additional = []) {
    const labels = new Map();
    for (const [token, entity] of snapshot.entities) {
        const replacement =
            snapshot.exposedAliases.has(token) ||
            snapshot.referenceAliases?.has(token)
                ? token
                : '[redacted]';
        for (const label of [entity.id, ...entity.labels]) {
            if (label) {
                const key = label.toLowerCase();
                labels.set(
                    key,
                    labels.has(key) && labels.get(key) !== replacement
                        ? '[redacted]'
                        : replacement
                );
            }
        }
    }
    for (const label of additional) {
        if (
            typeof label === 'string' &&
            label &&
            !labels.has(label.toLowerCase())
        )
            labels.set(label.toLowerCase(), '[redacted]');
    }
    const names = [...labels.keys()].sort((a, b) => b.length - a.length);
    const escape = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const protectedText =
        /(?:https?:\/\/|vrcx?:\/\/|www\.)[^\s<>]+|[\w.+-]+@[\w.-]+\.[a-z]{2,}|wrld_[\da-f-]{36}:[^\s]+|\b(?:sk-[\w-]{8,}|(?:usr|wrld|grp|avtr|file)_[\w-]+)\b/giu;
    const matches = new Map();
    function record(pattern, replacements, disambiguate = false) {
        for (const match of text.matchAll(pattern)) {
            const word = match[0].toLowerCase();
            if (
                disambiguate &&
                (ordinaryWords.has(word) || /^\p{L}$/u.test(word))
            ) {
                const end = text[match.index + match[0].length];
                if (!end || closingQuote[text[match.index - 1]] !== end)
                    continue;
            }
            const current = matches.get(match.index);
            if (!current || match[0].length >= current.text.length)
                matches.set(match.index, {
                    text: match[0],
                    replacement: replacements.get(word) ?? '[redacted]'
                });
        }
    }
    for (let index = 0; index < names.length; index += 200) {
        const alternatives = names
            .slice(index, index + 200)
            .map((name) =>
                /^[a-z0-9]+$/i.test(name)
                    ? `(?<![a-z0-9_])${escape(name)}(?![a-z0-9_])`
                    : escape(name)
            );
        record(new RegExp(alternatives.join('|'), 'giu'), labels, true);
    }
    const sensitive = [...text.matchAll(protectedText)];
    for (const match of sensitive) {
        const end = match.index + match[0].length;
        for (const [position, current] of matches) {
            if (position < end && position + current.text.length > match.index)
                matches.delete(position);
        }
    }
    record(protectedText, labels);
    let cursor = 0;
    let result = '';
    for (const [position, match] of [...matches].sort(([a], [b]) => a - b)) {
        if (position < cursor) continue;
        result += text.slice(cursor, position) + match.replacement;
        cursor = position + match.text.length;
    }
    return result + text.slice(cursor);
}
