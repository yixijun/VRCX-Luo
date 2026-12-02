import groupRequest from '../api/group';
import miscRequest from '../api/misc';
import userRequest from '../api/user';
import { saveUserMemo } from '../coordinators/memoCoordinator';
import {
    normalizeUserNote,
    saveUserNote
} from '../coordinators/userNoteCoordinator';
import {
    getDefaultBoopEmoji,
    toDefaultBoopEmojiId
} from '../shared/constants/boopEmoji';

function updateFriendNote(args, { resolveFriend }) {
    const target = resolveFriend(args.person);
    if (!target) return { error: 'unknown_friend' };
    const remote = args.scope === 'vrchat';
    const note = remote ? normalizeUserNote(args.note) : args.note;
    if (remote && note.length > 256) return { error: 'note_too_long' };
    if (args.note && !note.trim()) return { error: 'invalid_note' };
    return {
        label: target.label,
        noteScope: args.scope,
        body: note,
        async execute(_targets, stillCurrent) {
            if (!stillCurrent()) return { status: 'account_changed' };
            if (!resolveFriend(args.person)) return { status: 'failed' };
            if (remote) await saveUserNote(target.id, note, stillCurrent);
            else await saveUserMemo(target.id, note, stillCurrent);
            return { status: 'completed' };
        }
    };
}

function sendBoop(args, { resolveFriend, userStore }) {
    const target = resolveFriend(args.person);
    if (!target) return { error: 'unknown_friend' };
    if (!userStore.currentUser.isBoopingEnabled)
        return { error: 'boop_disabled' };
    const emoji =
        args.emoji &&
        getDefaultBoopEmoji(args.emoji.trim().replace(/\s+/g, '_'));
    if (args.emoji && !emoji) return { error: 'unknown_emoji' };
    return {
        label: target.label,
        boopEmoji: emoji || null,
        async execute(_targets, stillCurrent) {
            if (!stillCurrent()) return { status: 'account_changed' };
            if (
                !resolveFriend(args.person) ||
                !userStore.currentUser.isBoopingEnabled
            )
                return { status: 'failed' };
            await miscRequest.sendBoop({
                userId: target.id,
                ...(emoji && { emojiId: toDefaultBoopEmojiId(emoji.label) })
            });
            return { status: 'completed' };
        }
    };
}

function updateStatus(args, { userStore, account }) {
    const changes = {
        ...(args.status !== undefined && { status: args.status }),
        ...(args.description !== undefined && {
            statusDescription: args.description
        })
    };
    if (!Object.keys(changes).length) return { error: 'empty_status_change' };
    if (userStore.currentUser.id !== account.userId)
        return { error: 'account_changed' };
    return {
        label: userStore.currentUser.displayName,
        socialStatus: args.status,
        body: args.description,
        async execute(_targets, stillCurrent) {
            if (!stillCurrent() || userStore.currentUser.id !== account.userId)
                return { status: 'account_changed' };
            await userRequest.saveCurrentUser(changes);
            return { status: 'completed' };
        }
    };
}

async function setEventFollow(args, { entity, assertActive, groupStore }) {
    const event = entity(args.event);
    if (event?.kind !== 'event' || !event.ownerId)
        return { error: 'unknown_event' };
    const params = { groupId: event.ownerId, eventId: event.id };
    const { json } = await groupRequest.getGroupCalendarEvent(params);
    assertActive();
    if (
        json?.id !== event.id ||
        json.ownerId !== event.ownerId ||
        json.isDraft ||
        json.deletedAt
    )
        return { error: 'event_unavailable' };
    return {
        label: json.title || event.label,
        startsAt: Date.parse(json.startsAt),
        following: args.following,
        async execute(_targets, stillCurrent) {
            if (!stillCurrent()) return { status: 'account_changed' };
            await groupRequest.followGroupEvent({
                ...params,
                isFollowing: args.following
            });
            if (stillCurrent()) groupStore.markGroupEventMutation();
            return { status: 'completed' };
        }
    };
}

/**
 * @typedef {{
 *   account: {userId: string},
 *   entity: (key: string) => {kind: string, id: string, label?: string, ownerId?: string} | null,
 *   assertActive: () => void,
 *   groupStore: ReturnType<typeof import('../stores/group').useGroupStore>,
 *   userStore: ReturnType<typeof import('../stores/user').useUserStore>,
 *   resolveFriend: (key: string) => {id: string, label: string} | null
 * }} InteractionContext
 */
/** @type {[string, (args: any, context: InteractionContext) => any][]} */
const interactionPlans = [
    ['propose_update_friend_note', updateFriendNote],
    ['propose_send_boop', sendBoop],
    ['propose_update_status', updateStatus],
    ['propose_set_event_follow', setEventFollow]
];
export const analysisInteractionPlans = new Map(interactionPlans);
