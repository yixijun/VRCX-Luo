<template>
    <Sidebar desktop />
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

    provide(portalDocumentKey, props.target.ownerDocument);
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
