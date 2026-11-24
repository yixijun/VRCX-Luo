/**
 * @typedef {import('../shared/utils/autoStatusWorkflow').AutoStatusWorkflow} AutoStatusWorkflow
 * @typedef {import('../shared/utils/autoStatusWorkflow').AutoStatusRule} AutoStatusRule
 * @typedef {{type?: string, $groupKey?: string, favoriteId?: string}} Favorite
 */

/**
 * @param {ReturnType<typeof import('../shared/utils/locationParser').parseLocation>} locationRef
 * @returns {string}
 */
function getInstanceType(locationRef) {
    if (locationRef.accessType !== 'group') {
        return locationRef.accessType;
    }
    if (locationRef.groupAccessType === 'members') {
        return 'groupOnly';
    }
    if (locationRef.groupAccessType === 'plus') {
        return 'groupPlus';
    }
    return 'groupPublic';
}

/**
 * @param {object} context
 * @param {string[]} context.selectedGroups
 * @param {Map<string, Favorite>} context.cachedFavorites
 * @param {Record<string, string[]>} context.localFriendFavorites
 * @param {Map<string, object>} context.friendList
 */
function hasMatchingFriend({
    selectedGroups,
    cachedFavorites,
    localFriendFavorites,
    friendList
}) {
    if (!friendList.size || !selectedGroups.length) {
        return friendList.size > 0;
    }

    const selectedGroupKeys = new Set(selectedGroups);
    for (const favorite of cachedFavorites.values()) {
        if (
            favorite.type === 'friend' &&
            selectedGroupKeys.has(favorite.$groupKey) &&
            friendList.has(favorite.favoriteId)
        ) {
            return true;
        }
    }

    return selectedGroups.some((key) => {
        if (!key.startsWith('local:')) {
            return false;
        }
        const members = localFriendFavorites[key.slice(6)];
        return (
            Array.isArray(members) && members.some((id) => friendList.has(id))
        );
    });
}

/**
 * @param {AutoStatusRule} rule
 * @param {object} room
 * @param {number} room.playerCount
 * @param {Map<string, Favorite>} room.cachedFavorites
 * @param {Record<string, string[]>} room.localFriendFavorites
 * @param {Map<string, object>} room.friendList
 * @returns {boolean}
 */
function matchesPresence(rule, room) {
    switch (rule.presence) {
        case 'any':
            return true;
        case 'alone':
            return room.playerCount === 1;
        case 'withOthers':
            return room.playerCount > 1;
        case 'noFriends':
            return !hasMatchingFriend({
                ...room,
                selectedGroups: rule.favoriteGroups
            });
        case 'withFriends':
            return hasMatchingFriend({
                ...room,
                selectedGroups: rule.favoriteGroups
            });
        default:
            return false;
    }
}

/**
 * Derives the status update for the first enabled rule matching the current room.
 *
 * @param {object} dependencies
 * @param {AutoStatusWorkflow} dependencies.workflow
 * @param {boolean} dependencies.isGameRunning
 * @param {number} dependencies.playerCount
 * @param {string} dependencies.location
 * @param {typeof import('../shared/utils/locationParser').parseLocation} dependencies.parseLocation
 * @param {Map<string, Favorite>} dependencies.cachedFavorites
 * @param {Record<string, string[]>} dependencies.localFriendFavorites
 * @param {Map<string, object>} dependencies.friendList
 * @param {string} dependencies.currentStatus
 * @returns {{status: string, statusDescription?: string}|undefined}
 */
export function deriveAutoStateChangeParams({
    workflow,
    isGameRunning,
    playerCount,
    location,
    parseLocation,
    cachedFavorites,
    localFriendFavorites,
    friendList,
    currentStatus
}) {
    if (!workflow?.enabled || !isGameRunning || playerCount < 1 || !location) {
        return;
    }

    const locationRef = parseLocation(location);
    if (
        !locationRef.isRealInstance ||
        !locationRef.worldId ||
        !locationRef.instanceId
    ) {
        return;
    }

    const instanceType = getInstanceType(locationRef);
    const room = {
        playerCount,
        cachedFavorites,
        localFriendFavorites,
        friendList
    };
    const rule = workflow.rules.find(
        (rule) =>
            rule.enabled &&
            (!rule.instanceTypes.length ||
                rule.instanceTypes.includes(instanceType)) &&
            matchesPresence(rule, room)
    );
    if (!rule || rule.status === currentStatus) {
        return;
    }

    if (rule.overrideDescription) {
        return {
            status: rule.status,
            statusDescription: rule.description
        };
    }
    return { status: rule.status };
}
