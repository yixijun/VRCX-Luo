<template>
    <Dialog :open="isAutoChangeStatusDialogVisible" @update:open="(open) => !open && closeDialog()">
        <DialogContent
            class="flex max-h-[min(52rem,calc(100dvh-1.5rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(50rem,calc(100vw-1.5rem))]">
            <DialogHeader
                class="shrink-0 flex-row items-center gap-3 border-b border-border/70 px-4 py-3 pr-12 text-start sm:px-5 sm:pr-14">
                <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                    <Workflow class="size-5" aria-hidden="true" />
                </span>
                <DialogTitle class="text-base leading-snug sm:text-lg">
                    {{ t('view.settings.general.automation.auto_change_status') }}
                </DialogTitle>
            </DialogHeader>

            <div
                class="min-h-0 space-y-4 overflow-y-auto overscroll-contain bg-muted/25 px-4 py-3 [scrollbar-gutter:stable] sm:px-5 sm:py-4">
                <section
                    v-if="workflowDraft"
                    class="space-y-3"
                    :aria-labelledby="`${workflowId}-heading`"
                    :aria-busy="isSaving">
                    <div class="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                        <div class="min-w-0 flex-[1_1_17rem] space-y-1">
                            <h2 :id="`${workflowId}-heading`" class="text-sm font-semibold">
                                {{ workflowText('title') }}
                            </h2>
                            <p :id="`${workflowId}-priority`" class="text-xs leading-relaxed text-muted-foreground">
                                {{ workflowText('priority_hint') }}
                            </p>
                        </div>
                        <div
                            class="flex max-w-full items-center gap-3 rounded-lg border border-border/70 bg-card px-3 py-2">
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
                    <ol v-if="workflowDraft.rules.length" ref="ruleList" role="list" class="space-y-2.5">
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
                    <p
                        v-else
                        class="rounded-xl border border-dashed bg-card px-4 py-6 text-center text-sm text-muted-foreground">
                        {{ workflowText('empty') }}
                    </p>
                </section>
                <p v-else role="status" class="flex items-center gap-2 text-sm text-muted-foreground">
                    <LoaderCircle aria-hidden="true" class="size-4 motion-safe:animate-spin" />
                    {{ workflowText('loading') }}
                </p>

                <section
                    class="overflow-hidden rounded-xl border border-border/75 bg-card"
                    :aria-labelledby="`${workflowId}-invite-title`">
                    <div
                        class="flex items-center justify-between gap-3 border-b border-border/65 bg-muted/35 px-3 py-2.5 sm:px-4">
                        <div class="flex min-w-0 items-center gap-1.5">
                            <h2 :id="`${workflowId}-invite-title`" class="min-w-0 text-sm font-semibold">
                                <label :for="`${workflowId}-invite-enabled`">
                                    {{ t('view.settings.general.automation.auto_invite_request_accept') }}
                                </label>
                            </h2>
                            <TooltipWrapper
                                side="top"
                                :content="t('view.settings.general.automation.auto_invite_request_accept_tooltip')">
                                <span
                                    tabindex="0"
                                    class="shrink-0 rounded-full text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
                                    <Info class="size-4" aria-hidden="true" />
                                </span>
                            </TooltipWrapper>
                        </div>
                        <Switch
                            :id="`${workflowId}-invite-enabled`"
                            :model-value="autoAcceptInviteRequests !== 'Off'"
                            @update:model-value="handleAutoAcceptInviteSwitch" />
                    </div>

                    <FieldGroup class="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2 sm:p-4">
                        <Field class="sm:col-span-2">
                            <FieldContent>
                                <RadioGroup
                                    :model-value="autoAcceptInviteMode"
                                    :disabled="autoAcceptInviteRequests === 'Off'"
                                    class="flex flex-wrap gap-x-6 gap-y-2"
                                    @update:modelValue="handleAutoAcceptInviteModeChange">
                                    <div>
                                        <div class="flex items-center space-x-2">
                                            <RadioGroupItem :id="`${workflowId}-invite-all`" value="All Favorites" />
                                            <label :for="`${workflowId}-invite-all`">
                                                {{
                                                    t(
                                                        'view.settings.general.automation.auto_invite_request_accept_favs'
                                                    )
                                                }}
                                            </label>
                                        </div>
                                        <p class="text-xs text-muted-foreground ml-6">
                                            {{
                                                t(
                                                    'view.settings.general.automation.auto_invite_request_accept_favs_hint'
                                                )
                                            }}
                                        </p>
                                    </div>
                                    <div class="flex items-center space-x-2">
                                        <RadioGroupItem
                                            :id="`${workflowId}-invite-selected`"
                                            value="Selected Favorites" />
                                        <label :for="`${workflowId}-invite-selected`">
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
                            <FieldLabel :for="`${workflowId}-invite-groups`">
                                {{ t('view.settings.general.automation.auto_accept_invite_groups') }}
                            </FieldLabel>
                            <FieldContent>
                                <Select
                                    :model-value="autoAcceptInviteGroups"
                                    :disabled="autoAcceptInviteRequests !== 'Selected Favorites'"
                                    multiple
                                    @update:modelValue="setAutoAcceptInviteGroups">
                                    <SelectTrigger :id="`${workflowId}-invite-groups`" size="sm" class="w-full">
                                        <SelectValue
                                            :placeholder="
                                                t(
                                                    'view.settings.general.automation.auto_accept_invite_groups_placeholder'
                                                )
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
                            <FieldLabel :for="`${workflowId}-invite-statuses`">
                                {{ t('view.settings.general.automation.auto_accept_invite_statuses') }}
                            </FieldLabel>
                            <FieldContent>
                                <Select
                                    :model-value="autoAcceptInviteStatuses"
                                    :disabled="autoAcceptInviteRequests === 'Off'"
                                    multiple
                                    @update:modelValue="setAutoAcceptInviteStatuses">
                                    <SelectTrigger :id="`${workflowId}-invite-statuses`" size="sm" class="w-full">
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
                </section>
            </div>

            <DialogFooter
                v-if="workflowDraft"
                class="grid shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 border-t border-border/70 px-4 py-3 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:px-5">
                <Button
                    ref="addRuleButton"
                    type="button"
                    variant="outline"
                    class="justify-self-start whitespace-normal"
                    :disabled="isSaving"
                    @click="addRule">
                    <Plus />
                    {{ workflowText('add_rule') }}
                </Button>
                <p
                    v-if="saveFailed"
                    role="alert"
                    class="col-span-full row-start-2 text-xs text-destructive sm:col-span-1 sm:col-start-2 sm:row-start-1">
                    {{ workflowText('save_failed') }}
                </p>
                <p
                    v-else-if="hasDraftChanges"
                    class="col-span-full row-start-2 flex items-center gap-1.5 text-xs text-muted-foreground sm:col-span-1 sm:col-start-2 sm:row-start-1">
                    <span class="size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true"></span>
                    {{ workflowText('draft_hint') }}
                </p>
                <Button
                    type="button"
                    class="col-start-2 row-start-1 whitespace-normal sm:col-start-3"
                    :disabled="isSaving || !hasDraftChanges"
                    :aria-busy="isSaving"
                    @click="saveWorkflow">
                    <LoaderCircle v-if="isSaving" class="motion-safe:animate-spin" aria-hidden="true" />
                    {{ workflowText('save') }}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>

<script setup>
    import { Info, LoaderCircle, Plus, Workflow } from 'lucide-vue-next';
    import { computed, nextTick, ref, useId, useTemplateRef, watch } from 'vue';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';
    import { Button } from '@/components/ui/button';
    import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
    import { Field, FieldContent, FieldGroup, FieldLabel } from '@/components/ui/field';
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
    import { TooltipWrapper } from '@/components/ui/tooltip';
    import { createAutoStatusRule } from '@/shared/utils/autoStatusWorkflow';
    import { useFavoriteStore, useGeneralSettingsStore } from '../../../stores';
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
