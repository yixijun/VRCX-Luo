import { toast } from '../services/toastAdapter';
import {
    deleteVRChatCache as _deleteVRChatCache,
    isRealInstance
} from '../shared/utils';
import {
    CRASH_RECOVERY_POLICY,
    getCrashRecoveryPolicy
} from '../shared/crashRecovery';
import { i18n } from '../plugins/i18n';
import { database } from '../services/database';
import { useAdvancedSettingsStore } from '../stores/settings/advanced';
import { useAvatarStore } from '../stores/avatar';
import { addAvatarWearTime } from './avatarCoordinator';
import { useGameLogStore } from '../stores/gameLog';
import { useGameStore } from '../stores/game';
import { useInstanceStore } from '../stores/instance';
import { useLaunchStore } from '../stores/launch';
import { useLocationStore } from '../stores/location';
import { runLastLocationResetFlow } from './locationCoordinator';
import { useModalStore } from '../stores/modal';
import { useNotificationStore } from '../stores/notification';
import { useUpdateLoopStore } from '../stores/updateLoop';
import { useUserStore } from '../stores/user';
import { useVrStore } from '../stores/vr';
import { useWorldStore } from '../stores/world';
import configRepository from '../services/config';
import * as workerTimers from 'worker-timers';

let gameStateRevision = 0;

/**
 * Runs shared side effects when game running state changes.
 * @param {boolean} isGameRunning Whether VRChat is running.
 */
export async function runGameRunningChangedFlow(isGameRunning) {
    const userStore = useUserStore();
    const instanceStore = useInstanceStore();
    const updateLoopStore = useUpdateLoopStore();
    const gameLogStore = useGameLogStore();
    const vrStore = useVrStore();
    const gameStore = useGameStore();

    if (isGameRunning) {
        const now = Date.now();
        let sessionStart = Number(await AppApi.GetGameProcessStartTime());
        if (
            !Number.isFinite(sessionStart) ||
            sessionStart <= 0 ||
            sessionStart > now
        ) {
            sessionStart = now;
        }
        userStore.markCurrentUserGameStarted(sessionStart);
    } else {
        await configRepository.setBool('isGameNoVR', gameStore.isGameNoVR);
        // persist last session data before markCurrentUserGameStopped resets $online_for
        const sessionStart = userStore.currentUser.$online_for;
        const offlineAt = Date.now();
        if (sessionStart && sessionStart > 0) {
            const sessionDuration = offlineAt - sessionStart;
            // set store state synchronously so UI reads it immediately
            gameStore.setLastSession(sessionDuration, offlineAt);
            await Promise.all([
                configRepository.setString(
                    'VRCX_lastGameSessionMs',
                    String(sessionDuration)
                ),
                configRepository.setString(
                    'VRCX_lastGameOfflineAt',
                    String(offlineAt)
                )
            ]);
        }
        userStore.markCurrentUserGameStopped();
        instanceStore.removeAllQueuedInstances();
        runAutoVRChatCacheManagementFlow();
        runCheckIfGameCrashedFlow();
        updateLoopStore.setIpcTimeout(0);
        addAvatarWearTime(userStore.currentUser.currentAvatar);
        await runLastLocationResetFlow();
    }

    gameLogStore.clearNowPlaying();
    gameLogStore.resetNowPlayingProducers();
    vrStore.updateVRLastLocation();
    workerTimers.setTimeout(() => runCheckVRChatDebugLoggingFlow(), 60000);
    updateLoopStore.setNextDiscordUpdate(0);
}

/**
 * Orchestrates the game running state update from IPC.
 * @param {boolean} isGameRunningArg Game running flag from IPC.
 * @param {boolean} isSteamVRRunningArg SteamVR running flag from IPC.
 */
