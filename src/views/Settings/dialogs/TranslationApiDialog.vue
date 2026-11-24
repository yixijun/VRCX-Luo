<template>
    <Dialog :open="isTranslationApiDialogVisible" @update:open="(open) => (open ? null : closeDialog())">
        <DialogContent
            class="flex max-h-[min(46rem,calc(100dvh-1.5rem))] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(42rem,calc(100vw-1.5rem))]">
            <DialogHeader class="shrink-0 flex-row items-center gap-3 border-b px-4 py-3.5 pr-14 text-start sm:px-5 sm:pr-14">
                <span class="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
                    <Languages class="size-5" aria-hidden="true" />
                </span>
                <div class="min-w-0 space-y-0.5">
                    <DialogTitle class="text-lg leading-snug">{{ t('dialog.translation_api.header') }}</DialogTitle>
                    <p class="text-xs leading-relaxed text-muted-foreground">
                        {{ t('dialog.translation_api.subtitle') }}
                    </p>
                </div>
            </DialogHeader>

            <div class="min-h-0 min-w-0 space-y-3.5 overflow-y-auto overscroll-contain bg-muted/20 px-4 py-4 sm:px-5">
                <div class="grid gap-3 sm:grid-cols-2">
                    <Field class="min-w-0 gap-1.5">
                        <FieldLabel for="translation-provider">{{ t('dialog.translation_api.mode') }}</FieldLabel>
                        <Select :model-value="provider" @update:modelValue="handleTranslationApiTypeChange">
                            <SelectTrigger id="translation-provider" class="w-full">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem v-for="option in providers" :key="option" :value="option">
                                    {{ t('dialog.translation_api.mode_' + option) }}
                                </SelectItem>
                            </SelectContent>
                        </Select>
                    </Field>
                    <Field class="min-w-0 gap-1.5">
                        <FieldLabel for="translation-language">{{ t('dialog.translation_api.target_language') }}</FieldLabel>
                        <Select :model-value="bioLanguage" @update:modelValue="setBioLanguage">
                            <SelectTrigger id="translation-language" class="w-full">
                                <SelectValue :placeholder="String(getLanguageName(bioLanguage) || bioLanguage || '')" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem v-for="language in languageCodes" :key="language" :value="language">
                                    {{ getLanguageName(language) }}
                                </SelectItem>
                            </SelectContent>
                        </Select>
                    </Field>
                </div>

                <section class="space-y-3 rounded-xl border bg-card p-3.5 sm:p-4" aria-labelledby="translation-connection-heading">
                    <h3 id="translation-connection-heading" class="text-sm font-semibold">
                        {{ t('dialog.translation_api.connection') }}
                    </h3>
                    <div class="grid gap-3" :class="{ 'sm:grid-cols-2': provider !== 'google' }">
                        <Field v-if="provider !== 'google'" class="min-w-0 gap-1.5">
                            <FieldLabel for="translation-endpoint">{{ t('dialog.translation_api.openai.endpoint') }}</FieldLabel>
                            <InputGroupField
                                id="translation-endpoint"
                                v-model="form.endpoint"
                                :placeholder="provider === 'claude' ? claudeTranslationDefaults.endpoint : 'https://api.openai.com/v1'"
                                clearable />
                        </Field>
                        <Field class="min-w-0 gap-1.5">
                            <FieldLabel for="translation-key">{{ t(providerFields.keyLabel) }}</FieldLabel>
                            <InputGroupField
                                id="translation-key"
                                :key="provider"
                                v-model="form.key"
                                type="password"
                                show-password
                                :placeholder="providerFields.keyPlaceholder"
                                clearable />
                        </Field>
                    </div>

                    <template v-if="provider !== 'google'">
                        <Field class="min-w-0 gap-1.5">
                            <FieldLabel for="translation-model">{{ t('dialog.translation_api.openai.model') }}</FieldLabel>
                            <div class="flex flex-col gap-2 sm:flex-row">
                                <div class="min-w-0 flex-1">
                                    <Select v-if="availableModels.length > 0" v-model="form.model">
                                        <SelectTrigger id="translation-model" class="w-full">
                                            <SelectValue :placeholder="t('dialog.translation_api.openai.model')" />
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectItem v-for="model in availableModels" :key="model" :value="model">
                                                {{ model }}
                                            </SelectItem>
                                        </SelectContent>
                                    </Select>
                                    <InputGroupField v-else id="translation-model" v-model="form.model" clearable />
                                </div>
                                <Button
                                    variant="outline"
                                    class="shrink-0 self-start"
                                    :disabled="isFetchingModels || !form.endpoint.trim()"
                                    :aria-busy="isFetchingModels"
                                    @click="fetchModels">
                                    <LoaderCircle v-if="isFetchingModels" class="motion-safe:animate-spin" aria-hidden="true" />
                                    {{ t(isFetchingModels ? 'dialog.translation_api.fetching_models' : 'dialog.translation_api.fetch_models') }}
                                </Button>
                            </div>
                        </Field>
                        <Field class="min-w-0 gap-1.5">
                            <FieldLabel for="translation-prompt">{{ t('dialog.translation_api.openai.prompt_optional') }}</FieldLabel>
                            <InputGroupTextareaField id="translation-prompt" v-model="form.prompt" :rows="2" clearable />
                        </Field>
                    </template>
                </section>

                <section class="rounded-xl border bg-card" aria-labelledby="translation-usage-heading">
                    <div class="flex items-center gap-2 px-3.5 py-2.5 sm:px-4">
                        <Activity class="size-4 text-muted-foreground" aria-hidden="true" />
                        <h3 id="translation-usage-heading" class="text-sm font-semibold">
                            {{ t('dialog.translation_api.usage.heading') }}
                        </h3>
                    </div>
                    <p v-if="!translationUsage.length" class="px-3.5 pb-3 text-xs leading-relaxed text-muted-foreground sm:px-4">
                        {{ t('dialog.translation_api.usage.empty') }}
                    </p>
                    <ul v-else class="divide-y border-t">
                        <Collapsible v-for="entry in translationUsage" :key="entry.id" as="li" :unmount-on-hide="true">
                            <CollapsibleTrigger
                                class="group flex w-full cursor-pointer flex-wrap items-center justify-between gap-x-4 gap-y-1 px-3.5 py-2.5 text-start text-xs outline-none hover:bg-muted/35 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring sm:px-4">
                                <span class="min-w-0 space-y-0.5">
                                    <span class="block font-medium">
                                        {{ t('dialog.translation_api.mode_' + entry.provider) }}
                                        <span v-if="entry.model" class="break-all font-normal text-muted-foreground">· {{ entry.model }}</span>
                                    </span>
                                    <span class="block text-muted-foreground">
                                        {{ formatUsageTime(entry.completedAt) }} · {{ getLanguageName(entry.targetLang) }}
                                        <template v-if="entry.isTest"> · {{ t('dialog.translation_api.test') }}</template>
                                    </span>
                                </span>
                                <span class="ms-auto flex items-center gap-2">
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
                                    <ChevronDown class="size-4 shrink-0 text-muted-foreground group-data-[state=open]:rotate-180" aria-hidden="true" />
                                </span>
                            </CollapsibleTrigger>
                            <CollapsibleContent class="border-t bg-muted/20 px-3.5 py-3 sm:px-4">
                                <div class="grid gap-2.5 sm:grid-cols-2">
                                    <div v-for="field in ['input', 'output']" :key="field" class="min-w-0 space-y-1.5">
                                        <h4 class="text-xs font-medium">
                                            {{ t('dialog.translation_api.usage.' + field) }}
                                        </h4>
                                        <p
                                            v-if="entry[field]?.trim()"
                                            class="select-text whitespace-pre-wrap rounded-md border bg-background px-2.5 py-2 text-xs leading-relaxed [overflow-wrap:anywhere]">{{ entry[field] }}</p>
                                        <p v-else class="text-xs text-muted-foreground">
                                            {{ t('dialog.translation_api.usage.no_text') }}
                                        </p>
                                    </div>
                                </div>
                            </CollapsibleContent>
                        </Collapsible>
                    </ul>
                </section>
            </div>

            <DialogFooter class="shrink-0 flex-row flex-wrap justify-end border-t px-4 py-3 sm:px-5">
                <Button
                    v-if="provider === 'google'"
                    variant="outline"
                    @click="
                        openExternalLink(
                            'https://translatepress.com/docs/automatic-translation/generate-google-api-key/'
                        )
                    ">
                    {{ t('dialog.translation_api.guide') }}
                </Button>
                <Button
                    v-else
                    id="translation-test"
                    variant="outline"
                    :disabled="isTesting"
                    :aria-busy="isTesting"
                    @click="testProviderTranslation">
                    <LoaderCircle v-if="isTesting" class="motion-safe:animate-spin" aria-hidden="true" />
                    {{ t(isTesting ? 'dialog.translation_api.testing' : 'dialog.translation_api.test') }}
                </Button>
                <Button @click="saveTranslationApiConfig">
                    {{ t('dialog.translation_api.save') }}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>

<script setup>
    import { Activity, ChevronDown, Languages, LoaderCircle } from 'lucide-vue-next';
    import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
    import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
    import { Field, FieldLabel } from '@/components/ui/field';
    import { computed, reactive, ref, watch } from 'vue';
    import { InputGroupField, InputGroupTextareaField } from '@/components/ui/input-group';
    import { Button } from '@/components/ui/button';
    import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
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

    const fieldsByProvider = {
        google: { keyLabel: 'dialog.translation_api.description', keyPlaceholder: 'AIzaSy...' },
        openai: { keyLabel: 'dialog.translation_api.openai.api_key', keyPlaceholder: 'sk-...' },
        claude: { keyLabel: 'dialog.translation_api.claude_key', keyPlaceholder: 'sk-ant-...' }
    };
    const providers = Object.keys(fieldsByProvider);
    const provider = ref('google');
    const providerFields = computed(() => fieldsByProvider[provider.value]);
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
        if (providers.includes(value)) provider.value = value;
    }

    const loadFormFromStore = () => {
        provider.value = providers.includes(translationApiType.value) ? translationApiType.value : 'google';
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
