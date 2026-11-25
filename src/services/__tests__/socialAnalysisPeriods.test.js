import { expect, it, vi } from 'vitest';
import { buildAnalysisPeriodResult, equalAnalysisPeriods, reportCalendarPeriod } from '../socialAnalysisPeriods';

vi.mock('../database/socialAnalysisSource', () => ({ readSocialAnalysisSource: vi.fn() }));

it('calculates equal civil day windows across a month boundary and daylight-saving date', () => {
    expect(equalAnalysisPeriods({ from: '2026-03-07', through: '2026-03-10' }, '2026-03-12')).toEqual({
        days: 4,
        current: { from: '2026-03-07', through: '2026-03-10' },
        previous: { from: '2026-03-03', through: '2026-03-06' }
    });
    expect(equalAnalysisPeriods({ from: '2026-02-30', through: '2026-03-10' }, '2026-03-12')).toBeNull();
    expect(equalAnalysisPeriods({ from: '2026-01-01', through: '2026-02-01' }, '2026-03-12')).toBeNull();
});

it('selects the last completed calendar period and supports an anchored period still in progress', () => {
    expect(reportCalendarPeriod('week', undefined, '2026-11-25')).toEqual({ from: '2026-11-16', through: '2026-11-22' });
    expect(reportCalendarPeriod('week', '2026-11-25', '2026-11-25')).toEqual({ from: '2026-11-23', through: '2026-11-25' });
    expect(reportCalendarPeriod('month', undefined, '2024-03-01')).toEqual({ from: '2024-02-01', through: '2024-02-29' });
    expect(reportCalendarPeriod('month', '2026-11-30', '2026-11-25')).toBeNull();
});

it('keeps missing durations distinct from observed zero and composes both period totals and rankings', () => {
    const ranges = equalAnalysisPeriods({ from: '2026-11-22', through: '2026-11-24' }, '2026-11-25');
    const result = buildAnalysisPeriodResult({
        person_activity: [
            ['2026-11-20', 'person_a', 1, 60, 0], ['2026-11-22', 'person_a', 1, 20, 0],
            ['2026-11-22', 'person_b', 1, null, 1], ['2026-11-24', 'person_c', 1, 35, 0],
            ['2026-11-24', 'person_a', 0, 10, 0]
        ],
        play_timeline: [
            ['2026-11-20', 3, 1, 60, 0], ['2026-11-22', 0, 0, 20, 0],
            ['2026-11-22', 3, 2, 10, 1], ['2026-11-24', 2, 1, 35, 0]
        ],
        world_activity: [['2026-11-22', 'world_a', 1, 20], ['2026-11-24', 'world_a', 1, 35]]
    }, { suppressedRows: { person_activity: 1 } }, ranges, true);
    expect(result.current.play).toEqual({ activeDays: 2, roomEntries: 3, recordedMinutes: 65, incompleteEntries: 1 });
    expect(result.previous.play.recordedMinutes).toBe(60);
    expect(result.changes.map(({ personKey, changeInRecordedMinutes }) => [personKey, changeInRecordedMinutes]))
        .toEqual([['person_c', 35], ['person_a', -30], ['person_b', null]]);
    expect(result.topCompanions[0]).toMatchObject({ personKey: 'person_c' });
    expect(result.topWorlds).toEqual([{ worldKey: 'world_a', visits: 2, recordedMinutes: 55 }]);
    expect(result.coverage.suppressedRows.person_activity).toBe(1);
});
