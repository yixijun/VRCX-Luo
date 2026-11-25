import groupRequest from '../api/group';
import worldRequest from '../api/world';
import { parseLocation, resolveRegion } from '../shared/utils/locationParser';
import { analysisDay, analysisRecentDays } from './socialAnalysisDates';
import { publicAnalysisCoverUrl } from './socialAnalysisPublicWorlds';
import { isPublicCalendarEvent } from './socialAnalysisSnapshot';

const worldId = /^wrld_[a-z0-9-]+$/i;
const publicInstance = /^[a-z0-9_-]+(?:~region\((?:us|use|eu|jp)\)|~group\(grp_[a-z0-9-]+\)|~groupAccessType\(public\))*$/i;
const roomPageSize = 20;
const groupPageSize = 8;
const postPageSize = 15;
const count = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;
const groupId = /^grp_[a-z0-9-]+$/i;
const languageCode = /^[a-z]{2,3}(?:-[a-z]{2,4})?$/i;

async function publicGroupActivity(id, { assertActive, redact, registerRoom, registerEvent }) {
    const after = new Date();
    after.setDate(after.getDate() - 7);
    const through = new Date();
    through.setDate(through.getDate() + 30);
    const [calendar, live] = await Promise.allSettled([
        groupRequest.getGroupCalendar(id, { n: 30, after: after.toISOString() }),
        groupRequest.getGroupInstances({ groupId: id })
    ]);
    assertActive();
    const events = calendar.status === 'fulfilled' && calendar.value.json?.results;
    const instances = live.status === 'fulfilled' && live.value.json?.instances;
    const existing = new Set();
    return {
        events: Array.isArray(events) ? events.flatMap((event) => {
            const starts = Date.parse(event?.startsAt);
            if (event?.ownerId !== id || typeof event.id !== 'string' || event.isDraft || event.deletedAt ||
                !isPublicCalendarEvent(event) || !(starts >= +after && starts <= +through))
                return [];
            return [{ event, starts }];
        }).slice(0, 8).map(({ event, starts }) => ({
            eventKey: registerEvent(event, starts),
            day: analysisDay(starts),
            title: redact(String(event.title ?? '').slice(0, 160)),
            upcoming: starts >= Date.now()
        })) : [],
        rooms: Array.isArray(instances) ? instances.flatMap((instance) => {
            const tag = instance?.location || `${instance?.worldId}:${instance?.instanceId}`;
            const location = parseLocation(tag);
            if (location.groupId !== id || location.accessTypeName !== 'groupPublic' ||
                instance.ageGate || instance.closedAt || instance.active === false ||
                !worldId.test(location.worldId) || !publicInstance.test(location.instanceId) ||
                instance.world?.releaseStatus === 'private' || existing.has(tag))
                return [];
            existing.add(tag);
            return [{
                roomKey: registerRoom(tag),
                region: resolveRegion(location),
                occupants: count(instance.userCount ?? instance.n_users),
                capacity: count(instance.capacity ?? instance.world?.capacity)
            }];
        }).slice(0, 12) : [],
        coverage: {
            calendar: Array.isArray(events) ? 'public_sample' : 'unavailable',
            rooms: Array.isArray(instances) ? 'visible_public_sample' : 'unavailable'
        }
    };
}

export async function readPublicGroupDetails(
    { search, id, language, offset = 0, withActivity },
    { assertActive, redact, registerGroup, registerRoom, registerEvent }
) {
    if (Boolean(search) === Boolean(id) || (!search && offset) || (id && !groupId.test(id)))
        return { error: 'choose_public_group_or_search' };
    assertActive();
    const pageSize = 4;
    let ids = [id];
    let nextOffset = null;
    if (search) {
        const { json } = await groupRequest.groupSearch({ query: search, n: pageSize + 1, offset });
        assertActive();
        if (!Array.isArray(json)) return { error: 'group_source_unavailable' };
        nextOffset = json.length > pageSize ? offset + pageSize : null;
        ids = [...new Set(json.slice(0, pageSize).map((group) => group?.id).filter((id) => groupId.test(id)))];
    }
    const responses = await Promise.allSettled(ids.map((id) => groupRequest.getGroup({ groupId: id })));
    assertActive();
    const groups = await Promise.all(responses.map(async (response, index) => {
        const group = response.status === 'fulfilled' && response.value.json;
        if (group?.id !== ids[index] || group.privacy !== 'default') return null;
        const languages = Array.isArray(group.languages)
            ? [...new Set(group.languages.filter((value) => typeof value === 'string' && languageCode.test(value)))].slice(0, 24)
            : [];
        const normalized = (value) => value.toLowerCase().replace(/^(?:zho|chi)(?=-|$)/, 'zh').split('-')[0];
        if (language && !languages.some((item) => normalized(item) === normalized(language))) return null;
        const name = String(group.name ?? '').slice(0, 160);
        const groupKey = registerGroup(group.id, group.name);
        return {
            groupKey, name, languages,
            description: redact(String(group.description ?? '').slice(0, 1200)),
            memberCount: count(group.memberCount),
            iconUrl: publicAnalysisCoverUrl(group.iconUrl),
            bannerUrl: publicAnalysisCoverUrl(group.bannerUrl),
            ...(withActivity && { activity: await publicGroupActivity(group.id, { assertActive, redact, registerRoom, registerEvent }) })
        };
    }));
    assertActive();
    return {
        groups: groups.filter(Boolean),
        coverage: {
            status: responses.some((result) => result.status === 'rejected') ? 'partial' : 'public_sample',
            nextOffset,
            sampledAt: new Date().toISOString()
        }
    };
}

