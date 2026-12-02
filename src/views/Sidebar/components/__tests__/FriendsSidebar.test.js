import { beforeEach, describe, expect, test, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick, shallowRef } from 'vue';

const mocks = vi.hoisted(() => ({
    hub: { selectedSecondary: undefined, isMergedView: false, primaryId: 'usr_primary' },
    autoFollowStore: {
        isActive: { value: false },
        stopFollow: vi.fn(),
        openDialog: vi.fn()
    },
    measureRows: vi.fn(),
    measureRow: vi.fn(),
    friendStore: {
        allFavoriteOnlineFriends: { value: [] },
        allFavoriteFriendIds: { value: new Set() },
        onlineFriends: { value: [] },
        activeFriends: { value: [] },
        offlineFriends: { value: [] },
        friendsInSameInstance: { value: [] }
    },
    appearanceStore: {
        isSidebarGroupByInstance: { value: false },
        isHideFriendsInSameInstance: { value: false },
        isSameInstanceAboveFavorites: { value: false },
        isSidebarDivideByFriendGroup: { value: false },
        sidebarFavoriteGroups: { value: [] },
        sidebarFavoriteGroupOrder: { value: [] },
        sidebarSortMethods: { value: [] }
    },
    advancedStore: {
        gameLogDisabled: { value: false }
    },
    userStore: {
        showSendBoopDialog: vi.fn(),
        currentUser: {
            value: {
                id: 'usr_me',
                displayName: 'Me',
                $userColour: '#fff',
                statusDescription: 'Ready',
                status: 'active',
                statusHistory: [],
                isBoopingEnabled: true,
                $locationTag: 'wrld_me:123',
                $travelingToLocation: ''
            }
        }
    },
    launchStore: {
        showLaunchDialog: vi.fn()
    },
    favoriteStore: {
        favoriteFriendGroups: { value: [] },
        groupedByGroupKeyFavoriteFriends: { value: {} },
        localFriendFavorites: { value: {} }
    },
    locationStore: {
        lastLocation: {
            value: { location: 'wrld_home:123', friendList: new Map() }
        },
        lastLocationDestination: { value: '' }
    },
    gameStore: {
        isGameRunning: { value: true }
    },
    instanceStore: {
        cachedInstances: new Map()
    },
    configRepository: {
        getBool: vi.fn(),
        setBool: vi.fn(),
        getArray: vi.fn(),
        setArray: vi.fn()
    },
    notificationRequest: {
        sendRequestInvite: vi.fn().mockResolvedValue({}),
        sendInvite: vi.fn().mockResolvedValue({})
    },
    worldRequest: {},
    instanceRequest: {
        selfInvite: vi.fn().mockResolvedValue({})
    },
    userRequest: {
        saveCurrentUser: vi.fn().mockResolvedValue({})
    },
    toast: {
        success: vi.fn(),
        error: vi.fn(),
        warning: vi.fn()
    }
}));

vi.mock('../../../../services/accountHub.js', () => ({ accountHub: mocks.hub }));
vi.mock('../../../../components/IconFrame.vue', () => ({ default: { template: '<span />' } }));

vi.mock('pinia', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        storeToRefs: (store) => store
    };
});

vi.mock('@tanstack/vue-virtual', () => ({
    useVirtualizer: (optionsRef) => ({
        value: {
            getVirtualItems: () => {
                const options = optionsRef.value;
                return Array.from({ length: options.count }, (_, index) => ({
                    index,
                    key: options.getItemKey?.(index) ?? index,
                    start: index * 52
                }));
            },
            getTotalSize: () => optionsRef.value.count * 52,
            measure: mocks.measureRows,
            measureElement: mocks.measureRow
        }
    })
}));

