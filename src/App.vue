<template>
    <TooltipProvider>
        <MacOSTitleBar></MacOSTitleBar>

        <div
            id="x-app"
            class="flex w-screen h-screen overflow-hidden cursor-default [&>.x-container]:pt-[15px]"
            :class="{ 'pt-7': isMacOS }">
            <VrWorkspaceChrome v-if="vrWorkspace.active && route.name !== 'login'" />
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
    import { useRoute } from 'vue-router';
    import { toast } from 'vue-sonner';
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
    import { useDesktopChatboxStore } from './stores/desktopChatbox';
    console.log(`isLinux: ${LINUX}`);

    const isMacOS = computed(() => navigator.platform.includes('Mac'));
    const route = useRoute();

    const theme = computed(() => {
        return store.appearanceSettings.isDarkMode ? 'dark' : 'light';
    });

    initNoty();

    const store = createGlobalStores();
    const desktopChatbox = useDesktopChatboxStore();

    if (typeof window !== 'undefined') {
        window.$pinia = store;
        window.closeVrWorkspace = () => setVrWorkspaceActive(false);
        window.chooseVrUploadFiles = chooseVrUploadFiles;
        window.reportVrDownloadFailure = () => toast.error('文件保存失败，请检查下载状态和目标目录。');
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
        void desktopChatbox.init();
        getGameLogTable();
        await store.auth.migrateStoredUsers();
        store.auth.autoLoginAfterMounted();
        store.vrcx.checkAutoBackupRestoreVrcRegistry();
        runCheckVRChatDebugLoggingFlow();
    });
</script>
