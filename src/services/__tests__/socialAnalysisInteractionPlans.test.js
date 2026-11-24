import { beforeEach, expect, it, vi } from 'vitest';
import { analysisInteractionPlans } from '../socialAnalysisInteractionPlans';

const mock = vi.hoisted(() => ({
    onlineNote: vi.fn(),
    localMemo: vi.fn(),
    boop: vi.fn(),
    status: vi.fn(),
    getEvent: vi.fn(),
    follow: vi.fn(),
    refresh: vi.fn(),
    user: { cachedUsers: new Map(), userDialog: { id: 'usr_friend' } }
}));
vi.mock('../../api', () => ({
    miscRequest: { saveNote: mock.onlineNote },
    userRequest: { getUser: vi.fn() }
}));
vi.mock('../../api/misc', () => ({ default: { sendBoop: mock.boop } }));
vi.mock('../../api/user', () => ({
    default: { saveCurrentUser: mock.status }
}));
vi.mock('../../api/group', () => ({
    default: {
        getGroupCalendarEvent: mock.getEvent,
        followGroupEvent: mock.follow
    }
}));
vi.mock('../../coordinators/memoCoordinator', () => ({
    saveUserMemo: mock.localMemo
}));
vi.mock('../../stores', () => ({ useUserStore: () => mock.user }));

const person = 'person_010203040506';
const event = 'event_010203040506';
const target = { id: 'usr_friend', label: 'Fixture friend' };
const account = { userId: 'usr_self' };
const stillCurrent = () => true;
let context;
beforeEach(() => {
    vi.resetAllMocks();
    mock.user.cachedUsers.set(target.id, { note: 'Old private text' });
    context = {
        account,
        userStore: {
            currentUser: {
                id: 'usr_self',
                displayName: 'Self',
                isBoopingEnabled: true
            }
        },
        groupStore: { markGroupEventMutation: mock.refresh },
        assertActive() {},
        resolveFriend: vi.fn((key) => (key === person ? target : null)),
        entity: vi.fn((key) =>
            key === event
                ? { kind: 'event', id: 'cal_event', ownerId: 'grp_owner' }
                : null
        )
    };
});

it('previews and saves the final note to exactly the approved destination', async () => {
    const plan = analysisInteractionPlans.get('propose_update_friend_note');
    const online = plan(
        { person, scope: 'vrchat', note: 'New\r\ntext' },
        context
    );
    expect(online).toMatchObject({
        body: 'Newtext',
        label: target.label,
        noteScope: 'vrchat'
    });
    expect(JSON.stringify(online)).not.toContain('Old private text');
    expect(mock.onlineNote).not.toHaveBeenCalled();
    expect(mock.localMemo).not.toHaveBeenCalled();
    mock.onlineNote.mockResolvedValue({ json: { note: 'Newtext' } });
    await online.execute([], stillCurrent);
    expect(mock.onlineNote).toHaveBeenCalledExactlyOnceWith({
        targetUserId: target.id,
        note: 'Newtext'
    });
    expect(mock.user.cachedUsers.get(target.id).note).toBe('Newtext');
    expect(mock.localMemo).not.toHaveBeenCalled();
    const local = plan(
        { person, scope: 'local', note: 'Keep\nlines' },
        context
    );
    await local.execute([], stillCurrent);
    expect(mock.localMemo).toHaveBeenCalledExactlyOnceWith(
        target.id,
        'Keep\nlines',
        stillCurrent
    );
    expect(
        plan({ person, scope: 'vrchat', note: 'x'.repeat(257) }, context)
    ).toEqual({ error: 'note_too_long' });
    expect(plan({ person, scope: 'vrchat', note: '\n' }, context)).toEqual({
        error: 'invalid_note'
    });
    expect(plan({ person, scope: 'local', note: '' }, context).body).toBe('');
});

it('sends only supported Boop emojis and rechecks the friend and account at execution', async () => {
    const plan = analysisInteractionPlans.get('propose_send_boop');
    expect(plan({ person, emoji: 'file_custom' }, context)).toEqual({
        error: 'unknown_emoji'
    });
    const prepared = plan({ person, emoji: 'Hand Wave' }, context);
    expect(prepared.boopEmoji.glyph).toBe('👋');
    expect(mock.boop).not.toHaveBeenCalled();
    await expect(prepared.execute([], () => false)).resolves.toEqual({
        status: 'account_changed'
    });
    expect(mock.boop).not.toHaveBeenCalled();
    await prepared.execute([], stillCurrent);
    expect(mock.boop).toHaveBeenCalledExactlyOnceWith({
        userId: target.id,
        emojiId: 'default_hand_wave'
    });
    context.resolveFriend.mockReturnValue(null);
    await expect(prepared.execute([], stillCurrent)).resolves.toEqual({
        status: 'failed'
    });
    expect(mock.boop).toHaveBeenCalledTimes(1);
});

it('updates only the approved status fields and accepts an explicit description clear', async () => {
    const plan = analysisInteractionPlans.get('propose_update_status');
    expect(plan({}, context)).toEqual({ error: 'empty_status_change' });
    const prepared = plan({ description: '' }, context);
    expect(prepared.body).toBe('');
    expect(mock.status).not.toHaveBeenCalled();
    await prepared.execute([], stillCurrent);
    expect(mock.status).toHaveBeenCalledExactlyOnceWith({
        statusDescription: ''
    });
});

it('looks up the actual event for local review and sets the requested following state once', async () => {
    const plan = analysisInteractionPlans.get('propose_set_event_follow');
    mock.getEvent.mockResolvedValue({
        json: {
            id: 'cal_event',
            ownerId: 'grp_owner',
            title: 'Fixture event',
            startsAt: '2026-12-01T12:00:00Z'
        }
    });
    const prepared = await plan({ event, following: false }, context);
    expect(prepared).toMatchObject({
        label: 'Fixture event',
        following: false
    });
    expect(mock.getEvent).toHaveBeenCalledExactlyOnceWith({
        eventId: 'cal_event',
        groupId: 'grp_owner'
    });
    expect(mock.follow).not.toHaveBeenCalled();
    await prepared.execute([], stillCurrent);
    expect(mock.follow).toHaveBeenCalledExactlyOnceWith({
        eventId: 'cal_event',
        groupId: 'grp_owner',
        isFollowing: false
    });
    expect(mock.refresh).toHaveBeenCalledOnce();
});
