import { describe, expect, test } from 'vitest';

import { buildTrustLevelTimeline, getTrustLevelMeta } from '../trustLevelHistory';

describe('buildTrustLevelTimeline', () => {
    test('omits a subsecond Visitor round trip but preserves a sustained downgrade', () => {
        const change = (rowId, created_at, previousTrustLevel, trustLevel) => ({
            rowId, created_at, previousTrustLevel, trustLevel, userId: 'usr_friend', type: 'TrustLevel'
        });
        const rows = [
            change(1, '2026-01-01T00:00:00.000Z', 'Trusted User', 'Visitor'),
            change(2, '2026-01-01T00:01:00.000Z', 'Visitor', 'Trusted User'),
            change(3, '2026-01-01T01:00:00.578Z', 'Trusted User', 'Visitor'),
            change(4, '2026-01-01T01:00:00.888Z', 'Visitor', 'Trusted User')
        ];
        expect(buildTrustLevelTimeline(rows).map((entry) => entry.id)).toEqual([2, 1]);
    });

    test('keeps only trust level rows and sorts newest first', () => {
        const timeline = buildTrustLevelTimeline([
            {
                rowId: 1,
                type: 'TrustLevel',
                created_at: '2026-01-01T00:00:00.000Z',
                previousTrustLevel: 'Known User',
                trustLevel: 'Trusted User'
            },
            {
                rowId: 2,
                type: 'DisplayName',
                created_at: '2026-02-01T00:00:00.000Z'
            },
            {
                rowId: 3,
                type: 'TrustLevel',
                created_at: '2026-03-01T00:00:00.000Z',
                previousTrustLevel: 'User',
                trustLevel: 'Known User'
            }
        ]);

        expect(timeline).toEqual([
            {
                id: 3,
                createdAt: '2026-03-01T00:00:00.000Z',
                from: 'User',
                to: 'Known User',
                fromMeta: {
                    shortLabel: 'User',
                    className: 'x-tag-known'
                },
                toMeta: {
                    shortLabel: 'Known',
                    className: 'x-tag-trusted'
                }
            },
            {
                id: 1,
                createdAt: '2026-01-01T00:00:00.000Z',
                from: 'Known User',
                to: 'Trusted User',
                fromMeta: {
                    shortLabel: 'Known',
                    className: 'x-tag-trusted'
                },
                toMeta: {
                    shortLabel: 'Trusted',
                    className: 'x-tag-veteran'
                }
            }
        ]);
    });

    test('falls back for unknown trust levels', () => {
        expect(getTrustLevelMeta('Mystery')).toEqual({
            shortLabel: 'Mystery',
            className: 'text-muted-foreground border-muted-foreground/40'
        });
    });

    test('styles the Veteran User level like other top trust levels', () => {
        expect(getTrustLevelMeta('Veteran User')).toEqual({
            shortLabel: 'Veteran',
            className: 'x-tag-veteran'
        });
    });
});
