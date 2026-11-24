<template>
    <section class="grid gap-4 border-t p-4">
        <div
            v-for="shortcut in shortcuts"
            :key="shortcut.field"
            class="flex flex-wrap items-center justify-between gap-3">
            <div>
                <p :id="`${shortcut.id}-label`" class="text-sm font-medium">{{ t(key(shortcut.label)) }}</p>
                <p class="text-xs text-muted-foreground">{{ t(key(shortcut.hint)) }}</p>
            </div>
            <div class="flex items-center gap-2">
                <Button
                    size="sm"
                    variant="outline"
                    :aria-pressed="recording === shortcut.field"
                    :aria-labelledby="`${shortcut.id}-label ${shortcut.id}-value`"
                    :disabled="!chatbox.ready"
                    @click="startRecording(shortcut.field)"
                    @keydown="recordShortcut($event, shortcut)"
                    @blur="stopRecording(shortcut.field)">
                    <span :id="`${shortcut.id}-value`">{{
                        recording === shortcut.field
                            ? t(key('record_shortcut'))
                            : formatDesktopChatboxShortcut(chatbox.settings[shortcut.field])
                    }}</span>
                </Button>
                <Button size="sm" variant="ghost" :disabled="!chatbox.ready" @click="resetShortcut(shortcut.field)">
                    {{ t(key('reset_shortcut')) }}
                </Button>
            </div>
            <p v-if="invalidShortcut === shortcut.field" role="status" class="basis-full text-xs text-destructive">
                {{ t(key('invalid_shortcut')) }}
            </p>
        </div>

        <div class="grid gap-3 border-t pt-4">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h3 class="text-sm font-medium">{{ t(key('translation')) }}</h3>
                    <p class="text-xs text-muted-foreground">{{ t(key('translation_hint')) }}</p>
                </div>
                <Button size="sm" variant="outline" @click="openTranslationSettings">
                    {{ t(key('configure_provider')) }}
                </Button>
            </div>
            <label class="flex items-center gap-2 text-sm">
                <Switch
                    :model-value="chatbox.settings.translationEnabled"
                    :disabled="!chatbox.ready"
                    @update:model-value="chatbox.updateSettings({ translationEnabled: $event })" />
                {{ t(key('enable_popup_translation')) }}
            </label>
            <div class="grid gap-3 sm:grid-cols-2">
                <div class="grid min-w-0 gap-1.5">
                    <label for="quick-chat-target" class="text-xs font-medium">{{ t(key('target_languages')) }}</label>
                    <Select
                        :model-value="chatbox.settings.targets"
                        :disabled="!chatbox.ready"
                        multiple
                        @update:model-value="updateTargets">
                        <SelectTrigger
                            id="quick-chat-target"
                            class="w-full"
                            :title="targetLabel"
                            aria-describedby="quick-chat-target-hint">
                            <SelectValue>
                                <span class="truncate">{{ targetLabel }}</span>
                            </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="inherit">{{ t(key('inherit_language')) }}</SelectItem>
                            <SelectItem v-for="language in languageCodes" :key="language" :value="language">
                                {{ getLanguageName(language) }}
                            </SelectItem>
                        </SelectContent>
                    </Select>
                    <p id="quick-chat-target-hint" class="text-xs text-muted-foreground">
                        {{ t(key('target_languages_hint')) }}
                    </p>
                </div>
                <div class="grid self-start gap-1.5">
                    <label for="quick-chat-format" class="text-xs font-medium">{{ t(key('output_format')) }}</label>
                    <Select
                        :model-value="chatbox.settings.format"
                        :disabled="!chatbox.ready"
                        @update:model-value="chatbox.updateSettings({ format: $event })">
                        <SelectTrigger id="quick-chat-format" class="w-full">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem v-for="format in desktopChatboxFormats" :key="format" :value="format">
                                {{ t(key(`formats.${format}`)) }}
                            </SelectItem>
                        </SelectContent>
                    </Select>
                </div>
            </div>
            <div class="grid gap-2">
                <label for="quick-chat-template" class="text-xs font-medium">{{ t(key('template')) }}</label>
                <Textarea
                    id="quick-chat-template"
                    v-model="template"
                    rows="3"
                    maxlength="500"
                    aria-describedby="quick-chat-template-hint" />
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <p id="quick-chat-template-hint" class="text-xs text-muted-foreground">
                        {{
                            t(key('template_hint'), {
                                original: '{original}',
                                translation: '{translation}',
                                language: '{translation:en}'
                            })
                        }}
                    </p>
                    <Button
                        size="sm"
                        variant="outline"
                        :disabled="
                            !chatbox.ready ||
                            !validTemplate ||
                            (chatbox.settings.format === 'custom' && template === chatbox.settings.template)
                        "
                        @click="chatbox.updateSettings({ template, format: 'custom' })">
                        {{ t(key('apply_template')) }}
                    </Button>
                </div>
                <div class="grid gap-1 rounded-md bg-muted/50 px-3 py-2">
                    <span class="text-xs text-muted-foreground">
                        {{ t(key(previewingDraft ? 'template_draft_preview' : 'template_preview')) }}
                    </span>
                    <p class="whitespace-pre-wrap break-words text-sm">{{ outputPreview }}</p>
                </div>
            </div>
        </div>

        <label class="flex items-start justify-between gap-3 border-t pt-4 text-sm">
            <span>
                <span class="block font-medium">{{ t(key('auto_size')) }}</span>
                <span class="block text-xs text-muted-foreground">{{ t(key('auto_size_hint')) }}</span>
            </span>
            <Switch
                :model-value="chatbox.settings.autoSize"
                :disabled="!chatbox.ready"
                @update:model-value="chatbox.updateSettings({ autoSize: $event })" />
        </label>
        <p v-if="chatbox.settingsSaveFailed" role="status" class="text-xs text-destructive">
            {{ t(key('settings_save_failed')) }}
        </p>
    </section>