export async function readPublicWorldRooms(
    { id, availableOnly, offset = 0 },
    { assertActive, registerWorld, registerRoom }
) {
    if (!worldId.test(id)) return { error: 'public_world_required' };
    assertActive();
    const { json: world } = await worldRequest.getWorld({ worldId: id });
    assertActive();
    if (world?.id !== id || world.releaseStatus !== 'public')
        return { error: 'public_world_required' };
    const source = Array.isArray(world.slimInstances) && world.slimInstances.length
        ? world.slimInstances.map((room) => [room?.instanceId, room?.n_users])
        : world.instances;
    if (!Array.isArray(source)) return { error: 'room_list_unavailable' };

    const capacity = count(world.capacity) || null;
    const visible = new Map();
    for (const entry of source) {
        if (!Array.isArray(entry)) continue;
        const [id, population] = entry;
        if (typeof id !== 'string' || id.length > 160 || !publicInstance.test(id)) continue;
        const tag = `${world.id}:${id}`;
        const room = parseLocation(tag);
        const isGroupPublic = room.accessTypeName === 'groupPublic' && room.groupId;
        if (!isGroupPublic && (room.accessTypeName !== 'public' || room.groupAccessType !== null))
            continue;
        const occupants = count(population);
        const hasSpace = occupants !== null && capacity !== null ? occupants < capacity : null;
        if (availableOnly && !hasSpace) continue;
        visible.set(tag, {
            access: isGroupPublic ? 'group_public' : 'public',
            region: resolveRegion(room),
            occupants,
            capacity,
            hasSpace
        });
    }
    const rooms = [...visible.entries()].sort(([, a], [, b]) =>
        (b.occupants ?? -1) - (a.occupants ?? -1));
    return {
        worldKey: registerWorld(world.id, world.name),
        rooms: rooms.slice(offset, offset + roomPageSize).map(([tag, room]) => ({
            roomKey: registerRoom(tag),
            ...room
        })),
        coverage: {
            status: 'visible_public_sample',
            capacitySource: 'world_default',
            matchingRooms: rooms.length,
            nextOffset: offset + roomPageSize < rooms.length ? offset + roomPageSize : null,
            sampledAt: new Date().toISOString()
        }
    };
}

export async function readGroupAnnouncements(
    { groupId, from, through, offset = 0, postOffset = 0 },
    { assertActive, getGroups, local, registerGroup, redact }
) {
    const range = analysisRecentDays(from, through);
    if (!range || (groupId && offset) || (!groupId && postOffset))
        return { error: 'invalid_announcement_selection' };
    assertActive();
    const { ready, groups } = getGroups();
    if (!ready) return { error: 'groups_not_ready' };
    if (groupId && !groups.has(groupId)) return { error: 'unknown_group_reference' };
    const targets = groupId
        ? [[groupId, groups.get(groupId)]]
        : [...groups].slice(offset, offset + groupPageSize);
    const responses = await Promise.allSettled(targets.map(async ([id]) => {
        const { json } = await groupRequest.getGroupPosts({ groupId: id, n: postPageSize, offset: postOffset });
        if (!Array.isArray(json?.posts)) throw new Error('invalid_response');
        return json;
    }));
    assertActive();
    const announcements = [];
    const morePosts = [];
    let scannedGroups = 0;
    for (const [index, [id, group]] of targets.entries()) {
        const response = responses[index];
        if (response.status !== 'fulfilled') continue;
        scannedGroups++;
        const { posts, total } = response.value;
        const visible = posts.flatMap((post) => {
            const timestamp = Date.parse(post?.createdAt);
            if (!Number.isFinite(timestamp) ||
                (post.visibility !== 'public' && !(local && post.visibility === 'group')))
                return [];
            const day = analysisDay(timestamp);
            return day >= range.from && day <= range.through ? [{ post, day }] : [];
        });
        const shown = groupId ? visible : visible.slice(0, 3);
        const nextOffset = postOffset + postPageSize;
        const hasMore = count(total) === null ? posts.length === postPageSize : nextOffset < total;
        if (!shown.length && !hasMore) continue;
        const groupKey = registerGroup(id, group?.name);
        for (const { post, day } of shown) {
            announcements.push({
                groupKey, day, visibility: post.visibility,
                title: redact(typeof post.title === 'string' ? post.title.slice(0, 160) : ''),
                text: redact(typeof post.text === 'string' ? post.text.slice(0, 1024) : '')
            });
        }
        if (visible.length > shown.length || hasMore)
            morePosts.push({ groupKey, postOffset: visible.length > shown.length ? postOffset : nextOffset });
    }
    announcements.sort((a, b) => b.day.localeCompare(a.day));
    return {
        announcements,
        coverage: {
            ...range,
            visibility: local ? 'public_and_member' : 'public_only',
            status: scannedGroups === targets.length ? 'available' : 'partial',
            scannedGroups,
            requestedGroups: targets.length,
            nextOffset: !groupId && offset + groupPageSize < groups.size ? offset + groupPageSize : null,
            morePosts
        }
    };
}
