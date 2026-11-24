<template>
    <div class="x-container flex flex-col gap-4">
        <header class="flex flex-wrap items-center gap-3">
            <Button variant="ghost" size="sm" @click="router.push({ name: 'tools' })">
                <ArrowLeft />
                {{ t('nav_tooltip.tools') }}
            </Button>
            <h1 class="header">{{ t(key('title')) }}</h1>
        </header>

        <div class="w-full max-w-3xl space-y-3">
            <div class="flex flex-wrap items-center gap-2 rounded-lg border bg-card px-3 py-2.5 text-sm">
                <span
                    class="size-2 shrink-0 rounded-full"
                    :class="game.isGameRunning ? 'bg-status-online' : 'bg-muted-foreground'" />
                <span class="font-medium">{{ t(key(game.isGameRunning ? 'game_running' : 'game_stopped')) }}</span>
                <span class="text-xs text-muted-foreground">{{ t(key('enable_osc')) }}</span>
                <Button
                    class="ms-auto"
                    variant="ghost"
                    size="sm"
                    :aria-expanded="showConnection"
                    @click="showConnection = !showConnection">
                    <SlidersHorizontal />
                    {{ t(key('connection')) }}
                </Button>
                <div v-if="showConnection" class="flex w-full flex-wrap items-center gap-2 border-t pt-2">
                    <label for="chatbox-port" class="text-xs text-muted-foreground">{{ t(key('port')) }}</label>
                    <Input
                        id="chatbox-port"
                        v-model="chatbox.port"
                        type="number"
                        min="1"
                        max="65535"
                        step="1"
                        class="w-28"
                        :disabled="chatbox.running || chatbox.sending"
                        :aria-invalid="!portValid" />
                    <span class="text-xs text-muted-foreground">127.0.0.1</span>
                </div>
            </div>

            <section class="space-y-3 rounded-xl border bg-card p-4">
                <div class="flex flex-wrap items-baseline justify-between gap-2">
                    <label for="chatbox-message" class="font-semibold">{{ t(key('message')) }}</label>
                    <span
                        class="text-xs tabular-nums"
                        :class="draft.length && !draftValid ? 'text-destructive' : 'text-muted-foreground'">
                        {{ t(key('characters'), { count: draft.length, max: chatboxLimit }) }}
                        · {{ t(key('lines'), { count: draft.split('\n').length, max: chatboxLineLimit }) }}
                    </span>
                </div>
                <Textarea
                    id="chatbox-message"
                    v-model="message"
                    rows="4"
                    class="resize-y"
                    :placeholder="t(key('placeholder'))"
                    :aria-invalid="Boolean(draft.length && !draftValid)"
                    @keydown.ctrl.enter.exact.prevent="sendDraft" />
                <div class="flex flex-wrap items-center gap-2">
                    <label class="flex items-center gap-2 text-sm">
                        <Switch v-model="chatbox.notify" />
                        {{ t(key('notification_sound')) }}
                    </label>
                    <Button class="ms-auto" size="sm" :disabled="!canSend" @click="sendDraft">
                        <Send />
                        {{ t(key('send')) }}
                    </Button>
                </div>
                <p
                    v-if="chatbox.result"
                    role="status"
                    class="text-xs"
                    :class="chatbox.result === 'sent' ? 'text-muted-foreground' : 'text-destructive'">
                    {{ t(key(chatbox.result)) }}
                </p>

                <div v-if="advanced.translationApi" class="space-y-2 border-t pt-3">
                    <div class="flex flex-wrap items-center gap-2">
                        <Select :model-value="language" @update:model-value="targetLanguage = $event">
                            <SelectTrigger size="sm" :aria-label="t(key('translation_language'))"
                                ><SelectValue
                            /></SelectTrigger>
                            <SelectContent>
                                <SelectItem v-for="code in languageCodes" :key="code" :value="code">{{
                                    getLanguageName(code)
                                }}</SelectItem>
                            </SelectContent>
                        </Select>
                        <Button
                            variant="outline"
                            size="sm"
                            :disabled="!draftValid || translating"
                            @click="translateDraft">
                            <Languages />
                            {{ t(key(translating ? 'translating' : 'translate')) }}
                        </Button>
                    </div>
                    <p class="text-xs text-muted-foreground">{{ t(key('translation_hint')) }}</p>
                    <div v-if="translated" class="space-y-2 rounded-md bg-muted/65 p-3">
                        <p class="text-sm break-words whitespace-pre-wrap">{{ translated }}</p>
                        <Button size="sm" variant="secondary" @click="useTranslation">{{
                            t(key('use_translation'))
                        }}</Button>
                    </div>
                </div>
            </section>

            <section class="space-y-3 rounded-xl border bg-card p-4">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <h2 class="flex items-center gap-2 font-semibold">
                        <Repeat2 class="size-4 text-muted-foreground" />{{ t(key('rotation')) }}
                    </h2>
                    <Button v-if="chatbox.running" size="sm" variant="outline" @click="chatbox.stopRotation()">{{
                        t(key('stop_rotation'))
                    }}</Button>
                    <Button v-else size="sm" variant="secondary" :disabled="!canRotate" @click="startRotation">
                        {{ t(key('start_rotation')) }}
                    </Button>
                </div>
                <label for="chatbox-statuses" class="text-sm">{{ t(key('rotation_messages')) }}</label>
                <Textarea
                    id="chatbox-statuses"
                    v-model="rotationText"
                    rows="3"
                    :disabled="chatbox.running || standaloneBroadcast"
                    :placeholder="t(key('rotation_placeholder'))"
                    :aria-invalid="!standaloneBroadcast && invalidStatus" />
                <p v-if="!standaloneBroadcast && invalidStatus" role="alert" class="text-xs text-destructive">
                    {{ t(key('invalid_status'), { max: chatboxLimit }) }}
                </p>
                <div class="flex flex-wrap items-center gap-x-4 gap-y-2">
                    <div class="flex items-center gap-2">
                        <label for="chatbox-interval" class="text-sm">{{ t(key('interval')) }}</label>
                        <Input
                            id="chatbox-interval"
                            v-model="interval"
                            type="number"
                            min="1"
                            step="1"
                            class="w-24"
                            :disabled="chatbox.running"
                            :aria-invalid="!intervalValid" />
                    </div>
                    <label class="flex items-center gap-2 text-sm"
                        ><Switch v-model="includePlaying" :disabled="chatbox.running || standaloneBroadcast" />{{
                            t(key('include_playing'))
                        }}</label
                    >
                </div>
                <div v-if="supportsDeviceBroadcast" class="space-y-2 rounded-lg border bg-muted/25 p-3">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <div class="flex flex-wrap items-center gap-2">
                            <label for="chatbox-device-mode" class="text-sm font-medium">{{
                                t(key('include_device_info'))
                            }}</label>
                            <Select v-model="deviceMode" :disabled="chatbox.running">
                                <SelectTrigger id="chatbox-device-mode" size="sm"><SelectValue /></SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="off">{{ t(key('device_off')) }}</SelectItem>
                                    <SelectItem value="standalone">{{ t(key('device_standalone')) }}</SelectItem>
                                    <SelectItem value="append">{{ t(key('device_append')) }}</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                        <Button
                            v-if="deviceMode !== 'off'"
                            variant="outline"
                            size="sm"
                            :disabled="loadingDevicePreview"
                            @click="previewDeviceInfo">
                            <Monitor />
                            {{ t(key(loadingDevicePreview ? 'device_reading' : 'device_preview')) }}
                        </Button>
                    </div>
                    <p v-if="deviceMode !== 'off'" class="text-xs text-muted-foreground">
                        {{ t(key(standaloneBroadcast ? 'device_hint' : 'device_append_hint')) }}
                    </p>
                    <template v-if="deviceMode !== 'off' && !loadingDevicePreview">
                        <pre
                            v-if="devicePreview"
                            class="rounded-md bg-background/75 px-3 py-2 font-mono text-xs wrap-break-word whitespace-pre-wrap"
                            >{{ devicePreview }}</pre
                        >
                        <p v-else-if="devicePreview === ''" class="text-xs text-destructive" role="alert">
                            {{ t(key('device_unavailable')) }}
                        </p>
                    </template>
                </div>
                <p class="text-xs text-muted-foreground">{{ t(key('rotation_hint')) }}</p>
            </section>
        </div>
    </div>
