import { afterEach, expect, it, vi } from 'vitest';
import {
    approveAnalysisAction,
    cancelAnalysisActions,
    declineAnalysisAction,
    pendingAnalysisAction,
    requestAnalysisAction
} from '../socialAnalysisActions';

const fixture = vi.hoisted(() => ({
    current: true,
    prepare: vi.fn(),
    execute: vi.fn()
}));
vi.mock('../socialAnalysisSession', () => ({
    isAnalysisAccountCurrent: () => fixture.current
}));
vi.mock('../socialAnalysisActionPlans', () => ({
    prepareAnalysisAction: fixture.prepare
}));
const owner = {};
const context = {
    owner,
    account: { scope: 'fixture' },
    source: 'mcp',
    signal: new AbortController().signal
};
const args = { inactive_days: 90 };
afterEach(() => {
    cancelAnalysisActions(owner);
    vi.resetAllMocks();
    fixture.current = true;
});

it('waits for local selection and approval, then applies only checked targets once', async () => {
    fixture.prepare.mockResolvedValue({
        targets: [{ id: 'usr_hidden_one' }, { id: 'usr_hidden_two' }],
        execute: fixture.execute
    });
    fixture.execute.mockResolvedValue({
        status: 'completed',
        details: { succeeded: 1, failed: 0 }
    });
    const receipt = await requestAnalysisAction(
        'propose_friend_cleanup',
        args,
        context
    );
    expect(receipt).toMatchObject({ status: 'pending', candidates: 2 });
    expect(JSON.stringify(receipt)).not.toContain('usr_hidden');
    expect(fixture.execute).not.toHaveBeenCalled();
    const proposal = pendingAnalysisAction.value;
    await approveAnalysisAction(proposal, new Set());
    expect(fixture.execute).not.toHaveBeenCalled();
    await approveAnalysisAction(
        proposal,
        new Set(['usr_hidden_two', 'usr_forged'])
    );
    await approveAnalysisAction(proposal, new Set(['usr_hidden_one']));
    expect(fixture.execute).toHaveBeenCalledExactlyOnceWith(
        [{ id: 'usr_hidden_two' }],
        expect.any(Function)
    );
    await expect(
        requestAnalysisAction(
            'check_action_status',
            { id: receipt.id },
            context
        )
    ).resolves.toMatchObject({ status: 'completed', succeeded: 1 });
    await expect(
        requestAnalysisAction(
            'check_action_status',
            { id: receipt.id },
            { ...context, owner: {} }
        )
    ).resolves.toEqual({ error: 'unknown_action' });
});

it('discards cancelled and stale account proposals without applying changes', async () => {
    fixture.prepare.mockResolvedValue({ execute: fixture.execute });
    await requestAnalysisAction('propose_friend_cleanup', args, context);
    const cancelled = pendingAnalysisAction.value;
    declineAnalysisAction(cancelled);
    await approveAnalysisAction(cancelled, new Set());
    await requestAnalysisAction('propose_friend_cleanup', args, context);
    const stale = pendingAnalysisAction.value;
    fixture.current = false;
    await approveAnalysisAction(stale, new Set());
    expect(pendingAnalysisAction.value).toBeNull();
    expect(fixture.execute).not.toHaveBeenCalled();
});
