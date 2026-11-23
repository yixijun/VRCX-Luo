import { mount } from '@vue/test-utils';
import { expect, test } from 'vitest';

import { i18n } from '../../../../plugins/i18n';
import RelationshipPlaytimeSummary from '../RelationshipPlaytimeSummary.vue';
import {
    buildFriendPie,
    getTimelinePlaytimeRange,
    summarizeTimelinePlaytime
} from '../relationshipPlaytime';

test('fills the pie with one slice for each friend in proportion to their room time', () => {
    const friends = [
        { userId: 'alice', displayName: 'Alice', time: 180000 },
        { userId: 'bob', displayName: 'Bob', time: 60000 }
    ];
    const { slices, gradient } = buildFriendPie(friends);
    expect(slices.map(({ userId, share }) => [userId, share])).toEqual([
        ['alice', 0.75],
        ['bob', 0.25]
    ]);
    expect(gradient).toBe(
        `conic-gradient(${slices[0].color} 0% 75%, ${slices[1].color} 75% 100%)`
    );
    const selected = buildFriendPie(friends, 'bob');
    expect(selected.slices).toEqual(slices);
    expect(selected.gradient).toBe(
        `conic-gradient(color-mix(in oklch, ${slices[0].color} 22%, var(--muted)) 0% 75%, ${slices[1].color} 75% 100%)`
    );
    expect(buildFriendPie(friends, 'missing').gradient).toBe(gradient);
    expect(buildFriendPie([])).toEqual({ slices: [], gradient: undefined });
});

test('clicking painted pie slices selects and deselects the corresponding friends', async () => {
    const date = '2024-10-21';
    const start = Date.parse(`${date}T10:00Z`);
    const wrapper = mount(RelationshipPlaytimeSummary, {
        global: { plugins: [i18n] },
        props: {
            timelineRange: { from: date, to: date },
            friends: new Map([
                ['alice', {}],
                ['bob', {}]
            ]),
            data: {
                own: [],
                periodsByUser: new Map([
                    [
                        'alice',
                        [
                            {
                                start,
                                end: start + 180000,
                                event: { displayName: 'Alice' }
                            }
                        ]
                    ],
                    [
                        'bob',
                        [
                            {
                                start,
                                end: start + 60000,
                                event: { displayName: 'Bob' }
                            }
                        ]
                    ]
                ])
            }
        }
    });
    try {
        const pie = wrapper.get('[role="img"]');
        pie.element.getBoundingClientRect = () => ({
            left: 30,
            top: 110,
            width: 200,
            height: 200
        });
        const click = (clientX, clientY) =>
            pie.trigger('click', { clientX, clientY });
        const selected = () => wrapper.find('ul button[aria-pressed="true"]');

        await click(185, 175);
        expect(selected().text()).toBe('Alice');
        await click(75, 155);
        expect(selected().text()).toBe('Bob');
        expect(wrapper.get('[aria-live="polite"]').text()).toContain('25%');
        await click(35, 115);
        expect(selected().text()).toBe('Bob');
        await click(75, 155);
        expect(selected().exists()).toBe(false);
    } finally {
        wrapper.unmount();
    }
});

test('selects friends from the legend and keeps custom dates independent', async () => {
    const day = (date) => ({ from: date, to: date });
    const play = (date, displayName) => ({
        start: Date.parse(`${date}T10:00Z`),
        end: Date.parse(`${date}T11:00Z`),
        event: { displayName }
    });
    const firstDay = '2024-10-21';
    const secondDay = '2024-10-22';
    const wrapper = mount(RelationshipPlaytimeSummary, {
        global: { plugins: [i18n] },
        props: {
            timelineRange: day(firstDay),
            friends: new Map([
                ['alice', {}],
                ['bob', {}]
            ]),
            data: {
                own: [],
                periodsByUser: new Map([
                    ['alice', [play(firstDay, 'Alice')]],
                    ['bob', [play(secondDay, 'Bob')]]
                ])
            }
        }
    });
    try {
        const selectMode = (label) =>
            wrapper
                .findAll('button')
                .find((button) => button.text() === label)
                .trigger('click');
        const names = () => wrapper.get('ul').text();
        expect(names()).toContain('Alice');
        const alice = wrapper.get('ul button');
        await alice.trigger('click');
        expect(alice.attributes('aria-pressed')).toBe('true');
        expect(wrapper.get('[aria-live="polite"]').text()).toContain('Alice');
        expect(wrapper.get('[aria-live="polite"]').text()).toContain('100%');
        await alice.trigger('click');
        expect(alice.attributes('aria-pressed')).toBe('false');
        expect(wrapper.get('[aria-live="polite"]').text()).toBe('');

        await wrapper.setProps({ timelineRange: day(secondDay) });
        expect(names()).toContain('Bob');

        await selectMode('Custom dates');
        const [start, end] = wrapper.findAll('input[type="date"]');
        expect(start.element.value).toBe(secondDay);
        await end.setValue(firstDay);
        expect(wrapper.get('button[type="submit"]').element.disabled).toBe(
            true
        );
        await start.setValue(firstDay);
        await wrapper.get('form').trigger('submit');
        expect(names()).toContain('Alice');
        await wrapper.setProps({
            timelineRange: { from: secondDay, to: '2024-10-23' }
        });
        expect(names()).toContain('Alice');

        await selectMode('Follow timeline');
        expect(names()).toContain('Bob');
        await selectMode('Custom dates');
        expect(names()).toContain('Alice');
    } finally {
        wrapper.unmount();
    }
});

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
