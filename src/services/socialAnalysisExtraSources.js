import groupRequest from '../api/group';
import worldRequest from '../api/world';
import { parseLocation } from '../shared/utils/locationParser';
import { analysisDay } from './socialAnalysisDates';
import {
    calendarCategories,
    isPublicCalendarEvent
} from './socialAnalysisSnapshot';

const worldId = /^wrld_[a-z0-9-]+$/i;
const platforms = ['standalonewindows', 'android', 'ios'];
const worldTags = ['social', 'game', 'chill', 'sleep', 'avatar', 'music'];

async function discoverEvents(assertAccount) {
    const events = new Map();
    let cursor;
    for (let page = 0; page < 3; page++) {
        assertAccount();
        const answer = await groupRequest.discoverCalendarEvents({
            scope: 'upcoming',
            n: 50,
            ...(cursor && { nextCursor: cursor })
        });
        assertAccount();
        if (!Array.isArray(answer?.results)) throw new Error('unavailable');
        for (const event of answer.results) {
            const startsAt = Date.parse(event.startsAt);
            if (
                typeof event.id !== 'string' ||
                typeof event.ownerId !== 'string' ||
                !Number.isFinite(startsAt) ||
                event.isDraft ||
                event.deletedAt ||
                !isPublicCalendarEvent(event)
            )
                continue;
            events.set(event.id, {
                id: event.id,
                ownerId: event.ownerId,
                startsAt,
                title: event.title,
                category: Math.max(
                    0,
                    calendarCategories.indexOf(event.category)
                )
            });
        }
        if (!answer.nextCursor || answer.nextCursor === cursor) break;
        cursor = answer.nextCursor;
    }
    return [...events.values()];
}

async function groupRooms(groupIds) {
    const { json } = await groupRequest.getUsersGroupInstances();
    if (!Array.isArray(json?.instances)) throw new Error('unavailable');
    const seen = new Set();
    return json.instances.flatMap((room) => {
        const location = parseLocation(
            room.location || `${room.worldId}:${room.instanceId}`
        );
        if (
            !groupIds.has(room.ownerId) ||
            !worldId.test(location.worldId) ||
            !location.instanceId ||
            location.accessType !== 'group' ||
            location.groupAccessType !== 'public' ||
            room.ageGate ||
            room.closedAt ||
            room.active === false ||
            location.tag?.includes('~ageGate') ||
            seen.has(location.tag)
        )
            return [];
        seen.add(location.tag);
        return [
            {
                groupId: room.ownerId,
                worldId: location.worldId,
                worldName: room.world?.name,
                people: room.userCount ?? room.n_users
            }
        ];
    });
}

function projectWorld(world) {
    if (!worldId.test(world?.id ?? '') || world.releaseStatus !== 'public')
        return [];
    const supported = new Set(
        world.unityPackages?.map((entry) => entry?.platform)
    );
    const tags = Array.isArray(world.tags) ? new Set(world.tags) : null;
    return [
        {
            id: world.id,
            name: world.name,
            platforms: platforms.map((platform) =>
                supported.size ? Number(supported.has(platform)) : null
            ),
            capacity: world.capacity,
            people: world.occupants,
            tagMask:
                tags &&
                worldTags.reduce(
                    (mask, tag, bit) =>
                        mask | (tags.has('author_tag_' + tag) ? 1 << bit : 0),
                    0
                )
        }
    ];
}

async function publicWorlds(search, favorites, knownWorlds, assertAccount) {
    const results = new Map();
    const cachedFavorites = favorites
        .map((id) => knownWorlds.get(id))
        .filter(Boolean);
    if (!search) {
        for (const world of cachedFavorites.flatMap(projectWorld))
            results.set(world.id, world);
    }
    const { json } = await worldRequest.getWorlds({
        n: 50,
        offset: 0,
        ...(search && { search }),
        ...(search
            ? { sort: 'relevance' }
            : { sort: 'popularity', order: 'descending' })
    });
    assertAccount();
    if (!Array.isArray(json)) throw new Error('unavailable');
    for (const world of json.flatMap(projectWorld))
        results.set(world.id, world);
    return [...results.values()];
}

async function screenshotCounts(range) {
    const [photos, favorites] = await Promise.all([
        AppApi.ListScreenshotAlbum().then(JSON.parse),
        AppApi.GetScreenshotAlbumFavorites().then(JSON.parse)
    ]);
    const stars = new Set(favorites.starredIds);
    const from = Date.parse(range.from);
    const to = Date.parse(range.to);
    const days = new Map();
    for (const photo of photos) {
        const capture = photo.fileName?.match(
            /(\d{4}-\d{2}-\d{2})_(\d{2})-(\d{2})-(\d{2})/
        );
        const timestamp =
            capture &&
            Date.parse(
                `${capture[1]}T${capture[2]}:${capture[3]}:${capture[4]}`
            );
        const time = Number.isFinite(timestamp)
            ? timestamp
            : Date.parse(photo.modifiedUtc);
        if (!(time >= from && time < to)) continue;
        const day = analysisDay(time);
        if (!days.has(day)) days.set(day, [day, 0, 0]);
        const row = days.get(day);
        row[1]++;
        if (stars.has(photo.id)) row[2]++;
    }
    return [...days.values()];
}

export async function readAnalysisExtras(selection, sources, assertAccount) {
    const { enabled, range, worldSearch } = selection;
    const extra = { coverage: {} };
    async function load(key, read, status) {
        extra[key] = [];
        try {
            assertAccount();
            extra[key] = await read();
            assertAccount();
            extra.coverage[key] = {
                status,
                sampledAt: new Date().toISOString()
            };
        } catch {
            assertAccount();
            extra.coverage[key] = { status: 'unavailable' };
        }
    }
    const jobs = [];
    if (enabled.discover)
        jobs.push(
            load(
                'publicEvents',
                () => discoverEvents(assertAccount),
                'bounded_sample'
            )
        );
    if (enabled.groupRooms) {
        const groups = sources.getGroups();
        if (groups.ready)
            jobs.push(
                load(
                    'groupRooms',
                    () => groupRooms(groups.groups),
                    'public_rooms'
                )
            );
        else {
            extra.groupRooms = [];
            extra.coverage.groupRooms = { status: 'not_ready' };
        }
    }
    if (enabled.worldDirectory) {
        const { ids, ready } = sources.getFavoriteWorlds();
        extra.worldFavorites = [
            ...new Set(ids.filter((id) => worldId.test(id)))
        ];
        extra.coverage.worldFavorites = {
            status: ready ? 'synced_local_cache' : 'not_ready'
        };
        jobs.push(
            load(
                'worlds',
                () =>
                    publicWorlds(
                        worldSearch,
                        extra.worldFavorites,
                        sources.getKnownWorlds(),
                        assertAccount
                    ),
                'bounded_sample'
            )
        );
    }
    if (enabled.album)
        jobs.push(
            load('screenshots', () => screenshotCounts(range), 'device_album')
        );
    await Promise.all(jobs);
    return extra;
}
