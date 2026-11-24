import { defineStore } from 'pinia';
import {
    computed,
    onScopeDispose,
    reactive,
    ref,
    shallowRef,
    watch
} from 'vue';
import * as workerTimers from 'worker-timers';
import { watchState } from '../services/watchState';
import {
    chatboxDeviceFields,
    formatChatboxDeviceInfo,
    formatChatboxDeviceSummary
} from './chatboxDeviceInfo';
import { useGameStore } from './game';
import { useGameLogStore } from './gameLog';

export const chatboxLimit = 144;
export const chatboxLineLimit = 9;
export const defaultOscPort = 9000;
const maxTimerSeconds = Math.floor(2_147_483_647 / 1000);
const deviceReadTimeout = 4000;

export function isOscPortValid(port) {
    return Number.isInteger(port) && port >= 1 && port <= 65535;
}

export function isRotationIntervalValid(seconds) {
    return Number.isSafeInteger(seconds) && seconds > 0;
}

export function normalizeChatboxText(text) {
    return text.replace(/\r\n|[\r\v\f\u0085\u2028\u2029]/g, '\n').trim();
}

export function isChatboxTextValid(text) {
    return (
        text.length > 0 &&
        text.length <= chatboxLimit &&
        !text.includes('\0') &&
        text.split('\n').length <= chatboxLineLimit
    );
}

function shortenTitle(title) {
    const line = normalizeChatboxText(title)
        .replace(/\s+/g, ' ')
        .replaceAll('\0', '');
    if (line.length <= chatboxLimit) return line;
    let end = chatboxLimit - 1;
    const lastUnit = line.charCodeAt(end - 1);
    if (lastUnit >= 0xd800 && lastUnit <= 0xdbff) end--;
    return `${line.slice(0, end).trimEnd()}…`;
}

function createBroadcastSchedule(canSend, send) {
    const running = ref(false);
    let active = null;
    let timer = null;

    function clearTimer() {
        if (timer !== null) workerTimers.clearTimeout(timer);
        timer = null;
    }

    function schedule(config, remaining = config.interval) {
        clearTimer();
        const seconds = Math.min(remaining, maxTimerSeconds);
        const scheduled = workerTimers.setTimeout(() => {
            if (active !== config || timer !== scheduled) return;
            timer = null;
            // Split intervals that exceed the browser timer's range.
            if (remaining > seconds) schedule(config, remaining - seconds);
            else tick(config);
        }, seconds * 1000);
        timer = scheduled;
    }

    function tick(config) {
        schedule(config);
        if (config.inFlight || !canSend()) return;
        config.inFlight = true;
        const revision = config.revision;
        const isCurrent = () =>
            active === config && config.revision === revision;
        void send(config, isCurrent).finally(() => (config.inFlight = false));
    }

    function start(config) {
        if (running.value) return;
        active = { ...config, inFlight: false, revision: 0 };
        running.value = true;
        tick(active);
    }

    function stop() {
        active = null;
        running.value = false;
        clearTimer();
    }

    function postpone() {
        if (!active) return;
        active.revision++;
        schedule(active);
    }

    return { running, start, stop, postpone };
}

