<template>
    <Dialog :open="isAutoChangeStatusDialogVisible" @update:open="(open) => !open && closeDialog()">
        <DialogContent
            class="flex max-h-[min(52rem,calc(100dvh-1.5rem))] flex-col overflow-hidden sm:max-w-[min(48rem,calc(100vw-1.5rem))]">
            <DialogHeader class="pr-10">
                <DialogTitle>{{ t('view.settings.general.automation.auto_change_status') }}</DialogTitle>
            </DialogHeader>

            <div class="min-h-0 space-y-5 overflow-y-auto overscroll-contain p-1">
                <section
                    v-if="workflowDraft"
                    class="space-y-3"
                    :aria-labelledby="`${workflowId}-heading`"
                    :aria-busy="isSaving">
                    <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                        <h2 :id="`${workflowId}-heading`" class="text-sm font-semibold">
                            {{ workflowText('title') }}
                        </h2>
                        <div class="flex items-center gap-2">
                            <FieldLabel :for="`${workflowId}-enabled`">
                                {{ t('view.settings.general.automation.auto_change_status_switch') }}
                            </FieldLabel>
                            <Switch
                                :id="`${workflowId}-enabled`"
                                v-model="workflowDraft.enabled"
                                :disabled="isSaving"
                                :aria-describedby="`${workflowId}-priority`" />
                        </div>
                    </div>
                    <p :id="`${workflowId}-priority`" class="text-sm text-muted-foreground">
                        {{ workflowText('priority_hint') }}
                    </p>
                    <ol v-if="workflowDraft.rules.length" ref="ruleList" role="list" class="space-y-3">
                        <AutoStatusRuleCard
                            v-for="(rule, index) in workflowDraft.rules"
                            :key="rule.id"
                            :rule="rule"
                            :number="index + 1"
                            :favorite-friend-groups="favoriteFriendGroups"
                            :local-friend-favorite-groups="localFriendFavoriteGroups"
                            :can-move-up="index > 0"
                            :can-move-down="index < workflowDraft.rules.length - 1"
                            :disabled="isSaving"
                            @update="updateRule(index, $event)"
                            @move="moveRule(index, $event)"
                            @delete="deleteRule(index)" />
                    </ol>
                    <p v-else class="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
                        {{ workflowText('empty') }}
                    </p>
                    <Button
                        ref="addRuleButton"
                        type="button"
                        size="sm"
                        variant="outline"
                        :disabled="isSaving"
                        @click="addRule">
                        <Plus />
                        {{ workflowText('add_rule') }}
                    </Button>
                </section>
                <p v-else role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
                    <LoaderCircle aria-hidden="true" class="size-4 motion-safe:animate-spin" />
                    {{ workflowText('loading') }}
                </p>

                <FieldSeparator />

                <FieldGroup class="gap-4">
                    <SimpleSwitch
                        :label="t('view.settings.general.automation.auto_invite_request_accept')"
                        :tooltip="t('view.settings.general.automation.auto_invite_request_accept_tooltip')"
                        :value="autoAcceptInviteRequests !== 'Off'"
                        @change="handleAutoAcceptInviteSwitch" />

                    <Field>
                        <FieldContent>
                            <RadioGroup
                                :model-value="autoAcceptInviteMode"
                                :disabled="autoAcceptInviteRequests === 'Off'"
                                class="flex flex-wrap gap-2"
                                @update:modelValue="handleAutoAcceptInviteModeChange">
                                <div>
                                    <div class="flex items-center space-x-2">
                                        <RadioGroupItem id="autoAcceptInvite-all" value="All Favorites" />
                                        <label for="autoAcceptInvite-all">
                                            {{ t('view.settings.general.automation.auto_invite_request_accept_favs') }}
                                        </label>
                                    </div>
                                    <p class="text-xs text-muted-foreground ml-6">
                                        {{ t('view.settings.general.automation.auto_invite_request_accept_favs_hint') }}
                                    </p>
                                </div>
                                <div class="flex items-center space-x-2">
                                    <RadioGroupItem id="autoAcceptInvite-selected" value="Selected Favorites" />
                                    <label for="autoAcceptInvite-selected">
                                        {{
                                            t(
                                                'view.settings.general.automation.auto_invite_request_accept_selected_favs'
                                            )
                                        }}
                                    </label>
                                </div>
                            </RadioGroup>
                        </FieldContent>
                    </Field>

                    <Field>
                        <FieldLabel>{{ t('view.settings.general.automation.auto_accept_invite_groups') }}</FieldLabel>
                        <FieldContent>
                            <Select
                                :model-value="autoAcceptInviteGroups"
                                :disabled="autoAcceptInviteRequests !== 'Selected Favorites'"
                                multiple
                                @update:modelValue="setAutoAcceptInviteGroups">
                                <SelectTrigger size="sm">
                                    <SelectValue
                                        :placeholder="
                                            t('view.settings.general.automation.auto_accept_invite_groups_placeholder')
                                        " />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectGroup>
                                        <SelectItem
                                            v-for="group in favoriteFriendGroups"
                                            :key="group.key"
                                            :value="group.key">
                                            {{ group.displayName }}
                                        </SelectItem>
                                    </SelectGroup>
                                    <template v-if="localFriendFavoriteGroups.length">
                                        <SelectSeparator />
                                        <SelectGroup>
                                            <SelectItem
                                                v-for="group in localFriendFavoriteGroups"
                                                :key="'local:' + group"
                                                :value="'local:' + group">
                                                {{ group }}
                                            </SelectItem>
                                        </SelectGroup>
                                    </template>
                                </SelectContent>
                            </Select>
                        </FieldContent>
                    </Field>

                    <Field>
                        <FieldLabel>{{ t('view.settings.general.automation.auto_accept_invite_statuses') }}</FieldLabel>
                        <FieldContent>
                            <Select
                                :model-value="autoAcceptInviteStatuses"
                                :disabled="autoAcceptInviteRequests === 'Off'"
                                multiple
                                @update:modelValue="setAutoAcceptInviteStatuses">
                                <SelectTrigger size="sm">
                                    <SelectValue
                                        :placeholder="
                                            t(
                                                'view.settings.general.automation.auto_accept_invite_statuses_placeholder'
                                            )
                                        " />
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="join me">
                                        <i class="x-user-status joinme"></i> {{ t('dialog.user.status.join_me') }}
                                    </SelectItem>
                                    <SelectItem value="active">
                                        <i class="x-user-status online"></i> {{ t('dialog.user.status.online') }}
                                    </SelectItem>
                                    <SelectItem value="ask me">
                                        <i class="x-user-status askme"></i> {{ t('dialog.user.status.ask_me') }}
                                    </SelectItem>
                                    <SelectItem value="busy">
                                        <i class="x-user-status busy"></i> {{ t('dialog.user.status.busy') }}
                                    </SelectItem>
                                </SelectContent>
                            </Select>
                        </FieldContent>
                    </Field>
                </FieldGroup>
            </div>

            <DialogFooter
                v-if="workflowDraft"
                class="shrink-0 flex-wrap items-center gap-2 border-t pt-3 sm:justify-between">
                <p v-if="saveFailed" role="alert" class="text-sm text-destructive">
                    {{ workflowText('save_failed') }}
                </p>
                <p v-else class="text-sm text-muted-foreground">
                    {{ workflowText('draft_hint') }}
                </p>
                <Button
                    type="button"
                    :disabled="isSaving || !hasDraftChanges"
                    :aria-busy="isSaving"
                    @click="saveWorkflow">
                    <LoaderCircle v-if="isSaving" class="motion-safe:animate-spin" />
                    {{ workflowText('save') }}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>

