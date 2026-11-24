import { beforeEach, expect, it, vi } from 'vitest';
import { readSocialAnalysisCalendar } from '../socialAnalysisCalendar';

const requests = vi.hoisted(() => ({ calendar: vi.fn(), following: vi.fn() }));
vi.mock('../../api/group', () => ({
    default: {
        getGroupCalendars: requests.calendar,
        getFollowingGroupCalendars: requests.following
    }
}));

const range = {
    from: new Date(2026, 10, 30).toISOString(),
    to: new Date(2026, 11, 2).toISOString()
};
beforeEach(() => vi.resetAllMocks());

it('loads only the selected local months, merges followed events, and reports partial feeds', async () => {
    requests.calendar.mockImplementation(async ({ date, offset }) =>
        date.startsWith('2026-11')
            ? offset === 0
                ? {
                      results: [{ id: 'cal_a', title: 'Calendar' }],
                      hasNext: true
                  }
                : { results: [{ id: 'cal_b' }], hasNext: false }
            : { results: [{ id: 'cal_c' }], hasNext: false }
    );
    requests.following.mockImplementation(async ({ date }) => {
        if (date.startsWith('2026-12'))
            throw new Error('fixture endpoint failure');
        return {
            results: [{ id: 'cal_a', title: 'Duplicate' }, { id: 'cal_d' }],
            hasNext: false
        };
    });
    const result = await readSocialAnalysisCalendar(range, () => {});
    expect(
        requests.calendar.mock.calls.map(([params]) => [
            params.date,
            params.offset
        ])
    ).toEqual([
        ['2026-11-01T00:00:00Z', 0],
        ['2026-11-01T00:00:00Z', 1],
        ['2026-12-01T00:00:00Z', 0]
    ]);
    expect(result.events.get('cal_a').title).toBe('Calendar');
    expect(result.events.size).toBe(4);
    expect([...result.followed]).toEqual(['cal_a', 'cal_d']);
    expect(result.coverage).toEqual({
        calendar: 'complete',
        following: 'partial'
    });
});

it('does not fetch another page after the account changes', async () => {
    let active = true;
    requests.calendar.mockImplementation(async () => {
        active = false;
        return { results: [{ id: 'cal_a' }], hasNext: true };
    });
    await expect(
        readSocialAnalysisCalendar(range, () => {
            if (!active) throw new Error('account_changed');
        })
    ).rejects.toThrow('account_changed');
    expect(requests.calendar).toHaveBeenCalledTimes(1);
    expect(requests.following).not.toHaveBeenCalled();
});
