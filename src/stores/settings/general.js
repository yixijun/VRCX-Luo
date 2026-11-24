import { defineStore } from 'pinia';
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useFriendStore } from '../friend';
import { useModalStore } from '../modal';
import { useVRCXUpdaterStore } from '../vrcxUpdater';
import { useVrcxStore } from '../vrcx';
import configRepository from '../../services/config';
import {
    migrateLegacyAutoStateWorkflow,
    normalizeAutoStatusWorkflow
} from '../../shared/utils/autoStatusWorkflow';
import {
    CLOSE_BEHAVIOR,
    getCloseBehaviorSettings,
    resolveCloseBehavior
} from '../../shared/utils/closeBehavior';
import * as workerTimers from 'worker-timers';

const AUTO_STATE_WORKFLOW_KEY = 'VRCX_autoStateWorkflow';

function parseWorkflowConfig(value) {
    try {
        return JSON.parse(value);
    } catch {
        return null;
    }
}

async function loadAutoStateWorkflow() {
    const stored = await configRepository.getString(AUTO_STATE_WORKFLOW_KEY);
    if (stored !== null) {
        return (
            normalizeAutoStatusWorkflow(parseWorkflowConfig(stored)) ?? {
                enabled: false,
                rules: []
            }
        );
    }

    const [
        enabled,
        aloneStatus,
        companyStatus,
        storedInstanceTypes,
        noFriends,
        aloneDescEnabled,
        aloneDesc,
        companyDescEnabled,
        companyDesc,
        storedGroups
    ] = await Promise.all([
        configRepository.getBool('VRCX_autoStateChangeEnabled', false),
        configRepository.getString(
            'VRCX_autoStateChangeAloneStatus',
            'join me'
        ),
        configRepository.getString('VRCX_autoStateChangeCompanyStatus', 'busy'),
        configRepository.getString('VRCX_autoStateChangeInstanceTypes', '[]'),
        configRepository.getBool('VRCX_autoStateChangeNoFriends', false),
        configRepository.getBool('VRCX_autoStateChangeAloneDescEnabled', false),
        configRepository.getString('VRCX_autoStateChangeAloneDesc', ''),
        configRepository.getBool(
            'VRCX_autoStateChangeCompanyDescEnabled',
            false
        ),
        configRepository.getString('VRCX_autoStateChangeCompanyDesc', ''),
        configRepository.getString('VRCX_autoStateChangeGroups', '[]')
    ]);

    const allowedInstanceTypes = parseWorkflowConfig(storedInstanceTypes);
    const selectedGroups = parseWorkflowConfig(storedGroups);

    return migrateLegacyAutoStateWorkflow({
        enabled:
            enabled &&
            Array.isArray(allowedInstanceTypes) &&
            (!noFriends || Array.isArray(selectedGroups)),
        aloneStatus,
        companyStatus,
        allowedInstanceTypes: Array.isArray(allowedInstanceTypes)
            ? allowedInstanceTypes
            : [],
        noFriends,
        aloneDescEnabled,
        aloneDesc,
        companyDescEnabled,
        companyDesc,
        selectedGroups: Array.isArray(selectedGroups) ? selectedGroups : []
    });
}

