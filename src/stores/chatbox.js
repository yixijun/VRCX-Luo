import { defineStore } from 'pinia';
import { onScopeDispose, ref, watch } from 'vue';
import * as workerTimers from 'worker-timers';
import { watchState } from '../services/watchState';
import { formatChatboxDeviceInfo } from './chatboxDeviceInfo';
import { useGameStore } from './game';
import { useGameLogStore } from './gameLog';

export const chatboxLimit = 144;
export const chatboxLineLimit = 9;
export const defaultOscPort = 9000;
const maxTimerSeconds = Math.floor(2_147_483_647 / 1000);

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

export const useChatboxStore = defineStore('Chatbox', () => {
    const game = useGameStore();
    const gameLog = useGameLogStore();
    const port = ref(defaultOscPort);
    const notify = ref(false);
    const running = ref(false);
    const sending = ref(false);
    const result = ref('');
    let rotation = null;
    let timer = null;
    let deviceRequest;

    function clearRotationTimer() {
        if (timer !== null) workerTimers.clearTimeout(timer);
        timer = null;
    }

    function stopRotation() {
        rotation = null;
        running.value = false;
        clearRotationTimer();
    }

    function scheduleNext(config, remaining = config.interval) {
        if (rotation !== config) return;
        clearRotationTimer();
        const seconds = Math.min(remaining, maxTimerSeconds);
        timer = workerTimers.setTimeout(() => {
            timer = null;
            // Longer intervals span multiple browser timers without wrapping to a short delay.
            if (remaining > seconds) scheduleNext(config, remaining - seconds);
            else void rotate(config);
        }, seconds * 1000);
    }

    async function sendPacket(message, sound) {
        if (
            sending.value ||
            !game.isGameRunning ||
            !watchState.isLoggedIn ||
            !isOscPortValid(port.value) ||
            !isChatboxTextValid(message)
        ) {
            return false;
        }
        sending.value = true;
        try {
            const sent = await AppApi.SendVrchatChatbox(
                message,
                port.value,
                sound
            );
            if (game.isGameRunning && watchState.isLoggedIn)
                result.value = sent ? 'sent' : 'failed';
            return sent;
        } catch {
            if (game.isGameRunning && watchState.isLoggedIn)
                result.value = 'failed';
            return false;
        } finally {
            sending.value = false;
        }
    }

    async function sendMessage(text) {
        const sent = await sendPacket(normalizeChatboxText(text), notify.value);
        if (sent && rotation) {
            rotation.manualRevision++;
            scheduleNext(rotation);
        }
        return sent;
    }

    function readDeviceMessage() {
        if (!deviceRequest) {
            deviceRequest = Promise.resolve()
                .then(() => AppApi.GetChatboxDeviceInfo())
                .then((json) =>
                    formatChatboxDeviceInfo(JSON.parse(json), chatboxLimit)
                )
                .catch(() => '')
                .finally(() => (deviceRequest = undefined));
        }
        return deviceRequest;
    }

    async function rotate(config) {
        if (rotation !== config) return;
        const playing = gameLog.nowPlaying;
        const title =
            config.titlePrefix &&
            playing.playing &&
            !playing.paused &&
            playing.videoName
                ? shortenTitle(`${config.titlePrefix}${playing.videoName}`)
                : '';
        const messages = [...config.messages];
        if (title) messages.push(title);
        if (config.includeDeviceInfo) messages.push(null);
        if (!sending.value && messages.length) {
            const index = config.index % messages.length;
            const manualRevision = config.manualRevision;
            const message = messages[index] ?? (await readDeviceMessage());
            if (rotation !== config || manualRevision !== config.manualRevision)
                return;
            if (!sending.value) {
                if (!message) result.value = 'device_unavailable';
                if (!message || (await sendPacket(message, false)))
                    config.index = (index + 1) % messages.length;
            }
        }
        scheduleNext(config);
    }

    function startRotation(
        messages,
        interval,
        titlePrefix,
        includeDeviceInfo = false
    ) {
        if (
            rotation ||
            sending.value ||
            !game.isGameRunning ||
            !watchState.isLoggedIn ||
            !isOscPortValid(port.value) ||
            !isRotationIntervalValid(interval) ||
            (!messages.length && !titlePrefix && !includeDeviceInfo) ||
            !messages.every(isChatboxTextValid)
        )
            return;
        rotation = {
            messages: [...messages],
            titlePrefix,
            includeDeviceInfo,
            interval,
            index: 0,
            manualRevision: 0
        };
        running.value = true;
        void rotate(rotation);
    }

    watch(
        [() => game.isGameRunning, () => watchState.isLoggedIn],
        ([inGame, loggedIn]) => {
            if (inGame && loggedIn) return;
            stopRotation();
            result.value = '';
        },
        { flush: 'sync' }
    );
    onScopeDispose(stopRotation);

    return {
        port,
        notify,
        running,
        sending,
        result,
        readDeviceMessage,
        sendMessage,
        startRotation,
        stopRotation
    };
});
