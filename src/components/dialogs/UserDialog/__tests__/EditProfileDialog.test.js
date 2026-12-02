import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { flushPromises, shallowMount } from '@vue/test-utils';
import { nextTick, reactive } from 'vue';

vi.mock('vue-i18n', () => ({
    useI18n: () => ({ t: (key) => key })
}));
vi.mock('vue-sonner', () => ({
    toast: { success: vi.fn(), info: vi.fn(), warning: vi.fn() }
}));
vi.mock('../../../../stores', async () => {
    const { ref } = await import('vue');
    const userStore = {
        currentUser: ref({
            id: 'usr_self',
            status: 'active',
            statusDescription: '',
            pronouns: '',
            $languages: [],
            currentAvatarThumbnailImageUrl: ''
        }),
        isLocalUserVrcPlusSupporter: ref(false)
    };
    const galleryStore = {
        inventoryTable: ref([]),
        getInventory: vi.fn().mockResolvedValue(undefined),
        refreshGalleryTable: vi.fn()
    };
    return {
        useUserStore: () => userStore,
        useGalleryStore: () => galleryStore,
        useAuthStore: () => ({ cachedConfig: {} }),
        useModalStore: () => ({ confirm: vi.fn() })
    };
});
vi.mock('../../../../api', () => ({
    userRequest: {
        saveProfile: vi.fn().mockResolvedValue({}),
        saveCurrentUser: vi.fn().mockResolvedValue({})
    }
}));
vi.mock('../../../../shared/utils', () => ({
    languageClass: () => '',
    getFaviconUrl: () => '',
    arraysMatch: (first, second) =>
        JSON.stringify(first) === JSON.stringify(second),
    debounce: (callback) => callback
}));
vi.mock('../../../../coordinators/userCoordinator', () => ({
    updateUserDialogProfile: vi.fn()
}));
vi.mock('../composables/useStatusPresets', async () => {
    const { ref } = await import('vue');
    return {
        useStatusPresets: () => ({
            presets: ref([]),
            addPreset: vi.fn(),
            removePreset: vi.fn(),
            getStatusClass: () => '',
            MAX_PRESETS: 10
        })
    };
});

import EditProfileDialog from '../EditProfileDialog.vue';
import { useGalleryStore, useUserStore } from '../../../../stores';
import { userRequest } from '../../../../api';
import { updateUserDialogProfile } from '../../../../coordinators/userCoordinator';
import { getProfileEditorSeed } from '../../../../shared/utils/profileEditor';

const cosmeticTypes = ['iconFrame', 'nameplateEffect', 'profileEffect'];
let wrapper;

function mountEditor(overrides = {}) {
    const profile = {
        bio: '',
        bioLinks: [],
        bannerColor: '',
        bannerUrl: '',
        bannerType: 'color',
        iconUrl: '',
        themeId: '',
        backgroundType: 'default',
        backgroundTextureId: '',
        backgroundGradientBottom: '',
        backgroundGradientTop: '',
        ...Object.fromEntries(
            cosmeticTypes.map((type) => [type, `old-${type}`])
        )
    };
    const dialog = reactive({
        ...getProfileEditorSeed(useUserStore().currentUser.value, {
            publicProfileRef: profile
        }),
        visible: true,
        loading: false,
        cosmeticsOnly: true,
        socialStatusHistoryTable: [],
        ...overrides
    });
    wrapper = shallowMount(EditProfileDialog, {
        props: { editProfileDialog: dialog },
        global: {
            renderStubDefaultSlot: true,
            stubs: {
                Dialog: {
                    props: ['open'],
                    template: '<div v-if="open"><slot /></div>'
                },
                Button: {
                    props: ['disabled'],
                    template: '<button :disabled="disabled"><slot /></button>'
                }
            }
        }
    });
    return dialog;
}

async function save() {
    const update = wrapper
        .findAll('button')
        .find((item) => item.text() === 'dialog.bio.update');
    await update.trigger('click');
    await flushPromises();
}

