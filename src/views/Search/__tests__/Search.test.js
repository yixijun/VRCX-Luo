import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { mount } from '@vue/test-utils';

const mocks = vi.hoisted(() => {
    const { ref } = require('vue');
    return {
        randomUserColours: ref(false),
        avatarRemoteDatabaseProviderList: ref(['provider-a']),
        avatarRemoteDatabaseProvider: ref('provider-a'),
        isAvatarProviderDialogVisible: ref(false),
        avatarRemoteDatabase: ref(true),
        searchText: ref(''),
        searchUserResults: ref([]),
        cachedConfig: ref({ dynamicWorldRows: [] }),
        clearSearch: vi.fn(),
        setAvatarProvider: vi.fn(),
        showAvatarDialog: vi.fn(),
        showGroupDialog: vi.fn(),
        showUserDialog: vi.fn(),
        showWorldDialog: vi.fn(),
        toastWarning: vi.fn(),
        checkFreeStoreItems: vi.fn(),
        isFreeStoreItemsLoading: ref(false),
        isPrimaryAccount: ref(true),
        useSearchUserApi: null,
        useSearchAvatarApi: null,
        useSearchWorldApi: null,
        useSearchGroupApi: null
    };
});

mocks.useSearchUserApi = {
    searchUserParams: ref({ offset: 0 }),
    searchUserByBio: ref(false),
    searchUserSortByLastLoggedIn: ref(false),
    isSearchUserLoading: ref(false),
    searchUser: vi.fn(),
    handleMoreSearchUser: vi.fn(),
    clearUserSearch: vi.fn()
};

mocks.useSearchAvatarApi = {
    searchAvatarPageNum: ref(0),
    searchAvatarResults: ref([]),
    searchAvatarPage: ref([]),
    isSearchAvatarLoading: ref(false),
    searchAvatar: vi.fn(),
    moreSearchAvatar: vi.fn(),
    clearAvatarSearch: vi.fn()
};

mocks.useSearchWorldApi = {
    searchWorldText: ref(''),
    searchWorldLabs: ref(false),
    searchWorldTags: ref(''),
    searchWorldSort: ref('relevance'),
    searchWorldPlatform: ref('all'),
    searchWorldParams: ref({ offset: 0 }),
    searchWorldCategoryIndex: ref(null),
    searchWorldResults: ref([]),
    isSearchWorldLoading: ref(false),
    hasMoreWorldResults: ref(false),
    searchWorldError: ref(false),
    worldSearchVersion: ref(0),
    worldCategories: ref([]),
    selectedWorldCategory: ref(null),
    worldCategoryIncludesLabs: ref(false),
    searchSorts: ['relevance', 'popularity', 'updated'],
    platforms: ['standalonewindows', 'android', 'ios'],
    retryWorldSearch: vi.fn(),
    submitWorldSearch: vi.fn(),
    refreshWorldSearch: vi.fn(),
    moreSearchWorld: vi.fn(),
    handleSearchWorldCategorySelect: vi.fn(),
    clearWorldSearch: vi.fn()
};

mocks.useSearchGroupApi = {
    searchGroupParams: ref({ offset: 0 }),
    searchGroupResults: ref([]),
    isSearchGroupLoading: ref(false),
    searchGroup: vi.fn(),
    moreSearchGroup: vi.fn(),
    clearGroupSearch: vi.fn()
};

vi.mock('pinia', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        storeToRefs: (store) => store
    };
});

vi.mock('vue-i18n', () => ({
    useI18n: () => ({
        t: (key) => key
    })
}));

vi.mock('vue-sonner', () => ({
    toast: {
        warning: (...args) => mocks.toastWarning(...args)
    }
}));

vi.mock('@vueuse/core', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        useMagicKeys: () => ({}),
        whenever: () => vi.fn()
    };
});

