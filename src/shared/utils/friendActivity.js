import { parseLocation } from './locationParser';

const DAY_MS = 24 * 60 * 60 * 1000;
const UNKNOWN_GAP_MIN_MS = 60 * 1000;
const RESTRICTED_STATUSES = new Set(['ask me', 'busy']);

function toTimestamp(value) {
    if (typeof value === 'number') {
        return Number.isFinite(value) ? value : NaN;
    }
    if (value instanceof Date) {
        return value.getTime();
    }
    const timestamp = Date.parse(String(value || ''));
    return Number.isFinite(timestamp) ? timestamp : NaN;
}

function toDuration(value) {
    const duration = Number(value);
    return Number.isFinite(duration) && duration > 0 ? duration : 0;
}

function normalizeStatus(status) {
    return String(status || '')
        .trim()
        .toLowerCase()
        .replaceAll('_', ' ');
}

function isRestrictedStatus(status) {
    return RESTRICTED_STATUSES.has(normalizeStatus(status));
}

function getPrivacyState(location, status) {
    const parsed = parseLocation(location);
    const restricted = isRestrictedStatus(status);
    if (parsed.isPrivate && restricted) return 'suspected-private';
    if (!parsed.isRealInstance || !parsed.worldId || !parsed.instanceId)
        return 'unknown';
    return restricted ? 'status-restricted' : 'confirmed';
}

function clipSegment(startAt, endAt, rangeStartMs, rangeEndMs) {
    const start = Math.max(startAt, rangeStartMs);
    const end = Math.min(endAt, rangeEndMs);
    return end > start ? { startAt: start, endAt: end } : null;
}

function makeRecord({
    id,
    location,
    worldName = '',
    groupName = '',
    startAt,
    endAt,
    isOpenTail = false,
    status = '',
    statusDescription = '',
    sourceCreatedAt = null,
    sourceKind = 'gps'
}) {
    const privacyState = getPrivacyState(location, status);
    return {
        id,
        location: location || '',
        worldName: worldName || '',
        groupName: groupName || '',
        startAt,
        endAt: isOpenTail ? null : endAt,
        durationMs: Math.max(0, endAt - startAt),
        isOpenTail,
        status: normalizeStatus(status),
        statusDescription: statusDescription || '',
        privacyState,
        isKnownLocation:
            privacyState === 'confirmed' ||
            privacyState === 'status-restricted',
        sourceCreatedAt,
        sourceKind
    };
}

function firstStatusAfter(events, timestamp) {
    let start = 0;
    let end = events.length;
    while (start < end) {
        const middle = Math.floor((start + end) / 2);
        if (events[middle].createdAt <= timestamp) {
            start = middle + 1;
        } else {
            end = middle;
        }
    }
    return start;
}

function applyStatusTimeline(baseRecord, statusEvents) {
    const { startAt, endAt, isOpenTail } = baseRecord;
    if (baseRecord.sourceKind === 'unknown') {
        return [makeRecord({ ...baseRecord, id: `${baseRecord.id}:0` })];
    }

    const records = [];
    let cursor = startAt;
    let boundaryIndex = firstStatusAfter(statusEvents, startAt);
    for (;;) {
        const status = statusEvents[boundaryIndex - 1];
        const nextBoundary = statusEvents[boundaryIndex]?.createdAt ?? endAt;
        const segmentEnd = Math.min(nextBoundary, endAt);
        if (segmentEnd > cursor || (isOpenTail && startAt === endAt)) {
            records.push(
                makeRecord({
                    ...baseRecord,
                    id: `${baseRecord.id}:${records.length}`,
                    startAt: cursor,
                    endAt: segmentEnd,
                    isOpenTail: isOpenTail && segmentEnd === endAt,
                    status: status?.status,
                    statusDescription: status?.statusDescription
                })
            );
        }
        if (segmentEnd === endAt) break;
        cursor = segmentEnd;
        boundaryIndex++;
    }
    return records;
}

function createRawSessions(rows, rangeStartMs, rangeEndMs) {
    const orderedRows = [...(rows || [])]
        .map((row) => ({
            ...row,
            createdAtMs: toTimestamp(row.createdAt || row.created_at)
        }))
        .filter(
            (row) =>
                Number.isFinite(row.createdAtMs) &&
                row.createdAtMs <= rangeEndMs
        )
        .sort((a, b) => a.createdAtMs - b.createdAtMs);

    const worldNames = new Map();
    const groupNames = new Map();
    for (const row of orderedRows) {
        const location = row.location || '';
        if (location && row.worldName) {
            worldNames.set(location, row.worldName);
        }
        if (location && row.groupName) {
            groupNames.set(location, row.groupName);
        }
    }

    const sessions = [];
    let lastEventAt = rangeStartMs;
    for (const row of orderedRows) {
        const previousEventAt = lastEventAt;
        lastEventAt = Math.max(lastEventAt, row.createdAtMs);
        if (row.kind === 'online') continue;

        const location =
            row.kind === 'gps' ? row.previousLocation : row.location;
        const duration = toDuration(row.time);
        if (!location || duration <= 0) {
            continue;
        }
        const clipped = clipSegment(
            Math.max(previousEventAt, row.createdAtMs - duration),
            row.createdAtMs,
            rangeStartMs,
            rangeEndMs
        );
        if (!clipped) {
            continue;
        }
        sessions.push({
            id: `${row.kind}:${row.sourceId ?? row.id ?? row.createdAtMs}`,
            location,
            worldName:
                row.kind === 'gps'
                    ? worldNames.get(location) || ''
                    : row.worldName || worldNames.get(location) || '',
            groupName:
                row.kind === 'gps'
                    ? groupNames.get(location) || ''
                    : row.groupName || groupNames.get(location) || '',
            ...clipped,
            isOpenTail: false,
            sourceCreatedAt: row.createdAtMs,
            sourceKind: row.kind
        });
    }
    return { sessions, lastEventAt };
}

