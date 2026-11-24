<template>
    <li
        class="min-w-0 rounded-xl border bg-card p-3 outline-none focus-visible:ring-2 focus-visible:ring-ring sm:p-4"
        tabindex="-1"
        data-testid="auto-status-rule">
        <div class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <h3 class="text-sm font-semibold">
                {{ workflowText('rule_title', { number }) }}
            </h3>
            <div class="flex flex-wrap items-center gap-1">
                <FieldLabel :for="`${fieldId}-enabled`" class="mr-1">
                    {{ workflowText('rule_enabled') }}
                </FieldLabel>
                <Switch
                    :id="`${fieldId}-enabled`"
                    :model-value="rule.enabled"
                    :disabled="disabled"
                    class="mr-2"
                    @update:model-value="emit('update', { enabled: $event })" />
                <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    data-move-up
                    :aria-label="t('status_bar.move_up')"
                    :title="t('status_bar.move_up')"
                    :disabled="disabled || !canMoveUp"
                    @click="emit('move', -1)">
                    <ArrowUp />
                </Button>
                <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    data-move-down
                    :aria-label="t('status_bar.move_down')"
                    :title="t('status_bar.move_down')"
                    :disabled="disabled || !canMoveDown"
                    @click="emit('move', 1)">
                    <ArrowDown />
                </Button>
                <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    :aria-label="workflowText('delete_rule')"
                    :title="workflowText('delete_rule')"
                    :disabled="disabled"
                    @click="emit('delete')">
                    <Trash2 />
                </Button>
            </div>
        </div>

        <div class="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
            <fieldset :disabled="disabled" class="min-w-0 space-y-3 rounded-lg border px-3 pb-3">
                <legend class="px-1 text-sm font-semibold">{{ workflowText('condition_heading') }}</legend>
                <p class="text-xs text-muted-foreground">{{ workflowText('all_conditions') }}</p>
                <Field class="gap-1.5">
                    <FieldLabel :for="`${fieldId}-presence`">{{ workflowText('presence') }}</FieldLabel>
                    <Select
                        :model-value="rule.presence"
                        :disabled="disabled"
                        @update:model-value="emit('update', { presence: $event })">
                        <SelectTrigger :id="`${fieldId}-presence`" size="sm" class="w-full">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem v-for="presence in AUTO_STATUS_PRESENCES" :key="presence" :value="presence">
                                {{ presenceLabel(presence) }}
                            </SelectItem>
                        </SelectContent>
                    </Select>
                </Field>

                <Field v-if="rule.presence === 'noFriends' || rule.presence === 'withFriends'" class="gap-1.5">
                    <FieldLabel :for="`${fieldId}-groups`">
                        {{ t('view.settings.general.automation.auto_change_status_groups') }}
                    </FieldLabel>
                    <Select
                        :model-value="rule.favoriteGroups"
                        :disabled="disabled"
                        multiple
                        @update:model-value="emit('update', { favoriteGroups: $event })">
                        <SelectTrigger :id="`${fieldId}-groups`" size="sm" class="w-full">
                            <SelectValue :placeholder="workflowText('all_friends')" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectGroup>
                                <SelectItem v-for="group in favoriteFriendGroups" :key="group.key" :value="group.key">
                                    {{ group.displayName }}
                                </SelectItem>
                            </SelectGroup>
                            <template v-if="localFriendFavoriteGroups.length">
                                <SelectSeparator v-if="favoriteFriendGroups.length" />
                                <SelectGroup>
                                    <SelectItem
                                        v-for="group in localFriendFavoriteGroups"
                                        :key="`local:${group}`"
                                        :value="`local:${group}`">
                                        {{ group }}
                                    </SelectItem>
                                </SelectGroup>
                            </template>
                            <template v-if="missingFavoriteGroups.length">
                                <SelectSeparator
                                    v-if="favoriteFriendGroups.length || localFriendFavoriteGroups.length" />
                                <SelectGroup>
                                    <SelectItem v-for="group in missingFavoriteGroups" :key="group" :value="group">
                                        {{ group }}
                                    </SelectItem>
                                </SelectGroup>
                            </template>
                        </SelectContent>
                    </Select>
                </Field>

                <Field class="gap-1.5">
                    <FieldLabel :for="`${fieldId}-types`">
                        {{ t('view.settings.general.automation.allowed_instance_types') }}
                    </FieldLabel>
                    <Select
                        :model-value="rule.instanceTypes"
                        :disabled="disabled"
                        multiple
                        @update:model-value="emit('update', { instanceTypes: $event })">
                        <SelectTrigger :id="`${fieldId}-types`" size="sm" class="w-full">
                            <SelectValue
                                :placeholder="t('view.settings.general.automation.instance_type_placeholder')" />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem v-for="type in AUTO_STATUS_INSTANCE_TYPES" :key="type" :value="type">
                                {{ translateAccessType(type) }}
                            </SelectItem>
                        </SelectContent>
                    </Select>
                </Field>
            </fieldset>

            <fieldset :disabled="disabled" class="min-w-0 space-y-3 rounded-lg border px-3 pb-3">
                <legend class="px-1 text-sm font-semibold">{{ workflowText('action_heading') }}</legend>
                <Field class="gap-1.5">
                    <FieldLabel :for="`${fieldId}-status`">{{ workflowText('target_status') }}</FieldLabel>
                    <Select
                        :model-value="rule.status"
                        :disabled="disabled"
                        @update:model-value="emit('update', { status: $event })">
                        <SelectTrigger :id="`${fieldId}-status`" size="sm" class="w-full">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem v-for="status in AUTO_STATUS_VALUES" :key="status" :value="status">
                                <i class="x-user-status" :class="statusOptions[status].icon" aria-hidden="true"></i>
                                {{ t(statusOptions[status].label) }}
                            </SelectItem>
                        </SelectContent>
                    </Select>
                </Field>
                <div class="flex items-center justify-between gap-2">
                    <FieldLabel :for="`${fieldId}-override`">
                        {{ t('view.settings.general.automation.change_status_description') }}
                    </FieldLabel>
                    <Switch
                        :id="`${fieldId}-override`"
                        :model-value="rule.overrideDescription"
                        :disabled="disabled"
                        @update:model-value="emit('update', { overrideDescription: $event })" />
                </div>
                <Input
                    v-if="rule.overrideDescription"
                    :model-value="rule.description"
                    :disabled="disabled"
                    :maxlength="32"
                    :aria-label="t('view.settings.general.automation.status_description_placeholder')"
                    :placeholder="t('view.settings.general.automation.status_description_placeholder')"
                    size="sm"
                    @update:model-value="emit('update', { description: $event })" />
            </fieldset>
        </div>
    </li>