vi.mock('../../../stores', () => ({
    useGalleryStore: () => ({ showFullscreenImageDialog: vi.fn() }),
    useNotificationStore: () => ({
        checkFreeStoreItems: mocks.checkFreeStoreItems,
        isFreeStoreItemsLoading: mocks.isFreeStoreItemsLoading
    }),
    useUserStore: () => ({ currentUserCredits: ref(0) }),
    useAppearanceSettingsStore: () => ({
        randomUserColours: mocks.randomUserColours
    }),
    useAvatarProviderStore: () => ({
        avatarRemoteDatabaseProviderList:
            mocks.avatarRemoteDatabaseProviderList,
        avatarRemoteDatabaseProvider: mocks.avatarRemoteDatabaseProvider,
        isAvatarProviderDialogVisible: mocks.isAvatarProviderDialogVisible,
        setAvatarProvider: (...args) => mocks.setAvatarProvider(...args)
    }),
    useAdvancedSettingsStore: () => ({
        avatarRemoteDatabase: mocks.avatarRemoteDatabase
    }),
    useSearchStore: () => ({
        searchText: mocks.searchText,
        searchUserResults: mocks.searchUserResults,
        clearSearch: (...args) => mocks.clearSearch(...args)
    }),
    useAuthStore: () => ({
        cachedConfig: mocks.cachedConfig
    })
}));
vi.mock('../composables/useSearchMarketplace', () => ({
    useSearchMarketplace: () => ({
        searchMarketplaceParams: ref({ offset: 0 }),
        searchMarketplaceResults: ref([]),
        searchMarketplaceHasNext: ref(false),
        isSearchMarketplaceLoading: ref(false),
        searchMarketplace: vi.fn(),
        moreSearchMarketplace: vi.fn(),
        clearMarketplaceSearch: vi.fn()
    })
}));
vi.mock('../composables/useSearchStoreShelves', () => ({
    useSearchStoreShelves: () => ({
        filteredStoreShelves: ref([]),
        isStoreShelvesLoading: ref(false),
        purchasingListingId: ref(''),
        isPrimaryAccount: mocks.isPrimaryAccount,
        getStoreShelves: vi.fn(),
        isListingOwned: vi.fn(),
        canPurchaseListing: vi.fn(),
        purchaseListing: vi.fn()
    })
}));
vi.mock('../../../composables/useUserDisplay', () => ({
    useUserDisplay: () => ({ userImage: () => '' })
}));
vi.mock('../../../components/UserIdentityInline.vue', () => ({
    default: {
        props: ['user', 'nameClass', 'nameStyle'],
        template: '<span :class="nameClass" :style="nameStyle">{{ user.displayName }}</span>'
    }
}));

vi.mock('../composables/useSearchUser', () => ({
    useSearchUser: () => mocks.useSearchUserApi
}));

vi.mock('../composables/useSearchAvatar', () => ({
    useSearchAvatar: () => mocks.useSearchAvatarApi
}));

vi.mock('../composables/useSearchWorld', () => ({
    useSearchWorld: () => mocks.useSearchWorldApi
}));

vi.mock('../composables/useSearchGroup', () => ({
    useSearchGroup: () => mocks.useSearchGroupApi
}));

vi.mock('../../../coordinators/avatarCoordinator', () => ({
    showAvatarDialog: (...args) => mocks.showAvatarDialog(...args)
}));

vi.mock('../../../coordinators/groupCoordinator', () => ({
    showGroupDialog: (...args) => mocks.showGroupDialog(...args)
}));

vi.mock('../../../coordinators/userCoordinator', () => ({
    showUserDialog: (...args) => mocks.showUserDialog(...args)
}));

vi.mock('../../../coordinators/worldCoordinator', () => ({
    showWorldDialog: (...args) => mocks.showWorldDialog(...args)
}));

vi.mock('../../../shared/utils', () => ({
    commaNumber: (value) => String(value),
    replaceBioSymbols: (value) => value,
    convertFileUrlToImageUrl: (url) => url,
    languageClass: (lang) => `lang-${lang}`,
    userImage: () => 'https://example.com/u.png'
}));

vi.mock('@/components/ui/tabs', () => ({
    Tabs: {
        props: ['modelValue'],
        emits: ['update:modelValue'],
        template:
            '<div data-testid="tabs">' +
            '<button data-testid="set-tab-user" @click="$emit(\'update:modelValue\', \'user\')" />' +
            '<button data-testid="set-tab-world" @click="$emit(\'update:modelValue\', \'world\')" />' +
            '<button data-testid="set-tab-avatar" @click="$emit(\'update:modelValue\', \'avatar\')" />' +
            '<button data-testid="set-tab-group" @click="$emit(\'update:modelValue\', \'group\')" />' +
            '<slot />' +
            '</div>'
    },
    TabsList: { template: '<div><slot /></div>' },
    TabsTrigger: {
        props: ['value'],
        template: '<button :data-value="value"><slot /></button>'
    },
    TabsContent: {
        props: ['value'],
        template:
            '<section :data-testid="`content-${value}`"><slot /></section>'
    }
}));

