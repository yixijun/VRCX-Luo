<template>
    <div id="chart" class="x-container">
        <div ref="instanceActivityRef" class="pt-12">
            <BackToTop :target="instanceActivityRef" :right="30" :bottom="30" :teleport="false" />
            <div class="options-container flex items-center justify-between mt-0">
                <div class="flex items-center justify-between">
                    <span class="shrink-0">{{ t('view.charts.instance_activity.header') }}</span>
                    <HoverCard>
                        <HoverCardTrigger as-child>
                            <Info class="ml-1 text-xs opacity-70" />
                        </HoverCardTrigger>
                        <HoverCardContent side="bottom" align="start" class="w-75">
                            <div>
                                <div class="mb-1.5 text-xs">
                                    {{ t('view.charts.instance_activity.tips.online_time') }}
                                </div>
                                <div class="mb-1.5 text-xs">
                                    {{ t('view.charts.instance_activity.tips.click_Y_axis') }}
                                </div>
                                <div class="mb-1.5 text-xs flex items-center mt-2">
                                    {{ t('view.charts.instance_activity.tips.click_instance_name') }}
                                </div>
                            </div>
                        </HoverCardContent>
                    </HoverCard>
                </div>

                <div class="flex flex-wrap items-center justify-end gap-y-2">
                    <TooltipWrapper :content="t('view.charts.instance_activity.refresh')" side="top">
                        <Button class="rounded-full mr-1.5" size="icon" variant="ghost" :disabled="isLoading" @click="reloadData()">
                            <RefreshCcw />
                        </Button>
                    </TooltipWrapper>

                    <Popover>
                        <PopoverTrigger asChild>
                            <div>
                                <TooltipWrapper
                                    :content="t('view.charts.instance_activity.settings.header')"
                                    side="top">
                                    <Button class="rounded-full mr-1.5" size="icon" variant="ghost">
                                        <Settings />
                                    </Button>
                                </TooltipWrapper>
                            </div>
                        </PopoverTrigger>
                        <PopoverContent side="bottom" class="w-62.5">
                            <div>
                                <div class="flex items-center justify-between px-0.5 h-[30px]">
                                    <span class="shrink-0">{{
                                        t('view.charts.instance_activity.settings.bar_width')
                                    }}</span>
                                    <div class="w-40 ml-5">
                                        <Slider
                                            v-model="barWidthDraftValue"
                                            :max="50"
                                            :min="1"
                                            @valueCommit="handleBarWidthCommit"></Slider>
                                    </div>
                                </div>
                                <div class="flex items-center justify-between px-0.5 h-[30px]">
                                    <span class="shrink-0">{{
                                        t('view.charts.instance_activity.settings.show_detail')
                                    }}</span>
                                    <Switch
                                        v-model="isDetailVisible"
                                        @update:modelValue="
                                            (value) =>
                                                changeIsDetailInstanceVisible(value, () => handleSettingsChange())
                                        " />
                                </div>
                                <div v-if="isDetailVisible" class="flex items-center justify-between px-0.5 h-[30px]">
                                    <span class="shrink-0">{{
                                        t('view.charts.instance_activity.settings.show_solo_instance')
                                    }}</span>
                                    <Switch
                                        v-model="isSoloInstanceVisible"
                                        @update:modelValue="
                                            (value) => changeIsSoloInstanceVisible(value, () => handleSettingsChange())
                                        " />
                                </div>
                                <div v-if="isDetailVisible" class="flex items-center justify-between px-0.5 h-[30px]">
                                    <span class="shrink-0">{{
                                        t('view.charts.instance_activity.settings.show_no_friend_instance')
                                    }}</span>
                                    <Switch
                                        v-model="isNoFriendInstanceVisible"
                                        @update:modelValue="
                                            (value) =>
                                                changeIsNoFriendInstanceVisible(value, () => handleSettingsChange())
                                        " />
                                </div>
                            </div>
                        </PopoverContent>
                    </Popover>
                    <ButtonGroup class="mr-2">
                        <TooltipWrapper :content="t('view.charts.instance_activity.previous_day')" side="top">
                            <Button
                                variant="ghost"
                                size="icon-sm"
                                :disabled="isLoading || isPrevDayBtnDisabled"
                                @click="changeSelectedDateFromBtn(false)">
                                <ArrowLeft />
                            </Button>
                        </TooltipWrapper>
                        <TooltipWrapper :content="t('view.charts.instance_activity.next_day')" side="top">
                            <Button
                                variant="ghost"
                                size="icon-sm"
                                :disabled="isLoading || isNextDayBtnDisabled"
                                @click="changeSelectedDateFromBtn(true)">
                                <ArrowRight />
                            </Button>
                        </TooltipWrapper>
                    </ButtonGroup>
                    <Popover v-model:open="isDatePickerOpen">
                        <PopoverTrigger asChild>
                            <div>
                                <Button
                                    variant="outline"
                                    class="w-50 justify-start text-left font-normal"
                                    :disabled="isLoading">
                                    <CalendarIcon class="mr-2 h-4 w-4" />
                                    {{ dayjs(selectedDate).format('YYYY-MM-DD') }}
                                </Button>
                            </div>
                        </PopoverTrigger>
                        <PopoverContent class="w-auto p-0" align="end">
                            <Calendar
                                :model-value="calendarModelValue"
                                :default-placeholder="calendarModelValue"
                                :is-date-disabled="isCalendarDateDisabled"
                                :prevent-deselect="true"
                                :week-starts-on="weekStartsOn"
                                initial-focus
                                @update:modelValue="handleCalendarModelUpdate" />
                        </PopoverContent>
                    </Popover>
                </div>
            </div>
            <div class="flex justify-center text-center">
                <div class="text-center">
                    <div class="text-sm text-muted-foreground">
                        {{ t('view.charts.instance_activity.online_time') }}
                    </div>
                        <div v-if="isSelectedDateLoaded" class="text-2xl font-semibold">
                        {{ timeToText(totalOnlineTime, true) }}
                    </div>
                        <div v-else class="text-2xl font-semibold">—</div>
                </div>
            </div>

            <div ref="activityChartRef" :class="{ invisible: !isSelectedDateLoaded }" style="width: 100%"></div>
            <p v-if="loadFailed" class="mt-6 text-center text-sm text-destructive">
                {{ t('view.charts.instance_activity.load_failed') }}
            </p>
            <div v-else-if="!isLoading && activityData.length === 0" class="flex items-center justify-center mt-[100px]">
                <DataTableEmpty type="nodata" />
            </div>

            <transition name="el-fade-in-linear">
                <div
                    v-show="isSelectedDateLoaded && isDetailVisible && !isLoading && activityData.length !== 0"
                    class="px-[400px] transition-[top] duration-300 ease-in-out">
                    <div class="flex items-center">
                        <Separator class="flex-1" />
                        <span class="px-2 text-muted-foreground">·</span>
                        <Separator class="flex-1" />
                    </div>
                </div>
            </transition>
            <template v-if="isSelectedDateLoaded && isDetailVisible && activityData.length !== 0">
                <InstanceActivityDetail
                    v-for="arr in filteredActivityDetailData"
                    :key="`${arr[0].location}:${arr[0].created_at}`"
                    ref="activityDetailChartRef"
                    :activity-detail-data="arr"
                    :legacy="arr.some((entry) => entry.migrated)"
                    :bar-width="barWidth" />
            </template>
        </div>
    </div>
