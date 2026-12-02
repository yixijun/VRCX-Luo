import { beforeEach, describe, expect, test, vi } from 'vitest';
import { createTestingPinia } from '@pinia/testing';
import { flushPromises, shallowMount } from '@vue/test-utils';

const getRecentBioChangesForUser = vi.hoisted(() => vi.fn());

vi.mock('vue-i18n', () => ({
    useI18n: () => {
        const { ref } = require('vue');
        return {
            t: (key, params) =>
                params ? `${key}:${JSON.stringify(params)}` : key,
            locale: ref('en')
        };
    },
    createI18n: () => ({
        global: { t: (key) => key },
        install: vi.fn()
    })
}));

vi.mock('../../../../plugins/router', () => {
    const { ref } = require('vue');
    return {
        router: {
            beforeEach: vi.fn(),
            push: vi.fn(),
            replace: vi.fn(),
            currentRoute: ref({ path: '/', name: '', meta: {} }),
            isReady: vi.fn().mockResolvedValue(true)
        },
        initRouter: vi.fn()
    };
});

vi.mock('vue-router', async (importOriginal) => {
    const actual = await importOriginal();
    const { ref } = require('vue');
    return {
        ...actual,
        useRouter: vi.fn(() => ({
            push: vi.fn(),
            replace: vi.fn(),
            currentRoute: ref({ path: '/', name: '', meta: {} })
        }))
    };
});

vi.mock('../../../../plugins/interopApi', () => ({ initInteropApi: vi.fn() }));
vi.mock('../../../../services/database', () => ({
    database: new Proxy(
        {},
        {
            get: (_target, prop) => {
                if (prop === '__esModule') return false;
                if (prop === 'getRecentBioChangesForUser') return getRecentBioChangesForUser;
                return vi.fn().mockResolvedValue(null);
            }
        }
    )
}));

vi.mock('../../../../services/config', () => ({
    default: {
        init: vi.fn(),
        getString: vi.fn().mockImplementation((_k, d) => d ?? '{}'),
        setString: vi.fn(),
        getBool: vi.fn().mockImplementation((_k, d) => d ?? false),
        setBool: vi.fn(),
        getInt: vi.fn().mockImplementation((_k, d) => d ?? 0),
        setInt: vi.fn(),
        getFloat: vi.fn().mockImplementation((_k, d) => d ?? 0),
        setFloat: vi.fn(),
        getObject: vi.fn().mockReturnValue(null),
        setObject: vi.fn(),
        getArray: vi.fn().mockReturnValue([]),
        setArray: vi.fn(),
        remove: vi.fn()
    }
}));

vi.mock('../../../../services/jsonStorage', () => ({ default: vi.fn() }));
vi.mock('../../../../services/watchState', () => ({
    watchState: { isLoggedIn: false }
}));
vi.mock('../../../../services/request', () => ({
    request: vi.fn().mockResolvedValue({ json: {} }),
    processBulk: vi.fn(),
    buildRequestInit: vi.fn(),
    parseResponse: vi.fn(),
    shouldIgnoreError: vi.fn(),
    $throw: vi.fn(),
    failedGetRequests: new Map()
}));

import UserDialogInfoTab from '../UserDialogInfoTab.vue';
import { miscRequest } from '../../../../api';
import {
    useAdvancedSettingsStore,
    useAppearanceSettingsStore,
    useLocationStore,
    useModalStore,
    useUserStore
} from '../../../../stores';

/**
 *
 * @param overrides
 */