vi.mock('@/components/ui/button', () => ({
    Button: {
        emits: ['click'],
        template:
            '<button data-testid="button" v-bind="$attrs" @click="$emit(\'click\')"><slot /></button>'
    }
}));

vi.mock('@/components/ui/checkbox', () => ({
    Checkbox: {
        props: ['modelValue'],
        emits: ['update:modelValue'],
        template:
            '<input type="checkbox" data-testid="checkbox" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)" />'
    }
}));

vi.mock('@/components/ui/input-group', () => ({
    InputGroupField: {
        props: ['modelValue', 'placeholder'],
        emits: ['input', 'keyup.enter'],
        template:
            '<input data-testid="search-input" :value="modelValue" :placeholder="placeholder" @input="$emit(\'input\', $event.target.value)" @keyup.enter="$emit(\'keyup.enter\')" />'
    }
}));

vi.mock('@/components/ui/select', () => ({
    Select: { template: '<div><slot /></div>' },
    SelectContent: { template: '<div><slot /></div>' },
    SelectGroup: { template: '<div><slot /></div>' },
    SelectItem: { template: '<div><slot /></div>' },
    SelectTrigger: { template: '<div><slot /></div>' },
    SelectValue: { template: '<div><slot /></div>' }
}));

vi.mock('@/components/ui/item', () => ({
    Item: {
        props: { as: { type: String, default: 'article' } },
        emits: ['click'],
        template:
            '<component :is="as" class="item" @click="$emit(\'click\')"><slot /></component>'
    },
    ItemGroup: { template: '<div><slot /></div>' },
    ItemHeader: { template: '<div><slot /></div>' },
    ItemMedia: { template: '<div><slot /></div>' },
    ItemContent: { template: '<div><slot /></div>' },
    ItemTitle: { template: '<div><slot /></div>' },
    ItemDescription: { template: '<div><slot /></div>' }
}));

vi.mock('@/components/ui/avatar', () => ({
    Avatar: { template: '<div><slot /></div>' },
    AvatarImage: { template: '<img />' },
    AvatarFallback: { template: '<span><slot /></span>' }
}));

vi.mock('@/components/ui/data-table', () => ({
    DataTableEmpty: { template: '<div data-testid="empty">empty</div>' }
}));

vi.mock('@/components/ui/spinner', () => ({
    Spinner: { template: '<i data-testid="spinner" />' }
}));

vi.mock('@/components/ui/tooltip', () => ({
    TooltipWrapper: { template: '<div><slot /></div>' }
}));

vi.mock('lucide-vue-next', () => ({
    ChevronRight: { template: '<i />' },
    Globe: { template: '<i />' },
    RefreshCw: { template: '<i />' },
    Settings: { template: '<i />' },
    Trash2: { template: '<i />' },
    User: { template: '<i />' },
    Users: { template: '<i />' }
}));

import SearchView from '../Search.vue';

function mountSearch() {
    return mount(SearchView, {
        global: {
            stubs: {
                TooltipWrapper: { template: '<div><slot /></div>' },
                AvatarProviderDialog: {
                    template: '<div data-testid="avatar-provider-dialog" />'
                },
                SearchPagination: {
                    props: ['show', 'prevDisabled', 'nextDisabled'],
                    emits: ['prev', 'next'],
                    template: '<div data-testid="pagination" />'
                }
            }
        }
    });
}

