import { analysisDay } from './socialAnalysisDates';

export const analysisExtraSchemas = Object.freeze({
    public_events:
        'event_key TEXT, group_key TEXT, day TEXT, start_period INTEGER, category INTEGER',
    live_group_rooms: 'group_key TEXT, world_key TEXT, people_band INTEGER',
    world_directory:
        'world_key TEXT, pc INTEGER, quest INTEGER, ios INTEGER, capacity INTEGER, people_band INTEGER, tag_mask INTEGER',
    world_collection: 'world_key TEXT',
    play_timeline:
        'day TEXT, start_period INTEGER, room_entries INTEGER, minutes INTEGER, incomplete_entries INTEGER',
    social_counts: 'day TEXT, kind INTEGER, count INTEGER',
    screenshot_activity: 'day TEXT, photos INTEGER, starred INTEGER'
});

const count = (value) =>
    Number.isInteger(value) && value >= 0 && value <= 2_147_483_647
        ? value
        : null;
const peopleBand = (value) =>
    count(value) === null
        ? null
        : value === 0
          ? 0
          : value < 10
            ? 1
            : value < 25
              ? 2
              : value < 50
                ? 3
                : 4;
const period = (date) => Math.floor(date.getHours() / 6);

export function projectPlayTimeline(locations, range) {
    const start = Date.parse(range.from);
    const end = Date.parse(range.to);
    const buckets = new Map();
    function bucket(time) {
        const date = new Date(time);
        const day = analysisDay(time);
        const slot = period(date);
        const key = day + slot;
        if (!buckets.has(key)) buckets.set(key, [day, slot, 0, 0, 0]);
        return buckets.get(key);
    }
    for (let index = 0; index < locations.length; index++) {
        const [date, duration] = locations[index];
        const entered = Date.parse(date);
        if (!Number.isFinite(entered) || entered >= end) continue;
        const recorded = Number.isFinite(duration) && duration > 0;
        if (entered >= start) {
            const row = bucket(entered);
            row[2]++;
            if (!recorded) row[4]++;
        }
        if (!recorded) continue;
        const nextEntry = Date.parse(locations[index + 1]?.[0]);
        const left = Math.min(
            end,
            entered + duration,
            Number.isFinite(nextEntry) ? nextEntry : end
        );
        for (let time = Math.max(entered, start); time < left; ) {
            const boundary = new Date(time);
            boundary.setHours((period(boundary) + 1) * 6, 0, 0, 0);
            const next = Math.min(left, boundary.getTime());
            bucket(time)[3] += next - time;
            time = next;
        }
    }
    return [...buckets.values()].map(
        ([day, slot, entries, elapsed, missing]) => [
            day,
            slot,
            entries,
            Math.round(elapsed / 60_000),
            missing
        ]
    );
}

export function projectAnalysisExtras(
    extra,
    { entity, entities, local, includesDay }
) {
    if (!extra) return {};
    const tables = {};
    if (extra.publicEvents) {
        tables.public_events = extra.publicEvents.flatMap((event) => {
            const day = analysisDay(event.startsAt);
            if (!includesDay(day)) return [];
            const eventKey = entity('event', event.id, event.title);
            entities.get(eventKey).startsAt = event.startsAt;
            return [
                [
                    eventKey,
                    entity('group', event.ownerId),
                    day,
                    period(new Date(event.startsAt)),
                    event.category
                ]
            ];
        });
    }
    if (extra.groupRooms) {
        tables.live_group_rooms = extra.groupRooms.map((room) => [
            entity('group', room.groupId),
            entity('world', room.worldId, room.worldName),
            peopleBand(room.people)
        ]);
    }
    if (extra.worlds) {
        tables.world_directory = extra.worlds.map((world) => [
            entity('world', world.id, world.name),
            ...world.platforms,
            count(world.capacity),
            peopleBand(world.people),
            world.tagMask
        ]);
        tables.world_collection = extra.worldFavorites.map((id) => [
            entity('world', id)
        ]);
    }
    if (extra.playTimeline) tables.play_timeline = extra.playTimeline;
    if (extra.socialCounts) tables.social_counts = extra.socialCounts;
    if (extra.screenshots && local)
        tables.screenshot_activity = extra.screenshots;
    return tables;
}