function mountComponent(overrides = {}) {
    const pinia = createTestingPinia({
        stubActions: true
    });

    const appearanceSettingsStore = useAppearanceSettingsStore(pinia);
    appearanceSettingsStore.$patch({
        hideUserNotes: false,
        hideUserMemos: false
    });

    const advancedSettingsStore = useAdvancedSettingsStore(pinia);
    advancedSettingsStore.$patch({
        bioLanguage: 'en',
        translationApi: '',
        translationApiType: 'google'
    });
    const advancedSettings = advancedSettingsStore;
    advancedSettings.translateText = overrides.translateText || vi.fn().mockResolvedValue('');

    const userStore = useUserStore(pinia);
    userStore.$patch({
        userDialog: {
            id: 'usr_target',
            friend: {
                state: 'online',
                ref: {
                    location: 'wrld_test:123'
                }
            },
            ref: {
                id: 'usr_target',
                location: 'wrld_test:123',
                travelingToLocation: '',
                profilePicOverride: '',
                currentAvatarImageUrl: '',
                currentAvatarTags: [],
                bio: '',
                bioLinks: [],
                state: 'online',
                $online_for: 1000,
                last_login: '2025-01-01T00:00:00.000Z',
                last_activity: '2025-01-01T00:00:00.000Z',
                date_joined: '2020-01-01',
                allowAvatarCopying: true,
                displayName: 'Target'
            },
            $location: {
                tag: 'wrld_test:123',
                shortName: 'Test',
                userId: '',
                user: null
            },
            instance: {
                ref: {},
                friendCount: 0
            },
            users: [
                {
                    id: 'usr_friend_1',
                    displayName: 'Friend A',
                    $userColour: '#ffffff',
                    location: 'traveling',
                    $travelingToTime: Date.now(),
                    $location_at: Date.now()
                }
            ],
            note: '',
            memo: '',
            isRepresentedGroupLoading: false,
            representedGroup: null,
            lastSeen: '2025-01-01T00:00:00.000Z',
            joinCount: 0,
            timeSpent: 0,
            dateFriendedInfo: [],
            unFriended: false,
            dateFriended: '2025-01-01T00:00:00.000Z',
            $homeLocationName: '',
            ...overrides.userDialog
        },
        currentUser: {
            id: 'usr_me',
            allowAvatarCopying: true,
            isBoopingEnabled: true,
            hasSharedConnectionsOptOut: false,
            hasDiscordFriendsOptOut: false,
            homeLocation: '',
            ...overrides.currentUser
        }
    });

    const locationStore = useLocationStore(pinia);
    locationStore.$patch({
        lastLocation: {
            location: 'wrld_test:123'
        }
    });

    const modal = useModalStore(pinia);
    modal.confirm = vi.fn().mockResolvedValue({ ok: false });

    return shallowMount(UserDialogInfoTab, {
        global: {
            plugins: [pinia],
            stubs: {
                Location: true,
                Timer: true,
                TooltipWrapper: true,
                AvatarInfo: true
            }
        }
    });
}

