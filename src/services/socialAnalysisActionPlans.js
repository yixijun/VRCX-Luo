import friendRequest from '../api/friend';
import groupRequest from '../api/group';
import instanceRequest from '../api/instance';
import notificationRequest from '../api/notification';
import worldRequest from '../api/world';
import { handleFriendDelete } from '../coordinators/friendRelationshipCoordinator';
import { hasGroupPermission } from '../shared/utils/group';
import { isRealInstance } from '../shared/utils/instance';
import { parseLocation } from '../shared/utils/locationParser';
import { useFavoriteStore } from '../stores/favorite';
import { useFriendStore } from '../stores/friend';
import { useGroupStore } from '../stores/group';
import { useUserStore } from '../stores/user';
import { isAnalysisAccountCurrent } from './database/socialAnalysisSource';
import { analysisInteractionPlans } from './socialAnalysisInteractionPlans';
import { watchState } from './watchState';

const maxPeople = 12;
const roomTypes = {
    invite: 'private',
    'invite+': 'private',
    friends: 'friends',
    'friends+': 'hidden',
    public: 'public'
};
let createdRoom;

function friendTarget(id, friend) {
    return { id, name: friend?.name || friend?.ref?.displayName || id };
}

async function applyToFriends(targets, stillCurrent, apply) {
    let succeeded = 0;
    let failed = 0;
    for (const target of targets) {
        if (!stillCurrent())
            return {
                status: 'account_changed',
                details: { succeeded, failed }
            };
        try {
            await apply(target.id, stillCurrent);
            succeeded++;
        } catch {
            failed++;
        }
    }
    return {
        status: failed ? (succeeded ? 'partial' : 'failed') : 'completed',
        details: { succeeded, failed }
    };
}

