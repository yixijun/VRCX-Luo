import { createPinia, setActivePinia } from 'pinia';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';
import { watchState } from '../../services/watchState';
import { useGameStore } from '../game';
import { useGameLogStore } from '../gameLog';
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
    let game;
    let gameLog;
    let chatbox;

    beforeEach(() => {
        vi.useFakeTimers();
        send.mockReset().mockResolvedValue(true);
        vi.stubGlobal('AppApi', { SendVrchatChatbox: send });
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
});
