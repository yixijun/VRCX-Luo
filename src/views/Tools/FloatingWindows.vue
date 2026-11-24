<template>
    <div class="x-container flex flex-col gap-4">
        <header class="flex flex-wrap items-center gap-3">
            <Button variant="ghost" size="sm" @click="router.push({ name: 'tools' })">
                <ArrowLeft />
                {{ t('nav_tooltip.tools') }}
            </Button>
            <h1 class="header">{{ t('view.tools.floating_windows.title') }}</h1>
        </header>

        <section class="flex w-full max-w-3xl items-start gap-3 rounded-xl border bg-card p-4">
            <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                <Keyboard class="size-5" aria-hidden="true" />
            </span>
            <div class="min-w-0 flex-1">
                <h2 id="desktop-chatbox-title" class="text-sm font-semibold">
                    {{ t('view.tools.floating_windows.quick_chat') }}
                </h2>
                <p id="desktop-chatbox-hint" class="mt-1 text-sm text-muted-foreground">
                    {{ t('view.tools.floating_windows.quick_chat_hint', { shortcut: shortcutLabel }) }}
                </p>
                <p
                    v-if="!desktopChatbox.supported"
                    id="desktop-chatbox-unavailable"
                    class="mt-2 text-xs text-muted-foreground">
                    {{ t('view.tools.floating_windows.quick_chat_unavailable') }}
                </p>
                <p v-else-if="desktopChatbox.setupFailed" role="status" class="mt-2 text-xs text-destructive">
                    {{ t('view.tools.floating_windows.quick_chat_failed') }}
                </p>
            </div>
            <Switch
                class="mt-1 shrink-0"
                :model-value="desktopChatbox.enabled"
                :disabled="!desktopChatbox.supported || !desktopChatbox.ready"
                aria-labelledby="desktop-chatbox-title"
                :aria-describedby="
                    desktopChatbox.supported
                        ? 'desktop-chatbox-hint'
                        : 'desktop-chatbox-hint desktop-chatbox-unavailable'
                "
                @update:model-value="desktopChatbox.setEnabled" />
        </section>
        <FloatingQuickChatSettings v-if="desktopChatbox.supported" />
    </div>
</template>

<script setup>
    import { ArrowLeft, Keyboard } from 'lucide-vue-next';
    import { computed } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { useRouter } from 'vue-router';
    import { Button } from '@/components/ui/button';
    import { Switch } from '@/components/ui/switch';
    import { useDesktopChatboxStore } from '@/stores/desktopChatbox';
    import { formatDesktopChatboxShortcut } from '@/stores/desktopChatboxSettings';
    import FloatingQuickChatSettings from './components/FloatingQuickChatSettings.vue';

    const { t } = useI18n();
    const router = useRouter();
    const desktopChatbox = useDesktopChatboxStore();
    const shortcutLabel = computed(() => formatDesktopChatboxShortcut(desktopChatbox.settings.shortcut));
</script>
