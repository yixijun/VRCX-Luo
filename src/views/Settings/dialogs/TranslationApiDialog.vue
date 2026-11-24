<template>
    <Dialog :open="isTranslationApiDialogVisible" @update:open="(open) => (open ? null : closeDialog())">
        <DialogContent>
            <DialogHeader>
                <DialogTitle>{{ t('dialog.translation_api.header') }}</DialogTitle>
            </DialogHeader>
            <div class="options-container-item">
                <span class="name">{{ t('view.settings.appearance.appearance.bio_language') }}</span>
                <Select :model-value="bioLanguage" @update:modelValue="setBioLanguage">
                    <SelectTrigger size="sm" style="float: right">
                        <SelectValue :placeholder="String(getLanguageName(bioLanguage) || bioLanguage || '')" />
                    </SelectTrigger>
                    <SelectContent>
                        <SelectGroup>
                            <SelectItem v-for="language in languageCodes" :key="language" :value="language">
                                {{ getLanguageName(language) }}
                            </SelectItem>
                        </SelectGroup>
                    </SelectContent>
                </Select>
            </div>
            <br />
            <FieldGroup class="mb-3">
                <Field>
                    <FieldLabel>{{ t('dialog.translation_api.mode') }}</FieldLabel>
                    <FieldContent>
                        <Select
                            :model-value="provider"
                            @update:modelValue="handleTranslationApiTypeChange">
                            <SelectTrigger size="sm" style="width: 100%">
                                <SelectValue :placeholder="t('dialog.translation_api.mode')" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectGroup>
                                    <SelectItem value="google" :text-value="t('dialog.translation_api.mode_google')">
                                        {{ t('dialog.translation_api.mode_google') }}
                                    </SelectItem>
                                    <SelectItem value="openai" :text-value="t('dialog.translation_api.mode_openai')">
                                        {{ t('dialog.translation_api.mode_openai') }}
                                    </SelectItem>
                                    <SelectItem value="claude" :text-value="t('dialog.translation_api.mode_claude')">
                                        {{ t('dialog.translation_api.mode_claude') }}
                                    </SelectItem>
                                </SelectGroup>
                            </SelectContent>
                        </Select>
                    </FieldContent>
                </Field>
            </FieldGroup>

            <template v-if="provider === 'google'">
                <FieldGroup>
                    <Field>
                        <FieldLabel>{{ t('dialog.translation_api.description') }}</FieldLabel>
                        <FieldContent>
                            <InputGroupField
                                v-model="form.key"
                                type="password"
                                show-password
                                placeholder="AIzaSy..."
                                clearable />
                        </FieldContent>
                    </Field>
                </FieldGroup>
            </template>

            <template v-else>
                <FieldGroup>
                    <Field>
                        <FieldLabel>{{ t('dialog.translation_api.openai.endpoint') }}</FieldLabel>
                        <FieldContent>
                            <InputGroupField
                                v-model="form.endpoint"
                                :placeholder="provider === 'claude' ? claudeTranslationDefaults.endpoint : 'https://api.openai.com/v1'"
                                clearable />
                        </FieldContent>
                    </Field>

                    <Field>
                        <FieldLabel>{{
                            t(provider === 'claude' ? 'dialog.translation_api.claude_key' : 'dialog.translation_api.openai.api_key')
                        }}</FieldLabel>
                        <FieldContent>
                            <InputGroupField
                                v-model="form.key"
                                type="password"
                                show-password
                                :placeholder="provider === 'claude' ? 'sk-ant-...' : 'sk-...'"
                                clearable />
                        </FieldContent>
                    </Field>

                    <Field>
                        <FieldLabel>{{ t('dialog.translation_api.openai.model') }}</FieldLabel>
                        <FieldContent>
                            <div class="flex gap-2 items-start">
                                <div class="flex-1">
                                    <Select
                                        v-if="availableModels.length > 0"
                                        v-model="form.model">
                                        <SelectTrigger size="sm" style="width: 100%">
                                            <SelectValue :placeholder="t('dialog.translation_api.openai.model')" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectGroup>
                                                <SelectItem
                                                    v-for="model in availableModels"
                                                    :key="model"
                                                    :value="model">
                                                    {{ model }}
                                                </SelectItem>
                                            </SelectGroup>
                                        </SelectContent>
                                    </Select>
                                    <InputGroupField
                                        v-else
                                        v-model="form.model"
                                        clearable
                                        class="w-full" />
                                </div>
                                <Button
                                    variant="outline"
                                    size="sm"
                                    @click="fetchModels"
                                    :disabled="isFetchingModels || !form.endpoint.trim()">
                                    {{
                                        isFetchingModels
                                            ? t('dialog.translation_api.fetching_models')
                                            : t('dialog.translation_api.fetch_models')
                                    }}
                                </Button>
                            </div>
                        </FieldContent>
                    </Field>

                    <Field>
                        <FieldLabel>{{ t('dialog.translation_api.openai.prompt_optional') }}</FieldLabel>
                        <FieldContent>
                            <InputGroupTextareaField v-model="form.prompt" :rows="3" clearable />
                        </FieldContent>
                    </Field>
                </FieldGroup>
            </template>

            <section aria-labelledby="translation-usage-heading" class="rounded-lg border bg-muted/30 px-3 py-2.5">
                <h3 id="translation-usage-heading" class="text-sm font-medium">
                    {{ t('dialog.translation_api.usage.heading') }}
                </h3>
                <p v-if="!translationUsage.length" class="mt-1 text-xs text-muted-foreground">
                    {{ t('dialog.translation_api.usage.empty') }}
                </p>
                <ul v-else class="mt-1 max-h-44 divide-y overflow-y-auto pr-1">
                    <li v-for="entry in translationUsage" :key="entry.id" class="grid gap-0.5 py-2 text-xs">
                        <div class="flex flex-wrap items-baseline justify-between gap-x-3">
                            <span class="font-medium">
                                {{ t(`dialog.translation_api.mode_${entry.provider}`) }}
                                <span v-if="entry.model" class="break-all text-muted-foreground">· {{ entry.model }}</span>
                            </span>
                            <span class="text-muted-foreground tabular-nums">{{ formatUsageTime(entry.completedAt) }}</span>
                        </div>
                        <span class="text-muted-foreground">
                            {{ getLanguageName(entry.targetLang) }}
                            <template v-if="entry.isTest"> · {{ t('dialog.translation_api.test') }}</template>
                        </span>
                        <span v-if="entry.tokens" class="tabular-nums">
                            {{
                                t('dialog.translation_api.usage.tokens', {
                                    input: formatTokens(entry.tokens.input),
                                    output: formatTokens(entry.tokens.output),
                                    total: formatTokens(entry.tokens.total)
                                })
                            }}
                        </span>
                        <span v-else class="text-muted-foreground">{{ t('dialog.translation_api.usage.unavailable') }}</span>
                    </li>
                </ul>
            </section>

            <DialogFooter>
                <Button
                    variant="outline"
                    v-if="provider === 'google'"
                    @click="
                        openExternalLink(
                            'https://translatepress.com/docs/automatic-translation/generate-google-api-key/'
                        )
                    ">
                    {{ t('dialog.translation_api.guide') }}
                </Button>
                <Button
                    v-else
                    variant="outline"
                    :disabled="isTesting"
                    :aria-busy="isTesting"
                    @click="testProviderTranslation">
                    {{ t('dialog.translation_api.test') }}
                </Button>
                <Button @click="saveTranslationApiConfig">
                    {{ t('dialog.translation_api.save') }}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>

