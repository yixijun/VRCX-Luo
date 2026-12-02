<template>
    <div class="flex flex-col gap-10 py-2">
        <SettingsGroup :title="t('view.settings.notifications.notifications.header')">
            <template #description>
                <span :class="{ 'text-destructive': currentUser.status === 'busy' }">{{
                    t('view.settings.notifications.notifications.busy_warning')
                }}</span>
            </template>
            <SettingsItem :label="t('view.settings.notifications.notifications.layout')">
                <Select :model-value="notificationLayout" @update:modelValue="setNotificationLayout">
                    <SelectTrigger size="sm">
                        <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectItem value="notification-center">{{
                            t('view.settings.notifications.notifications.layout_notification_center')
                        }}</SelectItem>
                        <SelectItem value="table">{{
                            t('view.settings.notifications.notifications.layout_table')
                        }}</SelectItem>
                    </SelectContent>
                </Select>
            </SettingsItem>

            <SettingsItem :label="t('view.settings.notifications.notifications.notification_filter')">
                <Button size="sm" variant="outline" @click="showNotyFeedFiltersDialog">{{
                    t('view.settings.notifications.notifications.notification_filter')
                }}</Button>
            </SettingsItem>

            <SettingsItem :label="t('view.settings.notifications.notifications.test_notification')">
                <Button size="sm" variant="outline" @click="testNotification"
                    ><Play />{{ t('view.settings.notifications.notifications.test_notification') }}</Button
                >
            </SettingsItem>
        </SettingsGroup>

        <SettingsGroup :title="t('view.settings.notifications.notifications.inventory_notifications.header')">
            <SettingsItem
                :label="
                    t(
                        'view.settings.notifications.notifications.inventory_notifications.inventory_bundle_notifications'
                    )
                "
                :description="
                    t(
                        'view.settings.notifications.notifications.inventory_notifications.inventory_bundle_notifications_description'
                    )
                ">
                <Switch
                    :model-value="inventoryBundleNotifications"
                    @update:model-value="setInventoryBundleNotifications" />
            </SettingsItem>
            <SettingsItem
                :label="
                    t('view.settings.notifications.notifications.inventory_notifications.free_store_item_notifications')
                "
                :description="
                    t(
                        'view.settings.notifications.notifications.inventory_notifications.free_store_item_notifications_description'
                    )
                ">
                <Switch :model-value="freeStoreItemNotifications" @update:model-value="setFreeStoreItemNotifications" />
            </SettingsItem>
        </SettingsGroup>

        <SettingsGroup :title="t('view.settings.notifications.notifications.temporary_mute.header')">
            <SettingsItem
                :label="t('view.settings.notifications.notifications.temporary_mute.label')"
                :description="t('view.settings.notifications.notifications.temporary_mute.description')">
                <div class="flex flex-wrap items-center justify-end gap-2">
                    <span v-if="traySilentUntil" class="text-xs text-muted-foreground">
                        {{
                            t('view.settings.notifications.notifications.temporary_mute.active_until', {
                                time: temporaryMuteUntilText
                            })
                        }}
                    </span>
                    <Button
                        size="sm"
                        variant="outline"
                        @click="setTemporaryTraySilentMode(TEMPORARY_MUTE_DURATIONS.quarterHour)">
                        {{ t('view.settings.notifications.notifications.temporary_mute.fifteen_minutes') }}
                    </Button>
                    <Button
                        size="sm"
                        variant="outline"
                        @click="setTemporaryTraySilentMode(TEMPORARY_MUTE_DURATIONS.hour)">
                        {{ t('view.settings.notifications.notifications.temporary_mute.one_hour') }}
                    </Button>
                    <Button v-if="traySilentMode" size="sm" variant="ghost" @click="clearTemporaryTraySilentMode">
                        {{ t('view.settings.notifications.notifications.temporary_mute.restore') }}
                    </Button>
                </div>
            </SettingsItem>
        </SettingsGroup>

        <SettingsGroup :title="t('view.settings.notifications.notifications.desktop_notifications.header')">
            <SettingsItem
                item-id="desktop-notifications"
                :label="t('view.settings.notifications.notifications.desktop_notifications.enabled')"
                :description="t('view.settings.notifications.notifications.desktop_notifications.enabled_description')">
                <Switch
                    :model-value="desktopNotificationsEnabled"
                    @update:modelValue="setDesktopNotificationsEnabled()" />
            </SettingsItem>

            <SettingsItem :label="t('view.settings.notifications.notifications.desktop_notifications.when_to_display')">
                <ToggleGroup
                    type="single"
                    required
                    variant="outline"
                    size="sm"
                    :spacing="1"
                    class="min-w-0 max-w-full flex-wrap justify-end gap-1"
                    :disabled="!desktopNotificationsEnabled"
                    :model-value="desktopToast"
                    @update:model-value="setDesktopToast(String($event))">
                    <ToggleGroupItem value="Never">{{
                        t('view.settings.notifications.notifications.conditions.never')
                    }}</ToggleGroupItem>
                    <ToggleGroupItem value="Desktop Mode">{{
                        t('view.settings.notifications.notifications.conditions.desktop')
                    }}</ToggleGroupItem>
                    <ToggleGroupItem value="Inside VR">{{
                        t('view.settings.notifications.notifications.conditions.inside_vr')
                    }}</ToggleGroupItem>
                    <ToggleGroupItem value="Outside VR">{{
                        t('view.settings.notifications.notifications.conditions.outside_vr')
                    }}</ToggleGroupItem>
                    <ToggleGroupItem value="Game Running">{{
                        t('view.settings.notifications.notifications.conditions.inside_vrchat')
                    }}</ToggleGroupItem>
                    <ToggleGroupItem value="Game Closed">{{
                        t('view.settings.notifications.notifications.conditions.outside_vrchat')
                    }}</ToggleGroupItem>
                    <ToggleGroupItem value="Always">{{
                        t('view.settings.notifications.notifications.conditions.always')
                    }}</ToggleGroupItem>
                </ToggleGroup>
            </SettingsItem>

            <SettingsItem
                :label="
                    t('view.settings.notifications.notifications.desktop_notifications.desktop_notification_while_afk')
                ">
                <Switch
                    :model-value="afkDesktopToast"
                    :disabled="!desktopNotificationsEnabled"
                    @update:modelValue="setAfkDesktopToast" />
            </SettingsItem>

            <SettingsItem
                item-id="notification-sound"
                :label="t('view.settings.notifications.notifications.desktop_notifications.custom_sound')"
                :description="
                    t('view.settings.notifications.notifications.desktop_notifications.custom_sound_description')
                ">
                <div class="flex flex-wrap items-center justify-end gap-2">
                    <Switch
                        :model-value="customNotificationSoundEnabled"
                        :disabled="!customNotificationSoundPath"
                        @update:modelValue="setCustomNotificationSoundEnabled()" />
                    <span class="max-w-64 truncate text-sm text-muted-foreground">
                        {{
                            customNotificationSoundPath ||
                            t('view.settings.notifications.notifications.desktop_notifications.no_custom_sound')
                        }}
                    </span>
                    <Button size="sm" variant="outline" @click="selectCustomNotificationSound">
                        {{ t('view.settings.notifications.notifications.desktop_notifications.select_sound') }}
                    </Button>
                    <Button
                        size="sm"
                        variant="outline"
                        :disabled="!customNotificationSoundPath"
                        @click="playCustomNotificationSound">
                        <Play />
                        {{ t('view.settings.notifications.notifications.desktop_notifications.test_sound') }}
                    </Button>
                    <Button
                        size="sm"
                        variant="ghost"
                        :disabled="!customNotificationSoundPath"
                        @click="clearCustomNotificationSound">
                        {{ t('view.settings.notifications.notifications.desktop_notifications.clear_sound') }}
                    </Button>
                </div>
            </SettingsItem>
        </SettingsGroup>

        <SettingsGroup :title="t('view.settings.notifications.notifications.text_to_speech.header')">
            <SettingsItem :label="t('view.settings.notifications.notifications.text_to_speech.when_to_play')">
                <ToggleGroup
                    type="single"
                    required
                    variant="outline"
                    size="sm"
                    :spacing="1"
                    class="min-w-0 max-w-full flex-wrap justify-end gap-1"
                    :model-value="notificationTTS"
                    @update:model-value="saveNotificationTTS">
                    <ToggleGroupItem value="Never">{{
                        t('view.settings.notifications.notifications.conditions.never')
                    }}</ToggleGroupItem>
                    <ToggleGroupItem value="Inside VR">{{
                        t('view.settings.notifications.notifications.conditions.inside_vr')
                    }}</ToggleGroupItem>
                    <ToggleGroupItem value="Game Running">{{
                        t('view.settings.notifications.notifications.conditions.inside_vrchat')
                    }}</ToggleGroupItem>
                    <ToggleGroupItem value="Game Closed">{{
                        t('view.settings.notifications.notifications.conditions.outside_vrchat')
                    }}</ToggleGroupItem>
                    <ToggleGroupItem value="Always">{{
                        t('view.settings.notifications.notifications.conditions.always')
                    }}</ToggleGroupItem>
                </ToggleGroup>
            </SettingsItem>

            <SettingsItem :label="t('view.settings.notifications.notifications.text_to_speech.tts_voice')">
                <Select
                    :model-value="ttsVoiceIndex"
                    :disabled="notificationTTS === 'Never'"
                    @update:modelValue="(v) => (ttsVoiceIndex = v)">
                    <SelectTrigger size="sm">
                        <SelectValue :placeholder="getTTSVoiceName()" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectGroup>
                            <SelectItem v-for="(voice, index) in TTSvoices" :key="index" :value="index">
                                {{ voice.name }}
                            </SelectItem>
                        </SelectGroup>
                    </SelectContent>
                </Select>
            </SettingsItem>

            <SettingsItem :label="t('view.settings.notifications.notifications.text_to_speech.use_memo_nicknames')">
                <Switch
                    :model-value="notificationTTSNickName"
                    :disabled="notificationTTS === 'Never'"
                    @update:modelValue="setNotificationTTSNickName" />
            </SettingsItem>

            <SettingsItem :label="t('view.settings.notifications.notifications.text_to_speech.tts_test_placeholder')">
                <Switch :model-value="isTestTTSVisible" @update:modelValue="isTestTTSVisible = !isTestTTSVisible" />
            </SettingsItem>

            <div v-if="isTestTTSVisible" class="flex items-center gap-2 mt-1">
                <InputGroupTextareaField
                    v-model="notificationTTSTest"
                    :placeholder="t('view.settings.notifications.notifications.text_to_speech.tts_test_placeholder')"
                    :rows="1"
                    class="w-44"
                    input-class="resize-none min-h-0" />
                <Button size="sm" variant="outline" @click="testNotificationTTS">{{
                    t('view.settings.notifications.notifications.text_to_speech.play')
                }}</Button>
            </div>
        </SettingsGroup>

        <FeedFiltersDialog v-model:feedFiltersDialogMode="feedFiltersDialogMode" />
    </div>
