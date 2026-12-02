import { defineStore } from 'pinia';
import { computed, ref, shallowRef, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { sharedFeedFiltersDefaults } from '../../shared/constants';
import {
    normalizeSilentUntil,
    resolveTemporaryMuteState
} from '../../shared/utils/temporaryMute';
import { useModalStore } from '../modal';
import { useVrStore } from '../vr';
import configRepository from '../../services/config';
import { accountHub } from '../../services/accountHub.js';
import { watchState } from '../../services/watchState';
import { openFileDialog } from '../../services/fileDialogAdapter';
export const useNotificationsSettingsStore = defineStore(
    'NotificationsSettings',
    () => {
        const vrStore = useVrStore();
        const modalStore = useModalStore();

        const { t } = useI18n();

        const overlayToast = ref('Game Running');
        const openVR = ref(false);
        const overlayNotifications = ref(true);
        const xsNotifications = ref(true);
        const ovrtHudNotifications = ref(true);
        const ovrtWristNotifications = ref(false);
        const trackedVrScope = computed(() =>
            watchState.isLoggedIn ? accountHub.primarySession?.databaseScope : undefined
        );
        const trackedVrPreference = shallowRef(null);
        const savingTrackedVrPreference = shallowRef(null);
        const trackedNonFriendVrNotifications = computed(() =>
            Boolean(trackedVrScope.value &&
                trackedVrPreference.value?.scope === trackedVrScope.value &&
                trackedVrPreference.value.enabled)
        );
        const canSetTrackedNonFriendVrNotifications = computed(() =>
            Boolean(trackedVrScope.value &&
                trackedVrPreference.value?.scope === trackedVrScope.value &&
                savingTrackedVrPreference.value !== trackedVrPreference.value)
        );

        watch(trackedVrScope, async (scope, _, onCleanup) => {
            trackedVrPreference.value = null;
            if (!scope) return;
            let current = true;
            onCleanup(() => { current = false; });
            try {
                const enabled = await configRepository.getBool(`VRCX_trackedNonFriendVrNotifications_${scope}`, false);
                if (current) trackedVrPreference.value = { scope, enabled };
            } catch (error) {
                console.error('[Notifications] Could not load the tracked player VR preference', error);
            }
        }, { immediate: true, flush: 'sync' });

        async function setTrackedNonFriendVrNotifications(enabled) {
            if (!canSetTrackedNonFriendVrNotifications.value) return;
            const preference = trackedVrPreference.value;
            savingTrackedVrPreference.value = preference;
            try {
                await configRepository.setBool(`VRCX_trackedNonFriendVrNotifications_${preference.scope}`, enabled);
                if (trackedVrPreference.value === preference) {
                    trackedVrPreference.value = { ...preference, enabled };
                }
            } catch (error) {
                console.error('[Notifications] Could not save the tracked player VR preference', error);
            } finally {
                if (savingTrackedVrPreference.value === preference) savingTrackedVrPreference.value = null;
            }
        }
        const imageNotifications = ref(true);
        const desktopNotificationsEnabled = ref(true);
        const traySilentMode = ref(false);
        const traySilentUntil = ref(null);
        const vSleepMode = ref(false);
        const desktopToast = ref('Never');
        const afkDesktopToast = ref(false);
        const customNotificationSoundEnabled = ref(false);
        const customNotificationSoundPath = ref('');
        const notificationTTS = ref('Never');
        const notificationTTSNickName = ref(false);
        const inventoryBundleNotifications = ref(true);
        const freeStoreItemNotifications = ref(true);
        const sharedFeedFilters = ref({
            noty: {
                Location: 'Off',
                OnPlayerJoined: 'VIP',
                OnPlayerLeft: 'VIP',
                OnPlayerJoining: 'VIP',
                Online: 'VIP',
                Offline: 'VIP',
                GPS: 'Off',
                Status: 'Off',
                invite: 'Friends',
                requestInvite: 'Friends',
                inviteResponse: 'Friends',
                requestInviteResponse: 'Friends',
                boop: 'Friends',
                friendRequest: 'On',
                Friend: 'On',
                Unfriend: 'On',
                DisplayName: 'VIP',
                TrustLevel: 'VIP',
                groupChange: 'On',
                'group.announcement': 'On',
                'group.informative': 'On',
                'group.invite': 'On',
                'group.joinRequest': 'Off',
                'group.transfer': 'On',
                'group.queueReady': 'On',
                'instance.closed': 'On',
                PortalSpawn: 'Everyone',
                Event: 'On',
                External: 'On',
                VideoPlay: 'Off',
                BlockedOnPlayerJoined: 'Off',
                BlockedOnPlayerLeft: 'Off',
                MutedOnPlayerJoined: 'Off',
                MutedOnPlayerLeft: 'Off',
                AvatarChange: 'Off',
                ChatBoxMessage: 'Off',
                Blocked: 'Off',
                Unblocked: 'Off',
                Muted: 'Off',
                Unmuted: 'Off'
            },
            wrist: {
                Location: 'On',
                OnPlayerJoined: 'Everyone',
                OnPlayerLeft: 'Everyone',
                OnPlayerJoining: 'Friends',
                Online: 'Friends',
                Offline: 'Friends',
                GPS: 'Friends',
                Status: 'Friends',
                invite: 'Friends',
                requestInvite: 'Friends',
                inviteResponse: 'Friends',
                requestInviteResponse: 'Friends',
                boop: 'Friends',
                friendRequest: 'On',
                Friend: 'On',
                Unfriend: 'On',
                DisplayName: 'Friends',
                TrustLevel: 'Friends',
                groupChange: 'On',
                'group.announcement': 'On',
                'group.informative': 'On',
                'group.invite': 'On',
                'group.joinRequest': 'On',
                'group.transfer': 'On',
                'group.queueReady': 'On',
                'instance.closed': 'On',
                PortalSpawn: 'Everyone',
                Event: 'On',
                External: 'On',
                VideoPlay: 'On',
                BlockedOnPlayerJoined: 'Off',
                BlockedOnPlayerLeft: 'Off',
                MutedOnPlayerJoined: 'Off',
                MutedOnPlayerLeft: 'Off',
                AvatarChange: 'Everyone',
                ChatBoxMessage: 'Off',
                Blocked: 'On',
                Unblocked: 'On',
                Muted: 'On',
                Unmuted: 'On'
            }
        });
        const isTestTTSVisible = ref(false);
        const notificationTTSVoice = ref(0);
        const TTSvoices = ref([]);
        const notificationTTSTest = ref('');
        const notificationPosition = ref('topCenter');
        const notificationTimeout = ref(3000);
        const notificationLayout = ref('notification-center');
        let desktopNotificationsListenerInitialized = false;
        let notificationListenersInitialized = false;
        let desktopNotificationsInitialized = false;
        let pendingDesktopNotificationsEnabled = null;
        let customNotificationAudio = null;
        let traySilentExpiryTimer = null;

        function applyDesktopNotificationsUpdate(enabled) {
            const next = enabled !== false;
            desktopNotificationsEnabled.value = next;
            if (!desktopNotificationsInitialized) {
                pendingDesktopNotificationsEnabled = next;
            }
        }

        function initializeDesktopNotificationsListener() {
            if (desktopNotificationsListenerInitialized) {
                return;
            }
            desktopNotificationsListenerInitialized = true;
            window.addEventListener(
                'vrcx-desktop-notifications-updated',
                handleDesktopNotificationsUpdated
            );
            window.electron?.onDesktopNotificationsUpdated?.(
                applyDesktopNotificationsUpdate
            );
        }

        async function initNotificationsSettings() {
            initializeDesktopNotificationsListener();
            const [
                overlayToastConfig,
                overlayNotificationsConfig,
                openVRConfig,
                xsNotificationsConfig,
                ovrtHudNotificationsConfig,
                ovrtWristNotificationsConfig,
                imageNotificationsConfig,
                desktopNotificationsEnabledConfig,
                traySilentModeConfig,
                traySilentUntilConfig,
                vSleepModeConfig,
                desktopToastConfig,
                afkDesktopToastConfig,
                customNotificationSoundEnabledConfig,
                customNotificationSoundPathConfig,
                notificationTTSConfig,
                notificationTTSNickNameConfig,
                inventoryBundleNotificationsConfig,
                freeStoreItemNotificationsConfig,
                sharedFeedFiltersConfig,
                notificationTTSVoiceConfig,
                notificationPositionConfig,
                notificationTimeoutConfig
            ] = await Promise.all([
                configRepository.getString('VRCX_overlayToast', 'Game Running'),
                configRepository.getBool('VRCX_overlayNotifications', true),
                configRepository.getBool('openVR'),
                configRepository.getBool('VRCX_xsNotifications', true),
                configRepository.getBool('VRCX_ovrtHudNotifications', true),
                configRepository.getBool('VRCX_ovrtWristNotifications', false),
                configRepository.getBool('VRCX_imageNotifications', true),
                VRCXStorage.Get('VRCX_desktopNotificationsEnabled'),
                VRCXStorage.Get('VRCX_traySilentMode'),
                VRCXStorage.Get('VRCX_traySilentUntil'),
                VRCXStorage.Get('VRCX_vSleepMode'),
                configRepository.getString('VRCX_desktopToast', 'Never'),
                configRepository.getBool('VRCX_afkDesktopToast', false),
                configRepository.getBool(
                    'VRCX_customNotificationSoundEnabled',
                    false
                ),
                configRepository.getString(
                    'VRCX_customNotificationSoundPath',
                    ''
                ),
                configRepository.getString('VRCX_notificationTTS', 'Never'),
                configRepository.getBool('VRCX_notificationTTSNickName', false),
                configRepository.getBool(
                    'VRCX_inventoryBundleNotifications',
                    true
                ),
                configRepository.getBool(
                    'VRCX_freeStoreItemNotifications',
                    true
                ),
                configRepository.getString(
                    'sharedFeedFilters',
                    JSON.stringify(sharedFeedFiltersDefaults)
                ),
                configRepository.getString('VRCX_notificationTTSVoice', '0'),
                configRepository.getString(
                    'VRCX_notificationPosition',
                    'topCenter'
                ),
                configRepository.getString('VRCX_notificationTimeout', '3000')
            ]);

            overlayToast.value = overlayToastConfig;
            openVR.value = openVRConfig;
            overlayNotifications.value = overlayNotificationsConfig;
            xsNotifications.value = xsNotificationsConfig;
            ovrtHudNotifications.value = ovrtHudNotificationsConfig;
            ovrtWristNotifications.value = ovrtWristNotificationsConfig;
            imageNotifications.value = imageNotificationsConfig;
            desktopNotificationsEnabled.value =
                desktopNotificationsEnabledConfig !== 'false';
            if (pendingDesktopNotificationsEnabled !== null) {
                desktopNotificationsEnabled.value =
                    pendingDesktopNotificationsEnabled;
                pendingDesktopNotificationsEnabled = null;
            }
            desktopNotificationsInitialized = true;
            const temporaryMute = resolveTemporaryMuteState({
                enabled: traySilentModeConfig === 'true',
                silentUntil: traySilentUntilConfig
            });
            traySilentMode.value = temporaryMute.enabled;
            traySilentUntil.value = temporaryMute.silentUntil;
            if (temporaryMute.expired) {
                VRCXStorage.Set('VRCX_traySilentUntil', '');
                VRCXStorage.Set('VRCX_traySilentMode', 'false');
                window.electron?.setTraySilentMode?.(false, null);
            } else {
                scheduleTraySilentExpiry();
            }
            vSleepMode.value = vSleepModeConfig === 'true';
            desktopToast.value = desktopToastConfig;
            afkDesktopToast.value = afkDesktopToastConfig;
            customNotificationSoundEnabled.value =
                customNotificationSoundEnabledConfig;
            customNotificationSoundPath.value =
                customNotificationSoundPathConfig || '';
            notificationTTS.value = notificationTTSConfig;
            notificationTTSNickName.value = notificationTTSNickNameConfig;
            inventoryBundleNotifications.value =
                inventoryBundleNotificationsConfig;
            freeStoreItemNotifications.value = freeStoreItemNotificationsConfig;
            sharedFeedFilters.value = JSON.parse(sharedFeedFiltersConfig);
            notificationTTSVoice.value = Number(notificationTTSVoiceConfig);
            TTSvoices.value = speechSynthesis.getVoices();
            notificationPosition.value = notificationPositionConfig;
            notificationTimeout.value = Number(notificationTimeoutConfig);
            notificationLayout.value = await configRepository.getString(
                'VRCX_notificationLayout',
                'notification-center'
            );

            initSharedFeedFilters();

            setTimeout(() => {
                // some workaround for failing to get voice list first run
                updateTTSVoices();
            }, 5000);

            if (!notificationListenersInitialized) {
                notificationListenersInitialized = true;
                window.addEventListener(
                    'vrcx-tray-silent-mode-updated',
                    handleTraySilentModeUpdated
                );
                window.electron?.onTraySilentModeUpdated?.((enabled) => {
                    traySilentMode.value = enabled === true;
                    if (!traySilentMode.value) {
                        traySilentUntil.value = null;
                        clearTraySilentExpiryTimer();
                    }
                });
                window.addEventListener(
                    'vrcx-v-sleep-mode-updated',
                    handleVSleepModeUpdated
                );
                window.electron?.onVSleepModeUpdated?.((enabled) => {
                    vSleepMode.value = enabled === true;
                    vrStore.updateOpenVR();
                });
                window.addEventListener('focus', syncTraySilentModeExpiration);
                document.addEventListener(
                    'visibilitychange',
                    syncTraySilentModeExpiration
                );
            }
        }

        initNotificationsSettings();

        function setOverlayToast(value) {
            overlayToast.value = value;
            configRepository.setString('VRCX_overlayToast', value);
        }
        function setOverlayNotifications() {
            overlayNotifications.value = !overlayNotifications.value;
            configRepository.setBool(
                'VRCX_overlayNotifications',
                overlayNotifications.value
            );
        }
        function setOpenVR() {
            openVR.value = !openVR.value;
            configRepository.setBool('openVR', openVR.value);
        }
        function setXsNotifications() {
            xsNotifications.value = !xsNotifications.value;
            configRepository.setBool(
                'VRCX_xsNotifications',
                xsNotifications.value
            );
        }
        function setOvrtHudNotifications() {
            ovrtHudNotifications.value = !ovrtHudNotifications.value;
            configRepository.setBool(
                'VRCX_ovrtHudNotifications',
                ovrtHudNotifications.value
            );
        }
        function setOvrtWristNotifications() {
            ovrtWristNotifications.value = !ovrtWristNotifications.value;
            configRepository.setBool(
                'VRCX_ovrtWristNotifications',
                ovrtWristNotifications.value
            );
        }
        function setImageNotifications() {
            imageNotifications.value = !imageNotifications.value;
            configRepository.setBool(
                'VRCX_imageNotifications',
                imageNotifications.value
            );
        }

        function setDesktopNotificationsEnabled(value = null) {
            desktopNotificationsEnabled.value =
                value === null ? !desktopNotificationsEnabled.value : !!value;
            if (!desktopNotificationsInitialized) {
                pendingDesktopNotificationsEnabled =
                    desktopNotificationsEnabled.value;
            }
            VRCXStorage.Set(
                'VRCX_desktopNotificationsEnabled',
                desktopNotificationsEnabled.value.toString()
            );
            window.electron?.setDesktopNotificationsEnabled?.(
                desktopNotificationsEnabled.value
            );
        }

        function handleDesktopNotificationsUpdated(event) {
            applyDesktopNotificationsUpdate(event.detail?.enabled);
        }

        function clearTraySilentExpiryTimer() {
            if (traySilentExpiryTimer) {
                clearTimeout(traySilentExpiryTimer);
                traySilentExpiryTimer = null;
            }
        }

        function scheduleTraySilentExpiry() {
            clearTraySilentExpiryTimer();
            if (!traySilentUntil.value) return;
            const delay = Math.max(0, traySilentUntil.value - Date.now());
            traySilentExpiryTimer = setTimeout(() => {
                traySilentExpiryTimer = null;
                syncTraySilentModeExpiration();
            }, delay);
        }

        async function syncTraySilentModeExpiration() {
            if (!traySilentUntil.value) return;
            const persistedUntil = normalizeSilentUntil(
                await VRCXStorage.Get('VRCX_traySilentUntil')
            );
            if (persistedUntil && persistedUntil > Date.now()) {
                traySilentUntil.value = persistedUntil;
                scheduleTraySilentExpiry();
                return;
            }
            if (persistedUntil) {
                VRCXStorage.Set('VRCX_traySilentUntil', '');
                VRCXStorage.Set('VRCX_traySilentMode', 'false');
                traySilentUntil.value = null;
                clearTraySilentExpiryTimer();
                traySilentMode.value = false;
                window.electron?.setTraySilentMode?.(false, null);
                return;
            }
            // The host cleared the expiration, which means a manual tray
            // action took precedence over the old timer.
            traySilentUntil.value = null;
            clearTraySilentExpiryTimer();
        }

        function setTraySilentMode(value = null) {
            traySilentUntil.value = null;
            clearTraySilentExpiryTimer();
            traySilentMode.value =
                value === null ? !traySilentMode.value : !!value;
            VRCXStorage.Set('VRCX_traySilentUntil', '');
            VRCXStorage.Set(
                'VRCX_traySilentMode',
                traySilentMode.value.toString()
            );
            window.electron?.setTraySilentMode?.(traySilentMode.value, null);
        }

        function setTemporaryTraySilentMode(durationMs) {
            const duration = Number(durationMs);
            if (!Number.isFinite(duration) || duration <= 0) return;
            traySilentUntil.value = Date.now() + Math.trunc(duration);
            traySilentMode.value = true;
            VRCXStorage.Set(
                'VRCX_traySilentUntil',
                String(traySilentUntil.value)
            );
            VRCXStorage.Set('VRCX_traySilentMode', 'true');
            window.electron?.setTraySilentMode?.(true, traySilentUntil.value);
            scheduleTraySilentExpiry();
        }

        function clearTemporaryTraySilentMode() {
            setTraySilentMode(false);
        }

        function handleTraySilentModeUpdated(event) {
            traySilentMode.value = event.detail?.enabled === true;
        }

        function setVSleepMode(value = null) {
            vSleepMode.value = value === null ? !vSleepMode.value : !!value;
            VRCXStorage.Set('VRCX_vSleepMode', vSleepMode.value.toString());
            window.electron?.setVSleepMode?.(vSleepMode.value);
            vrStore.updateOpenVR();
        }

        function handleVSleepModeUpdated(event) {
            vSleepMode.value = event.detail?.enabled === true;
            vrStore.updateOpenVR();
        }

        function changeNotificationPosition(value) {
            notificationPosition.value = value;
            configRepository.setString(
                'VRCX_notificationPosition',
                notificationPosition.value
            );
            vrStore.updateVRConfigVars();
        }
        /**
         * @param {string} value
         */
        function setDesktopToast(value) {
            desktopToast.value = value;
            configRepository.setString('VRCX_desktopToast', value);
        }
        function setAfkDesktopToast() {
            afkDesktopToast.value = !afkDesktopToast.value;
            configRepository.setBool(
                'VRCX_afkDesktopToast',
                afkDesktopToast.value
            );
        }

        function setCustomNotificationSoundEnabled(value = null) {
            customNotificationSoundEnabled.value =
                value === null
                    ? !customNotificationSoundEnabled.value
                    : !!value;
            configRepository.setBool(
                'VRCX_customNotificationSoundEnabled',
                customNotificationSoundEnabled.value
            );
        }

        async function selectCustomNotificationSound() {
            const filePath = await openFileDialog({
                defaultPath: '',
                defaultExt: '.wav',
                defaultFilter:
                    'Audio Files (*.wav;*.mp3;*.ogg;*.m4a)|*.wav;*.mp3;*.ogg;*.m4a|All files (*.*)|*.*',
                filters: [
                    {
                        name: 'Audio Files',
                        extensions: ['wav', 'mp3', 'ogg', 'm4a']
                    },
                    { name: 'All files', extensions: ['*'] }
                ]
            });
            if (!filePath) {
                return;
            }
            customNotificationSoundPath.value = filePath;
            customNotificationSoundEnabled.value = true;
            await configRepository.setString(
                'VRCX_customNotificationSoundPath',
                filePath
            );
            await configRepository.setBool(
                'VRCX_customNotificationSoundEnabled',
                true
            );
            playCustomNotificationSound();
        }

        async function clearCustomNotificationSound() {
            customNotificationSoundPath.value = '';
            customNotificationSoundEnabled.value = false;
            await configRepository.setString(
                'VRCX_customNotificationSoundPath',
                ''
            );
            await configRepository.setBool(
                'VRCX_customNotificationSoundEnabled',
                false
            );
        }

        function getCustomNotificationSoundUrl() {
            if (!customNotificationSoundPath.value) {
                return '';
            }
            return customNotificationSoundPath.value.startsWith('file:')
                ? customNotificationSoundPath.value
                : `file:///${encodeURI(
                      customNotificationSoundPath.value.replaceAll('\\', '/')
                  ).replaceAll('#', '%23')}`;
        }

        function shouldPlayCustomNotificationSound() {
            return (
                !traySilentMode.value &&
                customNotificationSoundEnabled.value &&
                !!customNotificationSoundPath.value
            );
        }

        function playCustomNotificationSound() {
            const soundUrl = getCustomNotificationSoundUrl();
            if (!soundUrl) {
                return;
            }
            customNotificationAudio = new Audio(soundUrl);
            customNotificationAudio.currentTime = 0;
            customNotificationAudio.play().catch((error) => {
                console.error('[NotificationSound] Failed to play', error);
            });
        }
        /**
         * @param {string} value
         */
        function setNotificationTTS(value) {
            notificationTTS.value = value;
            configRepository.setString('VRCX_notificationTTS', value);
        }
        function setNotificationTTSNickName() {
            notificationTTSNickName.value = !notificationTTSNickName.value;
            configRepository.setBool(
                'VRCX_notificationTTSNickName',
                notificationTTSNickName.value
            );
        }
        function setInventoryBundleNotifications() {
            inventoryBundleNotifications.value =
                !inventoryBundleNotifications.value;
            configRepository.setBool(
                'VRCX_inventoryBundleNotifications',
                inventoryBundleNotifications.value
            );
        }
        function setFreeStoreItemNotifications() {
            freeStoreItemNotifications.value =
                !freeStoreItemNotifications.value;
            configRepository.setBool(
                'VRCX_freeStoreItemNotifications',
                freeStoreItemNotifications.value
            );
        }
        function initSharedFeedFilters() {
            if (!sharedFeedFilters.value.noty.Blocked) {
                sharedFeedFilters.value.noty.Blocked = 'Off';
                sharedFeedFilters.value.noty.Unblocked = 'Off';
                sharedFeedFilters.value.noty.Muted = 'Off';
                sharedFeedFilters.value.noty.Unmuted = 'Off';
                sharedFeedFilters.value.wrist.Blocked = 'On';
                sharedFeedFilters.value.wrist.Unblocked = 'On';
                sharedFeedFilters.value.wrist.Muted = 'On';
                sharedFeedFilters.value.wrist.Unmuted = 'On';
            }
            if (!sharedFeedFilters.value.noty['group.announcement']) {
                sharedFeedFilters.value.noty['group.announcement'] = 'On';
                sharedFeedFilters.value.noty['group.informative'] = 'On';
                sharedFeedFilters.value.noty['group.invite'] = 'On';
                sharedFeedFilters.value.noty['group.joinRequest'] = 'Off';
                sharedFeedFilters.value.wrist['group.announcement'] = 'On';
                sharedFeedFilters.value.wrist['group.informative'] = 'On';
                sharedFeedFilters.value.wrist['group.invite'] = 'On';
                sharedFeedFilters.value.wrist['group.joinRequest'] = 'On';
            }
            if (!sharedFeedFilters.value.noty['group.queueReady']) {
                sharedFeedFilters.value.noty['group.queueReady'] = 'On';
                sharedFeedFilters.value.wrist['group.queueReady'] = 'On';
            }
            if (!sharedFeedFilters.value.noty['instance.closed']) {
                sharedFeedFilters.value.noty['instance.closed'] = 'On';
                sharedFeedFilters.value.wrist['instance.closed'] = 'On';
            }
            if (!sharedFeedFilters.value.noty.External) {
                sharedFeedFilters.value.noty.External = 'On';
                sharedFeedFilters.value.wrist.External = 'On';
            }
            if (!sharedFeedFilters.value.noty.groupChange) {
                sharedFeedFilters.value.noty.groupChange = 'On';
                sharedFeedFilters.value.wrist.groupChange = 'On';
            }
            if (!sharedFeedFilters.value.noty['group.transfer']) {
                sharedFeedFilters.value.noty['group.transfer'] = 'On';
                sharedFeedFilters.value.wrist['group.transfer'] = 'On';
            }
            if (
                !sharedFeedFilters.value.noty.boop ||
                sharedFeedFilters.value.noty.boop === 'On'
            ) {
                sharedFeedFilters.value.noty.boop = 'Friends';
            }
            if (
                !sharedFeedFilters.value.wrist.boop ||
                sharedFeedFilters.value.wrist.boop === 'On'
            ) {
                sharedFeedFilters.value.wrist.boop = 'Friends';
            }
        }
        function setNotificationTTSVoice(index) {
            notificationTTSVoice.value = index;
            configRepository.setString(
                'VRCX_notificationTTSVoice',
                notificationTTSVoice.value.toString()
            );
        }

        function getTTSVoiceName() {
            let voices;
            if (WINDOWS) {
                voices = speechSynthesis.getVoices();
            } else {
                voices = TTSvoices.value;
            }
            if (voices.length === 0) {
                return '';
            }
            if (notificationTTSVoice.value >= voices.length) {
                setNotificationTTSVoice(0);
            }
            return voices[notificationTTSVoice.value].name;
        }

        async function changeTTSVoice(index) {
            setNotificationTTSVoice(index);
            let voices;
            if (WINDOWS) {
                voices = speechSynthesis.getVoices();
            } else {
                voices = TTSvoices.value;
            }
            if (voices.length === 0) {
                return;
            }
            const voiceName = voices[index].name;
            speechSynthesis.cancel();
            speak(voiceName);
        }

        function updateTTSVoices() {
            TTSvoices.value = speechSynthesis.getVoices();
            if (LINUX) {
                const voices = speechSynthesis.getVoices();
                let uniqueVoices = [];
                voices.forEach((voice) => {
                    if (!uniqueVoices.some((v) => v.lang === voice.lang)) {
                        uniqueVoices.push(voice);
                    }
                });
                uniqueVoices = uniqueVoices.filter((v) =>
                    v.lang.startsWith('en')
                );
                TTSvoices.value = uniqueVoices;
            }
        }
        async function saveNotificationTTS(value) {
            speechSynthesis.cancel();
            if (
                (await configRepository.getString('VRCX_notificationTTS')) ===
                    'Never' &&
                value !== 'Never'
            ) {
                speak('Notification text-to-speech enabled');
            }
            setNotificationTTS(value);
        }

        function testNotificationTTS() {
            speechSynthesis.cancel();
            speak(notificationTTSTest.value);
        }

        function speak(text) {
            const tts = new SpeechSynthesisUtterance();
            const voices = speechSynthesis.getVoices();
            if (voices.length === 0) {
                return;
            }
            let index = 0;
            if (notificationTTSVoice.value < voices.length) {
                index = notificationTTSVoice.value;
            }
            tts.voice = voices[index];
            tts.text = text;
            speechSynthesis.speak(tts);
        }

        /**
         * @param {number} seconds - timeout in seconds
         */
        function setNotificationTimeout(seconds) {
            const ms = Math.trunc(Number(seconds) * 1000);
            if (isNaN(ms) || ms < 0) return;
            notificationTimeout.value = ms;
            configRepository.setString(
                'VRCX_notificationTimeout',
                ms.toString()
            );
            vrStore.updateVRConfigVars();
        }

        function promptNotificationTimeout() {
            modalStore
                .prompt({
                    title: t('prompt.notification_timeout.header'),
                    description: t('prompt.notification_timeout.description'),
                    confirmText: t('prompt.notification_timeout.ok'),
                    cancelText: t('prompt.notification_timeout.cancel'),
                    inputValue: String(notificationTimeout.value / 1000),
                    pattern: /\d+$/,
                    errorMessage: t('prompt.notification_timeout.input_error')
                })
                .then(async ({ ok, value }) => {
                    if (!ok) return;
                    if (value && !isNaN(Number(value))) {
                        notificationTimeout.value = Math.trunc(
                            Number(value) * 1000
                        );
                        await configRepository.setString(
                            'VRCX_notificationTimeout',
                            notificationTimeout.value.toString()
                        );
                        vrStore.updateVRConfigVars();
                    }
                })
                .catch(() => {});
        }

        function setNotificationLayout(value) {
            notificationLayout.value = value;
            configRepository.setString('VRCX_notificationLayout', value);
        }

        return {
            overlayToast,
            openVR,
            overlayNotifications,
            xsNotifications,
            ovrtHudNotifications,
            ovrtWristNotifications,
            trackedNonFriendVrNotifications,
            canSetTrackedNonFriendVrNotifications,
            imageNotifications,
            desktopNotificationsEnabled,
            traySilentMode,
            traySilentUntil,
            vSleepMode,
            desktopToast,
            afkDesktopToast,
            customNotificationSoundEnabled,
            customNotificationSoundPath,
            notificationTTS,
            notificationTTSNickName,
            inventoryBundleNotifications,
            freeStoreItemNotifications,
            sharedFeedFilters,
            isTestTTSVisible,
            notificationTTSVoice,
            TTSvoices,
            notificationTTSTest,
            notificationPosition,
            notificationTimeout,
            notificationLayout,
            setNotificationLayout,

            setOverlayToast,
            setOpenVR,
            setOverlayNotifications,
            setXsNotifications,
            setOvrtHudNotifications,
            setOvrtWristNotifications,
            setTrackedNonFriendVrNotifications,
            setImageNotifications,
            setDesktopNotificationsEnabled,
            setTraySilentMode,
            setTemporaryTraySilentMode,
            clearTemporaryTraySilentMode,
            setVSleepMode,
            setDesktopToast,
            setAfkDesktopToast,
            setCustomNotificationSoundEnabled,
            selectCustomNotificationSound,
            clearCustomNotificationSound,
            shouldPlayCustomNotificationSound,
            playCustomNotificationSound,
            setNotificationTTS,
            setNotificationTTSNickName,
            setInventoryBundleNotifications,
            setFreeStoreItemNotifications,
            getTTSVoiceName,
            changeTTSVoice,
            saveNotificationTTS,
            testNotificationTTS,
            speak,
            changeNotificationPosition,
            setNotificationTimeout,
            promptNotificationTimeout
        };
    }
);