</template>

<script setup>
    defineOptions({ name: 'ChartsInstance' });

    import { computed, nextTick, onBeforeMount, onBeforeUnmount, onMounted, ref, watch } from 'vue';
    import { ArrowLeft, ArrowRight, Calendar as CalendarIcon, Info, RefreshCcw, Settings } from 'lucide-vue-next';
    import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card';
    import { fromDate, getLocalTimeZone } from '@internationalized/date';
    import { Button } from '@/components/ui/button';
    import { ButtonGroup } from '@/components/ui/button-group';
    import { Calendar } from '@/components/ui/calendar';
    import { DataTableEmpty } from '@/components/ui/data-table';
    import { Separator } from '@/components/ui/separator';
    import { storeToRefs } from 'pinia';
    import { toDate } from 'reka-ui/date';
    import { useI18n } from 'vue-i18n';
    import { useIntervalFn, useNow } from '@vueuse/core';

    import BackToTop from '@/components/BackToTop.vue';
    import dayjs from 'dayjs';

    import { Popover, PopoverContent, PopoverTrigger } from '../../../components/ui/popover';
    import { useAppearanceSettingsStore, useFriendStore, useUserStore } from '../../../stores';
    import { useGameStore } from '../../../stores/game';
    import { useLocationStore } from '../../../stores/location';
    import { accountHub } from '../../../services/accountHub';
    import gameLogService from '../../../services/gameLog';
    import { getCurrentRoomVisit } from '../../../services/database/gameLogRoomActivity';
    import { parseLocation, timeToText } from '../../../shared/utils';
    import { Slider } from '../../../components/ui/slider';
    import { Switch } from '../../../components/ui/switch';
    import { useActivityDataProcessor } from '../composables/useActivityDataProcessor';
    import { useChartHelpers } from '../composables/useChartHelpers';
    import { useDateNavigation } from '../composables/useDateNavigation';
    import { useInstanceActivityData } from '../composables/useInstanceActivityData';
    import { useInstanceActivitySettings } from '../composables/useInstanceActivitySettings';
    import { useIntersectionObserver } from '../composables/useIntersectionObserver';

    import InstanceActivityDetail from './InstanceActivityDetail.vue';
    import InstanceActivityTooltip from './InstanceActivityTooltip.jsx';

    import * as echarts from 'echarts';
    import { renderToHtml } from '@/lib/utils';

    const appearanceSettingsStore = useAppearanceSettingsStore();
    const friendStore = useFriendStore();
    const { friends, allFavoriteFriendIds } = storeToRefs(friendStore);
    const { currentUser } = storeToRefs(useUserStore());
    const { isGameRunning } = storeToRefs(useGameStore());
    const { lastLocation, isLeavingInstance } = storeToRefs(useLocationStore());
    const { t } = useI18n();
    const { isDarkMode, dtHour12, weekStartsOn } = storeToRefs(appearanceSettingsStore);

    const instanceActivityRef = ref(null);

    const {
        barWidth,
        isDetailVisible,
        isSoloInstanceVisible,
        isNoFriendInstanceVisible,
        initializeSettings,
        changeBarWidth,
        changeIsDetailInstanceVisible,
        changeIsSoloInstanceVisible,
        changeIsNoFriendInstanceVisible,
        handleChangeSettings
    } = useInstanceActivitySettings();
    const barWidthDraft = ref(barWidth.value);
    const barWidthDraftValue = computed({
        get: () => [barWidthDraft.value],
        set: (value) => {
            const next = value?.[0];
            if (typeof next === 'number') {
                barWidthDraft.value = next;
            }
        }
    });

    /**
     *
     * @param value
     */
    function handleBarWidthCommit(value) {
        changeBarWidth(value?.[0] ?? barWidthDraft.value, () => handleEchartsRerender());
    }

    watch(
        () => barWidth.value,
        (value) => {
            barWidthDraft.value = value;
        }
    );

    const currentRoom = ref(null);
    const now = useNow({ scheduler: (callback) => useIntervalFn(callback, 1000) });
    const {
        activityData: recordedActivityData,
        activityDetailData,
        allDateOfActivity,
        worldNameArray: recordedWorldNames,
        getAllDateOfActivity,
        getCurrentActivity,
        getWorldNameData,
        getActivityData
    } = useInstanceActivityData(currentRoom, now);

    let echartsInstance = null;
    const resizeObserver = ref(null);
    const { handleIntersectionObserver } = useIntersectionObserver();
    const isLoading = ref(true);
    const loadFailed = ref(false);
    const loadedDate = ref(null);
    let disposed = false;
    let reloading = false;
    let reloadPending = false;

    let reloadData;
    const {
        selectedDate,
        isNextDayBtnDisabled,
        isPrevDayBtnDisabled,
        changeSelectedDateFromBtn,
        getDatePickerDisabledDate
    } = useDateNavigation(allDateOfActivity, () => reloadData());

    const isSelectedDateLoaded = computed(() => loadedDate.value === selectedDate.value.getTime());
    const currentActivity = getCurrentActivity(selectedDate);
    const activityData = computed(() => currentActivity.value
        ? [...recordedActivityData.value, currentActivity.value]
        : recordedActivityData.value);
    const worldNameArray = computed(() => currentActivity.value
        ? [...recordedWorldNames.value, currentActivity.value.world_name || t('side_panel.unknown_world')]
        : recordedWorldNames.value);

    watch(currentActivity, (activity, previous) => {
        if (!echartsInstance || isLoading.value) return;
        if (activity?.id !== previous?.id) {
            initEcharts();
        } else if (activity) {
            const chartData = getChartData();
            echartsInstance.setOption({ series: [{ data: chartData.offsets }, { data: chartData.durations }] });
        }
    });

    const isDatePickerOpen = ref(false);
    const calendarTimeZone = getLocalTimeZone();

    const calendarModelValue = computed(() => {
        // Keep the rest of the feature using JS Date; adapt to Calendar's DateValue model.
        return fromDate(selectedDate.value ?? new Date(), calendarTimeZone);
    });

    /**
     *
     * @param dateValue
     */
    function isCalendarDateDisabled(dateValue) {
        try {
            return getDatePickerDisabledDate(toDate(dateValue, calendarTimeZone));
        } catch {
            return true;
        }
    }

    /**
     *
     * @param dateValue
     */
    function handleCalendarModelUpdate(dateValue) {
        if (!dateValue) return;
        selectedDate.value = toDate(dateValue, calendarTimeZone);
        isDatePickerOpen.value = false;
        reloadData();
    }

    const activityChartRef = ref(null);
    const activityDetailChartRef = ref(null);

    const { totalOnlineTime, filteredActivityDetailData } = useActivityDataProcessor(
        activityData,
        activityDetailData,
        isDetailVisible,
        isSoloInstanceVisible,
        isNoFriendInstanceVisible,
        selectedDate
    );

    const { isDetailDataFiltered, findMatchingDetailData, generateYAxisLabel } = useChartHelpers();

    watch(
        () => isDarkMode.value,
        () => {
            if (echartsInstance) {
                echartsInstance.dispose();
                echartsInstance = null;
                initEcharts();
            }
        }
    );

    watch(
        () => dtHour12.value,
        () => {
            if (echartsInstance) {
                initEcharts();
            }
        }
    );

    // onActivated(() => {
    //     // first time also call activated
    //     if (echartsInstance) {
    //         reloadData();
    //     }
    // });

    // onDeactivated(() => {
    //     // prevent resize animation when switch tab
    //     if (resizeObserver.value) {
    //         resizeObserver.value.disconnect();
    //     }
    // });

    onBeforeMount(() => {
        initializeSettings();
    });

    onMounted(() => reloadData());

    watch([
        isGameRunning,
        isLeavingInstance,
        () => lastLocation.value.date,
        () => lastLocation.value.playerList.get(currentUser.value.id)?.joinTime
    ], () => reloadData());

    onBeforeUnmount(() => {
        disposed = true;
        if (resizeObserver.value) {
            resizeObserver.value.disconnect();
            resizeObserver.value = null;
        }
        if (echartsInstance) {
            echartsInstance.dispose();
            echartsInstance = null;
        }
    });

    async function refreshCurrentRoom() {
        const primary = accountHub.primarySession;
        if (!isGameRunning.value || !primary?.databaseScope || primary.userId !== currentUser.value.id) {
            currentRoom.value = null;
            return;
        }
        const room = await gameLogService.getCurrentRoomLogs(primary.databaseScope, primary.userId, { processedOnly: false });
        if (disposed) return;
        currentRoom.value = isGameRunning.value && accountHub.primarySession === primary
            ? getCurrentRoomVisit(room, primary.userId)
            : null;
    }

    reloadData = async function () {
        if (disposed) return;
        if (reloading) {
            reloadPending = true;
            return;
        }
        reloading = true;
        isLoading.value = true;
        loadFailed.value = false;
        try {
            await refreshCurrentRoom();
            if (disposed) return;
            await getAllDateOfActivity();
            if (disposed) return;
            await getActivityData(selectedDate, currentUser, friends, allFavoriteFriendIds, () => {
                if (!disposed) handleIntersectionObserver(activityDetailChartRef);
            });
            if (disposed) return;
            await getWorldNameData(t('side_panel.unknown_world'));
            loadedDate.value = selectedDate.value.getTime();
            await nextTick();
            if (!disposed) initEcharts();
        } catch (error) {
            loadFailed.value = true;
            console.error('Error in reloadData:', error);
        } finally {
            reloading = false;
            isLoading.value = false;
            if (reloadPending) {
                reloadPending = false;
                void reloadData();
            }
        }
    };

    /**
     *
     * @param params
     */
    function handleYAxisLabelClick(params) {
        const targetActivity = activityData.value[params?.dataIndex];
        if (!targetActivity) {
            console.error('handleClickYAxisLabel failed, no activity data found for index:', params?.dataIndex);
            return;
        }
        if (targetActivity.inProgress) return;

        const detailDataIdx = filteredActivityDetailData.value.findIndex((arr) => {
            const sameLocation = arr[0]?.location === targetActivity.location;
            const sameJoinTime = arr
                .find((item) => item.user_id === currentUser.value.id)
                ?.joinTime.isSame(targetActivity.joinTime);
            return sameLocation && sameJoinTime;
        });

        if (detailDataIdx === -1) {
            console.error(
                "handleClickYAxisLabel failed, likely current user wasn't in this instance or chart is filtered out.",
                params
            );
            return;
        }

        if (activityDetailChartRef.value && activityDetailChartRef.value[detailDataIdx]) {
            activityDetailChartRef.value[detailDataIdx].$el.scrollIntoView({
                behavior: 'smooth',
                block: 'start'
            });
        } else {
            console.error('handleClickYAxisLabel failed, chart ref not found at index:', detailDataIdx);
        }
    }

    /**
     *
     */
    function getYAxisData() {
        return worldNameArray.value.map((worldName, index) => {
            const activityItem = activityData.value[index];
            if (!activityItem) return worldName;

            const detailData = findMatchingDetailData(activityItem, activityDetailData.value, currentUser.value);
            if (!detailData) return worldName;

            const shouldFilter =
                isDetailVisible.value &&
                isDetailDataFiltered(detailData, isSoloInstanceVisible.value, isNoFriendInstanceVisible.value);

            return generateYAxisLabel(worldName, shouldFilter);
        });
    }

    /**
     *
     */
    function initEcharts() {
        const chartsHeight = activityData.value.length * (barWidth.value + 10) + 200;
        const chartDom = activityChartRef.value;

        const afterInit = () => {
            if (!echartsInstance) {
                console.error('ECharts instance not initialized');
                return;
            }

            echartsInstance.resize({
                height: chartsHeight,
                animation: {
                    duration: 300
                }
            });

            const handleClickYAxisLabel = handleYAxisLabelClick;

            echartsInstance.off('click');

            if (activityData.value.length && worldNameArray.value.length) {
                const options = getNewOption();
                echartsInstance.clear();
                echartsInstance.setOption(options, { notMerge: true });
                echartsInstance.on('click', 'yAxis', handleClickYAxisLabel);
            } else {
                echartsInstance.clear();
            }
        };

        const initEchartsInstance = () => {
            echartsInstance = echarts.init(chartDom, `${isDarkMode.value ? 'dark' : null}`, {
                height: chartsHeight
            });
            resizeObserver.value = new ResizeObserver((entries) => {
                for (const entry of entries) {
                    echartsInstance.resize({
                        width: entry.contentRect.width,
                        animation: {
                            duration: 300
                        }
                    });
                }
            });
            resizeObserver.value.observe(chartDom);
        };

        if (!echartsInstance) {
            initEchartsInstance();
        }
        afterInit();
    }

    function getChartData() {
        const date = dayjs.tz(selectedDate.value);
        const dayStart = date.startOf('day').valueOf();
        const dayEnd = date.endOf('day').valueOf() + 1;
        const offsets = [];
        const durations = [];
        for (const item of activityData.value) {
            const start = Math.max(dayStart, item.joinTime.valueOf());
            offsets.push(start - dayStart);
            durations.push(Math.max(0, Math.min(dayEnd, item.leaveTime.valueOf()) - start));
        }
        return { offsets, durations, dayStart, dayEnd };
    }

    /**
     *
     */
    function getNewOption() {
        const { offsets, durations, dayStart, dayEnd } = getChartData();
        // FIXME(kube): this is a bandaid to make the formater shut up
        // this should be looked at by someone with more experience
        const getTooltip = (params) => {
            const activityDataArray = activityData.value;
            const param = params[1];

            if (!activityDataArray || !activityDataArray[param.dataIndex]) {
                return '';
            }

            const instanceData = activityDataArray[param.dataIndex];
            const format = dtHour12.value ? 'hh:mm:ss A' : 'HH:mm:ss';

            const location = parseLocation(instanceData.location);

            let name = param.name;
            // jank: remove axis label rich text formatting
            name = name.endsWith('}') ? name.slice(0, -1) : name;
            name = name.replaceAll('{filtered|', '').replaceAll('{normal|', '');

            return renderToHtml(
                InstanceActivityTooltip({
                    color: param.color,
                    displayName: `${name} #${location.instanceName}`,
                    icon: location.accessTypeName,
                    joinTime: dayjs(instanceData.joinTime).format(format),
                    leaveTime: dayjs(instanceData.leaveTime).format(format),
                    duration: timeToText(param.data, true)
                })
            );
        };

        const format = dtHour12.value ? 'hh:mm A' : 'HH:mm';

        const echartsOption = {
            tooltip: {
                trigger: 'axis',
                axisPointer: {
                    type: 'shadow'
                },
                formatter: getTooltip
            },
            grid: {
                top: 50,
                left: 160,
                right: 90
            },
            yAxis: {
                type: 'category',
                axisLabel: {
                    interval: 0,
                    rich: {
                        filtered: {
                            opacity: 0.4
                        },
                        normal: {
                            opacity: 1
                        }
                    }
                },
                inverse: true,
                data: getYAxisData(),
                triggerEvent: true
            },
            xAxis: {
                type: 'value',
                min: 0,
                max: dayEnd - dayStart,
                // axisLabel interval 3hr
                interval: 3 * 60 * 60 * 1000,
                axisLine: { show: true },
                axisLabel: {
                    formatter: (value) => dayjs(dayStart + value).tz().format(format)
                },
                splitLine: { lineStyle: { type: 'dashed' } }
            },
            series: [
                {
                    name: 'Placeholder',
                    type: 'bar',
                    stack: 'Total',
                    itemStyle: {
                        borderColor: 'transparent',
                        color: 'transparent'
                    },
                    emphasis: {
                        itemStyle: {
                            borderColor: 'transparent',
                            color: 'transparent'
                        }
                    },
                    data: offsets
                },
                {
                    name: 'Time',
                    type: 'bar',
                    stack: 'Total',
                    colorBy: 'data',
                    barWidth: barWidth.value,
                    emphasis: {
                        focus: 'self'
                    },
                    itemStyle: {
                        borderRadius: 2,
                        shadowBlur: 2,
                        shadowOffsetX: 0.7,
                        shadowOffsetY: 0.5
                    },
                    data: durations
                }
            ],
            backgroundColor: 'transparent'
        };
        return echartsOption;
    }

    /**
     *
     */
    function handleEchartsRerender() {
        initEcharts();
        handleSettingsChange();
    }
    /**
     *
     */
    function handleSettingsChange() {
        handleChangeSettings(activityDetailChartRef);

        if (echartsInstance) {
            const newOptions = getNewOption();
            echartsInstance.setOption({
                yAxis: newOptions.yAxis
            });
        }

        nextTick(() => {
            handleIntersectionObserver(activityDetailChartRef);
        });
    }
</script>