export const useGeneralSettingsStore = defineStore('GeneralSettings', () => {
    const vrcxStore = useVrcxStore();
    const VRCXUpdaterStore = useVRCXUpdaterStore();
    const friendStore = useFriendStore();
    const modalStore = useModalStore();

    const { t } = useI18n();

    const isStartAtWindowsStartup = ref(false);
    const isStartAsMinimizedState = ref(false);
    const disableGpuAcceleration = ref(false);
    const closeButtonAction = ref(
        /** @type {'ask' | 'tray' | 'exit'} */ (CLOSE_BEHAVIOR.ASK)
    );
    const disableVrOverlayGpuAcceleration = ref(false);
    const localFavoriteFriendsGroups = ref([]);
    const udonExceptionLogging = ref(false);
    const logResourceLoad = ref(false);
    const logEmptyAvatars = ref(false);
    const autoLoginDelayEnabled = ref(false);
    const autoLoginDelaySeconds = ref(0);
    const autoStateWorkflow = ref(null);
    let autoStateWorkflowSave = Promise.resolve();
    const autoAcceptInviteRequests = ref('Off');
    const autoAcceptInviteGroups = ref([]);
    const autoAcceptInviteStatuses = ref([]);
    const recentActionCooldownEnabled = ref(false);
    const recentActionCooldownMinutes = ref(60);
    const relationshipSuggestionPromptsEnabled = ref(true);
    const autoDeclineFriendRequests = ref(false);

    async function initGeneralSettings() {
        const [
            isStartAtWindowsStartupConfig,
            isStartAsMinimizedStateConfig,
            isCloseToTrayConfig,
            closeToTrayPromptConfig,
            isCloseToTrayConfigBoolConfig,
            disableGpuAccelerationStrConfig,
            disableVrOverlayGpuAccelerationStrConfig,
            localFavoriteFriendsGroupsStrConfig,
            udonExceptionLoggingConfig,
            logResourceLoadConfig,
            logEmptyAvatarsConfig,
            autoLoginDelayEnabledConfig,
            autoLoginDelaySecondsConfig,
            autoStateWorkflowConfig,
            autoAcceptInviteRequestsConfig,
            autoAcceptInviteGroupsStrConfig,
            autoAcceptInviteStatusesStrConfig,
            recentActionCooldownEnabledConfig,
            recentActionCooldownMinutesConfig,
            relationshipSuggestionPromptsEnabledConfig,
            autoDeclineFriendRequestsConfig
        ] = await Promise.all([
            configRepository.getBool('VRCX_StartAtWindowsStartup', false),
            VRCXStorage.Get('VRCX_StartAsMinimizedState'),
            VRCXStorage.Get('VRCX_CloseToTray'),
            VRCXStorage.Get('VRCX_CloseToTrayPrompt'),
            configRepository.getBool('VRCX_CloseToTray'),
            VRCXStorage.Get('VRCX_DisableGpuAcceleration'),
            VRCXStorage.Get('VRCX_DisableVrOverlayGpuAcceleration'),
            configRepository.getString('VRCX_localFavoriteFriendsGroups', '[]'),
            configRepository.getBool('VRCX_udonExceptionLogging', false),
            configRepository.getBool('VRCX_logResourceLoad', false),
            configRepository.getBool('VRCX_logEmptyAvatars', false),
            configRepository.getBool('VRCX_autoLoginDelayEnabled', false),
            configRepository.getInt('VRCX_autoLoginDelaySeconds', 0),
            loadAutoStateWorkflow(),
            configRepository.getString('VRCX_autoAcceptInviteRequests', 'Off'),
            configRepository.getString('VRCX_autoAcceptInviteGroups', '[]'),
            configRepository.getString('VRCX_autoAcceptInviteStatuses', '[]'),
            configRepository.getBool('VRCX_recentActionCooldownEnabled', false),
            configRepository.getInt('VRCX_recentActionCooldownMinutes', 60),
            configRepository.getBool(
                'VRCX_relationshipSuggestionPromptsEnabled',
                true
            ),
            configRepository.getBool('VRCX_autoDeclineFriendRequests', false)
        ]);

        isStartAtWindowsStartup.value = isStartAtWindowsStartupConfig;
        isStartAsMinimizedState.value =
            isStartAsMinimizedStateConfig === 'true';

        let closeToTray = isCloseToTrayConfig === 'true';
        if (isCloseToTrayConfigBoolConfig) {
            closeToTray = isCloseToTrayConfigBoolConfig;

            await VRCXStorage.Set('VRCX_CloseToTray', closeToTray.toString());
            await configRepository.remove('VRCX_CloseToTray');
        }
        closeButtonAction.value = resolveCloseBehavior(
            closeToTray,
            closeToTrayPromptConfig !== 'false'
        );

        disableGpuAcceleration.value =
            disableGpuAccelerationStrConfig === 'true';
        disableVrOverlayGpuAcceleration.value =
            disableVrOverlayGpuAccelerationStrConfig === 'true';
        localFavoriteFriendsGroups.value = JSON.parse(
            localFavoriteFriendsGroupsStrConfig
        );
        udonExceptionLogging.value = udonExceptionLoggingConfig;
        logResourceLoad.value = logResourceLoadConfig;
        logEmptyAvatars.value = logEmptyAvatarsConfig;
        autoLoginDelayEnabled.value = autoLoginDelayEnabledConfig;
        autoLoginDelaySeconds.value = autoLoginDelaySecondsConfig;
        autoStateWorkflow.value = autoStateWorkflowConfig;
        autoAcceptInviteRequests.value = autoAcceptInviteRequestsConfig;
        autoAcceptInviteGroups.value = JSON.parse(
            autoAcceptInviteGroupsStrConfig
        );
        autoAcceptInviteStatuses.value = JSON.parse(
            autoAcceptInviteStatusesStrConfig
        );
        recentActionCooldownEnabled.value = recentActionCooldownEnabledConfig;
        recentActionCooldownMinutes.value = recentActionCooldownMinutesConfig;
        relationshipSuggestionPromptsEnabled.value =
            relationshipSuggestionPromptsEnabledConfig;
        autoDeclineFriendRequests.value = autoDeclineFriendRequestsConfig;
    }

    const generalSettingsReady = initGeneralSettings();

    function setIsStartAtWindowsStartup() {
        isStartAtWindowsStartup.value = !isStartAtWindowsStartup.value;
        configRepository.setBool(
            'VRCX_StartAtWindowsStartup',
            isStartAtWindowsStartup.value
        );
        AppApi.SetStartup(isStartAtWindowsStartup.value);
    }
    function setIsStartAsMinimizedState() {
        isStartAsMinimizedState.value = !isStartAsMinimizedState.value;
        VRCXStorage.Set(
            'VRCX_StartAsMinimizedState',
            isStartAsMinimizedState.value.toString()
        );
    }
    function setCloseButtonAction(value) {
        if (!Object.values(CLOSE_BEHAVIOR).includes(value)) {
            return;
        }

        const settings = getCloseBehaviorSettings(value);
        closeButtonAction.value = value;
        VRCXStorage.Set('VRCX_CloseToTray', settings.closeToTray.toString());
        VRCXStorage.Set(
            'VRCX_CloseToTrayPrompt',
            settings.promptBeforeClosing.toString()
        );
    }

    async function refreshCloseButtonAction() {
        const [closeToTray, promptBeforeClosing] = await Promise.all([
            VRCXStorage.Get('VRCX_CloseToTray'),
            VRCXStorage.Get('VRCX_CloseToTrayPrompt')
        ]);
        closeButtonAction.value = resolveCloseBehavior(
            closeToTray === 'true',
            promptBeforeClosing !== 'false'
        );
    }
    function setDisableGpuAcceleration() {
        disableGpuAcceleration.value = !disableGpuAcceleration.value;
        VRCXStorage.Set(
            'VRCX_DisableGpuAcceleration',
            disableGpuAcceleration.value.toString()
        );
    }
    function setDisableVrOverlayGpuAcceleration() {
        disableVrOverlayGpuAcceleration.value =
            !disableVrOverlayGpuAcceleration.value;
        VRCXStorage.Set(
            'VRCX_DisableVrOverlayGpuAcceleration',
            disableVrOverlayGpuAcceleration.value.toString()
        );
    }
    /**
     * @param {string[]} value
     */
    function setLocalFavoriteFriendsGroups(value) {
        localFavoriteFriendsGroups.value = value;
        configRepository.setString(
            'VRCX_localFavoriteFriendsGroups',
            JSON.stringify(value)
        );
        friendStore.updateLocalFavoriteFriends();
    }
    function setUdonExceptionLogging() {
        udonExceptionLogging.value = !udonExceptionLogging.value;
        configRepository.setBool(
            'VRCX_udonExceptionLogging',
            udonExceptionLogging.value
        );
    }
    function setLogResourceLoad() {
        logResourceLoad.value = !logResourceLoad.value;
        configRepository.setBool('VRCX_logResourceLoad', logResourceLoad.value);
    }
    function setLogEmptyAvatars() {
        logEmptyAvatars.value = !logEmptyAvatars.value;
        configRepository.setBool('VRCX_logEmptyAvatars', logEmptyAvatars.value);
    }
    function setAutoLoginDelayEnabled() {
        autoLoginDelayEnabled.value = !autoLoginDelayEnabled.value;
        configRepository.setBool(
            'VRCX_autoLoginDelayEnabled',
            autoLoginDelayEnabled.value
        );
    }
    function setAutoLoginDelaySeconds(value) {
        const parsed = parseInt(String(value), 10);
        autoLoginDelaySeconds.value = Number.isNaN(parsed)
            ? 0
            : Math.min(10, Math.max(0, parsed));
        configRepository.setInt(
            'VRCX_autoLoginDelaySeconds',
            autoLoginDelaySeconds.value
        );
    }
    function promptAutoLoginDelaySeconds() {
        modalStore
            .prompt({
                title: t('prompt.auto_login_delay.header'),
                description: t('prompt.auto_login_delay.description'),
                inputValue: String(autoLoginDelaySeconds.value),
                pattern: /^(10|[0-9])$/,
                errorMessage: t('prompt.auto_login_delay.input_error')
            })
            .then(({ ok, value }) => {
                if (!ok) return;
                setAutoLoginDelaySeconds(value);
            })
            .catch((err) => {
                console.error(err);
            });
    }
    /** @param {import('../../shared/utils/autoStatusWorkflow').AutoStatusWorkflow} value */
    async function saveAutoStateWorkflow(value) {
        const workflow = normalizeAutoStatusWorkflow(value);
        if (!workflow || workflow.rules.length !== value.rules.length) {
            throw new TypeError('Invalid automatic status workflow');
        }

        await generalSettingsReady;
        const save = autoStateWorkflowSave.then(async () => {
            await configRepository.setObject(AUTO_STATE_WORKFLOW_KEY, workflow);
            autoStateWorkflow.value = workflow;
        });
        autoStateWorkflowSave = save.catch(() => {});
        await save;
    }

    /**
     * @param {string} value
     */
    function setAutoAcceptInviteRequests(value) {
        autoAcceptInviteRequests.value = value;
        configRepository.setString(
            'VRCX_autoAcceptInviteRequests',
            autoAcceptInviteRequests.value
        );
    }

    /**
     * @param {string[]} value
     */
    function setAutoAcceptInviteGroups(value) {
        autoAcceptInviteGroups.value = value;
        configRepository.setString(
            'VRCX_autoAcceptInviteGroups',
            JSON.stringify(autoAcceptInviteGroups.value)
        );
    }

    /**
     * @param {string[]} value
     */
    function setAutoAcceptInviteStatuses(value) {
        autoAcceptInviteStatuses.value = value;
        configRepository.setString(
            'VRCX_autoAcceptInviteStatuses',
            JSON.stringify(autoAcceptInviteStatuses.value)
        );
    }

    function promptProxySettings() {
        // Element Plus: prompt(message, title, options)
        modalStore
            .prompt({
                title: t('prompt.proxy_settings.header'),
                description: t('prompt.proxy_settings.description'),
                confirmText: t('prompt.proxy_settings.restart'),
                cancelText: t('prompt.proxy_settings.close'),
                inputValue: vrcxStore.proxyServer
            })
            .then(async ({ ok, value }) => {
                if (ok) {
                    vrcxStore.setProxyServer(value);
                    await VRCXStorage.Set(
                        'VRCX_ProxyServer',
                        vrcxStore.proxyServer
                    );
                    await VRCXStorage.Save();
                    await new Promise((resolve) => {
                        workerTimers.setTimeout(resolve, 100);
                    });
                    const { restartVRCX } = VRCXUpdaterStore;
                    const isUpgrade = false;
                    restartVRCX(isUpgrade);
                    return;
                }

                // User clicked close/cancel, still save the value but don't restart
                if (vrcxStore.proxyServer !== undefined) {
                    await VRCXStorage.Set(
                        'VRCX_ProxyServer',
                        vrcxStore.proxyServer
                    );
                    await VRCXStorage.Save();
                    await new Promise((resolve) => {
                        workerTimers.setTimeout(resolve, 100);
                    });
                }
            })
            .catch((err) => {
                console.error(err);
            });
    }

    function setRecentActionCooldownEnabled() {
        recentActionCooldownEnabled.value = !recentActionCooldownEnabled.value;
        configRepository.setBool(
            'VRCX_recentActionCooldownEnabled',
            recentActionCooldownEnabled.value
        );
    }

    /**
     * @param {any} value
     */
    function setRecentActionCooldownMinutes(value) {
        const parsed = parseInt(String(value), 10);
        recentActionCooldownMinutes.value = Number.isNaN(parsed)
            ? 60
            : Math.min(1440, Math.max(1, parsed));
        configRepository.setInt(
            'VRCX_recentActionCooldownMinutes',
            recentActionCooldownMinutes.value
        );
    }

    function setRelationshipSuggestionPromptsEnabled(value) {
        relationshipSuggestionPromptsEnabled.value = Boolean(value);
        configRepository.setBool(
            'VRCX_relationshipSuggestionPromptsEnabled',
            relationshipSuggestionPromptsEnabled.value
        );
    }

    function setAutoDeclineFriendRequests(
        value = !autoDeclineFriendRequests.value
    ) {
        autoDeclineFriendRequests.value = Boolean(value);
        configRepository.setBool(
            'VRCX_autoDeclineFriendRequests',
            autoDeclineFriendRequests.value
        );
    }

    return {
        isStartAtWindowsStartup,
        isStartAsMinimizedState,
        closeButtonAction,
        disableGpuAcceleration,
        disableVrOverlayGpuAcceleration,
        localFavoriteFriendsGroups,
        udonExceptionLogging,
        logResourceLoad,
        logEmptyAvatars,
        autoLoginDelayEnabled,
        autoLoginDelaySeconds,
        autoStateWorkflow,
        autoAcceptInviteRequests,
        autoAcceptInviteGroups,
        autoAcceptInviteStatuses,
        recentActionCooldownEnabled,
        recentActionCooldownMinutes,
        relationshipSuggestionPromptsEnabled,
        autoDeclineFriendRequests,

        setIsStartAtWindowsStartup,
        setIsStartAsMinimizedState,
        setCloseButtonAction,
        refreshCloseButtonAction,
        setDisableGpuAcceleration,
        setDisableVrOverlayGpuAcceleration,
        setLocalFavoriteFriendsGroups,
        setUdonExceptionLogging,
        setLogResourceLoad,
        setLogEmptyAvatars,
        setAutoLoginDelayEnabled,
        promptAutoLoginDelaySeconds,
        saveAutoStateWorkflow,
        setAutoAcceptInviteRequests,
        setAutoAcceptInviteGroups,
        setAutoAcceptInviteStatuses,
        promptProxySettings,
        setRecentActionCooldownEnabled,
        setRecentActionCooldownMinutes,
        setRelationshipSuggestionPromptsEnabled,
        setAutoDeclineFriendRequests
    };
});