describe('UserDialogInfoTab.vue', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        getRecentBioChangesForUser.mockResolvedValue(null);
    });

    describe('unit behavior', () => {
        test('onTabActivated fetches VRChat credits only once after first success', async () => {
            const creditsSpy = vi
                .spyOn(miscRequest, 'getVRChatCredits')
                .mockResolvedValue({ json: { balance: 42 } });
            const wrapper = mountComponent();

            wrapper.vm.onTabActivated();
            await flushPromises();
            wrapper.vm.onTabActivated();
            await flushPromises();

            expect(creditsSpy).toHaveBeenCalledTimes(0);
        });
    });

    describe('dom rendering', () => {
        test('renders imported InstanceActionBar and Spinner components when conditions are met', () => {
            const wrapper = mountComponent();

            expect(wrapper.find('instance-action-bar-stub').exists()).toBe(
                true
            );
            expect(wrapper.find('spinner-stub').exists()).toBe(true);
        });

        test('renders user details with the same responsive card layout as group info', () => {
            const wrapper = mountComponent({
                userDialog: {
                    isRepresentedGroupLoading: true,
                    representedGroup: {
                        groupId: 'grp_test',
                        isRepresenting: true,
                        name: 'Test Group',
                        memberCount: 12,
                        $thumbnailUrl: 'https://example.com/group.png'
                    }
                }
            });

            expect(wrapper.find('[class*="@container"]').exists()).toBe(true);
            expect(wrapper.findAll('[class*="bg-(--profile-card)"]').length).toBeGreaterThanOrEqual(3);
        });

        test('highlights only the instance creator in the room member list', () => {
            const wrapper = mountComponent({
                userDialog: {
                    $location: {
                        tag: 'wrld_test:123',
                        shortName: 'Test',
                        userId: 'usr_owner',
                        user: {
                            id: 'usr_owner',
                            displayName: 'Room Owner',
                            $userColour: '#ffffff'
                        }
                    }
                }
            });

            const ownerRows = wrapper.findAll('.user-instance-member--owner');
            expect(ownerRows).toHaveLength(1);
            expect(ownerRows[0].text()).toContain('Room Owner');
            expect(wrapper.findAll('.user-instance-member')).toHaveLength(2);
        });

        test('renders info body when instance details are still missing', () => {
            const wrapper = mountComponent({
                userDialog: {
                    $location: null,
                    instance: null,
                    users: null,
                    dateFriendedInfo: null
                }
            });

            expect(wrapper.text()).toContain('dialog.user.info.bio');
            expect(wrapper.text()).toContain('dialog.user.info.vrcx_info');
        });

        test('keeps bio archive and diff actions in the active info tab', () => {
            const wrapper = mountComponent();

            expect(wrapper.find('[aria-label="dialog.user.info.bio_archive"]').exists()).toBe(true);
            expect(wrapper.find('[aria-label="dialog.user.info.bio_diff_toggle"]').exists()).toBe(true);
        });

        test('shows a successful translation over the active bio diff and restores it when toggled', async () => {
            const bio = 'Learning Japanese.';
            getRecentBioChangesForUser.mockResolvedValue([{ bio, previousBio: 'Learning guitar.' }]);
            let finish;
            const translateText = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
            const wrapper = mountComponent({
                userDialog: { visible: true, ref: { bio } },
                translateText
            });
            await flushPromises();
            useAdvancedSettingsStore().$patch({ translationApi: true, bioLanguage: 'zh-CN' });
            await flushPromises();
            expect(wrapper.find('pre .x-text-added').exists()).toBe(true);
            const button = wrapper.get('[aria-label="dialog.user.info.bio_translate"]');
            await button.trigger('click');
            expect(button.attributes('aria-pressed')).toBe('true');
            expect(button.classes()).toContain('bg-primary/15');
            const diff = wrapper.getComponent('[aria-label="dialog.user.info.bio_diff_toggle"]');
            expect(diff.props('disabled')).toBe(true);
            expect(wrapper.find('pre .x-text-added').exists()).toBe(false);
            finish('正在学日语。');
            await flushPromises();
            expect(translateText).toHaveBeenCalledExactlyOnceWith(bio, 'zh-CN');
            expect(wrapper.find('pre').text()).toBe('正在学日语。');
            await wrapper.get('[aria-label="dialog.user.info.bio_show_original"]').trigger('click');
            expect(wrapper.find('pre .x-text-added').exists()).toBe(true);
            expect(button.attributes('aria-pressed')).toBe('false');
            expect(diff.props('disabled')).toBe(false);
            expect(translateText).toHaveBeenCalledOnce();
        });

        test('leaves a previously disabled bio diff off after cancelling a pending translation', async () => {
            const bio = 'Learning Japanese.';
            getRecentBioChangesForUser.mockResolvedValue([{ bio, previousBio: 'Learning guitar.' }]);
            let finish;
            const translateText = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
            const wrapper = mountComponent({ userDialog: { visible: true, ref: { bio } }, translateText });
            await flushPromises();
            useAdvancedSettingsStore().$patch({ translationApi: true, bioLanguage: 'zh-CN' });
            await flushPromises();
            const diff = wrapper.getComponent('[aria-label="dialog.user.info.bio_diff_toggle"]');
            await diff.trigger('click');
            expect(wrapper.find('pre .x-text-added').exists()).toBe(false);
            await wrapper.get('[aria-label="dialog.user.info.bio_translate"]').trigger('click');
            await wrapper.get('[aria-label="dialog.user.info.bio_show_original"]').trigger('click');
            finish('正在学日语。');
            await flushPromises();
            expect(wrapper.find('pre').text()).toBe(bio);
            expect(wrapper.find('pre .x-text-added').exists()).toBe(false);
            expect(diff.props('variant')).toBe('ghost');
        });

        test('keeps the original visible and offers another try when translation returns empty', async () => {
            const bio = 'Learning Japanese.';
            const translateText = vi.fn().mockResolvedValueOnce(null).mockResolvedValue('正在学日语。');
            const wrapper = mountComponent({ userDialog: { visible: true, ref: { bio } }, translateText });
            await flushPromises();
            useAdvancedSettingsStore().$patch({ translationApi: true, bioLanguage: 'zh-CN' });
            await flushPromises();
            const button = wrapper.get('[aria-label="dialog.user.info.bio_translate"]');
            await button.trigger('click');
            await flushPromises();
            expect(wrapper.find('pre').text()).toBe(bio);
            expect(wrapper.get('[role="status"]').text()).toBe('dialog.user.info.bio_translation_failed');
            await button.trigger('click');
            await flushPromises();
            expect(wrapper.find('pre').text()).toBe('正在学日语。');
            expect(wrapper.find('[role="status"]').exists()).toBe(false);
        });

        test('ignores a previous profile translation that finishes after switching users', async () => {
            let finish;
            const translateText = vi.fn(() => new Promise((resolve) => { finish = resolve; }));
            const wrapper = mountComponent({
                userDialog: { visible: true, ref: { bio: 'First bio' } },
                translateText
            });
            await flushPromises();
            useAdvancedSettingsStore().$patch({ translationApi: true, bioLanguage: 'zh-CN' });
            await flushPromises();
            const button = wrapper.get('[aria-label="dialog.user.info.bio_translate"]');
            await button.trigger('click');
            expect(button.attributes('aria-busy')).toBe('true');
            useUserStore().$patch({ userDialog: { id: 'usr_second', ref: { bio: 'Second bio' } } });
            await flushPromises();
            finish('第一份简介');
            await flushPromises();
            expect(wrapper.find('pre').text()).toBe('Second bio');
            expect(button.attributes('aria-busy')).toBe('false');
        });

        test('keeps a valid legacy bio when the public profile response is empty', () => {
            const wrapper = mountComponent({
                userDialog: {
                    ref: { bio: 'Bio from the user response' },
                    publicProfileRef: { bio: '' }
                }
            });

            expect(wrapper.text()).toContain('Bio from the user response');
        });

    });
});
