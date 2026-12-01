<template>
    <div class="x-container flex flex-col gap-4">
        <header class="flex flex-wrap items-center gap-3">
            <Button variant="ghost" size="sm" @click="router.push({ name: 'tools' })">
                <ArrowLeft />
                {{ t('nav_tooltip.tools') }}
            </Button>
            <h1 class="header">{{ t('view.tools.floating_windows.title') }}</h1>
        </header>

        <Collapsible as="section" :unmount-on-hide="false" class="w-full rounded-xl border bg-card">
            <div class="flex flex-wrap items-start gap-3 p-4">
                <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                    <Keyboard class="size-5" aria-hidden="true" />
                </span>
                <div class="min-w-48 flex-1">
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
                <div class="ms-auto flex shrink-0 items-center gap-2">
                    <CollapsibleTrigger v-if="desktopChatbox.supported" as-child>
                        <Button size="sm" variant="ghost" class="group">
                            {{ t('view.tools.floating_windows.settings') }}
                            <ChevronDown class="size-4 group-data-[state=open]:rotate-180" aria-hidden="true" />
                        </Button>
                    </CollapsibleTrigger>
                    <Switch
                        class="shrink-0"
                        :model-value="desktopChatbox.enabled"
                        :disabled="!desktopChatbox.supported || !desktopChatbox.ready"
                        aria-labelledby="desktop-chatbox-title"
                        :aria-describedby="
                            desktopChatbox.supported
                                ? 'desktop-chatbox-hint'
                                : 'desktop-chatbox-hint desktop-chatbox-unavailable'
                        "
                        @update:model-value="desktopChatbox.setEnabled" />
                </div>
            </div>
            <CollapsibleContent v-if="desktopChatbox.supported">
                <FloatingQuickChatSettings />
            </CollapsibleContent>
        </Collapsible>

        <section aria-labelledby="desktop-friends-sidebar-title" class="w-full rounded-xl border bg-card">
            <div class="flex flex-wrap items-start gap-3 p-4">
                <span class="grid size-9 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
                    <PanelRight class="size-5" aria-hidden="true" />
                </span>
                <div class="min-w-48 flex-1">
                    <h2 id="desktop-friends-sidebar-title" class="text-sm font-semibold">
                        {{ t('side_panel.desktop_mode.title') }}
                    </h2>
                    <p id="desktop-friends-sidebar-hint" class="mt-1 text-sm text-muted-foreground">
                        {{ t('side_panel.desktop_mode.hint') }}
                    </p>
                    <p
                        v-if="!desktopSidebarAvailable"
                        id="desktop-friends-sidebar-unavailable"
                        class="mt-2 text-xs text-muted-foreground">
                        {{ t('side_panel.desktop_mode.unavailable') }}
                    </p>
                </div>
                <Switch
                    class="ms-auto mt-1"
                    :model-value="desktopSidebarActive"
                    :disabled="!desktopSidebarAvailable || desktopSidebarBusy"
                    aria-labelledby="desktop-friends-sidebar-title"
                    :aria-describedby="
                        desktopSidebarAvailable
                            ? 'desktop-friends-sidebar-hint'
                            : 'desktop-friends-sidebar-hint desktop-friends-sidebar-unavailable'
                    "
                    @update:model-value="desktopSidebar?.setEnabled($event)" />
            </div>
            <div v-if="desktopSidebarAvailable" class="flex flex-wrap items-center gap-x-5 gap-y-3 border-t px-4 py-3">
                <div class="flex items-center gap-2" role="group" aria-labelledby="desktop-friends-sidebar-position">
                    <span id="desktop-friends-sidebar-position" class="text-sm text-muted-foreground">
                        {{ t('side_panel.desktop_mode.position') }}
                    </span>
                    <Button
                        v-for="side in ['left', 'right']"
                        :key="side"
                        size="sm"
                        :variant="desktopSidebarSide === side ? 'secondary' : 'ghost'"
                        :aria-pressed="desktopSidebarSide === side"
                        :disabled="desktopSidebarBusy"
                        @click="desktopSidebar.setSide(side)">
                        <PanelLeft v-if="side === 'left'" aria-hidden="true" />
                        <PanelRight v-else aria-hidden="true" />
                        {{ t(`side_panel.desktop_mode.dock_${side}`) }}
                    </Button>
                </div>
                <label class="flex items-center gap-2 text-sm text-muted-foreground">
                    <Switch
                        :model-value="desktopSidebarAutoHide"
                        :disabled="desktopSidebarBusy"
                        @update:model-value="desktopSidebar.setAutoHide" />
                    {{ t('side_panel.desktop_mode.auto_hide') }}
                </label>
            </div>
        </section>
    </div>
</template>

<script setup>
    import { ArrowLeft, ChevronDown, Keyboard, PanelLeft, PanelRight } from 'lucide-vue-next';
    import { computed, inject } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { useRouter } from 'vue-router';
    import { Button } from '@/components/ui/button';
    import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
    import { Switch } from '@/components/ui/switch';
    import { desktopFriendsSidebarKey } from '@/composables/useDesktopFriendsSidebar';
    import { useDesktopChatboxStore } from '@/stores/desktopChatbox';
    import { formatDesktopChatboxShortcut } from '@/stores/desktopChatboxSettings';
    import FloatingQuickChatSettings from './components/FloatingQuickChatSettings.vue';

    const { t } = useI18n();
    const router = useRouter();
    const desktopChatbox = useDesktopChatboxStore();
    const shortcutLabel = computed(() => formatDesktopChatboxShortcut(desktopChatbox.settings.shortcut));
    const desktopSidebar = inject(desktopFriendsSidebarKey, null);
    const desktopSidebarActive = computed(() => desktopSidebar?.active.value === true);
    const desktopSidebarAvailable = computed(() => desktopSidebar?.available.value === true);
    const desktopSidebarBusy = computed(() => desktopSidebar?.busy.value === true);
    const desktopSidebarSide = computed(() => desktopSidebar?.side.value);
    const desktopSidebarAutoHide = computed(() => desktopSidebar?.autoHide.value === true);
</script>
