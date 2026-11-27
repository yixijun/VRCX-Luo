/** Preserve observed room arrival times independently of the activity feed. */
export function createFriendLocationTimeTracker({
    load,
    save,
    isCurrent,
    onRestore,
    onError
}) {
    const tracked = new WeakMap();

    return async function track(ref, restore = false) {
        const location = ref.location;
        const arrivalTime = ref.$location_at;
        const previous = tracked.get(ref);
        if (!location || location === ':' || location === 'traveling') return;
        // Startup often creates partial offline profiles before the friend list
        // arrives. They must not overwrite a saved online observation.
        if (restore && !previous && location === 'offline') return;
        if (
            previous?.location === location &&
            previous.arrivalTime === arrivalTime
        )
            return;
        const observation = { location, arrivalTime };
        tracked.set(ref, observation);
        const current = () =>
            isCurrent(ref) &&
            tracked.get(ref) === observation &&
            ref.location === location &&
            ref.$location_at === observation.arrivalTime;
        try {
            if (restore && !previous && location !== 'offline') {
                const saved = await load(ref.id, location, ref.displayName);
                if (!current()) return;
                if (
                    Number.isFinite(saved) &&
                    saved > 0 &&
                    saved <= Date.now()
                ) {
                    ref.$location_at = saved;
                    observation.arrivalTime = saved;
                    onRestore(ref);
                }
            }
            if (current())
                await save(ref.id, location, observation.arrivalTime);
        } catch (error) {
            onError(error);
        }
    };
}

// A friend already in a room may have arrived before we did. Preserve that
// earlier API time until we actually observe them leave and rejoin this room.
export function recordRoomPlayerDeparture(room, userId) {
    room.$departedPlayerIds ??= new Set();
    room.$departedPlayerIds.add(userId);
}

export function applyRoomPlayerArrival(room, ref, userId, joinTime, isFriend) {
    const departures = room.$departedPlayerIds;
    const rejoined = departures?.delete(userId);
    if (
        ref &&
        (rejoined ||
            !isFriend ||
            (ref.location !== room.location &&
                ref.travelingToLocation !== room.location))
    ) {
        ref.$location_at = joinTime;
    }
    return Boolean(rejoined);
}
