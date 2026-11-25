import { analysisDay } from './socialAnalysisDates';
import { analysisExtraSchemas, projectAnalysisExtras } from './socialAnalysisExtra';
import { projectFriendLocations } from './socialAnalysisFriendLocations';
import { projectAnalysisAccountData } from './socialAnalysisAccountData';
import { projectAnalysisGameSessions } from './socialAnalysisGameSessions';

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
    friend_locations: 'person_key TEXT, world_key TEXT, location_state INTEGER, room_type INTEGER',
    current_room: 'world_key TEXT, room_type INTEGER, players INTEGER, friends INTEGER, minutes INTEGER',
    avatar_usage: 'avatar_key TEXT, day TEXT, wear_minutes INTEGER',
    favorite_groups: 'collection_key TEXT, kind INTEGER, storage INTEGER, count INTEGER, capacity INTEGER',
    favorite_entries: 'collection_key TEXT, world_key TEXT, avatar_key TEXT, person_key TEXT, has_usage_record INTEGER',
    game_sessions: 'visit_key TEXT, world_key TEXT, day TEXT, start_period INTEGER, visit_order INTEGER, minutes INTEGER, started_before_range INTEGER',
    game_session_events: 'visit_key TEXT, day TEXT, event_order INTEGER, event_kind INTEGER, media_key TEXT',
    my_groups: 'group_key TEXT, member_count INTEGER, size_band INTEGER',
    group_calendar_events:
        'event_key TEXT, group_key TEXT, day TEXT, start_period INTEGER, start_minute INTEGER, duration_minutes INTEGER, followed INTEGER, category INTEGER, access_level INTEGER',
    world_favorites: 'world_key TEXT, saved_day TEXT',
    room_visits:
        'visit_key TEXT, world_key TEXT, day TEXT, started_at TEXT, minutes INTEGER',
    room_encounters: 'visit_key TEXT, person_key TEXT, minutes INTEGER',
    ...analysisExtraSchemas
});

const minutes = (ms) => Math.round(ms / 60_000);
export const calendarCategories = [
    'other',
    'arts',
    'avatars',
    'dance',
    'education',
    'exploration',
    'film_media',
    'gaming',
    'hangout',
    'music',
    'performance',
    'roleplaying',
    'wellness'
];

export function isPublicCalendarEvent(event) {
    return (
        event.accessType === 'public' &&
        (event.roleIds == null ||
            (Array.isArray(event.roleIds) && event.roleIds.length === 0))
    );
}

function groupRows(source, entity, local) {
    if (!source?.ready) return [];
    return [...source.groups].map(([id, group]) => {
        const count =
            Number.isInteger(group?.memberCount) &&
            group.memberCount >= 0 &&
            group.memberCount <= 2_147_483_647
                ? group.memberCount
                : null;
        const band =
            count === null
                ? null
                : count < 100
                  ? 0
                  : count < 1000
                    ? 1
                    : count < 10_000
                      ? 2
                      : 3;
        return [entity('group', id, group?.name), local ? count : null, band];
    });
}

