import { database } from './database';
import {
    buildFriendActivitySessions,
    getCurrentFriendActivitySession,
    getFriendActivityRangeStart
} from '../shared/utils/friendActivity';

const TRACKING_STARTED_AT = Date.now();

function toIso(timestamp) {
    return new Date(timestamp).toISOString();
}

async function loadFriendActivityTimeline({
    userId,
    rangeDays = 30,
    currentSession = null,
    unknownTailStartAt = null,
    now = Date.now
}) {
    if (!userId) {
        return [];
    }

    const nowMs = now();
    const rangeStartMs = getFriendActivityRangeStart(rangeDays, nowMs);
    const range = { userId, fromIso: toIso(rangeStartMs), toIso: toIso(nowMs) };
    const [rows, statusRows] = await Promise.all([
        database.getFriendActivityRows(range),
        database.getFriendActivityStatusRows(range)
    ]);

    return buildFriendActivitySessions({
        rows,
        statusRows,
        rangeStartMs,
        rangeEndMs: nowMs,
        currentSession,
        unknownTailStartAt
    });
}

function getFriendActivityCurrentState(
    ref,
    worldName = '',
    groupName = '',
    now = Date.now()
) {
    if (ref?.state !== 'online') {
        return { currentSession: null, unknownTailStartAt: null };
    }
    const currentSession = getCurrentFriendActivitySession(
        ref,
        worldName,
        groupName,
        now
    );
    if (currentSession && currentSession.startAt >= TRACKING_STARTED_AT) {
        return { currentSession, unknownTailStartAt: null };
    }
    return {
        currentSession: null,
        unknownTailStartAt: Math.max(
            TRACKING_STARTED_AT,
            Number(ref.$online_for) || 0
        )
    };
}

async function loadFriendActivityPreview({
    userId,
    rangeDays = 30,
    currentSession = null,
    unknownTailStartAt = null,
    now = Date.now
}) {
    const records = await loadFriendActivityTimeline({
        userId,
        rangeDays,
        currentSession,
        unknownTailStartAt,
        now
    });
    return records.slice(0, 5);
}

export {
    getFriendActivityCurrentState,
    loadFriendActivityTimeline,
    loadFriendActivityPreview
};
