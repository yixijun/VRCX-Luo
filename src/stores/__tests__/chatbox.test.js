import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { watchState } from '../../services/watchState';
import { useGameStore } from '../game';
import { useGameLogStore } from '../gameLog';
import {
    chatboxDeviceFields,
    formatChatboxDeviceInfo
} from '../chatboxDeviceInfo';
import {
    isChatboxTextValid,
    normalizeChatboxText,
    useChatboxStore
} from '../chatbox';

vi.mock('../game', () => ({ useGameStore: vi.fn() }));
vi.mock('../gameLog', () => ({ useGameLogStore: vi.fn() }));
vi.mock('worker-timers', () => ({
    setTimeout: (callback, delay) => setTimeout(callback, delay),
    clearTimeout: (timer) => clearTimeout(timer)
}));

describe('Chatbox', () => {
    const send = vi.fn();
    const readDevice = vi.fn();
    let game;
    let gameLog;
    let chatbox;

    beforeEach(() => {
        vi.useFakeTimers();
        send.mockReset().mockResolvedValue(true);
        readDevice
            .mockReset()
            .mockResolvedValue(
                JSON.stringify({ cpuName: 'Test CPU', cpuLoad: 15 })
            );
        vi.stubGlobal('AppApi', {
            SendVrchatChatbox: send,
            GetChatboxDeviceInfo: readDevice
        });
        game = reactive({ isGameRunning: true });
        gameLog = reactive({ nowPlaying: {} });
        vi.mocked(useGameStore).mockReturnValue(game);
        vi.mocked(useGameLogStore).mockReturnValue(gameLog);
        watchState.isLoggedIn = true;
        setActivePinia(createPinia());
        chatbox = useChatboxStore();
    });

    afterEach(() => {
        chatbox.$dispose();
        watchState.isLoggedIn = false;
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('enforces the game state, message length and port when sending manually', async () => {
        chatbox.notify = true;
        await expect(chatbox.sendMessage(' 你好\r\n🙂 ')).resolves.toBe(true);
        expect(send).toHaveBeenCalledWith('你好\n🙂', 9000, true);
        await expect(chatbox.sendMessage('中'.repeat(145))).resolves.toBe(
            false
        );
        expect(
            isChatboxTextValid(normalizeChatboxText('a\n'.repeat(9) + 'b'))
        ).toBe(false);
        chatbox.port = 65536;
        await expect(chatbox.sendMessage('Bad port')).resolves.toBe(false);
        chatbox.port = 9000;
        game.isGameRunning = false;
        await expect(chatbox.sendMessage('Game closed')).resolves.toBe(false);
        expect(send).toHaveBeenCalledTimes(1);
    });

    it('rotates status messages and a current title silently, then stops on logout', async () => {
        chatbox.notify = true;
        gameLog.nowPlaying = { playing: true, videoName: 'World song' };
        chatbox.startRotation(['First', 'Second'], 15, 'Playing · ');
        await vi.advanceTimersByTimeAsync(30_000);

        expect(send.mock.calls).toEqual([
            ['First', 9000, false],
            ['Second', 9000, false],
            ['Playing · World song', 9000, false]
        ]);
        expect(readDevice).not.toHaveBeenCalled();
        watchState.isLoggedIn = false;
        expect(chatbox.running).toBe(false);
        await vi.advanceTimersByTimeAsync(30_000);
        expect(send).toHaveBeenCalledTimes(3);
    });

    it('keeps manual messages visible for a full rotation interval', async () => {
        chatbox.startRotation(['Status'], 10, '');
        await vi.advanceTimersByTimeAsync(9000);
        await chatbox.sendMessage('Manual');
        await vi.advanceTimersByTimeAsync(1000);
        expect(send).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(9000);
        expect(send).toHaveBeenLastCalledWith('Status', 9000, false);
    });

    it.each([1, 180, 2_147_484])(
        'rotates after a custom interval of %s seconds',
        async (interval) => {
            chatbox.startRotation(['First', 'Second'], interval, '');
            await vi.advanceTimersByTimeAsync(interval * 1000 - 1);
            expect(send).toHaveBeenCalledTimes(1);
            await vi.advanceTimersByTimeAsync(1);
            expect(send).toHaveBeenCalledTimes(2);
            expect(send).toHaveBeenLastCalledWith('Second', 9000, false);
        }
    );

    it('rejects a zero-second interval', () => {
        chatbox.startRotation(['Status'], 0, '');
        expect(chatbox.running).toBe(false);
        expect(send).not.toHaveBeenCalled();
    });

    it('previews locally and refreshes device info on each device-only rotation', async () => {
        await chatbox.readDeviceInfo();
        expect(chatbox.devicePreview).toBe('CPU: Test CPU · 15%');
        expect(send).not.toHaveBeenCalled();

        chatbox.startDeviceBroadcast(3);
        await vi.advanceTimersByTimeAsync(0);
        expect(chatbox.deviceBroadcastRunning).toBe(true);
        expect(chatbox.running).toBe(false);
        expect(send).toHaveBeenLastCalledWith(
            'CPU: Test CPU · 15%',
            9000,
            false
        );
        readDevice.mockResolvedValue(
            JSON.stringify({ cpuName: 'Test CPU', cpuLoad: 35 })
        );
        await vi.advanceTimersByTimeAsync(3000);
        expect(send).toHaveBeenLastCalledWith(
            'CPU: Test CPU · 35%',
            9000,
            false
        );
        expect(readDevice).toHaveBeenCalledTimes(3);
        expect(chatbox.devicePreview).toBe('CPU: Test CPU · 35%');
    });

    it('drops a sample when rotation is stopped before the sample finishes', async () => {
        const sample = Promise.withResolvers();
        readDevice.mockReturnValueOnce(sample.promise);
        chatbox.startDeviceBroadcast(3);
        await vi.advanceTimersByTimeAsync(0);
        expect(readDevice).toHaveBeenCalledOnce();
        chatbox.stopDeviceBroadcast();
        sample.resolve(JSON.stringify({ cpuLoad: 20 }));
        await vi.advanceTimersByTimeAsync(3000);
        expect(send).not.toHaveBeenCalled();
    });

    it('continues broadcasting after a device sample stops responding', async () => {
        const staleSample = Promise.withResolvers();
        readDevice.mockReturnValueOnce(staleSample.promise);
        chatbox.startDeviceBroadcast(3);
        await vi.advanceTimersByTimeAsync(9000);
        expect(readDevice.mock.calls.length).toBeGreaterThan(1);
        expect(send).toHaveBeenCalledWith('CPU: Test CPU · 15%', 9000, false);
        staleSample.resolve(JSON.stringify({ cpuLoad: 99 }));
        await vi.advanceTimersByTimeAsync(0);
        expect(chatbox.devicePreview).toBe('CPU: Test CPU · 15%');
    });

    it('sends live device info below each rotating message or track title', async () => {
        gameLog.nowPlaying = { playing: true, videoName: 'World song' };
        chatbox.appendDeviceInfo = true;
        chatbox.startRotation(['Status'], 3, 'Playing · ');
        await vi.advanceTimersByTimeAsync(0);
        expect(send).toHaveBeenLastCalledWith(
            'Status\nCPU 15% · CPU: Test CPU',
            9000,
            false
        );
        readDevice.mockResolvedValue(
            JSON.stringify({ cpuLoad: 24, gpuLoad: 30 })
        );
        await vi.advanceTimersByTimeAsync(3000);
        expect(send).toHaveBeenLastCalledWith(
            'Playing · World song\nCPU 24% · GPU 30%',
            9000,
            false
        );
        expect(send).toHaveBeenCalledTimes(2);
        expect(chatbox.deviceBroadcastRunning).toBe(false);
        chatbox.appendDeviceInfo = false;
        await vi.advanceTimersByTimeAsync(3000);
        expect(send).toHaveBeenLastCalledWith('Status', 9000, false);
    });

    it('appends to manual messages and preserves messages that already fill the character or line budget', async () => {
        chatbox.appendDeviceInfo = true;
        await expect(chatbox.sendMessage('Hello')).resolves.toBe(true);
        expect(send).toHaveBeenLastCalledWith(
            'Hello\nCPU 15% · CPU: Test CPU',
            9000,
            false
        );
        for (const full of ['测'.repeat(144), Array(9).fill('测').join('\n')]) {
            await expect(chatbox.sendMessage(full)).resolves.toBe(true);
            expect(send).toHaveBeenLastCalledWith(full, 9000, false);
        }
        expect(readDevice).toHaveBeenCalledOnce();
    });

    it('sends the manual text when the device sample times out', async () => {
        readDevice.mockReturnValueOnce(new Promise(() => {}));
        chatbox.appendDeviceInfo = true;
        const message = chatbox.sendMessage('Still sent');
        expect(chatbox.sending).toBe(true);
        await vi.advanceTimersByTimeAsync(4000);
        await expect(message).resolves.toBe(true);
        expect(send).toHaveBeenLastCalledWith('Still sent', 9000, false);
        expect(chatbox.sending).toBe(false);
    });

    it('sends quick chat preview text exactly when device info is enabled', async () => {
        chatbox.appendDeviceInfo = true;
        const preview = 'Hello\nこんにちは';
        await expect(chatbox.sendMessage(preview, { includeDeviceInfo: false })).resolves.toBe(true);
        expect(send).toHaveBeenCalledExactlyOnceWith(preview, 9000, false);
        expect(readDevice).not.toHaveBeenCalled();
    });

    it('starts and stops device broadcasts independently of status rotation', async () => {
        chatbox.startDeviceBroadcast(3);
        await vi.advanceTimersByTimeAsync(0);
        chatbox.startRotation(['Status'], 5, '');
        await vi.advanceTimersByTimeAsync(3000);
        expect(send.mock.calls.map(([text]) => text)).toEqual([
            'CPU: Test CPU · 15%',
            'Status',
            'CPU: Test CPU · 15%'
        ]);

        chatbox.stopRotation();
        expect(chatbox.deviceBroadcastRunning).toBe(true);
        await vi.advanceTimersByTimeAsync(3000);
        expect(send).toHaveBeenLastCalledWith(
            'CPU: Test CPU · 15%',
            9000,
            false
        );

        chatbox.startRotation(['Other status'], 5, '');
        chatbox.stopDeviceBroadcast();
        expect(chatbox.running).toBe(true);
        await vi.advanceTimersByTimeAsync(5000);
        expect(send.mock.calls.slice(-2).map(([text]) => text)).toEqual([
            'Other status',
            'Other status'
        ]);
    });

    it('pauses both active broadcasts after a manual message and stops both on game exit', async () => {
        chatbox.startDeviceBroadcast(3);
        await vi.advanceTimersByTimeAsync(0);
        chatbox.startRotation(['Status'], 5, '');
        await vi.advanceTimersByTimeAsync(2000);
        await chatbox.sendMessage('Manual');
        await vi.advanceTimersByTimeAsync(2000);
        expect(send).toHaveBeenLastCalledWith('Manual', 9000, false);
        game.isGameRunning = false;
        expect(chatbox.running).toBe(false);
        expect(chatbox.deviceBroadcastRunning).toBe(false);
        await vi.advanceTimersByTimeAsync(6000);
        expect(send).toHaveBeenCalledTimes(3);
    });

    it('keeps CPU, GPU and memory data within the Chatbox message limits', () => {
        const gib = 1024 ** 3;
        const text = formatChatboxDeviceInfo(
            {
                cpuName: ` CPU\0\r\n${'选🙂'.repeat(60)}`,
                cpuLoad: 0,
                gpuName: `Graphics ${'🙂'.repeat(60)}`,
                gpuLoad: 57,
                vramTotal: 12 * gib,
                vramUsed: 6 * gib,
                ramTotal: 32 * gib,
                ramUsed: 16 * gib
            },
            144
        );

        expect(isChatboxTextValid(text)).toBe(true);
        expect(text.split('\n')).toHaveLength(4);
        expect(text).toContain(' · 0%');
        expect(text).toContain(' · 57%');
        expect(text).toContain('VRAM: 6.0/12.0 GiB');
        expect(text).toContain('RAM: 16.0/32.0 GiB');
        expect(text.isWellFormed()).toBe(true);
        expect(
            formatChatboxDeviceInfo({ vramTotal: 12 * gib, gpuLoad: null }, 144)
        ).toBe('VRAM total: 12.0 GiB');
    });

    it('uses only checked fields in the preview, live broadcast and appended messages', async () => {
        const gib = 1024 ** 3;
        readDevice.mockResolvedValue(
            JSON.stringify({
                cpuName: 'Test CPU',
                cpuLoad: 15,
                gpuLoad: 35,
                vramUsed: 2 * gib,
                vramTotal: 8 * gib
            })
        );
        for (const field of chatboxDeviceFields)
            chatbox.deviceFields[field] = false;
        chatbox.deviceFields.cpuName = true;
        chatbox.deviceFields.vramTotal = true;
        await chatbox.readDeviceInfo();
        expect(chatbox.devicePreview).toBe(
            'CPU: Test CPU\nVRAM total: 8.0 GiB'
        );
        chatbox.startDeviceBroadcast(3);
        await vi.advanceTimersByTimeAsync(0);
        expect(send).toHaveBeenLastCalledWith(
            'CPU: Test CPU\nVRAM total: 8.0 GiB',
            9000,
            false
        );

        chatbox.deviceFields.cpuName = false;
        chatbox.deviceFields.gpuLoad = true;
        await vi.advanceTimersByTimeAsync(3000);
        expect(send).toHaveBeenLastCalledWith(
            'GPU: 35%\nVRAM total: 8.0 GiB',
            9000,
            false
        );
        chatbox.appendDeviceInfo = true;
        await chatbox.sendMessage('Hello');
        expect(send).toHaveBeenLastCalledWith(
            'Hello\nGPU 35% · VRAM total: 8.0 GiB',
            9000,
            false
        );
    });

    it('sends only the original text and skips sampling when all fields are unchecked', async () => {
        for (const field of chatboxDeviceFields)
            chatbox.deviceFields[field] = false;
        chatbox.appendDeviceInfo = true;
        chatbox.startDeviceBroadcast(3);
        expect(chatbox.deviceBroadcastRunning).toBe(false);
        await chatbox.sendMessage('Original');
        expect(readDevice).not.toHaveBeenCalled();
        expect(send).toHaveBeenCalledExactlyOnceWith('Original', 9000, false);
    });
});