</template>

<script setup>
    import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
    import { Switch } from '@/components/ui/switch';
    import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
    import { computed, onMounted, ref } from 'vue';
    import { Button } from '@/components/ui/button';
    import { InputGroupTextareaField } from '@/components/ui/input-group';
    import { Play } from 'lucide-vue-next';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';
    import { useNotificationStore, useNotificationsSettingsStore, useUserStore } from '@/stores';
    import { TEMPORARY_MUTE_DURATIONS } from '@/shared/utils/temporaryMute';
    import FeedFiltersDialog from '../../dialogs/FeedFiltersDialog.vue';
    import SettingsGroup from '../SettingsGroup.vue';
    import SettingsItem from '../SettingsItem.vue';
    const { t } = useI18n();

    const notificationsSettingsStore = useNotificationsSettingsStore();

    const {
        desktopNotificationsEnabled,
        traySilentMode,
        traySilentUntil,
        desktopToast,
        afkDesktopToast,
        customNotificationSoundEnabled,
        customNotificationSoundPath,
        notificationTTS,
        notificationTTSNickName,
        inventoryBundleNotifications,
        freeStoreItemNotifications,
        isTestTTSVisible,
        notificationTTSTest,
        TTSvoices
    } = storeToRefs(notificationsSettingsStore);

    const {
        setDesktopNotificationsEnabled,
        setTemporaryTraySilentMode,
        clearTemporaryTraySilentMode,
        setDesktopToast,
        setAfkDesktopToast,
        setCustomNotificationSoundEnabled,
        selectCustomNotificationSound,
        clearCustomNotificationSound,
        playCustomNotificationSound,
        setNotificationTTSNickName,
        setInventoryBundleNotifications,
        setFreeStoreItemNotifications,
        getTTSVoiceName,
        changeTTSVoice,
        saveNotificationTTS,
        testNotificationTTS
    } = notificationsSettingsStore;

    const { currentUser } = storeToRefs(useUserStore());

    const { testNotification, markAllAsSeen } = useNotificationStore();
    const { notificationLayout } = storeToRefs(notificationsSettingsStore);
    const { setNotificationLayout } = notificationsSettingsStore;

    onMounted(() => {
        markAllAsSeen();
    });

    const feedFiltersDialogMode = ref('');
    const temporaryMuteUntilText = computed(() => {
        if (!traySilentUntil.value) return '';
        return new Date(traySilentUntil.value).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit'
        });
    });

    const ttsVoiceIndex = computed({
        get: () => {
            const currentName = getTTSVoiceName();
            const idx = TTSvoices.value.findIndex((v) => v?.name === currentName);
            return idx >= 0 ? idx : null;
        },
        set: (value) => {
            if (typeof value === 'number') {
                changeTTSVoice(value);
            }
        }
    });

    /**
     *
     */
    function showNotyFeedFiltersDialog() {
        feedFiltersDialogMode.value = 'noty';
    }
</script>
