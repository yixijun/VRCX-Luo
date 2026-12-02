<template>
    <div class="relative flex h-full min-h-0 flex-col overflow-hidden">
        <div class="flex h-7 shrink-0 items-center gap-1 px-2">
            <div
                class="flex h-full flex-1 cursor-move touch-none select-none items-center justify-center text-muted-foreground"
                :title="t('side_panel.desktop_mode.move_window')"
                @pointerdown.left.prevent="beginDrag('move')">
                <GripHorizontal class="size-4" aria-hidden="true" />
            </div>
            <Button
                variant="ghost"
                size="icon-sm"
                class="size-6"
                :aria-label="t('side_panel.desktop_mode.close_window')"
                :title="t('side_panel.desktop_mode.close_window')"
                @click="portalDocument.defaultView?.close()">
                <X aria-hidden="true" />
            </Button>
        </div>
        <Sidebar desktop class="min-h-0 !flex-1 !h-auto" />
        <div
            aria-hidden="true"
            class="absolute inset-y-0 left-0 z-10 w-1 cursor-ew-resize touch-none select-none"
            @pointerdown.left.prevent="beginDrag('left')" />
        <div
            aria-hidden="true"
            class="absolute inset-y-0 right-0 z-10 w-1 cursor-ew-resize touch-none select-none"
            @pointerdown.left.prevent="beginDrag('right')" />
    </div>
    <Dialog v-if="confirmation" :open="true" @update:open="handleConfirmationOpen">
        <DialogContent :show-close-button="!sending">
            <DialogHeader>
                <DialogTitle>{{ confirmation?.title }}</DialogTitle>
                <DialogDescription>{{ confirmation?.name }}</DialogDescription>
            </DialogHeader>
            <p v-if="sendFailed" role="alert" class="text-sm text-destructive">
                {{ t('side_panel.desktop_mode.action_failed') }}
            </p>
            <DialogFooter>
                <Button size="sm" variant="outline" :disabled="sending" @click="dismissConfirmation('cancel')">
                    {{ confirmation.cancelText ?? t('common.actions.cancel') }}
                </Button>
                <Button size="sm" :disabled="sending" @click="submitFriendAction">
                    {{ confirmation.confirmText ?? t('common.actions.confirm') }}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
    <SendBoopDialog :dialog="boopDialog" :toaster-id="desktopSidebarToastId" />
    <LaunchDialog :dialog-data="launchDialog" :confirm="confirmInSidebar" :toaster-id="desktopSidebarToastId" />
    <Toaster :id="desktopSidebarToastId" position="top-center" />
</template>

<script setup>
    import { nextTick, onBeforeUnmount, provide, ref, shallowRef, watch } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { useMediaQuery } from '@vueuse/core';
    import { GripHorizontal, X } from 'lucide-vue-next';
    import { Button } from '@/components/ui/button';
    import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
    import { Toaster } from '@/components/ui/sonner';
    import LaunchDialog from '@/components/dialogs/LaunchDialog.vue';
    import SendBoopDialog from '@/components/dialogs/SendBoopDialog.vue';
    import { useAppearanceSettingsStore } from '@/stores';
    import { portalDocumentKey } from '@/lib/portalDocument';
    import { desktopFriendActionsKey, desktopSidebarToastId } from './desktopFriendActions';
    import Sidebar from './Sidebar.vue';

    const props = defineProps({
        target: { type: HTMLElement, required: true }
    });

    const { t } = useI18n();
    const appearance = useAppearanceSettingsStore();
    const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
    const confirmation = shallowRef(null);
    const sending = ref(false);
    const sendFailed = ref(false);
    const boopDialog = ref({ visible: false, userId: '', displayName: '' });
    const launchDialog = ref({ visible: false, loading: false, tag: '', shortName: null });

    const portalDocument = props.target.ownerDocument;
    provide(portalDocumentKey, portalDocument);
    provide(desktopFriendActionsKey, {
        confirm(title, name, run) {
            if (sending.value) return;
            sendFailed.value = false;
            confirmation.value = { title, name, run };
        },
        boop(friend) {
            boopDialog.value = { visible: true, userId: friend.id, displayName: friend.ref?.displayName ?? friend.id };
        },
        async launch(tag) {
            launchDialog.value = { visible: true, loading: true, tag, shortName: null };
            await nextTick();
            launchDialog.value.loading = false;
        }
    });

    function setPresentation(keepOpen, animate) {
        window.AppApi?.SetDesktopFriendsSidebarPresentation?.(keepOpen, animate)?.catch(() => {});
    }

    function beginDrag(edge) {
        window.AppApi?.BeginDesktopFriendsSidebarDrag?.(edge)?.catch(() => {});
    }

    watch(
        () => [
            !!confirmation.value || boopDialog.value.visible || launchDialog.value.visible,
            appearance.animationsEnabled !== false && !reducedMotion.value
        ],
        ([keepOpen, animate]) => setPresentation(keepOpen, animate),
        { immediate: true }
    );

    onBeforeUnmount(() => {
        dismissConfirmation('close');
        setPresentation(false, appearance.animationsEnabled !== false && !reducedMotion.value);
    });

    function handleConfirmationOpen(open) {
        if (!open) dismissConfirmation('close');
    }

    function dismissConfirmation(reason) {
        if (sending.value) return;
        confirmation.value?.dismiss?.(reason);
        confirmation.value = null;
    }

    function confirmInSidebar({ title, description, confirmText, cancelText }) {
        return new Promise((resolve) => {
            sendFailed.value = false;
            confirmation.value = {
                title,
                name: description,
                confirmText,
                cancelText,
                run: () => resolve({ ok: true }),
                dismiss: (reason) => resolve({ ok: false, reason })
            };
        });
    }

    async function submitFriendAction() {
        const action = confirmation.value;
        if (sending.value || !action) return;
        sending.value = true;
        sendFailed.value = false;
        try {
            await action.run();
            confirmation.value = null;
        } catch {
            sendFailed.value = true;
        } finally {
            sending.value = false;
        }
    }
</script>
