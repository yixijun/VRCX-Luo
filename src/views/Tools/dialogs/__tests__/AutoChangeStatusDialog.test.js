import { beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import { nextTick, ref } from 'vue';

const mocks = vi.hoisted(() => ({
    generalStore: {
        get autoStateWorkflow() {
            return autoStateWorkflow;
        },
        autoAcceptInviteRequests: { __v_isRef: true, value: 'Off' },
        autoAcceptInviteGroups: { __v_isRef: true, value: [] },
        autoAcceptInviteStatuses: { __v_isRef: true, value: [] },
        saveAutoStateWorkflow: vi.fn(),
        setAutoAcceptInviteRequests: vi.fn(),
        setAutoAcceptInviteGroups: vi.fn(),
        setAutoAcceptInviteStatuses: vi.fn()
    },
    favoriteStore: {
        favoriteFriendGroups: {
            __v_isRef: true,
            value: [{ key: 'grp_a', displayName: 'Group A' }]
        },
        localFriendFavoriteGroups: { __v_isRef: true, value: ['Local A'] }
    }
}));

vi.mock('pinia', async (i) => ({ ...(await i()), storeToRefs: (s) => s }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (k) => k }) }));

vi.mock('../../../../stores', () => ({
    useGeneralSettingsStore: () => mocks.generalStore,
    useFavoriteStore: () => mocks.favoriteStore
}));

vi.mock('../../../../shared/constants', () => ({
    accessTypeLocaleKeyMap: {
        invite: 'access.invite',
        invitePlus: 'access.invite_plus',
        friends: 'access.friends',
        friendsPlus: 'access.friends_plus',
        public: 'access.public',
        groupPublic: 'access.group_public',
        groupPlus: 'access.group_plus',
        groupMembers: 'access.group_members',
        group: 'access.group'
    }
}));

vi.mock('@/components/ui/dialog', () => ({
    Dialog: {
        emits: ['update:open'],
        template:
            '<div><button data-testid="dialog-close" @click="$emit(\'update:open\', false)" /><slot /></div>'
    },
    DialogContent: { template: '<div><slot /></div>' },
    DialogFooter: { template: '<footer><slot /></footer>' },
    DialogHeader: { template: '<div><slot /></div>' },
    DialogTitle: { template: '<h2><slot /></h2>' }
}));

vi.mock('@/components/ui/field', () => ({
    Field: { template: '<div><slot /></div>' },
    FieldContent: { template: '<div><slot /></div>' },
    FieldGroup: { template: '<div><slot /></div>' },
    FieldLabel: { template: '<div><slot /></div>' },
    FieldSeparator: { template: '<div><slot /></div>' }
}));

vi.mock('@/components/ui/select', () => ({
    Select: {
        props: ['modelValue'],
        emits: ['update:modelValue'],
        template: '<div><slot /></div>'
    },
    SelectContent: { template: '<div><slot /></div>' },
    SelectGroup: { template: '<div><slot /></div>' },
    SelectItem: { template: '<div><slot /></div>' },
    SelectSeparator: { template: '<div><slot /></div>' },
    SelectTrigger: { template: '<div><slot /></div>' },
    SelectValue: { template: '<div><slot /></div>' }
}));

vi.mock('@/components/ui/button', () => ({
    Button: { template: '<button><slot /></button>' }
}));

vi.mock('@/components/ui/switch', () => ({
    Switch: {
        props: ['modelValue'],
        emits: ['update:modelValue'],
        template:
            '<button role="switch" :aria-checked="modelValue" @click="$emit(\'update:modelValue\', !modelValue)" />'
    }
}));

vi.mock('@/components/ui/radio-group', () => ({
    RadioGroup: {
        emits: ['update:modelValue'],
        template:
            '<div data-testid="radio-group"><button class="emit-false" @click="$emit(\'update:modelValue\', \'false\')" /><button class="emit-true" @click="$emit(\'update:modelValue\', \'true\')" /><button class="emit-all" @click="$emit(\'update:modelValue\', \'All Favorites\')" /><slot /></div>'
    },
    RadioGroupItem: { template: '<div />' }
}));

vi.mock('@/components/ui/input', () => ({
    Input: { template: '<input />' }
}));

vi.mock('../../../Settings/components/SimpleSwitch.vue', () => ({
    default: {
        props: ['label'],
        emits: ['change'],
        template:
            '<div data-testid="simple-switch" :data-label="label"><button class="emit-true" @click="$emit(\'change\', true)" /><button class="emit-false" @click="$emit(\'change\', false)" /></div>'
    }
}));

import AutoChangeStatusDialog from '../AutoChangeStatusDialog.vue';
import { Select } from '@/components/ui/select';

const autoStateWorkflow = ref(null);
const savedRule = {
    id: 'saved-rule',
    enabled: true,
    presence: 'alone',
    instanceTypes: ['invite'],
    favoriteGroups: [],
    status: 'active',
    overrideDescription: false,
    description: ''
};

function mountDialog() {
    return mount(AutoChangeStatusDialog, {
        props: { isAutoChangeStatusDialogVisible: true }
    });
}

function addButton(wrapper) {
    return wrapper
        .findAll('button')
        .find((button) => button.text().endsWith('workflow.add_rule'));
}

function saveButton(wrapper) {
    return wrapper.get('footer button');
}

function ruleCards(wrapper) {
    return wrapper.findAll('[data-testid="auto-status-rule"]');
}