export async function runUpdateIsGameRunningFlow(
    isGameRunningArg,
    isSteamVRRunningArg
) {
    const gameStore = useGameStore();
    const gameLogStore = useGameLogStore();
    const advancedSettingsStore = useAdvancedSettingsStore();
    const vrStore = useVrStore();

    if (advancedSettingsStore.gameLogDisabled) {
        return;
    }
    const revision = ++gameStateRevision;
    if (isGameRunningArg !== gameStore.isGameRunning) {
        gameStore.setIsGameRunning(isGameRunningArg);
        await runGameRunningChangedFlow(isGameRunningArg);
        console.log(new Date(), 'isGameRunning', isGameRunningArg);
    }
    if (revision !== gameStateRevision) return;

    if (isSteamVRRunningArg !== gameStore.isSteamVRRunning) {
        gameStore.setIsSteamVRRunning(isSteamVRRunningArg);
        console.log('isSteamVRRunning:', isSteamVRRunningArg);
    }

    if (
        isGameRunningArg &&
        typeof LogWatcher !== 'undefined' &&
        typeof LogWatcher.GetCurrentGameMode === 'function'
    ) {
        const mode = await LogWatcher.GetCurrentGameMode().catch((error) => {
            console.warn('Could not read the current VRChat mode', error);
            return '';
        });
        if (revision !== gameStateRevision) return;
        if (mode === 'vr' || mode === 'desktop') {
            const desktopMode = mode === 'desktop';
            if (gameStore.isGameNoVR !== desktopMode) {
                gameStore.setIsGameNoVR(desktopMode);
                void configRepository.setBool('isGameNoVR', desktopMode).catch((error) => {
                    console.warn('Could not save the current VRChat mode', error);
                });
                // The VR mode may be detected after the initial game-start restore ran.
                void gameLogStore.tryLoadPlayerList();
            }
        }
    }
    vrStore.updateOpenVR();
}

/**
 * Orchestrates the HMD AFK state update from IPC.
 * @param {boolean} isHmdAfkArg HMD AFK flag from VR polling.
 */
export function runUpdateIsHmdAfkFlow(isHmdAfkArg) {
    const gameStore = useGameStore();

    if (isHmdAfkArg !== gameStore.isHmdAfk) {
        gameStore.setIsHmdAfk(isHmdAfkArg);
        console.log('isHmdAfk', isHmdAfkArg);
    }
}

/**
 * Runs auto cache management if enabled.
 */
function runAutoVRChatCacheManagementFlow() {
    const advancedSettingsStore = useAdvancedSettingsStore();

    if (advancedSettingsStore.autoSweepVRChatCache) {
        runSweepVRChatCacheFlow();
    }
}

/**
 * Sweeps VRChat cache and refreshes cache size display if config dialog visible.
 */
export async function runSweepVRChatCacheFlow() {
    const gameStore = useGameStore();
    const advancedSettingsStore = useAdvancedSettingsStore();

    try {
        const output = await AssetBundleManager.SweepCache();
        console.log('SweepCache', output);
    } catch (e) {
        console.error('SweepCache failed', e);
    }
    if (advancedSettingsStore.isVRChatConfigDialogVisible) {
        gameStore.getVRChatCacheSize();
    }
}

/**
 * Deletes VRChat cache for a given ref and refreshes related stores.
 * @param {object} ref Avatar or world reference payload.
 */
export async function runDeleteVRChatCacheFlow(ref) {
    const gameStore = useGameStore();
    const worldStore = useWorldStore();
    const avatarStore = useAvatarStore();

    await _deleteVRChatCache(ref);
    gameStore.getVRChatCacheSize();
    worldStore.updateVRChatWorldCache();
    avatarStore.updateVRChatAvatarCache();
}

/**
 * Checks if VRChat crashed and applies the configured mode-specific policy.
 */