</template>

<script setup>
    import { ArrowLeft, Languages, Monitor, Repeat2, Send, SlidersHorizontal } from 'lucide-vue-next';
    import { computed, ref, watch } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { useRouter } from 'vue-router';
    import { Button } from '@/components/ui/button';
    import { Input } from '@/components/ui/input';
    import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
    import { Switch } from '@/components/ui/switch';
    import { Textarea } from '@/components/ui/textarea';
    import { getLanguageName, languageCodes } from '@/localization';
    import { useAdvancedSettingsStore, useGameStore } from '@/stores';
    import {
        chatboxLimit,
        chatboxLineLimit,
        isChatboxTextValid,
        isOscPortValid,
        isRotationIntervalValid,
        normalizeChatboxText,
        useChatboxStore
    } from '@/stores/chatbox';

    const { t } = useI18n();
    const key = (name) => `view.tools.chatbox.${name}`;
    const router = useRouter();
    const game = useGameStore();
    const chatbox = useChatboxStore();
    const advanced = useAdvancedSettingsStore();
    const supportsDeviceBroadcast = WINDOWS;

    const message = ref('');
    const rotationText = ref('');
    const interval = ref(15);
    const includePlaying = ref(false);
    const deviceMode = ref('off');
    const standaloneBroadcast = computed(() => deviceMode.value === 'standalone');
    const loadingDevicePreview = ref(false);
    const showConnection = ref(false);
    const targetLanguage = ref('');
    const translated = ref('');
    const translating = ref(false);

    const draft = computed(() => normalizeChatboxText(message.value));
    const draftValid = computed(() => isChatboxTextValid(draft.value));
    const devicePreview = computed(() => {
        if (deviceMode.value !== 'append' || !chatbox.devicePreview) return chatbox.devicePreview;
        return chatbox.appendDeviceSummary(draftValid.value ? draft.value : '');
    });
    const portValid = computed(() => isOscPortValid(chatbox.port));
    const canSend = computed(() => game.isGameRunning && portValid.value && !chatbox.sending && draftValid.value);
    const statuses = computed(() =>
        normalizeChatboxText(rotationText.value)
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
    );
    const invalidStatus = computed(() => statuses.value.some((status) => !isChatboxTextValid(status)));
    const intervalValid = computed(() => isRotationIntervalValid(interval.value));
    const canRotate = computed(
        () =>
            game.isGameRunning &&
            portValid.value &&
            !chatbox.sending &&
            intervalValid.value &&
            (standaloneBroadcast.value || (!invalidStatus.value && (statuses.value.length > 0 || includePlaying.value)))
    );
    const language = computed(() => targetLanguage.value || advanced.bioLanguage);

    watch([draft, language], () => (translated.value = ''));

    function startRotation() {
        chatbox.startRotation(
            statuses.value,
            interval.value,
            includePlaying.value ? t(key('playing_prefix')) : '',
            deviceMode.value
        );
    }

    async function previewDeviceInfo() {
        loadingDevicePreview.value = true;
        try {
            await chatbox.readDeviceInfo();
        } finally {
            loadingDevicePreview.value = false;
        }
    }

    async function sendDraft() {
        if (!canSend.value) return;
        const original = message.value;
        if ((await chatbox.sendMessage(draft.value, deviceMode.value === 'append')) && message.value === original)
            message.value = '';
    }

    async function translateDraft() {
        if (!advanced.translationApi || !draftValid.value || translating.value) return;
        const source = draft.value;
        const target = language.value;
        translated.value = '';
        translating.value = true;
        try {
            const text = await advanced.translateText(source, target);
            if (typeof text === 'string' && draft.value === source && language.value === target)
                translated.value = text;
        } finally {
            translating.value = false;
        }
    }

    function useTranslation() {
        message.value = translated.value;
        translated.value = '';
    }
</script>