describe('AutoChangeStatusDialog.vue', () => {
    beforeEach(() => {
        const { generalStore } = mocks;
        autoStateWorkflow.value = {
            enabled: true,
            rules: [savedRule]
        };
        generalStore.saveAutoStateWorkflow.mockReset();
        generalStore.saveAutoStateWorkflow.mockImplementation(
            async (workflow) => {
                generalStore.autoStateWorkflow.value = workflow;
            }
        );
        mocks.generalStore.autoAcceptInviteRequests.value = 'Off';
        mocks.generalStore.setAutoAcceptInviteRequests.mockClear();
    });

    it('emits close when dialog is closed', async () => {
        const wrapper = mountDialog();

        await wrapper.get('[data-testid="dialog-close"]').trigger('click');

        expect(wrapper.emitted('close')).toEqual([[]]);
    });

    it('continues to apply invite acceptance settings independently', async () => {
        const wrapper = mountDialog();

        const autoAcceptSwitch = wrapper
            .findAll('[data-testid="simple-switch"]')
            .find((node) =>
                node
                    .attributes('data-label')
                    ?.includes(
                        'view.settings.general.automation.auto_invite_request_accept'
                    )
            );

        await autoAcceptSwitch.find('.emit-false').trigger('click');
        expect(
            mocks.generalStore.setAutoAcceptInviteRequests
        ).toHaveBeenCalledWith('Off');

        await autoAcceptSwitch.find('.emit-true').trigger('click');
        expect(
            mocks.generalStore.setAutoAcceptInviteRequests
        ).toHaveBeenCalledWith('All Favorites');

        expect(mocks.generalStore.saveAutoStateWorkflow).not.toHaveBeenCalled();
    });

    it('only applies edited and reordered rules after saving the draft', async () => {
        const wrapper = mountDialog();
        expect(saveButton(wrapper).attributes('disabled')).toBeDefined();

        const select = ruleCards(wrapper)[0]
            .findAllComponents(Select)
            .find((field) => field.props('modelValue') === 'alone');
        select.vm.$emit('update:modelValue', 'withFriends');
        await nextTick();
        await wrapper.get('section [role="switch"]').trigger('click');
        await addButton(wrapper).trigger('click');
        expect(ruleCards(wrapper)).toHaveLength(2);
        expect(
            ruleCards(wrapper)[1]
                .get('[role="switch"]')
                .attributes('aria-checked')
        ).toBe('false');

        await ruleCards(wrapper)[1].get('[data-move-up]').trigger('click');
        expect(mocks.generalStore.autoStateWorkflow.value.rules).toEqual([
            savedRule
        ]);
        expect(mocks.generalStore.saveAutoStateWorkflow).not.toHaveBeenCalled();

        await saveButton(wrapper).trigger('click');
        await flushPromises();

        expect(mocks.generalStore.saveAutoStateWorkflow).toHaveBeenCalledWith({
            enabled: false,
            rules: [
                expect.objectContaining({ enabled: false }),
                { ...savedRule, presence: 'withFriends' }
            ]
        });
        expect(saveButton(wrapper).attributes('disabled')).toBeDefined();
    });

    it('loads settings into a pristine draft and keeps edits when saving fails', async () => {
        const { generalStore } = mocks;
        generalStore.autoStateWorkflow.value = null;
        const wrapper = mountDialog();
        expect(ruleCards(wrapper)).toHaveLength(0);
        expect(wrapper.get('[role="status"]').text()).toContain(
            'workflow.loading'
        );
        expect(wrapper.find('footer button').exists()).toBe(false);

        generalStore.autoStateWorkflow.value = {
            enabled: true,
            rules: [savedRule]
        };
        await nextTick();
        expect(ruleCards(wrapper)).toHaveLength(1);

        const deleteButton = ruleCards(wrapper)[0].get(
            'button[aria-label$="workflow.delete_rule"]'
        );
        await deleteButton.trigger('click');
        generalStore.saveAutoStateWorkflow.mockRejectedValueOnce(
            new Error('write failed')
        );
        await saveButton(wrapper).trigger('click');
        await flushPromises();

        expect(wrapper.get('[role="alert"]').text()).toContain(
            'workflow.save_failed'
        );
        expect(ruleCards(wrapper)).toHaveLength(0);
        expect(generalStore.autoStateWorkflow.value.rules).toEqual([savedRule]);
        expect(saveButton(wrapper).attributes('disabled')).toBeUndefined();

        await wrapper.setProps({ isAutoChangeStatusDialogVisible: false });
        await wrapper.setProps({ isAutoChangeStatusDialogVisible: true });
        expect(ruleCards(wrapper)).toHaveLength(1);
        expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    });

    it('keeps an unavailable saved favorite group removable', async () => {
        autoStateWorkflow.value = {
            enabled: true,
            rules: [
                {
                    ...savedRule,
                    presence: 'withFriends',
                    favoriteGroups: ['local:Old Group']
                }
            ]
        };
        const wrapper = mountDialog();
        const groupField = ruleCards(wrapper)[0]
            .findAllComponents(Select)
            .find(
                (field) => field.props('modelValue')?.[0] === 'local:Old Group'
            );

        expect(groupField.text()).toContain('local:Old Group');
        groupField.vm.$emit('update:modelValue', []);
        await nextTick();
        await saveButton(wrapper).trigger('click');

        expect(mocks.generalStore.saveAutoStateWorkflow).toHaveBeenCalledWith({
            enabled: true,
            rules: [
                { ...savedRule, presence: 'withFriends', favoriteGroups: [] }
            ]
        });
    });
});
