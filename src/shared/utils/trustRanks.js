export const TRUST_RANKS = [
    { tag: 'system_trust_veteran', level: 'Trusted User', color: 'veteran', order: 5 },
    { tag: 'system_trust_trusted', level: 'Known User', color: 'trusted', order: 4 },
    { tag: 'system_trust_known', level: 'User', color: 'known', order: 3 },
    { tag: 'system_trust_basic', level: 'New User', color: 'basic', order: 2 }
];

const rankOrder = new Map(
    TRUST_RANKS.map(({ level, order }) => /** @type {const} */ ([level, order]))
);
rankOrder.set('Veteran User', TRUST_RANKS[0].order);
rankOrder.set('Visitor', 1);

export function getTrustRankOrder(level) {
    return rankOrder.get(level) ?? 0;
}

export function highestTrustLevel(current, observed) {
    return getTrustRankOrder(observed) > getTrustRankOrder(current) ? observed : current;
}

function getTimestamp(value) {
    return Date.parse(value || '') || 0;
}

/** Project recorded trust observations as promotions, keeping original row order for callers. */
export function filterTrustPromotions(rows) {
    const trustRows = rows.filter((row) => row?.type === 'TrustLevel').sort((a, b) =>
        getTimestamp(a.created_at) - getTimestamp(b.created_at) || (a.rowId || 0) - (b.rowId || 0)
    );
    const highestByUser = new Map();
    const promotions = new Map();

    for (const row of trustRows) {
        const previous = highestTrustLevel(highestByUser.get(row.userId), row.previousTrustLevel);
        const highest = highestTrustLevel(previous, row.trustLevel);
        highestByUser.set(row.userId, highest);
        if (getTrustRankOrder(previous) && highest !== previous) {
            promotions.set(row, previous === row.previousTrustLevel ? row : { ...row, previousTrustLevel: previous });
        }
    }

    return rows.flatMap((row) => {
        if (row?.type !== 'TrustLevel') return [row];
        return promotions.has(row) ? [promotions.get(row)] : [];
    });
}
