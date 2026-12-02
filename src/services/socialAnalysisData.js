import { analysisDay, recentAnalysisRange } from './socialAnalysisDates';
import { analysisSchemas, calendarCategories } from './socialAnalysisSnapshot';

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
        undated: true,
        tables: ['friend_presence', 'friend_presence_totals'],
        description:
            'Current friend status from the app cache at the time of the query. state: 0 offline, 1 online, 2 web-active, 3 unknown. Cloud individual rows only include online and web-active; totals include every state. Do not infer individual offline status from an absent row.'
    },
    friend_locations: {
        flag: 'locations',
        undated: true,
        tables: ['friend_locations'],
        description:
            'Current locations of online or web-active friends sampled from the app cache. For a named friend, pass their person_key as the optional person argument. location_state: 0 visible world, 1 hidden location, 2 traveling, 3 location unavailable, 4 web-active only. room_type: 0 public, 1 friends+, 2 friends, 3 invite+, 4 invite, 5 group public, 6 group+, 7 group only. Emit world_key as-is for local display. World keys are separate from past visits or public world search, and cloud keys are unique per friend. No exact room identifiers.'
    },
    current_room: {
        flag: 'currentRoom',
        undated: true,
        tables: ['current_room'],
        description: 'Own current room from this device’s game log. players includes self; friends excludes self and is NULL when the friend list is not ready. A missing row means no verified local sample. room_type uses the same codes as friend_locations. world_key is for local display and does not identify the instance.'
    },
    avatar_usage: {
        flag: 'avatarUsage',
        undated: true,
        tables: ['avatar_usage'],
        description: 'Most recently recorded avatar usage, with last-used local day and lifetime recorded wear minutes per avatar. This is not a wear timeline. The total cannot be attributed to the last-used day or filtered into a period of wear.'
    },
    favorite_groups: {
        flag: 'favoriteGroups',
        undated: true,
        tables: ['favorite_groups'],
        description: 'Current favorite-group counts and capacities, without member lists. kind: 0 friends, 1 worlds (including VRC+), 2 avatars. storage: 0 VRChat, 1 local. NULL capacity means no fixed capacity is reported. Use collection_key to display a group name locally.'
    },
    favorite_entries: {
        flag: 'favoriteEntries',
        undated: true,
        tables: ['favorite_entries'],
        description: 'Current favorite entries by collection_key (join favorite_groups for kind and storage). Exactly one of world_key, avatar_key or person_key is populated. has_usage_record is 1 or 0 for avatars, checked against all recorded wear history, and NULL otherwise. A missing local record does not prove the avatar was never used. Use shared keys to join world_visits, avatar_usage, or friend datasets.'
    },
    game_sessions: {
        flag: 'gameSessions',
        tables: ['game_sessions', 'game_session_events'],
        description: 'Observed room visits and matching log events within the requested local dates. Join on visit_key, order by visit_order or event_order. start_period is a six-hour local block (0 before 06:00). event_kind: 0 portal placed, 1 playback started. media_key renders a title/link on this device, with no video name or address in the model result. minutes is recorded overlap in the requested range or NULL if unknown. started_before_range marks a visit already in progress.'
    },
    my_groups: {
        flag: 'groups',
        undated: true,
        tables: ['my_groups'],
        description:
            'Groups joined by the current account, from the synchronized membership cache. member_count is local-only. size_band: 0 under 100, 1 from 100 through 999, 2 from 1000 through 9999, 3 at least 10000, NULL unknown. Roles and identities are unavailable.'
    },
    group_calendar: {
        flag: 'calendar',
        tables: ['group_calendar_events'],
        description: `Events starting in the selected local-date range from the account calendar or followed events. Defaults to the next 14 days, supports up to 31 days per query and 90 days ahead. Join my_groups by group_key to find events from joined groups. followed=1 means followed; NULL means unknown. start_period: 0 before 06:00, 1 from 06:00, 2 from 12:00, 3 from 18:00. start_minute and duration_minutes are local-only. access_level: 0 public, 1 restricted. Cloud events only include public entries. Titles are represented by event_key. Categories in numeric order starting at 0: ${calendarCategories.join(', ')}.`
    },
    public_events: {
        flag: 'discover',
        tables: ['public_events'],
        description: 'A bounded discovery sample of public upcoming events. Columns include the local start period (six-hour blocks) and the same category codes as group_calendar. This feed is not an exhaustive calendar.'
    },
    live_group_rooms: {
        flag: 'groupRooms',
        undated: true,
        tables: ['live_group_rooms'],
        description: 'Public rooms of groups the account has joined, sampled on demand. people_band: 0 empty, 1 1–9, 2 10–24, 3 25–49, 4 at least 50, NULL unknown.'
    },
    world_directory: {
        flag: 'worldDirectory',
        undated: true,
        tables: ['world_directory', 'world_collection'],
        description: 'A bounded sample of public worlds. Supply search for public world keywords if needed. world_directory has PC, Quest and iOS compatibility flags, capacity and online population band (0 empty, 1 1–9, 2 10–24, 3 25–49, 4 at least 50). tag_mask bits 1 social, 2 game, 4 chill, 8 sleep, 16 avatar, 32 music. world_collection lists current world favorites with no save date or folder name. JOIN on world_key. An absent visit row means no visible record in the chosen range, not proof the user never visited.'
    },
    play_timeline: {
        flag: 'timeline',
        tables: ['play_timeline'],
        description: 'Own recorded world presence split by local calendar day and six-hour period. room_entries counts recorded arrivals, not game launches. Minutes exclude visits with missing duration.'
    },
    social_counts: {
        flag: 'socialCounts',
        tables: ['social_counts'],
        description: 'Weekly totals by local Monday. kind: 0 friend added, 1 friend removed, 2 group invitation, 3 friend request, 4 room invitation, 5 room join request, 6 other received notifications. No identities or message text.'
    },
    screenshot_activity: {
        flag: 'album',
        tables: ['screenshot_activity'],
        localOnly: true,
        description: 'On-device album counts and current stars by local capture day (filename date or file-time fallback). This is a device album, possibly shared by accounts. No images, names or metadata.'
    },
    world_favorites: {
        flag: 'favorites',
        tables: ['world_favorites'],
        localOnly: true,
        description:
            'Current saved worlds with a save date in the selected range.'
    }
};