describe('Search.vue', () => {
    beforeEach(() => {
        mocks.searchText.value = '';
        mocks.searchUserResults.value = [];
        mocks.randomUserColours.value = false;
        mocks.isFreeStoreItemsLoading.value = false;
        mocks.isPrimaryAccount.value = true;
        mocks.checkFreeStoreItems.mockReset();

        mocks.useSearchUserApi.searchUserParams.value = { offset: 0 };
        mocks.useSearchUserApi.searchUserByBio.value = false;
        mocks.useSearchUserApi.searchUserSortByLastLoggedIn.value = false;
        mocks.useSearchUserApi.isSearchUserLoading.value = false;

        mocks.useSearchAvatarApi.searchAvatarPageNum.value = 0;
        mocks.useSearchAvatarApi.searchAvatarResults.value = [];
        mocks.useSearchAvatarApi.searchAvatarPage.value = [];
        mocks.useSearchAvatarApi.isSearchAvatarLoading.value = false;

        mocks.useSearchWorldApi.searchWorldParams.value = { offset: 0 };
        mocks.useSearchWorldApi.searchWorldText.value = '';
        mocks.useSearchWorldApi.searchWorldLabs.value = false;
        mocks.useSearchWorldApi.searchWorldTags.value = '';
        mocks.useSearchWorldApi.searchWorldResults.value = [];
        mocks.useSearchWorldApi.isSearchWorldLoading.value = false;

        mocks.useSearchGroupApi.searchGroupParams.value = { offset: 0 };
        mocks.useSearchGroupApi.searchGroupResults.value = [];
        mocks.useSearchGroupApi.isSearchGroupLoading.value = false;

        mocks.clearSearch.mockReset();
        mocks.toastWarning.mockReset();
        mocks.showUserDialog.mockReset();
        mocks.showGroupDialog.mockReset();

        mocks.useSearchUserApi.searchUser.mockReset();
        mocks.useSearchUserApi.clearUserSearch.mockReset();
        mocks.useSearchAvatarApi.searchAvatar.mockReset();
        mocks.useSearchAvatarApi.clearAvatarSearch.mockReset();
        mocks.useSearchWorldApi.submitWorldSearch.mockReset();
        mocks.useSearchWorldApi.refreshWorldSearch.mockReset();
        mocks.useSearchWorldApi.clearWorldSearch.mockReset();
        mocks.useSearchGroupApi.searchGroup.mockReset();
        mocks.useSearchGroupApi.clearGroupSearch.mockReset();
    });

    it('clears all tab searches from toolbar clear button', async () => {
        const wrapper = mountSearch();

        await wrapper.get('button.ml-2').trigger('click');

        expect(mocks.useSearchUserApi.clearUserSearch).toHaveBeenCalledTimes(1);
        expect(mocks.useSearchWorldApi.clearWorldSearch).toHaveBeenCalledTimes(
            1
        );
        expect(
            mocks.useSearchAvatarApi.clearAvatarSearch
        ).toHaveBeenCalledTimes(1);
        expect(mocks.useSearchGroupApi.clearGroupSearch).toHaveBeenCalledTimes(
            1
        );
        expect(mocks.clearSearch).toHaveBeenCalledTimes(1);
    });

    it('opens the built-in free item menu in manual mode from the store toolbar', async () => {
        const wrapper = mountSearch();
        const button = wrapper.get(
            '[data-testid="content-store"] button[aria-busy]'
        );
        expect(button.text()).toBe('view.search.store.claim_free_items');
        await button.trigger('click');
        expect(mocks.checkFreeStoreItems).toHaveBeenCalledExactlyOnceWith({
            manual: true
        });
    });

    it.each(['loading', 'secondary account'])(
        'disables the free item menu entry during %s',
        async (state) => {
            mocks.isFreeStoreItemsLoading.value = state === 'loading';
            mocks.isPrimaryAccount.value = state !== 'secondary account';
            const wrapper = mountSearch();
            const button = wrapper.get(
                '[data-testid="content-store"] button[aria-busy]'
            );
            expect(button.attributes('disabled')).toBeDefined();
            await button.trigger('click');
            expect(mocks.checkFreeStoreItems).not.toHaveBeenCalled();
        }
    );

    it('runs user search on Enter when active tab is user', async () => {
        const wrapper = mountSearch();

        await wrapper
            .get('[data-testid="search-input"]')
            .trigger('keyup.enter');

        expect(mocks.useSearchUserApi.searchUser).toHaveBeenCalledTimes(1);
        expect(mocks.useSearchAvatarApi.searchAvatar).not.toHaveBeenCalled();
    });

    it('connects the tag controls to world search without changing user search', async () => {
        const wrapper = mountSearch();
        await wrapper.get('[data-testid="set-tab-world"]').trigger('click');
        const world = wrapper.get('[data-testid="content-world"]');
        await world
            .findAll('button')
            .find((button) => button.text() === 'view.search.world.tags_label')
            .trigger('click');
        const preset = world
            .findAll('button')
            .find(
                (button) =>
                    button.text() === 'view.search.world.tag_presets.game'
            );
        await preset.trigger('click');
        expect(mocks.useSearchWorldApi.searchWorldTags.value).toBe('game');
        expect(mocks.useSearchWorldApi.submitWorldSearch).toHaveBeenCalledTimes(
            1
        );
        expect(mocks.useSearchUserApi.searchUser).not.toHaveBeenCalled();
    });

    it('uses the shared toolbar for world search while keeping each draft', async () => {
        const wrapper = mountSearch();
        const input = wrapper.get('[data-testid="search-input"]');
        await input.setValue('Alice');
        await wrapper.get('[data-testid="set-tab-world"]').trigger('click');
        expect(input.attributes('placeholder')).toBe(
            'view.search.world.keyword_placeholder'
        );
        expect(input.element.value).toBe('');
        await input.setValue('Forest');
        await input.trigger('keyup.enter');
        expect(mocks.useSearchWorldApi.searchWorldText.value).toBe('Forest');
        expect(
            mocks.useSearchWorldApi.submitWorldSearch
        ).toHaveBeenCalledOnce();
        expect(mocks.useSearchUserApi.searchUser).not.toHaveBeenCalled();
        await wrapper.get('[data-testid="set-tab-user"]').trigger('click');
        expect(input.element.value).toBe('Alice');
        await wrapper.get('[data-testid="set-tab-world"]').trigger('click');
        expect(input.element.value).toBe('Forest');
        await wrapper.get('button.ml-2').trigger('click');
        expect(mocks.useSearchWorldApi.clearWorldSearch).toHaveBeenCalledOnce();
        expect(mocks.useSearchUserApi.clearUserSearch).not.toHaveBeenCalled();
    });

    it('refreshes world results when the Labs filter changes', async () => {
        const wrapper = mountSearch();
        await wrapper.get('[data-testid="set-tab-world"]').trigger('click');
        const panel = wrapper.get('[data-testid="content-world"]');
        await panel.get('[data-testid="checkbox"]').setValue(true);
        expect(mocks.useSearchWorldApi.searchWorldLabs.value).toBe(true);
        expect(
            mocks.useSearchWorldApi.refreshWorldSearch
        ).toHaveBeenCalledOnce();
    });

    it('opens a world from its card and displays platform and online count', async () => {
        mocks.useSearchWorldApi.searchWorldParams.value = {
            n: 24,
            search: 'Forest'
        };
        mocks.useSearchWorldApi.searchWorldResults.value = [
            {
                id: 'wrld_forest',
                name: 'Forest',
                authorName: 'Author',
                occupants: 0,
                supportedPlatforms: ['android']
            }
        ];
        const wrapper = mountSearch();
        await wrapper.get('[data-testid="set-tab-world"]').trigger('click');
        const card = wrapper.get('button[title="Forest"]');
        expect(card.text()).toContain('view.search.world.platforms.android');
        expect(card.text()).toContain('0');
        await card.trigger('click');
        expect(mocks.showWorldDialog).toHaveBeenCalledWith('wrld_forest');
    });

    it('shows avatar minimum length warning and skips avatar search', async () => {
        const wrapper = mountSearch();
        mocks.searchText.value = 'ab';

        await wrapper.get('[data-testid="set-tab-avatar"]').trigger('click');
        await wrapper
            .get('[data-testid="search-input"]')
            .trigger('keyup.enter');

        expect(mocks.toastWarning).toHaveBeenCalledWith(
            'view.search.avatar.min_chars_warning'
        );
        expect(mocks.useSearchAvatarApi.searchAvatar).not.toHaveBeenCalled();
    });

    it('uses theme text for the player name and opens details from the row button', async () => {
        mocks.searchUserResults.value = [
            {
                id: 'usr_1',
                displayName: 'Alice',
                bio: 'Hi',
                $trustLevel: 'Known User',
                $trustClass: 'text-green',
                $userColour: '#fff',
                $languages: []
            }
        ];

        const wrapper = mountSearch();

        const row = wrapper.get('[data-testid="content-user"] button.item');
        const name = row.get('.text-foreground');
        expect(name.text()).toBe('Alice');
        expect(name.attributes('style')).toBeUndefined();
        expect(row.get('[data-slot="badge"]').text()).toBe('Known User');
        expect(row.text()).toContain('Hi');
        await row.trigger('click');

        expect(mocks.showUserDialog).toHaveBeenCalledWith('usr_1');
    });

    it('opens group dialog when clicking a group item', async () => {
        mocks.useSearchGroupApi.searchGroupResults.value = [
            {
                id: 'grp_1',
                iconUrl: 'https://example.com/group.png',
                name: 'Group One',
                memberCount: 12,
                shortCode: 'AB',
                discriminator: '1234',
                description: 'desc'
            }
        ];

        const wrapper = mountSearch();

        await wrapper.get('[data-testid="set-tab-group"]').trigger('click');
        const items = wrapper.findAll('.item');
        await items[items.length - 1].trigger('click');

        expect(mocks.showGroupDialog).toHaveBeenCalledWith('grp_1');
    });
});