vi.mock('../../../../stores', () => ({
    useAutoFollowStore: () => mocks.autoFollowStore,
    useFriendStore: () => mocks.friendStore,
    useAppearanceSettingsStore: () => mocks.appearanceStore,
    useAdvancedSettingsStore: () => mocks.advancedStore,
    useFavoriteStore: () => mocks.favoriteStore,
    useGameStore: () => mocks.gameStore,
    useLaunchStore: () => mocks.launchStore,
    useLocationStore: () => mocks.locationStore,
    useInstanceStore: () => mocks.instanceStore,
    useUserStore: () => mocks.userStore
}));

vi.mock('../../../../coordinators/userCoordinator', () => ({
    showUserDialog: vi.fn()
}));

vi.mock('../../../../shared/utils', () => ({
    getFriendsSortFunction: () => (a, b) => a.id.localeCompare(b.id),
    isRealInstance: (location) =>
        typeof location === 'string' && location.startsWith('wrld_'),
    userImage: vi.fn(() => 'https://example.com/avatar.png'),
    userStatusClass: vi.fn(() => ''),
    parseLocation: vi.fn((location) => ({
        worldId: location?.split(':')[0] ?? '',
        instanceId: location?.split(':')[1] ?? '',
        tag: location ?? ''
    }))
}));

vi.mock('../../../../shared/utils/invite.js', () => ({
    checkCanInvite: vi.fn(() => true),
    checkCanInviteSelf: vi.fn(() => true)
}));

vi.mock('../../../../shared/utils/location.js', () => ({
    getFriendsLocations: vi.fn(() => 'wrld_same:1')
}));

vi.mock('../../../../services/config', () => ({
    default: mocks.configRepository
}));

vi.mock('../../../../api', () => ({
    notificationRequest: mocks.notificationRequest,
    worldRequest: mocks.worldRequest,
    instanceRequest: mocks.instanceRequest,
    userRequest: mocks.userRequest
}));

vi.mock('vue-sonner', () => ({
    toast: mocks.toast
}));

vi.mock('vue-i18n', () => ({
    useI18n: () => ({
        t: (key) => key,
        locale: require('vue').ref('en')
    })
}));

vi.mock('../../../../components/ui/context-menu', () => ({
    ContextMenu: {
        emits: ['update:open'],
        template: '<div @contextmenu="$emit(\'update:open\', true)"><slot /></div>'
    },
    ContextMenuTrigger: { template: '<div><slot /></div>' },
    ContextMenuContent: { template: '<div><slot /></div>' },
    ContextMenuItem: {
        emits: ['click'],
        props: ['disabled'],
        template:
            '<button :disabled="disabled" @click="$emit(\'click\')"><slot /></button>'
    },
    ContextMenuSeparator: { template: '<hr />' },
    ContextMenuShortcut: { template: '<span><slot /></span>' },
    ContextMenuSub: { template: '<div><slot /></div>' },
    ContextMenuSubContent: { template: '<div><slot /></div>' },
    ContextMenuSubTrigger: { template: '<div><slot /></div>' },
    ContextMenuCheckboxItem: {
        emits: ['click'],
        props: ['modelValue'],
        template: '<button @click="$emit(\'click\')"><slot /></button>'
    }
}));

vi.mock('../../../../components/BackToTop.vue', () => ({
    default: {
        props: ['teleport'],
        template: '<div data-testid="back-to-top" :data-teleport="String(teleport)" />'
    }
}));

vi.mock('../../../../components/QuickLaunchButton.vue', () => ({
    default: {
        props: ['teleport'],
        template: '<div data-testid="quick-launch-button" :data-teleport="String(teleport)" />'
    }
}));

vi.mock('../../../../components/Location.vue', () => ({
    default: {
        props: ['location', 'traveling', 'link'],
        template: '<span data-testid="location">{{ location }}</span>'
    }
}));

vi.mock('../FriendItem.vue', () => ({
    default: {
        props: { friend: Object, readOnly: Boolean, isGroupByInstance: Boolean },
        emits: ['open-account-profile'],
        template: '<div data-testid="friend-item" :data-read-only="String(readOnly)" :data-grouped="String(isGroupByInstance)" @click="$emit(\'open-account-profile\', friend.id)">{{ friend.id }}</div>'
    }
}));

