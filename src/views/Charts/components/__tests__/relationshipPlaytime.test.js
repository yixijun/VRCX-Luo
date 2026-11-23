import { expect, test } from 'vitest';

import {
    getTimelinePlaytimeRange,
    summarizeTimelinePlaytime
} from '../relationshipPlaytime';

test('uses the visible ECharts buckets and trims the current bucket to today', () => {
    const labels = [
        '2026-10-01~2026-10-10',
        '2026-10-11~2026-10-20',
        '2026-10-21~2026-10-30'
    ];
    const now = Date.parse('2026-10-24T14:00:00Z');

    expect(
        getTimelinePlaytimeRange(
            labels,
            { startValue: 1, endValue: 2, start: 0, end: 100 },
            now
        )
    ).toEqual({ from: '2026-10-11', to: '2026-10-24' });
    expect(
        getTimelinePlaytimeRange(labels, { start: 26, end: 60 }, now)
    ).toEqual({ from: '2026-10-11', to: '2026-10-20' });
    expect(
        getTimelinePlaytimeRange(
            ['2026-10-21'],
            { startValue: 0, endValue: 0 },
            now
        )
    ).toEqual({ from: '2026-10-21', to: '2026-10-21' });
});

test('clips midnight crossings and deduplicates overlapping records and friends', () => {
    const interval = (start, end) => ({
        start: Date.parse(start),
        end: Date.parse(end)
    });
    const play = (start, end, displayName) => ({
        ...interval(start, end),
        event: { displayName }
    });
    const own = [interval('2026-10-21T23:30Z', '2026-10-22T02:00Z')];
    const periods = new Map([
        [
            'alice',
            [
                play('2026-10-21T23:45Z', '2026-10-22T00:30Z', 'Old name'),
                play('2026-10-22T00:15Z', '2026-10-22T01:00Z', 'Old name')
            ]
        ],
        ['bob', [play('2026-10-22T00:30Z', '2026-10-22T01:30Z', 'Bob')]],
        [
            'nonfriend',
            [play('2026-10-22T02:00Z', '2026-10-22T02:30Z', 'Alice')]
        ],
        ['carol', [play('2026-10-22T23:30Z', '2026-10-23T00:45Z', 'Carol')]]
    ]);
    const friends = new Map([
        ['alice', { displayName: 'Alice' }],
        ['bob', {}],
        ['carol', {}]
    ]);

    expect(
        summarizeTimelinePlaytime(own, periods, friends, {
            from: '2026-10-22',
            to: '2026-10-22'
        })
    ).toEqual({
        total: 10800000,
        shared: 7200000,
        friends: [
            { userId: 'alice', displayName: 'Alice', time: 3600000 },
            { userId: 'bob', displayName: 'Bob', time: 3600000 },
            { userId: 'carol', displayName: 'Carol', time: 1800000 }
        ]
    });
});