</template>

<script setup>
    import { computed, ref, watch } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { useRouter } from 'vue-router';
    import { Button } from '@/components/ui/button';
    import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
    import { Switch } from '@/components/ui/switch';
    import { Textarea } from '@/components/ui/textarea';
    import { getLanguageName, languageCodes } from '@/localization';
    import { useAdvancedSettingsStore } from '@/stores';
    import { useDesktopChatboxStore } from '@/stores/desktopChatbox';
    import {
        desktopChatboxDefaults,
        desktopChatboxFormats,
        formatDesktopChatboxShortcut,
        formatDesktopChatboxTranslation,
        readDesktopChatboxShortcut,
        validDesktopChatboxTemplate
    } from '@/stores/desktopChatboxSettings';

    const { t } = useI18n();
    const router = useRouter();
    const key = (label) => `view.tools.floating_windows.${label}`;
    const chatbox = useDesktopChatboxStore();
    const advanced = useAdvancedSettingsStore();
    const shortcuts = [
        { field: 'shortcut', id: 'quick-chat-shortcut', mode: 'open', label: 'shortcut', hint: 'shortcut_hint' },
        {
            field: 'sendShortcut',
            id: 'quick-chat-send-shortcut',
            mode: 'send',
            label: 'send_shortcut',
            hint: 'send_shortcut_hint'
        }
    ];
    const recording = ref(null);
    const invalidShortcut = ref(null);
    const template = ref('');
    const validTemplate = computed(() => validDesktopChatboxTemplate(template.value));
    const previewingDraft = computed(() => validTemplate.value && template.value !== chatbox.settings.template);
    const targetLabel = computed(() =>
        chatbox.settings.targets
            .map((language) => (language === 'inherit' ? t(key('inherit_language')) : getLanguageName(language)))
            .join(', ')
    );
    const outputPreview = computed(() => {
        const translations = chatbox.settings.targets.map((target) => {
            const language = target === 'inherit' ? advanced.bioLanguage : target;
            return { language, text: t(key('sample_translation'), { language: getLanguageName(language) }) };
        });
        const settings = previewingDraft.value
            ? { format: 'custom', template: template.value }
            : chatbox.settings;
        return formatDesktopChatboxTranslation('你好！', translations, settings);
    });
    watch(
        () => chatbox.settings.template,
        (value) => {
            template.value = value;
        },
        { immediate: true }
    );

    function openTranslationSettings() {
        return router.push({ name: 'settings', query: { tab: 'integrations', item: 'translation-api' } });
    }

    function updateTargets(targets) {
        const reset = targets.includes('inherit') && !chatbox.settings.targets.includes('inherit');
        const languages = reset ? ['inherit'] : targets.filter((target) => target !== 'inherit');
        return chatbox.updateSettings({ targets: languages.length ? languages : ['inherit'] });
    }

    function startRecording(field) {
        invalidShortcut.value = null;
        recording.value = recording.value === field ? null : field;
    }

    function stopRecording(field) {
        if (recording.value === field) recording.value = null;
    }

    function recordShortcut(event, { field, mode }) {
        if (recording.value !== field || event.key === 'Tab') return;
        event.preventDefault();
        event.stopPropagation();
        if (event.key === 'Escape') {
            stopRecording(field);
            invalidShortcut.value = null;
            return;
        }
        if (['Control', 'Alt', 'Shift', 'Meta'].includes(event.key) || event.isComposing || event.repeat) return;
        const shortcut = readDesktopChatboxShortcut(event, mode);
        invalidShortcut.value = shortcut ? null : field;
        if (shortcut) {
            stopRecording(field);
            void chatbox.updateSettings({ [field]: shortcut });
        }
    }

    function resetShortcut(field) {
        stopRecording(field);
        invalidShortcut.value = null;
        void chatbox.updateSettings({ [field]: desktopChatboxDefaults[field] });
    }
</script>