vi.mock('../AccountFriendProfileDialog.vue', () => ({
    default: {
        props: ['friend'],
        template: '<div data-testid="account-profile">{{ friend.id }}</div>'
    }
}));

vi.mock('../../../../components/AccountLocationText.vue', () => ({
    default: {
        props: ['location'],
        template: '<span data-testid="account-location">{{ location }}</span>'
    }
}));

vi.mock('lucide-vue-next', async (importOriginal) => ({
    ...(await importOriginal()),
    ChevronDown: { template: '<span data-testid="chevron" />' },
    Clock: { template: '<span data-testid="clock" />' },
    Navigation: { template: '<span data-testid="navigation" />' },
    User: { template: '<i />' }
}));

vi.mock('../../../../composables/useRecentActions', () => ({
    isActionRecent: vi.fn(() => false),
    recordRecentAction: vi.fn()
}));

import FriendsSidebar from '../FriendsSidebar.vue';

function flushPromises() {
    return new Promise((resolve) => setTimeout(resolve, 0));
}

function makeFriend(id, location = 'wrld_online:1') {
    return {
        id,
        state: 'online',
        pendingOffline: false,
        ref: {
            location,
            $location: {
                tag: location
            }
        }
    };
}

describe('FriendsSidebar.vue', () => {
    beforeEach(() => {
        mocks.hub.selectedSecondary = undefined;
        mocks.friendStore.allFavoriteOnlineFriends.value = [];
        mocks.friendStore.allFavoriteFriendIds.value = new Set();
        mocks.friendStore.onlineFriends.value = [];
        mocks.friendStore.activeFriends.value = [];
        mocks.friendStore.offlineFriends.value = [];
        mocks.friendStore.friendsInSameInstance.value = [];
        mocks.instanceStore.cachedInstances = new Map();

        mocks.appearanceStore.isSidebarGroupByInstance.value = false;
        mocks.appearanceStore.isHideFriendsInSameInstance.value = false;
        mocks.appearanceStore.isSidebarDivideByFriendGroup.value = false;
        mocks.appearanceStore.sidebarFavoriteGroups.value = [];
        mocks.appearanceStore.sidebarFavoriteGroupOrder.value = [];
        mocks.appearanceStore.sidebarSortMethods.value = [];

        mocks.configRepository.getBool.mockImplementation(
            (_key, defaultValue) => Promise.resolve(defaultValue ?? false)
        );
        mocks.configRepository.setBool.mockResolvedValue(undefined);
        mocks.configRepository.getArray.mockResolvedValue([]);
        mocks.configRepository.setArray.mockResolvedValue(undefined);
        vi.clearAllMocks();
    });

    test('renders online section and friend rows', async () => {
        mocks.friendStore.onlineFriends.value = [makeFriend('usr_online')];

        const wrapper = mount(FriendsSidebar);
        await flushPromises();
        await nextTick();

        expect(wrapper.text()).toContain('side_panel.online');
        expect(wrapper.findAll('[data-testid="friend-item"]').length).toBe(1);
        expect(wrapper.text()).toContain('usr_online');
    });

    test('shows only the selected secondary friends with primary account actions disabled', async () => {
        mocks.friendStore.onlineFriends.value = [makeFriend('usr_primary_friend')];
        mocks.hub.selectedSecondary = {
            friendsCache: new Map([['usr_secondary_friend', makeFriend('usr_secondary_friend')]])
        };
        const wrapper = mount(FriendsSidebar, {
            props: { accountFriends: mocks.hub.selectedSecondary.friendsCache }
        });
        await flushPromises();
        const friend = wrapper.get('[data-testid="friend-item"]');
        expect(friend.text()).toBe('usr_secondary_friend');
        expect(friend.attributes('data-read-only')).toBe('true');
        expect(wrapper.text()).not.toContain('usr_primary_friend');
        expect(wrapper.text()).not.toContain('side_panel.me');
        await friend.trigger('click');
        expect(wrapper.get('[data-testid="account-profile"]').text()).toBe('usr_secondary_friend');
        await wrapper.setProps({
            accountFriends: new Map([['usr_secondary_friend', {
                ...makeFriend('usr_secondary_friend'),
                $accountId: 'usr_primary'
            }]])
        });
        expect(wrapper.find('[data-testid="account-profile"]').exists()).toBe(false);
        wrapper.unmount();
    });

    test('groups shared rooms and leaves solo friends in normal rows', async () => {
        mocks.appearanceStore.isSidebarGroupByInstance.value = true;
        const friends = [
            { ...makeFriend('usr_a', 'wrld_shared:42'), $accountId: 'usr_secondary' },
            { ...makeFriend('usr_b', 'wrld_shared:42'), $accountId: 'usr_secondary' },
            { ...makeFriend('usr_solo', 'wrld_solo:13'), $accountId: 'usr_primary' }
        ];
        const wrapper = mount(FriendsSidebar, {
            props: { accountFriends: new Map(friends.map((friend) => [friend.id, friend])) }
        });
        await flushPromises();
        expect(wrapper.findAll('[data-testid="account-location"]').map((item) => item.text())).toEqual(['wrld_shared:42']);
        const rows = wrapper.findAll('[data-testid="friend-item"]');
        expect(rows.map((row) => row.attributes('data-grouped'))).toEqual(['true', 'true', 'false']);
        expect(rows[2].attributes('data-read-only')).toBe('false');
        wrapper.unmount();
    });

    test('sorts offline friends by most recent offline time first', async () => {
        const olderOffline = makeFriend('usr_old', 'offline');
        olderOffline.state = 'offline';
        olderOffline.ref.$offline_for = 1_000;
        const recentOffline = makeFriend('usr_recent', 'offline');
        recentOffline.state = 'offline';
        recentOffline.ref.$offline_for = 2_000;
        mocks.friendStore.offlineFriends.value = [olderOffline, recentOffline];

        const wrapper = mount(FriendsSidebar);
        await flushPromises();
        await nextTick();

        expect(wrapper.findAll('[data-testid="friend-item"]').map((item) => item.text())).toEqual([
            'usr_recent',
            'usr_old'
        ]);
    });

    test('keeps existing row measurements when a friend is appended', async () => {
        const previousOffline = mocks.friendStore.offlineFriends;
        const existing = makeFriend('usr_existing', 'offline');
        existing.state = 'offline';
        mocks.friendStore.offlineFriends = shallowRef([existing]);
        const wrapper = mount(FriendsSidebar);

        try {
            await flushPromises();
            mocks.measureRows.mockClear();
            mocks.measureRow.mockClear();

            const appended = makeFriend('usr_appended', 'offline');
            appended.state = 'offline';
            mocks.friendStore.offlineFriends.value = [existing, appended];
            await flushPromises();

            expect(wrapper.text()).toContain('usr_appended');
            expect(mocks.measureRows).not.toHaveBeenCalled();
            expect(mocks.measureRow).not.toHaveBeenCalled();
        } finally {
            wrapper.unmount();
            mocks.friendStore.offlineFriends = previousOffline;
        }
    });

    test('measures unresolved profiles and stops measuring after the profile loads', async () => {
        const previousOffline = mocks.friendStore.offlineFriends;
        const offline = { ...makeFriend('usr_loading', 'offline'), state: 'offline' };
        mocks.friendStore.offlineFriends = shallowRef([{ ...offline, ref: null }]);
        const wrapper = mount(FriendsSidebar);

        try {
            await flushPromises();
            expect(mocks.measureRow.mock.calls.some(([row]) => row?.dataset.friendId === offline.id)).toBe(true);
            mocks.measureRow.mockClear();

            mocks.friendStore.offlineFriends.value = [offline];
            await flushPromises();
            expect(mocks.measureRow.mock.calls.map(([row]) => row)).toEqual([null]);
        } finally {
            wrapper.unmount();
            mocks.friendStore.offlineFriends = previousOffline;
        }
    });

    test('creates a friend action menu only when its row opens it', async () => {
        const previousOnline = mocks.friendStore.onlineFriends.value;
        mocks.friendStore.onlineFriends.value = [makeFriend('usr_menu', 'online')];
        const wrapper = mount(FriendsSidebar);

        try {
            await flushPromises();
            const row = wrapper.get('[data-friend-id="usr_menu"]');
            expect(row.text()).not.toContain('dialog.user.actions.request_invite');

            await row.get('[data-testid="friend-item"]').trigger('contextmenu');
            expect(row.text()).toContain('dialog.user.actions.request_invite');
        } finally {
            wrapper.unmount();
            mocks.friendStore.onlineFriends.value = previousOnline;
        }
    });

    test('uses the latest activity when offline timestamp is unavailable', async () => {
        const olderOffline = makeFriend('usr_old_startup', 'offline');
        olderOffline.state = 'offline';
        olderOffline.ref.last_activity = '2026-09-05T10:00:00.000Z';
        const recentOffline = makeFriend('usr_recent_startup', 'offline');
        recentOffline.state = 'offline';
        recentOffline.ref.last_activity = '2026-09-05T11:00:00.000Z';
        mocks.friendStore.offlineFriends.value = [olderOffline, recentOffline];

        const wrapper = mount(FriendsSidebar);
        await flushPromises();
        await nextTick();

        expect(
            wrapper
                .findAll('[data-testid="friend-item"]')
                .map((item) => item.text())
        ).toEqual(['usr_recent_startup', 'usr_old_startup']);
    });

    test('keeps floating controls inside the visible sidebar tab', async () => {
        const wrapper = mount(FriendsSidebar);
        await flushPromises();
        await nextTick();

        expect(wrapper.get('[data-testid="quick-launch-button"]').attributes('data-teleport')).toBe('false');
        expect(wrapper.get('[data-testid="back-to-top"]').attributes('data-teleport')).toBe('false');
    });

    test('does not render floating controls while the tab is inactive', async () => {
        const wrapper = mount(FriendsSidebar, {
            props: { active: false }
        });
        await flushPromises();
        await nextTick();

        expect(wrapper.find('[data-testid="quick-launch-button"]').exists()).toBe(false);
        expect(wrapper.find('[data-testid="back-to-top"]').exists()).toBe(false);
    });

    test('clicking online header collapses online rows and persists state', async () => {
        mocks.friendStore.onlineFriends.value = [makeFriend('usr_online')];
        const wrapper = mount(FriendsSidebar);
        await flushPromises();
        await nextTick();

        const onlineHeader = wrapper
            .findAll('div.cursor-pointer')
            .find((node) => node.text().includes('side_panel.online'));
        expect(onlineHeader).toBeTruthy();

        await onlineHeader.trigger('click');
        await flushPromises();
        await nextTick();

        expect(wrapper.findAll('[data-testid="friend-item"]').length).toBe(0);
        expect(mocks.configRepository.setBool).toHaveBeenCalledWith(
            'VRCX_isFriendsGroupOnline',
            false
        );
    });

    test('renders same-instance section when grouping is enabled', async () => {
        mocks.appearanceStore.isSidebarGroupByInstance.value = true;
        mocks.friendStore.friendsInSameInstance.value = [
            [
                makeFriend('usr_a', 'wrld_same:1'),
                makeFriend('usr_b', 'wrld_same:1')
            ]
        ];

        const wrapper = mount(FriendsSidebar);
        await flushPromises();
        await nextTick();

        expect(wrapper.text()).toContain('side_panel.same_instance');
        expect(wrapper.findAll('[data-testid="friend-item"]').length).toBe(2);
        expect(wrapper.text()).toContain('(2)');
    });
});
