import { RELATIONSHIP_COLORS } from './relationshipTimelineUtils';

const DAY_MS = 86400000;

export function buildFriendPie(friends, selectedId) {
    const total = friends.reduce((sum, friend) => sum + friend.time, 0);
    const hasSelection = friends.some(({ userId }) => userId === selectedId);
    const stops = [];
    let elapsed = 0;
    const slices = friends.map((friend, index) => {
        const color = RELATIONSHIP_COLORS[index % RELATIONSHIP_COLORS.length];
        const start = elapsed / total;
        elapsed += friend.time;
        const endFraction = elapsed / total;
        const fill =
            hasSelection && friend.userId !== selectedId
                ? `color-mix(in oklch, ${color} 22%, var(--muted))`
                : color;
        stops.push(`${fill} ${start * 100}% ${endFraction * 100}%`);
        return { ...friend, color, share: friend.time / total, endFraction };
    });
    return {
        slices,
        gradient: stops.length
            ? `conic-gradient(${stops.join(', ')})`
            : undefined
    };
}

export function getTimelinePlaytimeRange(labels, zoom, now = Date.now()) {
    const today = new Date(now).toISOString().slice(0, 10);
    if (!labels?.length) {
        return {
            from: new Date(now - 29 * DAY_MS).toISOString().slice(0, 10),
            to: today
        };
    }

    const lastIndex = labels.length - 1;
    const getBucket = (value, percent) => {
        const index = typeof value === 'string' ? labels.indexOf(value) : value;
        const position =
            Number.isInteger(index) && index >= 0
                ? index
                : Math.round((percent / 100) * lastIndex);
        return labels[Math.min(lastIndex, Math.max(0, position))];
    };
    const from = getBucket(zoom?.startValue, zoom?.start ?? 0).split('~')[0];
    const endBucket = getBucket(zoom?.endValue, zoom?.end ?? 100);
    const end = endBucket.split('~').at(-1);
    return { from, to: from <= today && end > today ? today : end };
}

function sumCoveredTime(periods) {
    periods.sort((a, b) => a.start - b.start);
    let total = 0;
    let coveredUntil = -Infinity;
    for (const { start, end } of periods) {
        if (end > coveredUntil) {
            total += end - Math.max(start, coveredUntil);
            coveredUntil = end;
        }
    }
    return total;
}

export function summarizeTimelinePlaytime(
    ownPeriods,
    periodsByUser,
    friends,
    { from, to }
) {
    const rangeStart = Date.parse(`${from}T00:00:00Z`);
    const rangeEnd = Date.parse(`${to}T00:00:00Z`) + DAY_MS;
    const clip = ({ start, end }) => {
        start = Math.max(rangeStart, start);
        end = Math.min(rangeEnd, end);
        return end > start ? { start, end } : null;
    };
    const allPlay = ownPeriods.map(clip).filter(Boolean);
    const sharedPlay = [];
    const friendRows = [];

    for (const [userId, periods] of periodsByUser) {
        const friend = friends.get(userId);
        const playerPlay = [];
        let latestEnd = -Infinity;
        let displayName = '';
        for (const period of periods) {
            const interval = clip(period);
            if (!interval) continue;
            // A completed co-presence record also establishes play when the own visit is missing.
            allPlay.push(interval);
            if (!friend) continue;
            playerPlay.push(interval);
            sharedPlay.push(interval);
            if (period.end >= latestEnd) {
                latestEnd = period.end;
                displayName = period.event.displayName;
            }
        }
        if (playerPlay.length) {
            friendRows.push({
                userId,
                displayName: friend.displayName || displayName || userId,
                time: sumCoveredTime(playerPlay)
            });
        }
    }

    friendRows.sort(
        (a, b) => b.time - a.time || a.displayName.localeCompare(b.displayName)
    );
    return {
        total: sumCoveredTime(allPlay),
        shared: sumCoveredTime(sharedPlay),
        friends: friendRows
    };
}