describe('profile cosmetics editor', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        useGalleryStore().inventoryTable.value = [
            ...cosmeticTypes.map((itemType) => ({
                itemType,
                templateId: `new-${itemType}`,
                name: `Owned ${itemType}`,
                imageUrl: ''
            })),
            {
                itemType: 'emoji',
                templateId: 'other-item',
                name: 'Other inventory item',
                imageUrl: ''
            }
        ];
    });

    afterEach(() => {
        wrapper?.unmount();
        vi.restoreAllMocks();
    });

    test('shows all three decorations together in a dedicated editor', () => {
        mountEditor();

        expect(wrapper.findAll('section')).toHaveLength(3);
        for (const type of cosmeticTypes) {
            expect(
                wrapper.find(`[data-profile-section="${type}"]`).exists()
            ).toBe(true);
        }
        expect(wrapper.text()).toContain('dialog.edit_profile.cosmetics');
        expect(wrapper.text()).toContain(
            'dialog.edit_profile.owned_cosmetics_hint'
        );
        expect(wrapper.text()).not.toContain('dialog.social_status.header');
        expect(wrapper.text()).not.toContain('dialog.bio.header');
        expect(useGalleryStore().getInventory).toHaveBeenCalledTimes(1);
    });

    test('preserves the complete profile editor for normal opening', () => {
        mountEditor({ cosmeticsOnly: false });

        expect(wrapper.findAll('section')).toHaveLength(11);
        expect(wrapper.text()).toContain('dialog.user.actions.edit_profile');
        expect(wrapper.text()).toContain('dialog.social_status.header');
        expect(wrapper.text()).toContain('dialog.bio.header');
        expect(wrapper.text()).not.toContain(
            'dialog.edit_profile.owned_cosmetics_hint'
        );
    });

    test('refreshes inventory when reopened and can return to full profile mode', async () => {
        const dialog = mountEditor();
        dialog.visible = false;
        await nextTick();
        dialog.cosmeticsOnly = false;
        dialog.visible = true;
        await nextTick();

        expect(useGalleryStore().getInventory).toHaveBeenCalledTimes(2);
        expect(wrapper.findAll('section')).toHaveLength(11);
        expect(wrapper.text()).toContain('dialog.user.actions.edit_profile');
    });

    test('does not save while profile loading is in progress', async () => {
        const dialog = mountEditor({ loading: true });
        dialog.iconFrame = 'new-iconFrame';
        await save();

        expect(dialog.visible).toBe(true);
        expect(userRequest.saveProfile).not.toHaveBeenCalled();
        expect(userRequest.saveCurrentUser).not.toHaveBeenCalled();

        dialog.loading = false;
        await nextTick();
        await save();
        expect(userRequest.saveProfile).toHaveBeenCalledExactlyOnceWith({
            iconFrame: 'new-iconFrame'
        });
    });

    test('saves only decorations even if hidden profile values change', async () => {
        const dialog = mountEditor();
        Object.assign(dialog, {
            iconFrame: 'new-iconFrame',
            status: 'busy',
            statusDescription: 'Hidden status',
            pronouns: 'Hidden pronouns',
            bio: 'Hidden bio',
            bioLinks: ['https://example.com'],
            bannerColor: '#ffffff',
            bannerUrl: 'https://example.com/banner.png',
            bannerType: 'customImage',
            iconUrl: 'https://example.com/icon.png',
            themeId: 'hidden-theme',
            backgroundType: 'gradient',
            backgroundTextureId: 'hidden-texture',
            backgroundGradientBottom: '#ffffff',
            backgroundGradientTop: '#000000'
        });
        await save();

        expect(userRequest.saveProfile).toHaveBeenCalledExactlyOnceWith({
            iconFrame: 'new-iconFrame'
        });
        expect(userRequest.saveCurrentUser).not.toHaveBeenCalled();
    });

    test('continues to save ordinary fields in the complete profile editor', async () => {
        const dialog = mountEditor({ cosmeticsOnly: false });
        dialog.bio = 'Updated bio';
        dialog.pronouns = 'Updated pronouns';
        await save();

        expect(userRequest.saveProfile).toHaveBeenCalledExactlyOnceWith({
            bio: 'Updated bio'
        });
        expect(userRequest.saveCurrentUser).toHaveBeenCalledExactlyOnceWith({
            pronouns: 'Updated pronouns'
        });
    });

    test.each(cosmeticTypes)(
        'selects an owned %s and saves only its template ID',
        async (type) => {
            const dialog = mountEditor();
            const section = wrapper.get(`[data-profile-section="${type}"]`);
            expect(section.findAll('[aria-pressed]')).toHaveLength(1);
            expect(section.text()).not.toContain('Other inventory item');

            await section.get(`[aria-label="Owned ${type}"]`).trigger('click');
            expect(dialog[type]).toBe(`new-${type}`);
            await save();

            expect(userRequest.saveProfile).toHaveBeenCalledExactlyOnceWith({
                [type]: `new-${type}`
            });
            expect(userRequest.saveCurrentUser).not.toHaveBeenCalled();
            expect(updateUserDialogProfile).toHaveBeenCalledTimes(1);
            expect(dialog.visible).toBe(false);
        }
    );

    test('clears all three decorations through the existing profile endpoint', async () => {
        mountEditor();
        for (const type of cosmeticTypes) {
            await wrapper
                .get(`[data-profile-section="${type}"] button`)
                .trigger('click');
        }
        await save();

        expect(userRequest.saveProfile).toHaveBeenCalledExactlyOnceWith({
            iconFrame: '',
            nameplateEffect: '',
            profileEffect: ''
        });
        expect(userRequest.saveCurrentUser).not.toHaveBeenCalled();
    });

    test('shows empty inventory without offering unowned cosmetics', () => {
        useGalleryStore().inventoryTable.value = [];
        mountEditor();

        for (const type of cosmeticTypes) {
            const section = wrapper.get(`[data-profile-section="${type}"]`);
            expect(section.text()).toContain('common.no_data');
            expect(section.findAll('[aria-pressed]')).toHaveLength(0);
        }
    });

    test('does not save when the editor is cancelled', async () => {
        const dialog = mountEditor();
        const cancel = wrapper
            .findAll('button')
            .find((item) => item.text() === 'dialog.user.note_memo.cancel');
        await cancel.trigger('click');
        await flushPromises();

        expect(dialog.visible).toBe(false);
        expect(userRequest.saveProfile).not.toHaveBeenCalled();
        expect(userRequest.saveCurrentUser).not.toHaveBeenCalled();
    });

    test('does not send an unchanged profile', async () => {
        mountEditor();
        await save();

        expect(userRequest.saveProfile).not.toHaveBeenCalled();
        expect(userRequest.saveCurrentUser).not.toHaveBeenCalled();
    });
});