function calendarRows(source, registry, local, includesDay) {
    if (!source) return [];
    const { entity, registerEvent } = registry;
    const rows = [];
    for (const [id, event] of source.events) {
        if (
            typeof id !== 'string' ||
            typeof event.ownerId !== 'string' ||
            !event.ownerId ||
            event.isDraft ||
            event.deletedAt
        )
            continue;
        const starts = Date.parse(event.startsAt);
        if (!Number.isFinite(starts)) continue;
        const day = analysisDay(starts);
        if (!includesDay(day)) continue;
        const publicEvent = isPublicCalendarEvent(event);
        if (!local && !publicEvent) continue;
        const eventKey = registerEvent(event, starts);
        const time = new Date(starts);
        const ends = Date.parse(event.endsAt);
        const following =
            source.followed.has(id) ||
            event.userInterest?.isFollowing === true ||
            event.isFollowing === true
                ? 1
                : source.coverage.following === 'complete'
                  ? 0
                  : null;
        const category = Math.max(
            0,
            calendarCategories.indexOf(event.category)
        );
        rows.push([
            eventKey,
            entity('group', event.ownerId),
            day,
            Math.floor(time.getHours() / 6),
            local ? time.getHours() * 60 + time.getMinutes() : null,
            local && Number.isFinite(ends) && ends >= starts
                ? minutes(ends - starts)
                : null,
            following,
            category,
            publicEvent ? 0 : 1
        ]);
    }
    return rows;
}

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
    const locationWorlds = new Map();
    const media = new Map();
    const mediaKeys = new Map();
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
            const name = entityName?.(kind, id);
            const currentLabel = typeof name === 'string' ? name : '';
            entities.set(token, {
                kind,
                id,
                label: currentLabel,
                labels: new Set(currentLabel ? [currentLabel] : [])
            });
        }
        const token = keys.get(key);
        if (typeof label === 'string' && label) {
            const info = entities.get(token);
            if (!info.label) info.label = label;
            info.labels.add(label);
        }
        return token;
    }

    function registerEvent(event, startsAt) {
        const key = entity('event', event.id, event.title);
        const item = entities.get(key);
        item.ownerId = event.ownerId;
        item.startsAt = startsAt;
        return key;
    }

    function registerLocationWorld(id, label) {
        const key = newAlias('world');
        locationWorlds.set(key, { kind: 'world', id, label: label || entityName?.('world', id) || '' });
        return key;
    }

    function registerMedia(id, label, url) {
        if (!mediaKeys.has(id)) mediaKeys.set(id, newAlias('media'));
        const key = mediaKeys.get(id);
        media.set(key, { kind: 'media', label, url });
        return key;
    }

    return { entities, exposedAliases, referenceAliases, entity, newAlias, registerEvent, locationWorlds, registerLocationWorld, media, registerMedia };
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
    if (enabled.locations) tables.friend_locations = projectFriendLocations(source.locations, registry, local);
    if (enabled.groups)
        tables.my_groups = groupRows(source.groups, entity, local);
    if (enabled.calendar)
        tables.group_calendar_events = calendarRows(
            source.calendar,
            registry,
            local,
            includesDay
        );
    if (enabled.favorites && local) {
        tables.world_favorites = source.favorites.flatMap(([id, date]) => {
            const timestamp = Date.parse(date);
            const day = analysisDay(timestamp);
            return id && Number.isFinite(timestamp) && includesDay(day)
                ? [[entity('world', id), day]]
                : [];
        });
    }

    Object.assign(tables, projectAnalysisExtras(source.extra, { entity, registerEvent: registry.registerEvent, local, includesDay }));
    const accountData = projectAnalysisAccountData(source, enabled, registry);
    Object.assign(tables, accountData.tables);
    if (enabled.gameSessions) {
        const sessions = projectAnalysisGameSessions(source.extra.gameSessions, range, registry);
        tables.game_sessions = sessions.sessions;
        tables.game_session_events = sessions.events;
        source.extra.coverage.gameSessions.unmatchedEvents = sessions.skipped;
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
            enabled.favorites ||
            enabled.calendar ||
            enabled.discover ||
            enabled.timeline ||
            enabled.socialCounts ||
            enabled.gameSessions ||
            enabled.album) && {
            fromDay,
            throughDay
        }),
        timezone: 'device-local calendar days',
        ...source.extra?.coverage,
        ...accountData.coverage,
        skippedEvents: omitted,
        truncatedSources: source.truncated,
        suppressedRows,
        ...(enabled.presence && {
            presence: source.presence?.ready
                ? 'synced_local_cache'
                : 'not_ready'
        }),
        ...(enabled.locations && {
            friendLocations: source.locations?.ready
                ? { status: 'synced_local_cache', sampledAt: source.locations.sampledAt }
                : { status: 'not_ready' }
        }),
        ...(enabled.groups && {
            groups: source.groups?.ready ? 'synced_local_cache' : 'not_ready'
        }),
        ...(enabled.calendar && {
            calendar: {
                ...source.calendar?.coverage,
                visibility: local ? 'account_calendar' : 'public_only'
            }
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
        /(?:https?:\/\/|vrcx?:\/\/|www\.)[^\s<>]+|[\w.+-]+@[\w.-]+\.[a-z]{2,}|wrld_[\da-f-]{36}:[^\s]+|\b(?:sk-[\w-]{8,}|(?:usr|wrld|grp|avtr|file|cal)_[\w-]+|event_[\da-f-]{36})\b/giu;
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
