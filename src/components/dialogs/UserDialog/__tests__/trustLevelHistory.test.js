import { describe, expect, test } from 'vitest';

import { buildTrustLevelTimeline, getTrustLevelMeta } from '../trustLevelHistory';

describe('buildTrustLevelTimeline', () => {
    test('omits lower observations and repeats even when they are days apart', () => {
        const change = (rowId, created_at, previousTrustLevel, trustLevel) => ({
            rowId, created_at, previousTrustLevel, trustLevel, userId: 'usr_friend', type: 'TrustLevel'
        });
        const rows = [
            change(1, '2026-01-01T00:00:00.000Z', 'User', 'Known User'),
            change(2, '2026-01-03T00:00:00.000Z', 'Known User', 'Visitor'),
            change(3, '2026-01-05T00:00:00.000Z', 'Visitor', 'Known User'),
            change(4, '2026-01-07T00:00:00.000Z', 'Known User', 'User'),
            change(5, '2026-01-09T00:00:00.000Z', 'User', 'Trusted User')
        ];
        expect(buildTrustLevelTimeline(rows).map(({ id, from, to }) => [id, from, to])).toEqual([
            [5, 'Known User', 'Trusted User'],
            [1, 'User', 'Known User']
        ]);
    });

    test('keeps only trust level rows and sorts newest first', () => {
        const timeline = buildTrustLevelTimeline([
            {
                rowId: 1,
                type: 'TrustLevel',
                created_at: '2026-01-01T00:00:00.000Z',
                previousTrustLevel: 'User',
                trustLevel: 'Known User'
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
                previousTrustLevel: 'Known User',
                trustLevel: 'Trusted User'
            }
        ]);

        expect(timeline).toEqual([
            {
                id: 3,
                createdAt: '2026-03-01T00:00:00.000Z',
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
            },
            {
                id: 1,
                createdAt: '2026-01-01T00:00:00.000Z',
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
