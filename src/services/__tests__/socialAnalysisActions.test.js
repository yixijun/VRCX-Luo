import { afterEach, expect, it, vi } from 'vitest';
import {
    approveAnalysisAction,
    cancelAnalysisActions,
    declineAnalysisAction,
    getAnalysisActionView,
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

it('updates the local creation receipt and keeps the room link out of MCP results', async () => {
    const input = {
        world: 'world_010203040506',
        access: 'friends+',
        region: 'jp'
    };
    const room = {
        location: 'wrld_fixture:42~hidden(usr_fixture)~region(jp)',
        shortName: 'fixture-secret'
    };
    let complete;
    fixture.prepare.mockResolvedValue({
        label: 'Fixture world',
        access: input.access,
        region: input.region,
        execute: () =>
            new Promise((resolve) => {
                complete = resolve;
            })
    });
    const request = await requestAnalysisAction(
        'propose_create_room',
        input,
        context
    );
    expect(getAnalysisActionView(request.id)).toMatchObject({
        status: 'pending',
        label: 'Fixture world',
        region: 'jp'
    });
    const approving = approveAnalysisAction(
        pendingAnalysisAction.value,
        new Set()
    );
    expect(getAnalysisActionView(request.id)).toMatchObject({
        status: 'applying'
    });
    complete({ status: 'completed', room });
    await expect(approving).resolves.toEqual({
        id: request.id,
        status: 'completed'
    });
    expect(getAnalysisActionView(request.id)).toMatchObject({
        status: 'completed',
        room
    });
    await expect(
        requestAnalysisAction(
            'check_action_status',
            { id: request.id },
            context
        )
    ).resolves.toEqual({ id: request.id, status: 'completed' });
    fixture.current = false;
    expect(getAnalysisActionView(request.id)).toBeNull();
});
