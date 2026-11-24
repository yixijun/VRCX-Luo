<template>
    <TooltipProvider>
        <MacOSTitleBar></MacOSTitleBar>

        <div
            id="x-app"
            class="flex w-screen h-screen overflow-hidden cursor-default [&>.x-container]:pt-[15px]"
            :class="{ 'pt-7': isMacOS }">
            <VrWorkspaceChrome v-if="vrWorkspace.active" />
            <RouterView></RouterView>
            <Toaster position="top-center" :theme="theme"></Toaster>

            <AlertDialogModal></AlertDialogModal>
            <PromptDialogModal></PromptDialogModal>
            <OtpDialogModal></OtpDialogModal>
            <DatabaseUpgradeDialog></DatabaseUpgradeDialog>
            <CloseBehaviorDialog></CloseBehaviorDialog>
            <OpenExternalLinkDialog></OpenExternalLinkDialog>

            <VRCXUpdateDialog></VRCXUpdateDialog>
        </div>
        <div id="x-dialog-portal" class="x-dialog-portal"></div>
    </TooltipProvider>
</template>

<script setup>
    import './vr/workspace/workspace.css';
    import '@/styles/globals.css';
    import { computed, onBeforeMount, onMounted } from 'vue';
    import { addGameLogEvent, getGameLogTable } from './coordinators/gameLogCoordinator';
    import {
        runCheckVRChatDebugLoggingFlow,
        runUpdateIsGameRunningFlow,
        runUpdateIsHmdAfkFlow
    } from './coordinators/gameCoordinator';
    import { Toaster } from './components/ui/sonner';
    import { TooltipProvider } from './components/ui/tooltip';
    import { createGlobalStores } from './stores';
    import { initNoty } from './plugins/noty';
    import AlertDialogModal from './components/ui/alert-dialog/AlertDialogModal.vue';
    import DatabaseUpgradeDialog from './components/dialogs/DatabaseUpgradeDialog.vue';
    import CloseBehaviorDialog from './components/dialogs/CloseBehaviorDialog.vue';
    import MacOSTitleBar from './components/MacOSTitleBar.vue';
    import OtpDialogModal from './components/ui/dialog/OtpDialogModal.vue';
    import PromptDialogModal from './components/ui/dialog/PromptDialogModal.vue';
    import VRCXUpdateDialog from './components/dialogs/VRCXUpdateDialog.vue';
    import OpenExternalLinkDialog from './components/dialogs/OpenExternalLinkDialog.vue';
    import VrWorkspaceChrome from './vr/workspace/VrWorkspaceChrome.vue';
    import { vrWorkspace, setVrWorkspaceActive } from './services/vrWorkspace';
    import { chooseVrUploadFiles } from './services/vrWorkspaceFilePicker';
    console.log(`isLinux: ${LINUX}`);

    import { useDesktopChatboxStore } from './stores/desktopChatbox';
    const isMacOS = computed(() => navigator.platform.includes('Mac'));

    const theme = computed(() => {
        return store.appearanceSettings.isDarkMode ? 'dark' : 'light';
    });

    initNoty();

    const store = createGlobalStores();

    if (typeof window !== 'undefined') {
        window.$pinia = store;
    const desktopChatbox = useDesktopChatboxStore();
        window.closeVrWorkspace = () => setVrWorkspaceActive(false);
        window.chooseVrUploadFiles = chooseVrUploadFiles;
        // Bridge: attach coordinator functions to store for C# IPC callbacks
        window.$bridge = {
            updateIsGameRunning: runUpdateIsGameRunningFlow,
            updateIsHmdAfk: runUpdateIsHmdAfkFlow,
            addGameLogEvent,
            runDesktopChatbox: desktopChatbox.run
        };
        store.game.updateIsGameRunning = runUpdateIsGameRunningFlow;
        store.game.updateIsHmdAfk = runUpdateIsHmdAfkFlow;
        store.gameLog.addGameLogEvent = addGameLogEvent;
    }

    onBeforeMount(() => {
        store.updateLoop.updateLoop();
    });

    onMounted(async () => {
        getGameLogTable();
        await store.auth.migrateStoredUsers();
        store.auth.autoLoginAfterMounted();
        store.vrcx.checkAutoBackupRestoreVrcRegistry();
        void desktopChatbox.init();
        runCheckVRChatDebugLoggingFlow();
    });
</script>
