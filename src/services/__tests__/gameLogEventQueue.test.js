import { describe, expect, test, vi } from 'vitest';
import { createGameLogEventQueue } from '../gameLogEventQueue';

describe('live game log ordering', () => {
    test('finishes leaving before applying the next arrival and player list', async () => {
        let finishReset;
        const reset = new Promise((resolve) => {
            finishReset = resolve;
        });
        const state = { location: 'wrld_old:1', players: [] };
        const queue = createGameLogEventQueue(async (event) => {
            if (event === 'leave') {
                await reset;
                state.location = 'traveling';
                state.players = [];
            } else if (event === 'arrive') {
                state.location = 'wrld_new:2';
            } else {
                state.players.push(event);
            }
        });
        const leaving = queue('leave');
        const arrival = queue('arrive');
        const player = queue('friend');
        await Promise.resolve();
        expect(state.location).toBe('wrld_old:1');
        finishReset();
        await Promise.all([leaving, arrival, player]);
        expect(state).toEqual({ location: 'wrld_new:2', players: ['friend'] });
    });

    test('continues after a malformed event', async () => {
        const log = vi.spyOn(console, 'error').mockImplementation(() => {});
        const process = vi
            .fn()
            .mockRejectedValueOnce(new Error('bad log'))
            .mockResolvedValue();
        const queue = createGameLogEventQueue(process);
        await expect(queue('bad')).rejects.toThrow('bad log');
        await queue('arrival');
        expect(process).toHaveBeenLastCalledWith('arrival');
        log.mockRestore();
    });
});