export function analysisDataCatalog(mode, { albumOnly = false } = {}) {
    const entries = Object.entries(datasets).filter(
        ([name, entry]) => albumOnly ? name === 'screenshot_activity' : !entry.localOnly || mode === 'local'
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
    { datasets: requested, from, through, search = undefined, person = undefined },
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
    if (search !== undefined && (!enabled.worldDirectory || typeof search !== 'string' || search.length > 80))
        return null;
    if (person !== undefined && (!enabled.locations || typeof person !== 'string' || !/^person_[a-f0-9]{12}$/.test(person)))
        return null;
    const worldSearch = search?.trim() ?? '';
    const bounds = recentAnalysisRange(now);

    function parseDay(value) {
        if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value))
            return null;
        const date = new Date(`${value}T00:00:00`);
        return analysisDay(date.getTime()) === value ? date : null;
    }

    // Current presence always reflects the device cache. Historical date limits apply only to historical datasets.
    if (names.every((name) => datasets[name].undated)) {
        if (from !== undefined || through !== undefined) return null;
        return { enabled, range: bounds, key: JSON.stringify([names, worldSearch, person]), worldSearch, person };
    }
    const future = enabled.calendar || enabled.discover;
    const start =
        from === undefined
            ? new Date(future ? now : Date.parse(bounds.from))
            : parseDay(from);
    const defaultEnd = new Date(
        future && start ? start.getTime() : now
    );
    if (future) defaultEnd.setDate(defaultEnd.getDate() + 13);
    const lastDay = through === undefined ? defaultEnd : parseDay(through);
    if (!start || !lastDay) return null;
    start.setHours(0, 0, 0, 0);
    lastDay.setHours(0, 0, 0, 0);
    if (start > lastDay || start.getTime() < Date.parse(bounds.from))
        return null;
    lastDay.setDate(lastDay.getDate() + 1);
    const maxEnd = new Date(bounds.to);
    if (future) {
        maxEnd.setDate(maxEnd.getDate() + 90);
        const spanLimit = new Date(start.getTime());
        spanLimit.setDate(spanLimit.getDate() + 31);
        if (lastDay > spanLimit) return null;
    }
    if (lastDay > maxEnd) return null;
    const range = { from: start.toISOString(), to: lastDay.toISOString() };
    return { enabled, range, key: JSON.stringify([names, range, worldSearch, person]), worldSearch, person };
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
