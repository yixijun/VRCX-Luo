import { flushPromises, mount } from '@vue/test-utils';
import { reactive, ref } from 'vue';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    confirm: vi.fn(async () => ({ ok: true })),
    sendInvite: vi.fn(async () => ({}))
}));
const currentUser = ref({ id: 'usr_self', $locationTag: 'wrld_room:123' });
const friends = ref(new Map());
const lastLocation = ref({});
const isGameRunning = ref(true);

vi.mock('pinia', async (importOriginal) => ({
    ...(await importOriginal()),
    storeToRefs: (store) => store
}));
vi.mock(
    '../../../shared/utils',
    async () => await import('../../../shared/utils/locationParser.js')
);
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));
vi.mock('vue-sonner', () => ({ toast: { success: vi.fn() } }));
vi.mock('../../../stores', () => ({
    useFavoriteStore: () => ({
        favoriteFriendGroups: ref([]),
        localFriendFavoriteGroups: ref([])
    }),
    useFriendStore: () => ({
        friends,
        vipFriends: ref([]),
        onlineFriends: ref([]),
        activeFriends: ref([])
    }),
    useGalleryStore: () => ({}),
    useGameStore: () => ({ isGameRunning }),
    useAdvancedSettingsStore: () => ({ gameLogDisabled: false }),
    useInviteStore: () => ({}),
    useLocationStore: () => ({ lastLocation }),
    useModalStore: () => ({ confirm: mocks.confirm }),
    useUserStore: () => ({ currentUser })
}));
vi.mock('../../../services/accountHub.js', () => ({
    accountHub: { primaryId: 'usr_self' }
}));
vi.mock('../../../api', () => ({
    instanceRequest: {},
    notificationRequest: { sendInvite: mocks.sendInvite }
}));
vi.mock('../../../composables/useUserDisplay', () => ({
    useUserDisplay: () => ({})
}));
vi.mock('./SendInviteDialog.vue', () => ({ default: { template: '<div />' } }));
vi.mock('@/components/ui/dialog', () => {
    const container = { template: '<div><slot /></div>' };
    return {
        Dialog: container,
        DialogContent: container,
        DialogFooter: container,
        DialogHeader: container,
        DialogTitle: container
    };
});

import InviteDialog from './InviteDialog.vue';

function openInvite() {
    const inviteDialog = reactive({
        visible: true,
        loading: false,
        worldId: 'wrld_destination:456',
        worldName: 'Destination',
        userIds: []
    });
    const wrapper = mount(InviteDialog, {
        attachTo: document.body,
        props: { inviteDialog },
        global: { stubs: { Location: true, VirtualCombobox: true } }
    });
    const button = (key) =>
        wrapper
            .findAll('button')
            .find((item) => item.text() === `dialog.invite.${key}`);
    return { wrapper, inviteDialog, button };
}

describe('InviteDialog room friends', () => {
    beforeEach(() => {
        mocks.sendInvite.mockClear();
        isGameRunning.value = true;
        friends.value = new Map([
            ['usr_self', { id: 'usr_self' }],
            ['usr_in_log', { id: 'usr_in_log' }],
            [
                'usr_at_location',
                {
                    id: 'usr_at_location',
                    state: 'online',
                    ref: { location: 'wrld_room:123&shortName=abc' }
                }
            ],
            [
                'usr_in_both',
                {
                    id: 'usr_in_both',
                    state: 'online',
                    ref: { location: 'wrld_room:123' }
                }
            ],
            [
                'usr_other_instance',
                {
                    id: 'usr_other_instance',
                    state: 'online',
                    ref: { location: 'wrld_room:999' }
                }
            ],
            [
                'usr_offline',
                {
                    id: 'usr_offline',
                    state: 'offline',
                    ref: { location: 'wrld_room:123' }
                }
            ]
        ]);
        lastLocation.value = {
            location: 'wrld_room:123',
            friendList: new Map(),
            playerList: new Map([
                ['usr_in_log', { displayName: 'Log friend' }],
                ['usr_in_both', {}],
                ['usr_self', {}],
                ['usr_stranger', {}]
            ])
        };
    });

    it('selects each known room friend once and invites them to the destination', async () => {
        const { wrapper, button, inviteDialog } = openInvite();
        const selectRoomFriends = button('add_friends_in_instance');
        expect(selectRoomFriends.element.disabled).toBe(false);
        await selectRoomFriends.trigger('click');
        await selectRoomFriends.trigger('click');
        expect(inviteDialog.userIds).toEqual([
            'usr_in_log',
            'usr_at_location',
            'usr_in_both'
        ]);
        expect(mocks.sendInvite).not.toHaveBeenCalled();

        await button('invite').trigger('click');
        await flushPromises();
        expect(mocks.sendInvite.mock.calls).toEqual(
            ['usr_in_log', 'usr_at_location', 'usr_in_both'].map((id) => [
                {
                    instanceId: inviteDialog.worldId,
                    worldId: inviteDialog.worldId,
                    worldName: 'Destination'
                },
                id
            ])
        );
        wrapper.unmount();
    });

    it('uses online presence for the current instance when local game logs are unavailable', async () => {
        isGameRunning.value = false;
        lastLocation.value.location = 'wrld_room:999';
        const { wrapper, button, inviteDialog } = openInvite();
        await button('add_friends_in_instance').trigger('click');
        expect(inviteDialog.userIds).toEqual([
            'usr_at_location',
            'usr_in_both'
        ]);
        wrapper.unmount();
    });

    it('selects a group in another instance and sends those friends to the chosen destination', async () => {
        const onlineFriend = (id, displayName, location) => ({
            id,
            state: 'online',
            ref: { displayName, location }
        });
        friends.value.set(
            'usr_other_instance',
            onlineFriend('usr_other_instance', 'Alice', 'wrld_room:999')
        );
        friends.value.set(
            'usr_remote_b',
            onlineFriend('usr_remote_b', 'Blake', 'wrld_room:999&shortName=abc')
        );
        friends.value.set(
            'usr_remote_c',
            onlineFriend('usr_remote_c', 'Casey', 'wrld_room:888')
        );
        friends.value.set(
            'usr_private_a',
            onlineFriend('usr_private_a', 'Private A', 'private')
        );
        friends.value.set(
            'usr_private_b',
            onlineFriend('usr_private_b', 'Private B', 'private')
        );

        const { wrapper, button, inviteDialog } = openInvite();
        const groupTrigger = button('add_friends_by_instance');
        await groupTrigger.trigger('keydown', { key: 'Enter' });
        await flushPromises();
        expect(groupTrigger.attributes('aria-expanded')).toBe('true');
        const groups = [...document.querySelectorAll('[role="menuitem"]')];
        expect(
            groups.some(
                (item) =>
                    item.textContent.includes('Casey') ||
                    item.textContent.includes('Private A')
            )
        ).toBe(false);
        const remoteGroup = groups.find((item) =>
            item.textContent.includes('Alice')
        );
        expect(remoteGroup.textContent).toContain('Blake');
        remoteGroup.click();
        await flushPromises();
        expect(inviteDialog.userIds).toEqual([
            'usr_other_instance',
            'usr_remote_b'
        ]);
        expect(mocks.sendInvite).not.toHaveBeenCalled();

        await button('invite').trigger('click');
        await flushPromises();
        expect(mocks.sendInvite.mock.calls).toEqual(
            ['usr_other_instance', 'usr_remote_b'].map((id) => [
                {
                    instanceId: inviteDialog.worldId,
                    worldId: inviteDialog.worldId,
                    worldName: 'Destination'
                },
                id
            ])
        );
        wrapper.unmount();
    });
});