<script setup>
    import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
    import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
    import { Field, FieldContent, FieldGroup, FieldLabel } from '@/components/ui/field';
    import { computed, reactive, ref, watch } from 'vue';
    import { InputGroupField, InputGroupTextareaField } from '@/components/ui/input-group';
    import { Button } from '@/components/ui/button';
    import { storeToRefs } from 'pinia';
    import { toast } from 'vue-sonner';
    import { useI18n } from 'vue-i18n';

    import { getLanguageName, languageCodes } from '../../../localization';
    import { claudeTranslationDefaults } from '../../../services/translationProviders';
    import { openExternalLink } from '../../../shared/utils';
    import { useAdvancedSettingsStore } from '../../../stores';

    const advancedSettingsStore = useAdvancedSettingsStore();

    const {
        bioLanguage,
        translationApiKey,
        translationApiType,
        translationApiEndpoint,
        translationApiModel,
        translationApiPrompt,
        claudeTranslationConfig,
        translationUsage
    } = storeToRefs(advancedSettingsStore);

    const {
        setBioLanguage,
        testTranslation,
        fetchAvailableModels,
        setTranslationApiKey,
        setTranslationApiType,
        setTranslationApiEndpoint,
        setTranslationApiModel,
        setTranslationApiPrompt,
        saveClaudeTranslationConfig
    } = advancedSettingsStore;

    const { t, locale } = useI18n();

    const isFetchingModels = ref(false);
    const isTesting = ref(false);
    const availableModels = ref([]);

    const props = defineProps({
        isTranslationApiDialogVisible: {
            type: Boolean,
            default: false
        }
    });

    const emit = defineEmits(['update:isTranslationApiDialogVisible']);

    const provider = ref('google');
    const legacyForm = reactive({
        endpoint: '',
        model: '',
        prompt: '',
        key: ''
    });
    const claudeForm = reactive({ ...claudeTranslationDefaults });
    const form = computed(() => provider.value === 'claude' ? claudeForm : legacyForm);
    const usageTimeFormatter = computed(() => new Intl.DateTimeFormat(locale.value, { timeStyle: 'medium' }));

    function handleTranslationApiTypeChange(value) {
        provider.value = String(value);
    }

    const loadFormFromStore = () => {
        provider.value = translationApiType.value || 'google';
        Object.assign(legacyForm, {
            endpoint: translationApiEndpoint.value || 'https://api.openai.com/v1/chat/completions',
            model: translationApiModel.value || '',
            prompt: translationApiPrompt.value || '',
            key: translationApiKey.value || ''
        });
        Object.assign(claudeForm, claudeTranslationDefaults, claudeTranslationConfig.value);
        availableModels.value = [];
    };

    watch([provider, () => form.value.endpoint, () => form.value.key], () => {
        availableModels.value = [];
    });

    watch(
        () => props.isTranslationApiDialogVisible,
        (visible) => {
            if (visible) {
                loadFormFromStore();
            }
        },
        { immediate: true }
    );

    function validateProviderConfig({ type, endpoint, model, key }) {
        if (type !== 'google' && (!endpoint || !model)) {
            toast.warning(t('dialog.translation_api.msg_fill_endpoint_model'));
            return false;
        }
        if (type === 'claude' && !key) {
            toast.warning(t('dialog.translation_api.msg_claude_key_required'));
            return false;
        }
        return true;
    }

    function readForm() {
        const { endpoint, model, prompt, key } = form.value;
        return { type: provider.value, endpoint: endpoint.trim(), model: model.trim(), prompt, key: key.trim() };
    }

    async function saveTranslationApiConfig() {
        const { type, ...config } = readForm();
        if (!validateProviderConfig({ type, ...config })) return;
        if (type === 'claude') {
            await saveClaudeTranslationConfig(config);
        } else {
            await Promise.all([
                setTranslationApiEndpoint(config.endpoint),
                setTranslationApiModel(config.model),
                setTranslationApiPrompt(config.prompt),
                setTranslationApiKey(config.key)
            ]);
        }
        await setTranslationApiType(type);

        toast.success(t('dialog.translation_api.msg_settings_saved'));
        closeDialog();
    }

    async function fetchModels() {
        const { type, endpoint, key } = readForm();
        if (!endpoint) {
            toast.warning(t('dialog.translation_api.msg_endpoint_required'));
            return;
        }
        if (type === 'claude' && !key) {
            toast.warning(t('dialog.translation_api.msg_claude_key_required'));
            return;
        }

        isFetchingModels.value = true;
        try {
            const models = await fetchAvailableModels({ type, endpoint, key });
            const current = readForm();
            if (type !== current.type || endpoint !== current.endpoint || key !== current.key) return;

            if (models && models.length > 0) {
                availableModels.value = models;
                toast.success(t('dialog.translation_api.msg_models_fetched', { count: models.length }));
            } else {
                availableModels.value = [];
                toast.warning(t('dialog.translation_api.msg_no_models_found'));
            }
        } catch (err) {
            console.error('[TranslationAPI] Failed to fetch models', err);
        } finally {
            isFetchingModels.value = false;
        }
    }

    async function testProviderTranslation() {
        if (isTesting.value || provider.value === 'google') return;
        const config = readForm();
        if (!validateProviderConfig(config)) return;

        isTesting.value = true;
        try {
            const data = await testTranslation('Hello world', 'fr', config);
            if (data) {
                toast.success(t('dialog.translation_api.msg_test_success'));
            } else {
                toast.error(t('dialog.translation_api.msg_test_failed'));
            }
        } catch (error) {
            const status = error?.status;
            switch (error?.reason) {
                case 'key':
                    toast.error(t('dialog.translation_api.msg_claude_key_required'));
                    break;
                case 'endpoint':
                    toast.error(t('dialog.translation_api.msg_test_invalid_endpoint'));
                    break;
                case 'connection':
                    toast.error(t('dialog.translation_api.msg_test_connection_failed'));
                    break;
                case 'response':
                    toast.error(t('dialog.translation_api.msg_test_invalid_response'));
                    break;
                case 'http':
                    toast.error(
                        Number.isInteger(status)
                            ? t('dialog.translation_api.msg_test_failed_http', { status })
                            : t('dialog.translation_api.msg_test_failed')
                    );
                    break;
                default:
                    toast.error(t('dialog.translation_api.msg_test_failed'));
            }
        } finally {
            isTesting.value = false;
        }
    }

    function formatUsageTime(timestamp) {
        return usageTimeFormatter.value.format(timestamp);
    }

    function formatTokens(count) {
        return count === null ? '—' : count.toLocaleString(locale.value);
    }

    function closeDialog() {
        emit('update:isTranslationApiDialogVisible', false);
    }
</script>
