import groupRequest from '../api/group';
import worldRequest from '../api/world';
import { parseLocation, resolveRegion } from '../shared/utils/locationParser';
import { analysisDay } from './socialAnalysisDates';

const worldId = /^wrld_[a-z0-9-]+$/i;
const publicInstance = /^[a-z0-9_-]+(?:~region\((?:us|use|eu|jp)\)|~group\(grp_[a-z0-9-]+\)|~groupAccessType\(public\))*$/i;
const roomPageSize = 20;
const groupPageSize = 8;
const postPageSize = 15;
const count = (value) => Number.isSafeInteger(value) && value >= 0 ? value : null;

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

function postDateRange(from, through) {
    const today = analysisDay(Date.now());
    through ??= today;
    const parse = (day) => {
        const date = new Date(`${day}T00:00:00Z`);
        return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day ? date.getTime() : NaN;
    };
    const end = parse(through);
    if (!Number.isFinite(end) || through > today) return null;
    from ??= new Date(end - 6 * 86_400_000).toISOString().slice(0, 10);
    const days = (end - parse(from)) / 86_400_000;
    return days >= 0 && days < 31 ? { from, through } : null;
}

export async function readGroupAnnouncements(
    { groupId, from, through, offset = 0, postOffset = 0 },
    { assertActive, getGroups, local, registerGroup, redact }
) {
    const range = postDateRange(from, through);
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
