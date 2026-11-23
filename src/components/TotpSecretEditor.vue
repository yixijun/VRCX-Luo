<template>
    <div class="space-y-3">
        <p class="text-xs text-muted-foreground">{{ t('totp.local_storage') }}</p>
        <div v-if="saved" class="space-y-2">
            <p class="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-xs text-muted-foreground">
                <span>{{ t('totp.saved') }}</span>
                <span :id="codeHintId" class="font-medium">{{ t('totp.code_gestures') }}</span>
            </p>
            <button
                type="button"
                data-testid="totp-code-preview"
                class="block w-full cursor-pointer touch-manipulation select-none rounded-md border p-3 text-left hover:bg-accent/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-default"
                :disabled="!canUseCode"
                :aria-label="t(showCode ? 'totp.hide_code' : 'totp.show_code')"
                :aria-expanded="showCode"
                :aria-controls="codePreviewId"
                :aria-describedby="showCode && code ? `${codeHintId} ${codePreviewId}` : codeHintId"
                @click="handleCodeClick"
                @dblclick.prevent="handleCodeDoubleClick"
                @keydown.ctrl.c.exact.prevent="copyCurrentCode"
                @keydown.meta.c.exact.prevent="copyCurrentCode">
                <span class="pointer-events-none block text-xs text-muted-foreground">{{ t('totp.current_code') }}</span>
                <span :id="codePreviewId" class="pointer-events-none block font-mono text-2xl tracking-widest">
                    <span v-if="showCode && code" data-testid="totp-code">{{ code }}</span>
                    <span v-else class="text-muted-foreground" aria-hidden="true">••••••</span>
                </span>
                <span v-if="showCode && code" class="pointer-events-none block text-xs text-muted-foreground">
                    {{ t('totp.expires_in', { seconds: remaining }) }}
                </span>
            </button>
        </div>
        <InputGroupField
            v-model="secret"
            type="password"
            autocomplete="off"
            spellcheck="false"
            :aria-label="t('totp.secret')"
            :placeholder="t('totp.placeholder')"
            :disabled="busy"
            @keydown.enter.prevent="submit" />
        <p v-if="error" role="alert" class="text-sm text-destructive">{{ error }}</p>
        <div class="flex flex-wrap items-center justify-between gap-4">
            <div class="flex items-center gap-2">
                <Switch
                    :id="toggleId"
                    :model-value="allowLoginFill"
                    :disabled="busy || !permissionReady || !identity"
                    @update:model-value="setLoginFill" />
                <label :for="toggleId" class="text-sm cursor-pointer">{{ t('totp.allow_login_fill') }}</label>
            </div>
            <div class="ml-auto flex justify-end gap-2">
                <Button v-if="saved && identity" type="button" variant="outline" :disabled="busy" @click="remove">
                    {{ t('totp.remove') }}
                </Button>
                <Button type="button" :disabled="busy || !identity || !secret.trim()" @click="submit">
                    {{ t('totp.save') }}
                </Button>
            </div>
        </div>
        <p class="text-xs text-muted-foreground">{{ t('totp.allow_login_fill_hint') }}</p>
    </div>
</template>

