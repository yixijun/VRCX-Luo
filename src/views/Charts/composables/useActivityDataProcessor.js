import { computed } from 'vue';

import dayjs from 'dayjs';

export function useActivityDataProcessor(
    activityData,
    activityDetailData,
    isDetailVisible,
    isSoloInstanceVisible,
    isNoFriendInstanceVisible,
    selectedDate
) {
    const totalOnlineTime = computed(() => {
        const day = dayjs.tz(selectedDate.value);
        const dayStart = day.startOf('day').valueOf();
        const dayEnd = day.endOf('day').valueOf() + 1;
        const intervals = activityData.value.map(({ joinTime, leaveTime }) => [
            Math.max(dayStart, joinTime.valueOf()),
            Math.min(dayEnd, leaveTime.valueOf())
        ]).filter(([start, end]) => end > start).sort(([startA], [startB]) => startA - startB);
        let total = 0;
        let countedThrough = dayStart;
        for (const [start, end] of intervals) {
            if (end <= countedThrough) continue;
            total += end - Math.max(start, countedThrough);
            countedThrough = end;
        }
        return total;
    });

    const filteredActivityDetailData = computed(() => {
        if (!isDetailVisible.value) {
            return [];
        }
        let result = [...activityDetailData.value];
        if (!isSoloInstanceVisible.value) {
            result = result.filter((arr) => arr.length > 1);
        }
        if (!isNoFriendInstanceVisible.value) {
            result = result.filter((arr) => {
                // solo instance
                if (arr.length === 1) {
                    return true;
                }
                return arr.some((item) => item.isFriend);
            });
        }
        return result;
    });

    return {
        totalOnlineTime,
        filteredActivityDetailData
    };
}