</template>

<script setup>
    import { ArrowDown, ArrowUp, Trash2 } from 'lucide-vue-next';
    import { computed, useId } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { Button } from '@/components/ui/button';
    import { Field, FieldLabel } from '@/components/ui/field';
    import { Input } from '@/components/ui/input';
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
    import { accessTypeLocaleKeyMap } from '@/shared/constants';
    import {
        AUTO_STATUS_INSTANCE_TYPES,
        AUTO_STATUS_PRESENCES,
        AUTO_STATUS_VALUES
    } from '@/shared/utils/autoStatusWorkflow';

    const props = defineProps({
        rule: { type: Object, required: true },
        number: { type: Number, required: true },
        favoriteFriendGroups: { type: Array, required: true },
        localFriendFavoriteGroups: { type: Array, required: true },
        canMoveUp: Boolean,
        canMoveDown: Boolean,
        disabled: Boolean
    });

    const emit = defineEmits(['update', 'move', 'delete']);
    const { t } = useI18n();
    const fieldId = useId();

    const missingFavoriteGroups = computed(() => {
        const availableGroups = new Set([
            ...props.favoriteFriendGroups.map((group) => group.key),
            ...props.localFriendFavoriteGroups.map((group) => `local:${group}`)
        ]);
        return props.rule.favoriteGroups.filter((group) => !availableGroups.has(group));
    });

    const statusOptions = {
        'join me': { icon: 'joinme', label: 'dialog.user.status.join_me' },
        active: { icon: 'online', label: 'dialog.user.status.online' },
        'ask me': { icon: 'askme', label: 'dialog.user.status.ask_me' },
        busy: { icon: 'busy', label: 'dialog.user.status.busy' }
    };

    const presenceLabels = {
        any: 'view.settings.general.automation.workflow.any_presence',
        alone: 'view.settings.general.automation.alone',
        withOthers: 'view.settings.general.automation.workflow.with_others',
        noFriends: 'view.settings.general.automation.no_friends',
        withFriends: 'view.settings.general.automation.workflow.with_friends'
    };

    function workflowText(key, params = {}) {
        return t(`view.settings.general.automation.workflow.${key}`, params);
    }

    function presenceLabel(presence) {
        return t(presenceLabels[presence]);
    }

    function translateAccessType(type) {
        const key = type === 'groupOnly' ? 'groupMembers' : type;
        const label = t(accessTypeLocaleKeyMap[key]);
        return key.startsWith('group') ? `${t(accessTypeLocaleKeyMap.group)} ${label}` : label;
    }
</script>