<script setup>
    import { LoaderCircle, Plus } from 'lucide-vue-next';
    import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';
    import { Button } from '@/components/ui/button';
    import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
    import { Field, FieldContent, FieldGroup, FieldLabel, FieldSeparator } from '@/components/ui/field';
    import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
    import {
        Select,
        SelectContent,
        SelectGroup,
        SelectItem,
        SelectSeparator,
        SelectTrigger,
        SelectValue
    } from '@/components/ui/select';
    import { Switch } from '@/components/ui/switch';
    import { createAutoStatusRule } from '@/shared/utils/autoStatusWorkflow';
    import { useFavoriteStore, useGeneralSettingsStore } from '../../../stores';
    import SimpleSwitch from '../../Settings/components/SimpleSwitch.vue';
    import AutoStatusRuleCard from '../components/AutoStatusRuleCard.vue';

    const props = defineProps({
        isAutoChangeStatusDialogVisible: Boolean
    });

    const emit = defineEmits(['close']);

    const { t } = useI18n();
    const generalSettingsStore = useGeneralSettingsStore();
    const { autoStateWorkflow, autoAcceptInviteRequests, autoAcceptInviteGroups, autoAcceptInviteStatuses } =
        storeToRefs(generalSettingsStore);
    const {
        saveAutoStateWorkflow,
        setAutoAcceptInviteRequests,
        setAutoAcceptInviteGroups,
        setAutoAcceptInviteStatuses
    } = generalSettingsStore;

    const favoriteStore = useFavoriteStore();
    const { favoriteFriendGroups, localFriendFavoriteGroups } = storeToRefs(favoriteStore);

    const workflowId = useId();
    const ruleList = useTemplateRef('ruleList');
    const addRuleButton = useTemplateRef('addRuleButton');
    const workflowDraft = ref(null);
    const savedWorkflow = ref('');
    const isSaving = ref(false);
    const saveFailed = ref(false);
    const hasDraftChanges = computed(() => JSON.stringify(workflowDraft.value) !== savedWorkflow.value);

    watch(
        [() => props.isAutoChangeStatusDialogVisible, autoStateWorkflow],
        ([visible, workflow], [wasVisible]) => {
            if (!workflow) {
                workflowDraft.value = null;
            } else if (!workflowDraft.value || (visible && (!wasVisible || !hasDraftChanges.value))) {
                resetDraft(workflow);
            }
        },
        { immediate: true }
    );

    function workflowText(key) {
        return t(`view.settings.general.automation.workflow.${key}`);
    }

    function resetDraft(workflow) {
        workflowDraft.value = {
            enabled: workflow.enabled,
            rules: workflow.rules.map((rule) => ({
                ...rule,
                instanceTypes: [...rule.instanceTypes],
                favoriteGroups: [...rule.favoriteGroups]
            }))
        };
        savedWorkflow.value = JSON.stringify(workflowDraft.value);
        saveFailed.value = false;
    }

    async function focusRule(index, selector) {
        await nextTick();
        const rule = ruleList.value?.children[index];
        const control = selector && rule?.querySelector(selector);
        (control && !control.disabled ? control : (rule ?? addRuleButton.value?.$el))?.focus();
    }

    function addRule() {
        const index = workflowDraft.value.rules.length;
        workflowDraft.value.rules.push(createAutoStatusRule());
        focusRule(index);
    }

    function updateRule(index, patch) {
        const rule = workflowDraft.value.rules[index];
        workflowDraft.value.rules[index] = { ...rule, ...patch };
    }

    function moveRule(index, distance) {
        const rules = [...workflowDraft.value.rules];
        const destination = index + distance;
        if (destination < 0 || destination >= rules.length) return;
        [rules[index], rules[destination]] = [rules[destination], rules[index]];
        workflowDraft.value.rules = rules;
        focusRule(destination, distance < 0 ? '[data-move-up]' : '[data-move-down]');
    }

    function deleteRule(index) {
        const rules = workflowDraft.value.rules;
        rules.splice(index, 1);
        focusRule(Math.min(index, rules.length - 1));
    }

    async function saveWorkflow() {
        if (!workflowDraft.value || isSaving.value || !hasDraftChanges.value) return;
        isSaving.value = true;
        saveFailed.value = false;
        try {
            await saveAutoStateWorkflow(workflowDraft.value);
            if (autoStateWorkflow.value) resetDraft(autoStateWorkflow.value);
        } catch {
            saveFailed.value = true;
        } finally {
            isSaving.value = false;
        }
    }

    const autoAcceptInviteMode = computed(() =>
        autoAcceptInviteRequests.value === 'Off' ? 'All Favorites' : autoAcceptInviteRequests.value
    );

    function handleAutoAcceptInviteSwitch(enabled) {
        setAutoAcceptInviteRequests(enabled ? autoAcceptInviteMode.value : 'Off');
    }

    function handleAutoAcceptInviteModeChange(value) {
        setAutoAcceptInviteRequests(value);
    }

    function closeDialog() {
        emit('close');
    }
</script>
