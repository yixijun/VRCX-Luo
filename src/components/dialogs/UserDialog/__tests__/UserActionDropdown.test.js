import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { enableAutoUnmount, mount } from '@vue/test-utils';
import { ref } from 'vue';

vi.mock('pinia', async (i) => ({ ...(await i()), storeToRefs: (s) => s }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (k) => k }) }));
vi.mock('../../../../stores', () => {
    const userStore = {
        userDialog: ref({
            ref: { id: 'usr_2', $isModerator: false },
            isFriend: false,
            isFavorite: false,
            incomingRequest: false,
            outgoingRequest: false,
            isBlock: false,
            isMute: false,
            isMuteChat: false,
            isInteractOff: false,
            isHideAvatar: false,
            isShowAvatar: false
        }),
        currentUser: ref({ id: 'usr_1', isBoopingEnabled: true })
    };
    return {
        useUserStore: () => userStore,
        useGameStore: () => ({ isGameRunning: ref(false) }),
        useLocationStore: () => ({
            lastLocation: ref({ location: 'wrld_1:1' })
        })
    };
});
vi.mock('../../../../composables/useInviteChecks', () => ({
    useInviteChecks: () => ({ checkCanInvite: () => true })
}));
vi.mock('../../../../composables/useRecentActions', () => ({
    isActionRecent: () => false
}));
vi.mock('../../../../stores/trackedNonFriends', () => ({
    useTrackedNonFriendsStore: () => ({
        isTracked: () => false,
        toggleTrackedNonFriend: vi.fn()
    })
}));
vi.mock('../../../ui/dropdown-menu', () => ({
    DropdownMenu: { template: '<div><slot /></div>' },
    DropdownMenuTrigger: { template: '<div><slot /></div>' },
    DropdownMenuContent: { template: '<div><slot /></div>' },
    DropdownMenuSeparator: { template: '<hr />' },
    DropdownMenuShortcut: { template: '<span><slot /></span>' },
    DropdownMenuItem: {
        emits: ['click'],
        template:
            '<button data-testid="dd-item" @click="$emit(\'click\')"><slot /></button>'
    }
}));
vi.mock('@/components/ui/button', () => ({
    Button: {
        emits: ['click'],
        template:
            '<button data-testid="btn" @click="$emit(\'click\')"><slot /></button>'
    }
}));
vi.mock('../../../ui/tooltip', () => ({
    TooltipWrapper: { template: '<div><slot /></div>' }
}));
vi.mock('lucide-vue-next', () => ({
    Check: { template: '<i />' },
    CheckCircle: { template: '<i />' },
    Clock: { template: '<i />' },
    Flag: { template: '<i />' },
    Hand: { template: '<i />' },
    LineChart: { template: '<i />' },
    Mail: { template: '<i />' },
    MessageCircle: { template: '<i />' },
    MessageSquare: { template: '<i />' },
    Mic: { template: '<i />' },
    MoreHorizontal: { template: '<i />' },
    MousePointer: { template: '<i />' },
    Pencil: { template: '<i />' },
    Plus: { template: '<i />' },
    RefreshCw: { template: '<i />' },
    Settings: { template: '<i />' },
    Share2: { template: '<i />' },
    Star: { template: '<i />' },
    Trash2: { template: '<i />' },
    User: { template: '<i />' },
    UserMinus: { template: '<i />' },
    UserPlus: { template: '<i />' },
    VolumeX: { template: '<i />' },
    X: { template: '<i />' },
    XCircle: { template: '<i />' }
}));

import UserActionDropdown from '../UserActionDropdown.vue';
import { useUserStore } from '../../../../stores';

enableAutoUnmount(afterEach);

function mountDropdown(userDialogCommand) {
    return mount(UserActionDropdown, {
        props: { userDialogCommand },
        global: {
            stubs: Object.fromEntries(
                [
                    'TooltipWrapper',
                    'DropdownMenuSub',
                    'DropdownMenuSubTrigger',
                    'DropdownMenuSubContent'
                ].map((name) => [name, { template: '<div><slot /></div>' }])
            )
        }
    });
}

describe('UserActionDropdown.vue', () => {
    it('offers each moderation action once without a player management submenu', async () => {
        const userDialogCommand = vi.fn();
        const wrapper = mount(UserActionDropdown, {
            props: { userDialogCommand },
            global: {
                stubs: { TooltipWrapper: { template: '<div><slot /></div>' } }
            }
        });
        expect(wrapper.text()).not.toContain('nav_tooltip.moderation');
        const actions = [
            ['moderation_block', 'Moderation Block'],
            ['moderation_mute', 'Moderation Mute'],
            ['moderation_disable_chatbox', 'Moderation Disable Chatbox'],
            ['moderation_show_avatar', 'Show Avatar'],
            ['moderation_hide_avatar', 'Hide Avatar'],
            [
                'moderation_disable_avatar_interaction',
                'Moderation Disable Avatar Interaction'
            ],
            ['report_user', 'Report User']
        ];
        for (const [key, command] of actions) {
            const items = wrapper
                .findAll('[data-testid="dd-item"]')
                .filter((item) => item.text() === `dialog.user.actions.${key}`);
            expect(items).toHaveLength(1);
            await items[0].trigger('click');
            expect(userDialogCommand).toHaveBeenLastCalledWith(command);
        }
        wrapper.unmount();
    });
    beforeEach(() => {
        vi.clearAllMocks();
        useUserStore().userDialog.value.ref.id = 'usr_2';
    });

    it('forwards command callback from dropdown item', async () => {
        const userDialogCommand = vi.fn();
        const wrapper = mountDropdown(userDialogCommand);

        await wrapper.findAll('[data-testid="dd-item"]')[0].trigger('click');

        expect(userDialogCommand).toHaveBeenCalled();
    });

    it('offers one entry for all personal decorations in the self menu', async () => {
        useUserStore().userDialog.value.ref.id = 'usr_1';
        const userDialogCommand = vi.fn();
        const wrapper = mountDropdown(userDialogCommand);
        const cosmeticItems = wrapper
            .findAll('[data-testid="dd-item"]')
            .filter((item) => item.text() === 'dialog.edit_profile.cosmetics');

        expect(cosmeticItems).toHaveLength(1);
        for (const key of [
            'icon_frame',
            'nameplate_effect',
            'profile_effect'
        ]) {
            expect(wrapper.text()).not.toContain(`dialog.edit_profile.${key}`);
        }
        await cosmeticItems[0].trigger('click');
        expect(userDialogCommand).toHaveBeenCalledExactlyOnceWith(
            'Edit Cosmetics'
        );
    });

    it('does not offer personal decoration editing for other users', () => {
        const wrapper = mountDropdown(vi.fn());

        expect(wrapper.text()).not.toContain('dialog.edit_profile.cosmetics');
    });
});