export async function prepareAnalysisAction(
    name,
    args,
    { account, entity, signal }
) {
    const userStore = useUserStore();
    const friendStore = useFriendStore();
    const favoriteStore = useFavoriteStore();
    const groupStore = useGroupStore();
    const friendIds = () =>
        new Set(
            userStore.currentUser.id === account.userId
                ? (userStore.currentUser.friends ?? [])
                : []
        );
    const favoriteIds = () =>
        new Set([
            ...favoriteStore.favoriteFriends.map(
                (item) => item.favoriteId ?? item.id
            ),
            ...favoriteStore.localFriendFavoritesList
        ]);
    const canUse = () => !signal.aborted && isAnalysisAccountCurrent(account);
    const assertActive = () => {
        if (!canUse()) throw new Error('account_changed');
    };
    const targetGroup = (key) => {
        const group = entity(key);
        return group?.kind === 'group' &&
            groupStore.currentUserGroups.has(group.id)
            ? group
            : null;
    };

    const interaction = analysisInteractionPlans.get(name);
    if (interaction) {
        return interaction(args, {
            account, entity, assertActive, groupStore, userStore,
            resolveFriend(key) {
                const person = entity(key);
                if (!watchState.isFriendsLoaded || person?.kind !== 'person' ||
                    person.id === account.userId || !friendIds().has(person.id)) return null;
                const friend = friendTarget(person.id, friendStore.friends.get(person.id));
                return { id: person.id, label: person.label || friend.name };
            }
        });
    }
    if (name === 'propose_create_room') {
        const world = entity(args.world);
        if (world?.kind !== 'world') return { error: 'unknown_world' };
        const { json } = await worldRequest.getWorld({ worldId: world.id });
        assertActive();
        if (json?.id !== world.id || json.releaseStatus !== 'public')
            return { error: 'world_unavailable' };
        return {
            label: json.name || world.label,
            access: args.access,
            region: args.region,
            async execute(_targets, stillCurrent) {
                if (!stillCurrent()) return { status: 'account_changed' };
                const { json: room, ref } =
                    await instanceRequest.createInstance({
                        worldId: world.id,
                        ownerId: account.userId,
                        type: roomTypes[args.access],
                        canRequestInvite: args.access === 'invite+',
                        region: args.region
                    });
                if (!stillCurrent()) return { status: 'account_changed' };
                const instanceId = room?.instanceId || ref?.instanceId;
                const location =
                    room?.location ||
                    ref?.location ||
                    (instanceId && `${world.id}:${instanceId}`);
                const parsed = parseLocation(location);
                if (parsed.worldId === world.id && parsed.instanceName) {
                    const result = {
                        location: parsed.tag.split('&shortName=')[0],
                        shortName:
                            room?.shortName ||
                            ref?.shortName ||
                            parsed.shortName
                    };
                    createdRoom = {
                        account,
                        location: result.location,
                        madeAt: Date.now()
                    };
                    return { status: 'completed', room: result };
                }
                createdRoom = null;
                return { status: 'completed' };
            }
        };
    }
    if (name === 'propose_group_announcement') {
        const group = targetGroup(args.group);
        if (!group) return { error: 'unknown_group' };
        async function loadPermissions() {
            const { json } = await groupRequest.getGroup({
                groupId: group.id,
                includeRoles: true
            });
            if (
                !hasGroupPermission(json, 'group-announcements-manage') &&
                !hasGroupPermission(json, 'group-announcement-manage')
            )
                throw new Error('not_permitted');
            return json;
        }
        const json = await loadPermissions();
        assertActive();
        return {
            label: json.name || group.label,
            title: args.title.trim(),
            body: args.body.trim(),
            visibility: args.visibility,
            notify: args.notify,
            async execute(_targets, stillCurrent) {
                await loadPermissions();
                if (!stillCurrent()) return { status: 'account_changed' };
                const response = await groupRequest.createGroupPost({
                    groupId: group.id,
                    title: args.title.trim(),
                    text: args.body.trim(),
                    visibility: args.visibility,
                    sendNotification: args.notify,
                    roleIds: [],
                    imageId: null
                });
                if (stillCurrent()) groupStore.handleGroupPost(response);
                return { status: 'completed' };
            }
        };
    }
    if (!watchState.isFriendsLoaded) return { error: 'friends_not_ready' };
    const currentIds = friendIds();
    const explicit = args.people?.map((key) => entity(key));
    if (
        explicit?.some(
            (person) => person?.kind !== 'person' || !currentIds.has(person.id)
        )
    )
        return { error: 'unknown_friend' };
    if (name === 'propose_invite_friends') {
        const location = () => {
            if (args.room === 'current')
                return userStore.currentUser.$locationTag;
            return createdRoom?.account.scope === account.scope &&
                createdRoom?.account.userId === account.userId &&
                Date.now() - createdRoom.madeAt < 30 * 60_000
                ? createdRoom.location
                : '';
        };
        const room = location();
        if (!isRealInstance(room)) return { error: 'room_unavailable' };
        const target = parseLocation(room);
        const { json } = await worldRequest.getWorld({
            worldId: target.worldId
        });
        assertActive();
        if (location() !== room) return { error: 'room_changed' };
        return {
            label: json.name || target.worldId,
            access: target.accessTypeName,
            targets: explicit.map((person) =>
                friendTarget(person.id, friendStore.friends.get(person.id))
            ),
            async execute(targets, stillCurrent) {
                return applyToFriends(targets, stillCurrent, async (id) => {
                    if (!friendIds().has(id) || location() !== room)
                        throw new Error('room_changed');
                    await notificationRequest.sendInvite(
                        {
                            instanceId: room,
                            worldId: room,
                            worldName: json.name
                        },
                        id
                    );
                });
            }
        };
    }
    if (Boolean(explicit) === Boolean(args.inactive_days))
        return { error: 'choose_cleanup_mode' };
    if (!explicit && !watchState.isFavoritesLoaded)
        return { error: 'favorites_not_ready' };
    const cutoff = Date.now() - (args.inactive_days ?? 0) * 86_400_000;
    function lastActivity(friend) {
        return Math.max(
            ...[friend?.ref?.last_login, friend?.ref?.last_activity]
                .map(Date.parse)
                .filter(Number.isFinite)
        );
    }
    function inactive(friend) {
        const observed = lastActivity(friend);
        return (
            friend?.state === 'offline' &&
            Number.isFinite(observed) &&
            observed <= cutoff
        );
    }
    const favorites = favoriteIds();
    const candidates =
        explicit?.map((person) => person.id) ??
        [...currentIds]
            .filter(
                (id) =>
                    !favorites.has(id) && inactive(friendStore.friends.get(id))
            )
            .sort(
                (a, b) =>
                    lastActivity(friendStore.friends.get(a)) -
                    lastActivity(friendStore.friends.get(b))
            )
            .slice(0, maxPeople);
    if (!candidates.length) return { error: 'no_cleanup_candidates' };
    return {
        inactiveDays: args.inactive_days,
        targets: candidates.map((id) =>
            friendTarget(id, friendStore.friends.get(id))
        ),
        async execute(targets, stillCurrent) {
            return applyToFriends(targets, stillCurrent, async (id) => {
                if (
                    !friendIds().has(id) ||
                    (!explicit &&
                        (favoriteIds().has(id) ||
                            !inactive(friendStore.friends.get(id))))
                )
                    throw new Error('friend_changed');
                const response = await friendRequest.deleteFriend({
                    userId: id
                });
                if (stillCurrent()) handleFriendDelete(response);
            });
        }
    };
}
