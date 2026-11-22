function getTimestamp(value) {
    const timestamp = Date.parse(value || '');
    return Number.isFinite(timestamp) ? timestamp : 0;
}

const TRUST_LEVEL_META = {
    'Trusted User': {
        shortLabel: 'Trusted',
        className: 'x-tag-veteran'
    },
    'Veteran User': {
        shortLabel: 'Veteran',
        className: 'x-tag-veteran'
    },
    'Known User': {
        shortLabel: 'Known',
        className: 'x-tag-trusted'
    },
    User: {
        shortLabel: 'User',
        className: 'x-tag-known'
    },
    'New User': {
        shortLabel: 'New',
        className: 'x-tag-basic'
    },
    Visitor: {
        shortLabel: 'Visitor',
        className: 'x-tag-untrusted'
    }
};

const TRANSIENT_VISITOR_WINDOW_MS = 1000;

function isTransientVisitorReturn(newer, older) {
    if (!older || !newer.userId || newer.userId !== older.userId) return false;
    const elapsed = Date.parse(newer.created_at) - Date.parse(older.created_at);
    return older.trustLevel === 'Visitor' &&
        newer.previousTrustLevel === 'Visitor' &&
        older.previousTrustLevel === newer.trustLevel &&
        newer.trustLevel !== 'Visitor' &&
        Object.hasOwn(TRUST_LEVEL_META, newer.trustLevel) &&
        elapsed >= 0 && elapsed <= TRANSIENT_VISITOR_WINDOW_MS;
}

export function getTrustLevelMeta(level) {
    return (
        TRUST_LEVEL_META[level] || {
            shortLabel: level || '-',
            className: 'text-muted-foreground border-muted-foreground/40'
        }
    );
}

export function buildTrustLevelTimeline(rows = []) {
    const ordered = rows
        .filter((row) => row?.type === 'TrustLevel')
        .sort((a, b) => {
            const byDate = getTimestamp(b.created_at) - getTimestamp(a.created_at);
            if (byDate !== 0) {
                return byDate;
            }
            return (b.rowId || 0) - (a.rowId || 0);
        });

    const timeline = [];
    for (let index = 0; index < ordered.length; index++) {
        const row = ordered[index];
        if (isTransientVisitorReturn(row, ordered[index + 1])) {
            index++;
            continue;
        }
        timeline.push({
            id: row.rowId || `${row.userId || ''}-${row.created_at || ''}-${row.trustLevel || ''}`,
            createdAt: row.created_at,
            from: row.previousTrustLevel || '',
            to: row.trustLevel || '',
            fromMeta: getTrustLevelMeta(row.previousTrustLevel),
            toMeta: getTrustLevelMeta(row.trustLevel)
        });
    }
    return timeline;
}