export function runCheckIfGameCrashedFlow() {
    const advancedSettingsStore = useAdvancedSettingsStore();
    const locationStore = useLocationStore();
    const gameStore = useGameStore();
    const modalStore = useModalStore();

    const recoveryPolicy = getCrashRecoveryPolicy({
        isGameNoVR: gameStore.isGameNoVR,
        desktopPolicy: advancedSettingsStore.crashRecoveryDesktopMode,
        vrPolicy: advancedSettingsStore.crashRecoveryVRMode
    });
    if (recoveryPolicy === CRASH_RECOVERY_POLICY.IGNORE) {
        return;
    }
    const { location } = locationStore.lastLocation;
    AppApi.VrcClosedGracefully().then((result) => {
        if (result || !isRealInstance(location)) {
            return;
        }
        // check if relaunched less than 2mins ago (prevent crash loop)
        if (
            gameStore.state.lastCrashedTime &&
            new Date().getTime() - gameStore.state.lastCrashedTime.getTime() <
                120_000
        ) {
            console.log('VRChat was recently crashed, not relaunching');
            return;
        }
        gameStore.setLastCrashedTime(new Date());

        const scheduleRestart = () => {
            // wait a bit for SteamVR to potentially close before relaunching
            const restartDelay = gameStore.isGameNoVR ? 2000 : 8000;
            workerTimers.setTimeout(
                () => runRestartCrashedGameFlow(location),
                restartDelay
            );
        };

        if (recoveryPolicy === CRASH_RECOVERY_POLICY.RESTART) {
            scheduleRestart();
            return;
        }

        const mode = i18n.global.t(
            gameStore.isGameNoVR
                ? 'message.crash.desktop_mode'
                : 'message.crash.vr_mode'
        );
        modalStore
            .confirm({
                title: i18n.global.t('message.crash.vrchat_relaunch_title'),
                description: i18n.global.t(
                    'message.crash.vrchat_relaunch_description',
                    { mode }
                ),
                confirmText: i18n.global.t(
                    'message.crash.vrchat_relaunch_confirm'
                ),
                cancelText: i18n.global.t(
                    'message.crash.vrchat_relaunch_cancel'
                )
            })
            .then(({ ok }) => {
                if (ok) {
                    scheduleRestart();
                }
            })
            .catch((error) => {
                console.error('Crash recovery prompt failed', error);
            });
    });
}

/**
 * Restarts VRChat after a crash.
 * @param {string} location Last known location to relaunch.
 */
async function runRestartCrashedGameFlow(location) {
    const gameStore = useGameStore();
    const notificationStore = useNotificationStore();
    const gameLogStore = useGameLogStore();
    const launchStore = useLaunchStore();

    if (!gameStore.isGameNoVR && !gameStore.isSteamVRRunning) {
        console.log("SteamVR isn't running, not relaunching VRChat");
        return;
    }
    AppApi.FocusWindow();
    const message = 'VRChat crashed, attempting to rejoin last instance';
    toast(message);
    const entry = {
        created_at: new Date().toJSON(),
        type: 'Event',
        data: message
    };
    notificationStore.queueGameLogNoty(entry);
    const persistedEntry = await database.addGamelogEventToDatabase(entry);
    if (persistedEntry) {
        gameLogStore.addGameLog(persistedEntry);
    }
    launchStore.launchGame(location, '', gameStore.isGameNoVR);
}

/**
 * Checks and re-enables VRChat debug logging if disabled.
 */
export async function runCheckVRChatDebugLoggingFlow() {
    const gameStore = useGameStore();
    const advancedSettingsStore = useAdvancedSettingsStore();
    const modalStore = useModalStore();

    if (advancedSettingsStore.gameLogDisabled) {
        return;
    }
    try {
        const loggingEnabled =
            await gameStore.getVRChatRegistryKey('LOGGING_ENABLED');
        if (loggingEnabled === null || typeof loggingEnabled === 'undefined') {
            // key not found
            return;
        }
        if (parseInt(String(loggingEnabled), 10) === 1) {
            // already enabled
            return;
        }
        const result = await AppApi.SetVRChatRegistryKey(
            'LOGGING_ENABLED',
            '1',
            4
        );
        if (!result) {
            // failed to set key
            modalStore.alert({
                description:
                    'VRCX has noticed VRChat debug logging is disabled. VRCX requires debug logging in order to function correctly. Please enable debug logging in VRChat quick menu settings > debug > enable debug logging, then rejoin the instance or restart VRChat.',
                title: 'Enable debug logging'
            });
            console.error('Failed to enable debug logging', result);
            return;
        }
        modalStore.alert({
            description:
                'VRCX has noticed VRChat debug logging is disabled and automatically re-enabled it. VRCX requires debug logging in order to function correctly.',
            title: 'Enabled debug logging'
        });
        console.log('Enabled debug logging');
    } catch (e) {
        console.error(e);
    }
}