<script setup>
    import { computed, onBeforeUnmount, onDeactivated, ref, useId, watch } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { Button } from '@/components/ui/button';
    import { Switch } from '@/components/ui/switch';
    import { InputGroupField } from '@/components/ui/input-group';
    import { copyToClipboard } from '@/shared/utils/appActions';
    import { generateTotp, parseTotpSecret } from '../services/totp';
    import {
        hasTotpSecret,
        getTotpSecret,
        saveTotpSecret,
        removeTotpSecret,
        getTotpLoginFillAllowed,
        setTotpLoginFillAllowed
    } from '../services/totpSecrets';

    const props = defineProps({
        identity: { type: Object, default: null },
        previewActive: { type: Boolean, default: true }
    });
    const emit = defineEmits(['done']);
    const { t } = useI18n();
    const secret = ref('');
    const saved = ref(false);
    const showCode = ref(false);
    const code = ref('');
    const remaining = ref(30);
    const busy = ref(false);
    const error = ref('');
    const allowLoginFill = ref(false);
    const permissionReady = ref(false);
    const canUseCode = computed(() => props.previewActive && Boolean(props.identity) && saved.value && !busy.value);
    const toggleId = useId();
    const codePreviewId = useId();
    const codeHintId = useId();
    let revision = 0;
    let previewRevision = 0;
    let timer;
    let clickTimer;
    let visibleBeforeClick;
    let currentSecret = null;
    let lastPeriod = -1;
    const periodAt = (now) => Math.floor(now / 30000);

    function clearCodeClick() {
        clearTimeout(clickTimer);
        visibleBeforeClick = undefined;
    }

    function hideCode() {
        previewRevision++;
        clearInterval(timer);
        showCode.value = false;
        currentSecret = null;
        code.value = '';
        lastPeriod = -1;
    }

    function resetCodePreview() {
        clearCodeClick();
        hideCode();
    }

    async function tick() {
        const current = previewRevision;
        const now = Date.now();
        remaining.value = 30 - (Math.floor(now / 1000) % 30);
        const period = periodAt(now);
        if (!currentSecret || period === lastPeriod) return;
        lastPeriod = period;
        code.value = '';
        try {
            const value = await generateTotp(currentSecret, { now });
            if (
                current === previewRevision &&
                lastPeriod === period &&
                periodAt(Date.now()) === period
            )
                code.value = value;
        } catch {
            if (current === previewRevision) {
                hideCode();
                error.value = t('totp.storage_unavailable');
            }
        }
    }

    async function toggleCode() {
        if (showCode.value) {
            hideCode();
            return;
        }
        if (!canUseCode.value) return;
        const current = ++previewRevision;
        showCode.value = true;
        error.value = '';
        try {
            const stored = await getTotpSecret(props.identity);
            if (current !== previewRevision) return;
            if (!stored) {
                saved.value = false;
                hideCode();
                return;
            }
            currentSecret = stored;
            timer = setInterval(tick, 1000);
            await tick();
        } catch {
            if (current === previewRevision) {
                hideCode();
                error.value = t('totp.storage_unavailable');
            }
        }
    }

    function handleCodeClick(event) {
        if (!canUseCode.value) return;
        if (event.detail === 0) {
            clearCodeClick();
            void toggleCode();
            return;
        }
        clearTimeout(clickTimer);
        if (event.detail !== 1) return;
        visibleBeforeClick = showCode.value;
        clickTimer = setTimeout(() => void toggleCode(), 400);
    }

    function handleCodeDoubleClick() {
        const previousVisibility = visibleBeforeClick;
        clearCodeClick();
        // A system double-click can arrive after the single-click timer fires.
        if (previousVisibility !== undefined && previousVisibility !== showCode.value) {
            void toggleCode();
        }
        void copyCurrentCode();
    }

    async function copyCurrentCode() {
        if (!canUseCode.value) return;
        const current = previewRevision;
        try {
            const stored = currentSecret ?? (await getTotpSecret(props.identity));
            if (current !== previewRevision || !stored) return;

            let now = Date.now();
            let value = await generateTotp(stored, { now });
            const latest = Date.now();
            if (current === previewRevision && periodAt(latest) !== periodAt(now)) {
                now = latest;
                value = await generateTotp(stored, { now });
            }
            if (current === previewRevision && periodAt(Date.now()) === periodAt(now)) {
                copyToClipboard(value);
            }
        } catch {
            if (current === previewRevision) error.value = t('totp.storage_unavailable');
        }
    }

    watch(
        () => props.identity,
        async () => {
            const current = ++revision;
            resetCodePreview();
            secret.value = '';
            saved.value = false;
            allowLoginFill.value = false;
            permissionReady.value = false;
            error.value = '';
            try {
                const allowed = props.identity && (await getTotpLoginFillAllowed(props.identity));
                if (current !== revision) return;
                allowLoginFill.value = Boolean(allowed);
                permissionReady.value = Boolean(props.identity);
                const exists = props.identity && (await hasTotpSecret(props.identity));
                if (current === revision) saved.value = Boolean(exists);
            } catch {
                if (current === revision) error.value = t('totp.storage_unavailable');
            }
        },
        { immediate: true }
    );

    watch(() => props.previewActive, (active) => {
        if (!active) resetCodePreview();
    });
    onDeactivated(resetCodePreview);

    onBeforeUnmount(() => {
        revision++;
        resetCodePreview();
        secret.value = '';
    });

    async function setLoginFill(allowed) {
        if (busy.value || !permissionReady.value || !props.identity) return;
        busy.value = true;
        error.value = '';
        const current = revision;
        const previous = allowLoginFill.value;
        allowLoginFill.value = allowed;
        try {
            await setTotpLoginFillAllowed(props.identity, allowed);
        } catch {
            if (current === revision) {
                allowLoginFill.value = previous;
                error.value = t('totp.preference_failed');
            }
        } finally {
            busy.value = false;
        }
    }

    async function submit() {
        if (busy.value || !props.identity || !secret.value.trim()) return;
        let parsed;
        try {
            parsed = parseTotpSecret(secret.value);
        } catch {
            error.value = t('totp.invalid');
            return;
        }
        busy.value = true;
        error.value = '';
        resetCodePreview();
        const current = revision;
        try {
            await saveTotpSecret(props.identity, parsed);
            if (current !== revision) return;
            secret.value = '';
            saved.value = true;
            emit('done');
        } catch {
            if (current === revision) error.value = t('totp.storage_unavailable');
        } finally {
            busy.value = false;
        }
    }

    async function remove() {
        if (busy.value || !props.identity) return;
        busy.value = true;
        const current = ++revision;
        resetCodePreview();
        try {
            await removeTotpSecret(props.identity);
            if (current !== revision) return;
            saved.value = false;
            allowLoginFill.value = false;
            secret.value = '';
            error.value = '';
            emit('done');
        } catch {
            if (current === revision) error.value = t('totp.storage_unavailable');
        } finally {
            busy.value = false;
        }
    }
</script>
