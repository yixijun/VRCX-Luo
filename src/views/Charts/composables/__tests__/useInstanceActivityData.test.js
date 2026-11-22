import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { computed, ref } from 'vue';
import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import timezone from 'dayjs/plugin/timezone';
import isSameOrAfter from 'dayjs/plugin/isSameOrAfter';
import { useInstanceActivityData } from '../useInstanceActivityData';
import { useActivityDataProcessor } from '../useActivityDataProcessor';
import { useDateNavigation } from '../useDateNavigation';

const mocks = vi.hoisted(() => ({
    getInstanceActivity: vi.fn(),
    getDateOfInstanceActivity: vi.fn(),
    getWorldName: vi.fn()
}));

vi.mock('../../../../services/database', () => ({ database: mocks }));
vi.mock('../../../../shared/utils', () => ({ getWorldName: mocks.getWorldName }));

beforeAll(() => {
    dayjs.extend(utc);
    dayjs.extend(timezone);
    dayjs.extend(isSameOrAfter);
    dayjs.tz.setDefault('Asia/Shanghai');
});
afterAll(() => dayjs.tz.setDefault());

test('makes confirmed migrated visits selectable across midnight in the activity calendar', async () => {
    const event = {
        user_id: 'usr_owner',
        location: 'wrld_room:12',
        created_at: '2026-10-14T16:05:00.000Z',
        time: 600000,
        world_name: 'Archived room',
        migrated: true
    };
    const date = new Date('2026-10-14T00:00:00+08:00');
    mocks.getDateOfInstanceActivity.mockResolvedValue([
        ['2026-11-20T00:00:00.000Z', 60000], [event.created_at, event.time]
    ]);
    mocks.getInstanceActivity.mockResolvedValue({
        currentUserData: [event],
        detailData: new Map([[event.location, [event]]])
    });
    const source = useInstanceActivityData();
    const dateNav = useDateNavigation(source.allDateOfActivity, vi.fn());
    await source.getAllDateOfActivity();
    expect(dateNav.getDatePickerDisabledDate(new Date('2026-10-14T12:00:00.000Z'))).toBe(false);
    expect(source.allDateOfActivity.value).toEqual(new Set(['2026-10-14', '2026-10-15', '2026-11-20']));
    const selectedDate = ref(date);
    await source.getActivityData(selectedDate, ref({ id: event.user_id }), ref(new Map()), ref(new Set()));
    await source.getWorldNameData();
    expect(mocks.getInstanceActivity).toHaveBeenCalledWith(
        '2026-10-13T16:00:00.000Z', '2026-10-14T15:59:59.999Z'
    );
    expect(source.worldNameArray.value).toEqual(['Archived room']);
    expect(mocks.getWorldName).not.toHaveBeenCalled();

    const stats = useActivityDataProcessor(
        source.activityData, source.activityDetailData, ref(true), ref(true), ref(true), selectedDate
    );
    expect(stats.totalOnlineTime.value).toBe(300000);
});

test('counts a room still in progress, clips at local midnight, and counts overlaps only once', () => {
    const now = ref(new Date('2026-11-22T01:30:00+08:00').getTime());
    const date = ref(new Date('2026-11-22T00:00:00+08:00'));
    const currentRoom = ref({
        user_id: 'usr_owner',
        location: 'wrld_room:12',
        joinedAt: new Date('2026-11-21T23:30:00+08:00').getTime(),
        world_name: 'Current room'
    });
    const source = useInstanceActivityData(currentRoom, now);
    const currentActivity = source.getCurrentActivity(date);
    const recordedActivity = {
        joinTime: dayjs('2026-11-22T00:00:00+08:00'),
        leaveTime: dayjs('2026-11-22T00:30:00+08:00')
    };
    const data = computed(() => [recordedActivity, ...(currentActivity.value ? [currentActivity.value] : [])]);
    const stats = useActivityDataProcessor(data, ref([]), ref(true), ref(true), ref(true), date);
    expect(source.allDateOfActivity.value).toEqual(new Set(['2026-11-21', '2026-11-22']));
    expect(stats.totalOnlineTime.value).toBe(5400000);
    now.value += 60000;
    expect(stats.totalOnlineTime.value).toBe(5460000);
    date.value = new Date('2026-11-21T00:00:00+08:00');
    expect(stats.totalOnlineTime.value).toBe(1800000);
    currentRoom.value = null;
    expect(stats.totalOnlineTime.value).toBe(0);
});