export const useChatboxStore = defineStore('Chatbox', () => {
    const game = useGameStore();
    const gameLog = useGameLogStore();
    const port = ref(defaultOscPort);
    const notify = ref(false);
    const appendDeviceInfo = ref(false);
    const sendingPacket = ref(false);
    const manualPending = ref(false);
    const sending = computed(() => sendingPacket.value || manualPending.value);
    const result = ref('');
    const deviceBroadcastResult = ref('');
    const deviceFields = reactive(
        Object.fromEntries(chatboxDeviceFields.map((field) => [field, true]))
    );
    const selectedDeviceFields = computed(() =>
        chatboxDeviceFields.filter((field) => deviceFields[field])
    );
    const hasDeviceFields = computed(
        () => selectedDeviceFields.value.length > 0
    );
    const deviceSample = shallowRef();
    const devicePreview = computed(() =>
        deviceSample.value === undefined || !hasDeviceFields.value
            ? null
            : formatChatboxDeviceInfo(
                  selectDeviceInfo(deviceSample.value),
                  chatboxLimit
              )
    );
    let deviceRequest;
    let gameRevision = 0;
    const statusRotation = createBroadcastSchedule(
        canSendAutomatically,
        rotateStatus
    );
    const deviceBroadcast = createBroadcastSchedule(
        canSendAutomatically,
        broadcastDeviceInfo
    );

    function canSendAutomatically() {
        return !sending.value && canSendPacket();
    }

    function canSendPacket() {
        return (
            game.isGameRunning &&
            watchState.isLoggedIn &&
            isOscPortValid(port.value)
        );
    }

    async function sendPacket(message, sound, status = result) {
        if (
            sendingPacket.value ||
            !canSendPacket() ||
            !isChatboxTextValid(message)
        ) {
            return false;
        }
        sendingPacket.value = true;
        try {
            const sent = await AppApi.SendVrchatChatbox(
                message,
                port.value,
                sound
            );
            if (game.isGameRunning && watchState.isLoggedIn)
                status.value = sent ? 'sent' : 'failed';
            return sent;
        } catch {
            if (game.isGameRunning && watchState.isLoggedIn)
                status.value = 'failed';
            return false;
        } finally {
            sendingPacket.value = false;
        }
    }

    async function sendMessage(text, { includeDeviceInfo = true } = {}) {
        const message = normalizeChatboxText(text);
        if (sending.value || !canSendPacket() || !isChatboxTextValid(message))
            return false;
        manualPending.value = true;
        const revision = gameRevision;
        try {
            const sample =
                includeDeviceInfo &&
                appendDeviceInfo.value &&
                canAppendDeviceInfo(message)
                    ? await readDeviceInfo()
                    : null;
            if (revision !== gameRevision) return false;
            const sent = await sendPacket(
                appendDeviceSummary(message, sample),
                notify.value
            );
            if (sent) {
                statusRotation.postpone();
                deviceBroadcast.postpone();
            }
            return sent;
        } finally {
            manualPending.value = false;
        }
    }

    function readDeviceInfo() {
        if (!deviceRequest) {
            let timeout;
            const deadline = new Promise((resolve) => {
                timeout = workerTimers.setTimeout(() => {
                    timeout = null;
                    resolve(null);
                }, deviceReadTimeout);
            });
            const sample = Promise.resolve()
                .then(() => AppApi.GetChatboxDeviceInfo())
                .then((json) => JSON.parse(json));
            deviceRequest = Promise.race([sample, deadline])
                .catch(() => null)
                .then((info) => {
                    deviceSample.value = info;
                    return info;
                })
                .finally(() => {
                    if (timeout !== null) workerTimers.clearTimeout(timeout);
                    deviceRequest = undefined;
                });
        }
        return deviceRequest;
    }

    function canAppendDeviceInfo(message) {
        return (
            hasDeviceFields.value &&
            message.length + 1 < chatboxLimit &&
            message.split('\n').length < chatboxLineLimit
        );
    }

    function selectDeviceInfo(info) {
        return (
            info &&
            Object.fromEntries(
                selectedDeviceFields.value.map((field) => [field, info[field]])
            )
        );
    }

    function appendDeviceSummary(message, info = deviceSample.value) {
        if (!canAppendDeviceInfo(message)) return message;
        const summary = formatChatboxDeviceSummary(
            selectDeviceInfo(info),
            chatboxLimit - message.length - 1
        );
        return summary
            ? message
                ? `${message}\n${summary}`
                : summary
            : message;
    }

    async function rotateStatus(config, isCurrent) {
        const playing = gameLog.nowPlaying;
        const title =
            config.titlePrefix &&
            playing.playing &&
            !playing.paused &&
            playing.videoName
                ? shortenTitle(`${config.titlePrefix}${playing.videoName}`)
                : '';
        const messages = title ? [...config.messages, title] : config.messages;
        if (!messages.length) return;
        const index = config.index % messages.length;
        let message = messages[index];
        if (appendDeviceInfo.value && canAppendDeviceInfo(message)) {
            const sample = await readDeviceInfo();
            if (appendDeviceInfo.value)
                message = appendDeviceSummary(message, sample);
        }
        if (!isCurrent() || !canSendAutomatically()) return;
        if (await sendPacket(message, false))
            config.index = (index + 1) % messages.length;
    }

    async function broadcastDeviceInfo(_config, isCurrent) {
        if (!hasDeviceFields.value) return;
        const sample = await readDeviceInfo();
        if (!isCurrent() || !canSendAutomatically() || !hasDeviceFields.value)
            return;
        const message = formatChatboxDeviceInfo(
            selectDeviceInfo(sample),
            chatboxLimit
        );
        if (message) await sendPacket(message, false, deviceBroadcastResult);
        else deviceBroadcastResult.value = 'device_unavailable';
    }

    function startRotation(messages, interval, titlePrefix) {
        if (
            !canSendPacket() ||
            !isRotationIntervalValid(interval) ||
            (!messages.length && !titlePrefix) ||
            !messages.every(isChatboxTextValid)
        )
            return;
        statusRotation.start({
            messages: [...messages],
            titlePrefix,
            interval,
            index: 0
        });
    }

    function startDeviceBroadcast(interval) {
        if (
            !deviceBroadcast.running.value &&
            hasDeviceFields.value &&
            canSendPacket() &&
            isRotationIntervalValid(interval)
        ) {
            deviceBroadcastResult.value = '';
            deviceBroadcast.start({ interval });
        }
    }

    function stopBroadcasts() {
        statusRotation.stop();
        deviceBroadcast.stop();
    }

    watch(
        [() => game.isGameRunning, () => watchState.isLoggedIn],
        ([inGame, loggedIn]) => {
            if (inGame && loggedIn) return;
            gameRevision++;
            stopBroadcasts();
            result.value = '';
        },
        { flush: 'sync' }
    );
    onScopeDispose(stopBroadcasts);

    return {
        port,
        notify,
        running: statusRotation.running,
        deviceBroadcastRunning: deviceBroadcast.running,
        appendDeviceInfo,
        sending,
        result,
        deviceBroadcastResult,
        deviceFields,
        hasDeviceFields,
        devicePreview,
        readDeviceInfo,
        sendMessage,
        startRotation,
        stopRotation: statusRotation.stop,
        startDeviceBroadcast,
        stopDeviceBroadcast: deviceBroadcast.stop
    };
});
