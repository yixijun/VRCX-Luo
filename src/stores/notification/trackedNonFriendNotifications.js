export function isTrackedNonFriendRoomEvent(entry, observedPlayerId, context) {
    const { enabled, location, leaving, running, userId, friends, tracked } = context;
    return Boolean(
        enabled &&
        running &&
        !leaving &&
        location.startsWith('wrld_') &&
        entry.location === location &&
        (entry.type === 'OnPlayerJoined' || entry.type === 'OnPlayerLeft') &&
        observedPlayerId &&
        observedPlayerId === entry.userId &&
        observedPlayerId !== userId &&
        tracked.has(observedPlayerId) &&
        !friends.has(observedPlayerId)
    );
}

export function selectGameLogNotification(entry, filter, trackedRoomEvent) {
    if (
        filter === 'On' ||
        filter === 'Everyone' ||
        (filter === 'Friends' && entry.isFriend) ||
        (filter === 'VIP' && entry.isFavorite)
    ) {
        return 'standard';
    }
    return trackedRoomEvent ? 'tracked-vr' : '';
}