function createUnknownGaps(sessions) {
    const ordered = [...sessions].sort((a, b) => a.startAt - b.startAt);
    const gaps = [];
    for (let index = 1; index < ordered.length; index++) {
        const previous = ordered[index - 1];
        const current = ordered[index];
        if (
            previous.sourceKind === 'unknown' ||
            current.sourceKind === 'unknown'
        ) {
            continue;
        }
        if (current.startAt - previous.endAt < UNKNOWN_GAP_MIN_MS) {
            continue;
        }
        gaps.push({
            id: `unknown:${previous.endAt}:${current.startAt}`,
            location: '',
            worldName: '',
            groupName: '',
            startAt: previous.endAt,
            endAt: current.startAt,
            isOpenTail: false,
            sourceCreatedAt: current.startAt,
            sourceKind: 'unknown'
        });
    }
    return gaps;
}

function normalizeStatusEvents(statusRows, rangeStartMs, rangeEndMs) {
    return [...(statusRows || [])]
        .map((row) => ({
            createdAt: toTimestamp(row.createdAt || row.created_at),
            status: normalizeStatus(row.status),
            statusDescription:
                row.statusDescription || row.status_description || ''
        }))
        .filter(
            (event) =>
                Number.isFinite(event.createdAt) &&
                event.createdAt <= rangeEndMs
        )
        .sort((a, b) => a.createdAt - b.createdAt)
        .filter((event, index, events) => {
            if (event.createdAt >= rangeStartMs) {
                return true;
            }
            const firstInRange = events.findIndex(
                (candidate) => candidate.createdAt >= rangeStartMs
            );
            return (
                index ===
                (firstInRange < 0 ? events.length - 1 : firstInRange - 1)
            );
        });
}

/**
 * Builds room-activity records from the existing GPS and presence feeds.
 * A GPS/offline row closes the preceding location; the current cached
 * location can be passed separately as an open-ended record.
 */
function buildFriendActivitySessions({
    rows = [],
    statusRows = [],
    rangeStartMs = 0,
    rangeEndMs = Date.now(),
    currentSession = null,
    unknownTailStartAt = null
}) {
    const boundedStart = Math.max(0, Number(rangeStartMs) || 0);
    const boundedEnd = Number(rangeEndMs) || Date.now();
    const { sessions: rawSessions, lastEventAt } = createRawSessions(
        rows,
        boundedStart,
        boundedEnd
    );
    if (currentSession?.location) {
        const startAt = Math.max(
            toTimestamp(currentSession.startAt),
            lastEventAt
        );
        if (Number.isFinite(startAt) && startAt <= boundedEnd) {
            rawSessions.push({
                id: `current:${currentSession.location}:${startAt}`,
                location: currentSession.location,
                worldName: currentSession.worldName || '',
                groupName: currentSession.groupName || '',
                startAt,
                endAt: boundedEnd,
                isOpenTail: true,
                sourceCreatedAt: null,
                sourceKind: 'current'
            });
        }
    }

    const unknownStartAt = Math.max(
        toTimestamp(unknownTailStartAt),
        lastEventAt
    );
    if (Number.isFinite(unknownStartAt) && unknownStartAt < boundedEnd) {
        const clipped = clipSegment(
            unknownStartAt,
            boundedEnd,
            boundedStart,
            boundedEnd
        );
        if (clipped) {
            rawSessions.push({
                id: 'unknown-tail',
                location: '',
                worldName: '',
                groupName: '',
                ...clipped,
                isOpenTail: true,
                sourceCreatedAt: null,
                sourceKind: 'unknown'
            });
        }
    }

    const statusEvents = normalizeStatusEvents(
        statusRows,
        boundedStart,
        boundedEnd
    );
    const sessionsWithUnknownGaps = [
        ...rawSessions,
        ...createUnknownGaps(rawSessions)
    ];
    const records = sessionsWithUnknownGaps.flatMap((session) =>
        applyStatusTimeline(session, statusEvents)
    );

    return records.sort((a, b) => {
        const aTime = a.isOpenTail ? boundedEnd : a.endAt || 0;
        const bTime = b.isOpenTail ? boundedEnd : b.endAt || 0;
        return bTime - aTime || b.startAt - a.startAt;
    });
}

function getFriendActivityRangeStart(rangeDays, now = Date.now()) {
    const days = Number(rangeDays);
    return days > 0 ? now - days * DAY_MS : 0;
}

function getCurrentFriendActivitySession(
    ref,
    worldName = '',
    groupName = '',
    now = Date.now()
) {
    const location = ref?.location || '';
    const startAt = toTimestamp(ref?.$location_at);
    const parsed = parseLocation(location);
    if (
        !location ||
        ref?.state !== 'online' ||
        parsed.isOffline ||
        parsed.isTraveling ||
        !Number.isFinite(startAt) ||
        startAt > now
    ) {
        return null;
    }
    return { location, startAt, worldName, groupName };
}

function navigateToFriendActivityPage({
    userId,
    period = '30',
    closeDialog,
    push
}) {
    if (
        !userId ||
        typeof closeDialog !== 'function' ||
        typeof push !== 'function'
    ) {
        return false;
    }

    closeDialog();
    push({
        name: 'friend-activity',
        params: { id: userId },
        query: { period: period === '0' ? 'all' : period }
    });
    return true;
}

export {
    DAY_MS,
    RESTRICTED_STATUSES,
    buildFriendActivitySessions,
    getCurrentFriendActivitySession,
    getFriendActivityRangeStart,
    isRestrictedStatus,
    navigateToFriendActivityPage,
    toTimestamp
};
