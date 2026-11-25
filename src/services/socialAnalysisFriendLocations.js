import { parseLocation } from '../shared/utils/locationParser';

const roomTypes = new Map([
    ['public', 0],
    ['friends+', 1],
    ['friends', 2],
    ['invite+', 3],
    ['invite', 4],
    ['groupPublic', 5],
    ['groupPlus', 6],
    ['group', 7]
]);
const worldId = /^wrld_[a-z0-9-]+$/i;

export function analysisRoomType(location) {
    return roomTypes.get(location.accessTypeName) ?? null;
}

export function readCurrentFriendLocation(friend) {
    if (friend?.state === 'active') return { state: 4 };
    if (friend?.state !== 'online') return null;
    const current = parseLocation(friend.ref?.location);
    if (current.isPrivate) return { state: 1 };
    if (current.isTraveling) return { state: 2 };
    if (!worldId.test(current.worldId) || !current.instanceName)
        return { state: 3 };
    return {
        state: 0,
        worldId: current.worldId,
        roomType: analysisRoomType(current)
    };
}

export function projectFriendLocations(source, registry, local) {
    if (!source?.ready) return [];
    const places = new Map();
    return source.rows.map(([id, location]) => {
        let key = null;
        if (location.state === 0) {
            // Cloud results cannot be joined to favorite or historical worlds, or used to correlate two friends.
            const place = local ? location.worldId : id;
            if (!places.has(place)) {
                places.set(
                    place,
                    registry.registerLocationWorld(
                        location.worldId,
                        location.label
                    )
                );
            }
            key = places.get(place);
        }
        return [
            registry.entity('person', id),
            key,
            location.state,
            location.roomType ?? null
        ];
    });
}
