import { computed, reactive, ref, watch } from 'vue';
import { defineStore } from 'pinia';
import { toast } from 'vue-sonner';
import { useI18n } from 'vue-i18n';
import {
    runLoginSuccessFlow,
    runLogoutFlow
} from '../coordinators/authCoordinator';
import { AppDebug } from '../services/appConfig';
import { accountHub } from '../services/accountHub.js';
import { loginAccountSelection, takePrimaryAccountSwitch } from '../services/accountSelection.js';
import { authRequest } from '../api';
import { database, dbVars } from '../services/database';
import { showLoginGreeting } from '../services/loginNotification';
import { links } from '../shared/constants/link';
import { initWebsocket } from '../services/websocket';
import { request } from '../services/request';
import { runHandleAutoLoginFlow } from '../coordinators/authAutoLoginCoordinator';
import { getCurrentUser } from '../coordinators/userCoordinator';
import { useAdvancedSettingsStore } from './settings/advanced';
import { useGeneralSettingsStore } from './settings/general';
import { useManualRelationsStore } from './manualRelations';
import { useModalStore } from './modal';
import { useTrackedNonFriendsStore } from './trackedNonFriends';
import { useUpdateLoopStore } from './updateLoop';
import { useUserStore } from './user';
import { useVrcxStore } from './vrcx';
import { watchState } from '../services/watchState';
import configRepository from '../services/config';
import security from '../services/security';
import { removeTotpSecret } from '../services/totpSecrets';
import webApiService from '../services/webapi';
import * as workerTimers from 'worker-timers';
import { useActivityStore } from './activity';
export const useAuthStore = defineStore('Auth', () => {
    const advancedSettingsStore = useAdvancedSettingsStore();
    const generalSettingsStore = useGeneralSettingsStore();
    const trackedNonFriendsStore = useTrackedNonFriendsStore();
    const manualRelationsStore = useManualRelationsStore();
    const userStore = useUserStore();
    const updateLoopStore = useUpdateLoopStore();
    const modalStore = useModalStore();
    const vrcxStore = useVrcxStore();
    const activityStore = useActivityStore();

    const { t } = useI18n();
    const state = reactive({
        autoLoginAttempts: new Set()
    });

    const loginForm = ref({
        loading: false,
        username: '',
        password: '',
        endpoint: '',
        websocket: '',
        saveCredentials: false,
        lastUserLoggedIn: ''
    });

    const enablePrimaryPasswordDialog = ref({
        visible: false,
        password: '',
        rePassword: '',
        beforeClose(done) {
            // $app._data.enablePrimaryPassword = false;
            done();
        }
    });

    const credentialsToSave = ref(null);

    const twoFactorAuthDialogVisible = ref(false);
    // A completed request or a dismissed prompt alone is not authentication.
    // Reset this per attempt, independently of background login initialization.
    const authenticatedUserId = ref('');
    /** @type {import('vue').Ref<import('../services/totpSecrets').TotpIdentity | null>} */
    const activeTotpIdentity = ref(null);
    let totpChallengeVersion = 0;
    let expectedSavedAccountId = '';
    let loginCompletion = Promise.resolve();
    const totpAccountId = ref('');
    const currentTotpIdentity = computed(() =>
        totpAccountId.value === userStore.currentUser.id
            ? activeTotpIdentity.value
            : null
    );

    function setTotpIdentity(params) {
        totpChallengeVersion++;
        // A new login attempt must never inherit credentials staged by a
        // previous account. Otherwise updateStoredUser() can attach the old
        // username (and its TOTP identity) to the newly authenticated user.
        credentialsToSave.value = null;
        expectedSavedAccountId = '';
        authenticatedUserId.value = '';
        totpAccountId.value = '';
        if (twoFactorAuthDialogVisible.value) modalStore.handleOtpDismiss?.('');
        twoFactorAuthDialogVisible.value = false;
        activeTotpIdentity.value = params?.username
            ? {
                  username: params.username,
                  endpoint: params.endpoint || AppDebug.endpointDomainVrchat
              }
            : null;
        return totpChallengeVersion;
    }

    watch(
        () => loginForm.value.username,
        () => {
            setTotpIdentity(null);
            loginForm.value.loading = false;
        },
        { flush: 'sync' }
    );

    const cachedConfig = ref({});

    // fallback defaults
    const cachedPermissions = ref({
        maxUserStickers: 18,
        maxUserEmoji: 18,
        maxUserGallery: 64,
        maxUserIcons: 18,
        maxUserPrints: 64
    });

    const enableCustomEndpoint = ref(false);

    const attemptingAutoLogin = ref(false);
    const loginNetworkIssueHintState = reactive({
        hinted: false,
        timestamps: [],
        lastAttemptFingerprint: ''
    });
    const loginNetworkIssueHintToastId = ref(null);
    const loginNetworkIssueHintWindowMs = 90000;
    const loginNetworkIssueHintThreshold = 3;

    const twoFactorAccountLabel = computed(() => {
        return (
            activeTotpIdentity.value?.username ||
            loginForm.value.username ||
            loginForm.value.lastUserLoggedIn ||
            ''
        );
    });

    watch(
        [() => watchState.isLoggedIn, () => userStore.currentUser],
        ([isLoggedIn, currentUser], [oldIsLoggedIn, oldCurrentUser]) => {
            twoFactorAuthDialogVisible.value = false;
            if (isLoggedIn) {
                accountHub.updatePrimaryInfo(currentUser);
                totpAccountId.value = currentUser.id;
                resetLoginNetworkIssueHintState();
                updateStoredUser(currentUser);

                // Only show greeting on actual login (transition from logged out, or initial hydration)
                if (!oldIsLoggedIn || !oldCurrentUser || !oldCurrentUser.id) {
                    showLoginGreeting({
                        displayName: currentUser.displayName,
                        translate: t
                    });
                }
            }
        },
        { flush: 'sync' }
    );

    watch(
        [() => loginForm.value.username, () => loginForm.value.password],
        resetLoginNetworkIssueHintState
    );

    watch(
        () => watchState.isFriendsLoaded,
        (isFriendsLoaded) => {
            if (isFriendsLoaded) {
                initWebsocket();
                AppApi.IPCAnnounceStart();
            }
        },
        { flush: 'sync' }
    );

    /**
     *
     */
    async function init() {
        const [lastUserLoggedIn, savedEnableCustomEndpoint] = await Promise.all(
            [
                configRepository.getString('lastUserLoggedIn', ''),
                configRepository.getBool('VRCX_enableCustomEndpoint', false)
            ]
        );
        loginForm.value.lastUserLoggedIn = lastUserLoggedIn;
        enableCustomEndpoint.value = savedEnableCustomEndpoint;
    }

    init();

    /**
     *
     */
    async function getAllSavedCredentials() {
        let savedCredentials = {};
        try {
            savedCredentials = JSON.parse(
                await configRepository.getString('savedCredentials', '{}')
            );
            let edited = false;
            for (const userId in savedCredentials) {
                // fix goofy typo
                if (savedCredentials[userId].loginParmas) {
                    savedCredentials[userId].loginParams =
                        savedCredentials[userId].loginParmas;
                    delete savedCredentials[userId].loginParmas;
                    edited = true;
                }
                // fix missing fields
                if (!savedCredentials[userId].loginParams.endpoint) {
                    savedCredentials[userId].loginParams.endpoint = '';
                    edited = true;
                }
                if (!savedCredentials[userId].loginParams.websocket) {
                    savedCredentials[userId].loginParams.websocket = '';
                    edited = true;
                }
            }
            if (edited) {
                await configRepository.setString(
                    'savedCredentials',
                    JSON.stringify(savedCredentials)
                );
            }
        } catch (e) {
            console.error('Failed to get saved credentials:', e);
        }
        return savedCredentials;
    }

    /**
     *
     * @param userId
     */
    async function getSavedCredentials(userId) {
        const savedCredentials = await getAllSavedCredentials();
        return savedCredentials[userId];
    }

    function normalizeLoginUsername(value) {
        return String(value || '').trim().toLowerCase();
    }

    function hasAmbiguousSavedLogin(userId, credentials) {
        const username = normalizeLoginUsername(credentials?.[userId]?.loginParams?.username);
        if (!username) return false;
        return Object.entries(credentials).some(([otherId, entry]) =>
            otherId !== userId && normalizeLoginUsername(entry?.loginParams?.username) === username
        );
    }

    /**
     *
     */
    async function handleLogoutEvent(nextAccounts = []) {
        setTotpIdentity(null);
        loginForm.value.loading = nextAccounts.length > 0;
        await runLogoutFlow(nextAccounts);
    }

    async function switchPrimaryAccount(userId) {
        const primary = accountHub.primarySession;
        if (!watchState.isLoggedIn || !primary || primary.userId === userId ||
            !accountHub.sessions.has(userId) || loginForm.value.loading) return;

        loginForm.value.loading = true;
        try {
            const credentials = await getAllSavedCredentials();
            if (accountHub.primarySession !== primary) return;
            if (!credentials[userId]) {
                toast.error(t('message.auth.saved_credentials_invalid'));
                return;
            }
            const nextAccounts = [
                userId,
                ...accountHub.allSessions.map((session) => session.userId)
                    .filter((id) => id !== userId && credentials[id])
            ];
            await handleLogoutEvent(nextAccounts);
        } finally {
            loginForm.value.loading = false;
        }
    }

    /**
     * Automatically logs in the last user after the app is mounted.
     * @returns {Promise<void>}
     */
    async function autoLoginAfterMounted() {
        const canAutoLogin = await vrcxStore.waitForDatabaseInit();
        if (!canAutoLogin) {
            console.warn(
                'Skipping auto-login after mount because database initialization did not complete successfully.'
            );
            return;
        }
        const nextAccounts = takePrimaryAccountSwitch();
        if (nextAccounts.length) {
            try {
                await loginAccountSelection(nextAccounts, await getAllSavedCredentials(), {
                    accountHub, relogin, waitForLoginComplete,
                    resolvePassword: checkPrimaryPassword,
                    onSecondaryFailure: (entry) => toast.error(
                        t('view.login.secondaryLoginFailed', { name: entry.user.displayName || entry.user.id })
                    )
                });
            } catch (error) {
                console.warn('[MultiLogin] Could not switch primary account', error);
            }
            return;
        }
        if (
            !advancedSettingsStore.enablePrimaryPassword &&
            (await configRepository.getString('lastUserLoggedIn')) !== null
        ) {
            const user = await getSavedCredentials(
                loginForm.value.lastUserLoggedIn
            );
            setTotpIdentity(user?.loginParams);
            if (user?.loginParams?.endpoint) {
                AppDebug.endpointDomain = user.loginParams.endpoint;
                AppDebug.websocketDomain = user.loginParams.websocket;
            }
            await applyAutoLoginDelay();
            // login at startup
            loginForm.value.loading = true;
            try {
                await authRequest.getConfig();
                try {
                    await getCurrentUser();
                } catch (err) {
                    updateLoopStore.setNextCurrentUserRefresh(60); // 1min
                    console.error(err);
                }
            } finally {
                loginForm.value.loading = false;
            }
        }
    }

    /**
     *
     */
    async function clearCookiesTryLogin() {
        await webApiService.clearCookies();
        if (loginForm.value.lastUserLoggedIn) {
            const user = await getSavedCredentials(
                loginForm.value.lastUserLoggedIn
            );
            if (user) {
                delete user.cookies;
                await relogin(user, {
                    shouldTrackLoginNetworkIssueHint: false
                });
            }
        }
    }

    /**
     *
     */
    async function resendEmail2fa() {
        if (loginForm.value.lastUserLoggedIn) {
            const user = await getSavedCredentials(
                loginForm.value.lastUserLoggedIn
            );
            if (user) {
                await webApiService.clearCookies();
                delete user.cookies;
                relogin(user, {
                    shouldTrackLoginNetworkIssueHint: false
                }).then(() => {
                    toast.success(t('message.auth.email_2fa_resent'));
                });
                return;
            }
        }
        toast.error(t('message.auth.email_2fa_no_credentials'));
    }

    /**
     *
     */
    function resetLoginNetworkIssueHintState() {
        if (loginNetworkIssueHintToastId.value) {
            toast.dismiss(loginNetworkIssueHintToastId.value);
            loginNetworkIssueHintToastId.value = null;
        }
        loginNetworkIssueHintState.hinted = false;
        loginNetworkIssueHintState.timestamps = [];
        loginNetworkIssueHintState.lastAttemptFingerprint = '';
    }

    /**
     *
     * @param {{ username?: string, password?: string, endpoint?: string, websocket?: string }} [params]
     * @returns {string}
     */
    function buildLoginNetworkIssueAttemptFingerprint(params = {}) {
        return [
            params.username ?? '',
            params.password ?? '',
            params.endpoint ?? '',
            params.websocket ?? ''
        ].join('\u0000');
    }

    /**
     *
     * @param {{ username?: string, password?: string, endpoint?: string, websocket?: string }} params
     */
    function resetLoginNetworkIssueHintStateIfCredentialsChanged(params) {
        const fingerprint = buildLoginNetworkIssueAttemptFingerprint(params);
        if (
            loginNetworkIssueHintState.lastAttemptFingerprint &&
            loginNetworkIssueHintState.lastAttemptFingerprint !== fingerprint
        ) {
            resetLoginNetworkIssueHintState();
        }
        loginNetworkIssueHintState.lastAttemptFingerprint = fingerprint;
    }

    /**
     *
     * @param {Error & {status?: number, endpoint?: string}} err
     * @returns {boolean}
     */
    function shouldCountLoginFailureForNetworkHint(err) {
        if (!err || err.endpoint !== 'auth/user') {
            return false;
        }
        if (
            typeof err.message === 'string' &&
            err.message.includes('Invalid Username/Email or Password')
        ) {
            return false;
        }
        return [401].includes(err.status);
    }

    /**
     *
     */
    function maybeShowLoginNetworkIssueHint() {
        const now = Date.now();
        loginNetworkIssueHintState.timestamps =
            loginNetworkIssueHintState.timestamps.filter(
                (timestamp) => timestamp > now - loginNetworkIssueHintWindowMs
            );
        loginNetworkIssueHintState.timestamps.push(now);
        if (
            loginNetworkIssueHintState.hinted ||
            loginNetworkIssueHintState.timestamps.length <
                loginNetworkIssueHintThreshold
        ) {
            return;
        }
        loginNetworkIssueHintState.hinted = true;
        loginNetworkIssueHintToastId.value = toast.warning(
            t('message.auth.login_network_issue_hint_title'),
            {
                description: t(
                    'message.auth.login_network_issue_hint_description'
                ),
                duration: Infinity,
                action: {
                    label: t('common.actions.open'),
                    onClick: () =>
                        AppApi.OpenLink(
                            links.troubleshootingAuthUserConnectionIssues
                        )
                }
            }
        );
    }

    /**
     *
     */
    function enablePrimaryPasswordChange() {
        advancedSettingsStore.setEnablePrimaryPassword(
            !advancedSettingsStore.enablePrimaryPassword
        );

        enablePrimaryPasswordDialog.value.password = '';
        enablePrimaryPasswordDialog.value.rePassword = '';
        if (advancedSettingsStore.enablePrimaryPassword) {
            enablePrimaryPasswordDialog.value.visible = true;
        } else {
            modalStore
                .prompt({
                    title: t('prompt.primary_password.header'),
                    description: t('prompt.primary_password.description'),
                    inputType: 'password',
                    pattern: /[\s\S]{1,32}/
                })
                .then(async ({ ok, value }) => {
                    if (!ok) {
                        advancedSettingsStore.setEnablePrimaryPassword(true);
                        advancedSettingsStore.setEnablePrimaryPasswordConfigRepository(
                            true
                        );
                        return;
                    }

                    const savedCredentials = JSON.parse(
                        await configRepository.getString(
                            'savedCredentials',
                            '{}'
                        )
                    );
                    for (const userId in savedCredentials) {
                        if (!savedCredentials[userId].loginParams.password)
                            continue;
                        security
                            .decrypt(
                                savedCredentials[userId].loginParams.password,
                                value
                            )
                            .then(async (pt) => {
                                credentialsToSave.value = {
                                    username:
                                        savedCredentials[userId].loginParams
                                            .username,
                                    password: pt
                                };
                                await updateStoredUser(
                                    savedCredentials[userId].user
                                );
                                await configRepository.setBool(
                                    'enablePrimaryPassword',
                                    false
                                );
                            })
                            .catch(async () => {
                                advancedSettingsStore.setEnablePrimaryPassword(
                                    true
                                );
                                advancedSettingsStore.setEnablePrimaryPasswordConfigRepository(
                                    true
                                );
                            });
                    }
                })
                .catch((err) => {
                    console.error(err);
                    advancedSettingsStore.setEnablePrimaryPassword(true);
                    advancedSettingsStore.setEnablePrimaryPasswordConfigRepository(
                        true
                    );
                });
        }
    }
    /**
     *
     */
    async function setPrimaryPassword() {
        await configRepository.setBool(
            'enablePrimaryPassword',
            advancedSettingsStore.enablePrimaryPassword
        );
        enablePrimaryPasswordDialog.value.visible = false;
        if (advancedSettingsStore.enablePrimaryPassword) {
            const key = enablePrimaryPasswordDialog.value.password;
            const savedCredentials = await getAllSavedCredentials();
            for (const userId in savedCredentials) {
                if (!savedCredentials[userId].loginParams.password) continue;
                security
                    .encrypt(savedCredentials[userId].loginParams.password, key)
                    .then((ct) => {
                        credentialsToSave.value = {
                            username:
                                savedCredentials[userId].loginParams.username,
                            password: ct
                        };
                        updateStoredUser(savedCredentials[userId].user);
                    });
            }
        }
    }

    /**
     *
     * @param user
     */
    async function updateStoredUser(user) {
        const savedCredentials = await getAllSavedCredentials();
        const pendingCredentials = credentialsToSave.value;
        const pendingBelongsToUser =
            pendingCredentials &&
            (!pendingCredentials.accountId || pendingCredentials.accountId === user.id);
        if (pendingBelongsToUser) {
            const loginParams = { ...pendingCredentials };
            delete loginParams.accountId;
            savedCredentials[user.id] = {
                user,
                loginParams: {
                    username: '',
                    password: '',
                    endpoint: '',
                    websocket: '',
                    ...savedCredentials[user.id]?.loginParams,
                    ...loginParams
                }
            };
            credentialsToSave.value = null;
        } else if (typeof savedCredentials[user.id] !== 'undefined') {
            savedCredentials[user.id].user = user;
            savedCredentials[user.id].cookies =
                await webApiService.getCookies();
        }
        const jsonCredentialsArray = JSON.stringify(savedCredentials);
        await configRepository.setString(
            'savedCredentials',
            jsonCredentialsArray
        );
        loginForm.value.lastUserLoggedIn = user.id;
        await configRepository.setString('lastUserLoggedIn', user.id);
    }

    /**
     *
     */
    function queueSaveCredentials() {
        if (loginForm.value.saveCredentials) {
            credentialsToSave.value = {};
        }
    }

    async function migrateStoredUsers() {
        const savedCredentials = await getAllSavedCredentials();
        for (const name in savedCredentials) {
            const userId = savedCredentials[name]?.user?.id;
            if (userId && userId !== name) {
                savedCredentials[userId] = savedCredentials[name];
                delete savedCredentials[name];
            }
        }
        await configRepository.setString(
            'savedCredentials',
            JSON.stringify(savedCredentials)
        );
    }

    /**
     *
     * @param args
     */
    function checkPrimaryPassword(args) {
        return new Promise((resolve, reject) => {
            if (!advancedSettingsStore.enablePrimaryPassword) {
                resolve(args.password);
                return;
            }
            modalStore
                .prompt({
                    title: t('prompt.primary_password.header'),
                    description: t('prompt.primary_password.description'),
                    inputType: 'password',
                    pattern: /[\s\S]{1,32}/
                })
                .then(({ ok, value }) => {
                    if (!ok) {
                        reject(new Error('primary password prompt cancelled'));
                        return;
                    }
                    security
                        .decrypt(args.password, value)
                        .then(resolve)
                        .catch(reject);
                })
                .catch(reject);
        });
    }

    /**
     *
     */
    async function toggleCustomEndpoint() {
        await configRepository.setBool(
            'VRCX_enableCustomEndpoint',
            enableCustomEndpoint.value
        );
        loginForm.value.endpoint = '';
        loginForm.value.websocket = '';
    }

    /**
     *
     */
    function logout({ skipConfirmation = false } = {}) {
        const performLogout = () => {
            const existingStyle = document.getElementById(
                'login-container-style'
            );
            if (existingStyle) {
                existingStyle.parentNode.removeChild(existingStyle);
            }
            void handleLogoutEvent();
        };

        if (skipConfirmation) {
            performLogout();
            return;
        }

        modalStore
            .confirm({
                description: t('confirm.logout'),
                title: 'Confirm'
            })
            .then(({ ok }) => {
                if (!ok) return;
                performLogout();
            })
            .catch(() => {});
    }

    /**
     *
     * @param user
     */
    async function relogin(
        user,
        { shouldTrackLoginNetworkIssueHint = !attemptingAutoLogin.value } = {}
    ) {
        const allCredentials = await getAllSavedCredentials();
        if (hasAmbiguousSavedLogin(user.user.id, allCredentials)) {
            setTotpIdentity(null);
            loginForm.value.loading = false;
            toast.error(t('message.auth.saved_credentials_ambiguous'));
            return;
        }
        const version = setTotpIdentity(user.loginParams);
        expectedSavedAccountId = user.user.id;
        const { loginParams } = user;
        AppDebug.endpointDomain = loginParams.endpoint || AppDebug.endpointDomainVrchat;
        AppDebug.websocketDomain = loginParams.endpoint
            ? loginParams.websocket
            : AppDebug.websocketDomainVrchat;
        await webApiService.clearCookies();
        if (version !== totpChallengeVersion) return;
        if (user.cookies) {
            await webApiService.setCookies(user.cookies);
            if (version !== totpChallengeVersion) return;
            try {
                const checkUser = await request('auth/user');
                if (version !== totpChallengeVersion) return;
                if (
                    checkUser &&
                    !checkUser.error &&
                    checkUser.id !== user.user.id
                ) {
                    console.warn(
                        `[auth] Corrupted cookie for ${user.user.id}, clearing.`
                    );
                    await webApiService.clearCookies();
                }
            } catch (e) {
                // Assume expired or network issue, authLogin will handle it
            }
        }
        if (version !== totpChallengeVersion) return;
        loginForm.value.lastUserLoggedIn = user.user.id; // for resend email 2fa

        loginForm.value.loading = true;
        let completionVersion = version;
        try {
            let password = loginParams.password;
            if (shouldTrackLoginNetworkIssueHint) {
                resetLoginNetworkIssueHintStateIfCredentialsChanged({
                    username: loginParams.username,
                    password,
                    endpoint: loginParams.endpoint,
                    websocket: loginParams.websocket
                });
            }
            if (advancedSettingsStore.enablePrimaryPassword && password) {
                try {
                    password = await checkPrimaryPassword(loginParams);
                    if (version !== totpChallengeVersion) return;
                } catch (err) {
                    if (version !== totpChallengeVersion) return;
                    toast.error(t('message.auth.incorrect_primary_password'));
                    throw err;
                }
            }

            await authRequest.getConfig();
            if (version !== totpChallengeVersion) return;
            try {
                if (password) {
                    await authLogin(
                        {
                            username: loginParams.username,
                            password,
                            endpoint: loginParams.endpoint,
                            websocket: loginParams.websocket
                        },
                        version
                    );
                } else {
                    // stops the 401 from starting a second auto login
                    attemptingAutoLogin.value = true;
                    try {
                        const json = await request('auth/user');
                        if (version !== totpChallengeVersion) return;
                        await handleCurrentUserUpdate(json);
                    } finally {
                        if (version === totpChallengeVersion)
                            attemptingAutoLogin.value = false;
                    }
                }
            } catch (err) {
                if (version !== totpChallengeVersion) return;
                if (
                    shouldTrackLoginNetworkIssueHint &&
                    shouldCountLoginFailureForNetworkHint(err)
                ) {
                    maybeShowLoginNetworkIssueHint();
                }
                if (err.message.includes('Check your email')) {
                    toast.error(t('message.auth.check_your_email'));
                }
                const logout = handleLogoutEvent();
                completionVersion = totpChallengeVersion;
                await logout;
                throw err;
            }
        } catch (err) {
            if (completionVersion !== totpChallengeVersion) return;
            const sessionExpired = !loginParams.password && err.status === 401;
            if (
                sessionExpired ||
                err.message.includes('Invalid Username/Email or Password')
            ) {
                toast.error(t('message.auth.saved_credentials_invalid'));
                await deleteSavedLogin(user.user.id);
            }
            throw err;
        } finally {
            if (completionVersion === totpChallengeVersion)
                loginForm.value.loading = false;
        }
    }

    /**
     *
     * @param userId
     */
    async function deleteSavedLogin(userId) {
        const savedCredentials = await getAllSavedCredentials();
        const params = savedCredentials[userId]?.loginParams;
        if (params?.username) {
            await removeTotpSecret({
                username: params.username,
                endpoint: params.endpoint || AppDebug.endpointDomainVrchat
            });
        }
        delete savedCredentials[userId];
        // Disable primary password when no account is available.
        if (Object.keys(savedCredentials).length === 0) {
            advancedSettingsStore.setEnablePrimaryPassword(false);
            advancedSettingsStore.setEnablePrimaryPasswordConfigRepository(
                false
            );
        }
        await configRepository.setString(
            'savedCredentials',
            JSON.stringify(savedCredentials)
        );
        toast.success(t('message.auth.account_removed'));
    }

    /**
     *
     */
    async function login() {
        // TODO: remove/refactor saveCredentials & primaryPassword (security)
        if (loginForm.value.loading) return;
        const version = setTotpIdentity(loginForm.value);
        if (!loginForm.value.loading) {
            loginForm.value.loading = true;
            resetLoginNetworkIssueHintStateIfCredentialsChanged({
                username: loginForm.value.username,
                password: loginForm.value.password,
                endpoint: loginForm.value.endpoint,
                websocket: loginForm.value.websocket
            });
            if (loginForm.value.endpoint) {
                AppDebug.endpointDomain = loginForm.value.endpoint;
                AppDebug.websocketDomain = loginForm.value.websocket;
            } else {
                AppDebug.endpointDomain = AppDebug.endpointDomainVrchat;
                AppDebug.websocketDomain = AppDebug.websocketDomainVrchat;
            }
            try {
                await webApiService.clearCookies();
                if (version !== totpChallengeVersion) return;
                await authRequest.getConfig();
                if (version !== totpChallengeVersion) return;
                if (
                    loginForm.value.saveCredentials &&
                    advancedSettingsStore.enablePrimaryPassword
                ) {
                    try {
                        const { ok, value } = await modalStore.prompt({
                            title: t('prompt.primary_password.header'),
                            description: t(
                                'prompt.primary_password.description'
                            ),
                            inputType: 'password',
                            pattern: /[\s\S]{1,32}/
                        });
                        if (version !== totpChallengeVersion) return;
                        if (ok) {
                            const savedCredentials = JSON.parse(
                                await configRepository.getString(
                                    'savedCredentials'
                                )
                            );
                            const saveCredential = Object.values(
                                savedCredentials
                            ).find(
                                (credential) => credential.loginParams.password
                            );
                            if (saveCredential) {
                                await security.decrypt(
                                    saveCredential.loginParams.password,
                                    value
                                );
                            }
                            const pwd = await security.encrypt(
                                loginForm.value.password,
                                value
                            );
                            if (version !== totpChallengeVersion) return;
                            try {
                                await authLogin(
                                    {
                                        username: loginForm.value.username,
                                        password: loginForm.value.password,
                                        endpoint: loginForm.value.endpoint,
                                        websocket: loginForm.value.websocket,
                                        saveCredentials:
                                            loginForm.value.saveCredentials,
                                        cipher: pwd
                                    },
                                    version
                                );
                            } catch (err) {
                                if (
                                    shouldCountLoginFailureForNetworkHint(err)
                                ) {
                                    maybeShowLoginNetworkIssueHint();
                                }
                                throw err;
                            }
                        }
                    } catch {
                        // prompt cancelled or crypto failed
                    }
                } else {
                    try {
                        await authLogin(
                            {
                                username: loginForm.value.username,
                                password: loginForm.value.password,
                                endpoint: loginForm.value.endpoint,
                                websocket: loginForm.value.websocket,
                                saveCredentials: loginForm.value.saveCredentials
                            },
                            version
                        );
                    } catch (err) {
                        if (shouldCountLoginFailureForNetworkHint(err)) {
                            maybeShowLoginNetworkIssueHint();
                        }
                        if (err.message.includes('Check your email')) {
                            toast.error(t('message.auth.check_your_email'));
                        }
                        throw err;
                    }
                }
            } finally {
                if (version === totpChallengeVersion)
                    loginForm.value.loading = false;
            }
        }
    }

    /**
     *
     */
    async function promptTOTP() {
        if (twoFactorAuthDialogVisible.value) {
            return;
        }
        twoFactorAuthDialogVisible.value = true;
        const version = totpChallengeVersion;
        const identity = activeTotpIdentity.value;
        const isCurrent = () =>
            version === totpChallengeVersion &&
            twoFactorAuthDialogVisible.value;
        AppApi.FlashWindow();
        try {
            const { ok, reason, value } = await modalStore.otpPrompt({
                title: twoFactorAccountLabel.value
                    ? `${t('prompt.totp.header')} - ${twoFactorAccountLabel.value}`
                    : t('prompt.totp.header'),
                description: t('prompt.totp.description'),
                mode: 'totp',
                totpIdentity: identity || undefined,
                cancelText: t('prompt.totp.use_otp'),
                confirmText: t('prompt.totp.verify')
            });
            if (!isCurrent()) return;
            twoFactorAuthDialogVisible.value = false;
            if (reason === 'cancel') return promptOTP();
            if (!ok) return;
            try {
                const { json } = await authRequest.verifyTOTP({
                    code: value.trim()
                });
                if (version !== totpChallengeVersion) return;
                if (json?.verified !== true) {
                    return promptTOTP();
                }
                await getCurrentUser();
            } catch {
                if (version === totpChallengeVersion) return promptTOTP();
            }
        } catch {
            if (version === totpChallengeVersion)
                twoFactorAuthDialogVisible.value = false;
        }
    }

    /**
     *
     */
    async function promptOTP() {
        if (twoFactorAuthDialogVisible.value) return;
        const version = totpChallengeVersion;
        twoFactorAuthDialogVisible.value = true;
        try {
            const { ok, reason, value } = await modalStore.otpPrompt({
                title: twoFactorAccountLabel.value
                    ? `${t('prompt.otp.header')} - ${twoFactorAccountLabel.value}`
                    : t('prompt.otp.header'),
                description: t('prompt.otp.description'),
                mode: 'otp',
                cancelText: t('prompt.otp.use_totp'),
                confirmText: t('prompt.otp.verify')
            });
            if (version !== totpChallengeVersion) return;
            twoFactorAuthDialogVisible.value = false;
            if (reason === 'cancel') return promptTOTP();
            if (!ok) return;
            const { json } = await authRequest.verifyOTP({
                code: `${value.slice(0, 4)}-${value.slice(4)}`
            });
            if (version !== totpChallengeVersion) return;
            if (json?.verified !== true) return promptOTP();
            return getCurrentUser();
        } catch {
            if (version === totpChallengeVersion) {
                twoFactorAuthDialogVisible.value = false;
                return promptOTP();
            }
        }
    }

    async function promptEmailOTP() {
        if (twoFactorAuthDialogVisible.value) return;
        const version = totpChallengeVersion;
        AppApi.FlashWindow();
        twoFactorAuthDialogVisible.value = true;
        try {
            const { ok, reason, value } = await modalStore.otpPrompt({
                title: twoFactorAccountLabel.value
                    ? `${t('prompt.email_otp.header')} - ${twoFactorAccountLabel.value}`
                    : t('prompt.email_otp.header'),
                description: t('prompt.email_otp.description'),
                mode: 'emailOtp',
                cancelText: t('prompt.email_otp.resend'),
                confirmText: t('prompt.email_otp.verify')
            });
            if (version !== totpChallengeVersion) return;
            twoFactorAuthDialogVisible.value = false;
            if (reason === 'cancel') return resendEmail2fa();
            if (!ok) return;
            const { json } = await authRequest.verifyEmailOTP({
                code: value.trim()
            });
            if (version !== totpChallengeVersion) return;
            if (json?.verified !== true) return promptEmailOTP();
            return getCurrentUser();
        } catch {
            if (version === totpChallengeVersion) {
                twoFactorAuthDialogVisible.value = false;
                return promptEmailOTP();
            }
        }
    }

    /**
     * @param {{ username: string, password: string, endpoint: string, websocket: string, saveCredentials?: any, cipher?: string }} params credential to login
     * @param {number} [version] Owning login attempt.
     * @returns {Promise<{origin: boolean, json: any}>}
     */
    function authLogin(params, version = setTotpIdentity(params)) {
        let {
            username,
            password,
            endpoint,
            websocket,
            saveCredentials,
            cipher
        } = params;
        const auth = btoa(
            `${encodeURIComponent(username)}:${encodeURIComponent(password)}`
        );
        if (saveCredentials) {
            params.saveCredentials = false;
            if (cipher) {
                password = cipher;
            }
            credentialsToSave.value = {
                accountId: null,
                username,
                password,
                endpoint,
                websocket
            };
        }
        return request('auth/user', {
            method: 'GET',
            headers: {
                Authorization: `Basic ${auth}`
            }
        }).then(async (json) => {
            const args = {
                json,
                origin: true
            };
            if (version !== totpChallengeVersion) return args;
            await handleCurrentUserUpdate(json);
            return args;
        });
    }

    /**
     *
     * @param json
     */
    async function handleCurrentUserUpdate(json) {
        if (json.requiresTwoFactorAuth) {
            if (twoFactorAuthDialogVisible.value) return;
            const version = totpChallengeVersion;
            twoFactorAuthDialogVisible.value = true;
            const methods = Array.isArray(json.requiresTwoFactorAuth)
                ? json.requiresTwoFactorAuth
                : [];
            console.info(
                '[auth] verification challenge ' +
                    JSON.stringify({
                        attempt: version,
                        accountId: loginForm.value.lastUserLoggedIn || 'manual',
                        methods: methods.filter((method) =>
                            ['totp', 'emailOtp', 'otp'].includes(method)
                        )
                    })
            );
            const result = await modalStore.otpPrompt({
                mode: 'choice',
                title: t('totp.choose_method'),
                description: t('totp.available_methods'),
                methods,
                cancelText: t('dialog.alertdialog.cancel')
            });
            if (version !== totpChallengeVersion) return;
            twoFactorAuthDialogVisible.value = false;
            if (!result.ok || !methods.includes(result.value)) return;
            if (result.value === 'emailOtp') return promptEmailOTP();
            if (result.value === 'totp') return promptTOTP();
            return;
        }
        if (expectedSavedAccountId && json.id !== expectedSavedAccountId) {
            throw new Error('Authenticated user does not match the selected account');
        }
        if (credentialsToSave.value && json.id) {
            credentialsToSave.value.accountId = json.id;
            // Persist manual-login credentials as soon as the server has
            // confirmed the account. The login-success watcher runs after
            // account database setup and can be skipped during navigation or
            // an account switch, so it cannot be the only save point.
            await updateStoredUser(json);
        }
        runLoginSuccessFlow(json);
        authenticatedUserId.value = json.id || '';
    }

    /**
     *
     */
    async function handleAutoLogin() {
        const canAutoLogin = await vrcxStore.waitForDatabaseInit();
        if (!canAutoLogin) {
            console.warn(
                'Skipping auto-login because database initialization did not complete successfully.'
            );
            return;
        }
        await runHandleAutoLoginFlow();
    }

    /**
     *
     */
    async function applyAutoLoginDelay() {
        if (!generalSettingsStore.autoLoginDelayEnabled) {
            return;
        }
        const seconds = generalSettingsStore.autoLoginDelaySeconds;
        if (!seconds || seconds <= 0) {
            return;
        }
        let toastId = null;
        for (let remaining = seconds; remaining > 0; remaining--) {
            if (toastId) {
                toast.dismiss(toastId);
            }
            toastId = toast.info(
                t('message.auto_login_delay_countdown', {
                    seconds: remaining
                }),
                { duration: Infinity }
            );
            await new Promise((resolve) => {
                workerTimers.setTimeout(resolve, 1000);
            });
        }
        if (toastId) {
            toast.dismiss(toastId);
        }
    }

    /**
     *
     */
    function loginComplete() {
        const version = totpChallengeVersion;
        loginCompletion = finishLogin(userStore.currentUser.id, version).catch((error) => {
            console.error('[AccountDatabase] Could not initialize account storage', error);
            if (version === totpChallengeVersion) {
                void modalStore.alert({
                    title: t('message.database.upgrade_failed_title'),
                    description: t('message.database.upgrade_failed_description')
                });
            }
        });
        return loginCompletion;
    }

    async function waitForLoginComplete(userId) {
        if (authenticatedUserId.value !== userId) return false;
        await loginCompletion;
        return watchState.isLoggedIn && accountHub.primaryId === userId;
    }

    async function finishLogin(userId, version) {
        const isCurrent = () => version === totpChallengeVersion && userStore.currentUser.id === userId;
        const scope = await database.initUserTables(userId, AppDebug.endpointDomain, isCurrent);
        if (!scope || !isCurrent()) return;
        advancedSettingsStore.runAvatarAutoCleanup(userId);
        await trackedNonFriendsStore.loadTrackedNonFriends();
        await manualRelationsStore.loadManualRelations();
        if (!isCurrent()) return;
        accountHub.setPrimary(userId, dbVars.userPrefix, scope);
        watchState.isLoggedIn = true;
        AppApi.CheckGameRunning(); // restore state from hot-reload

        activityStore.startFullCacheBuild(userId);
    }

    /**
     * @param {object} value Latest config payload.
     */
    function setCachedConfig(value) {
        cachedConfig.value = value;
    }

    /**
     * @param {boolean} value Auto-login attempt flag.
     */
    function setAttemptingAutoLogin(value) {
        attemptingAutoLogin.value = value;
    }

    async function getPermissions() {
        const accountId = userStore.currentUser.id;
        const { json: permissions } = await authRequest.getPermissions();
        if (userStore.currentUser.id !== accountId) return;
        if (permissions['permission-user-stickers']?.max) {
            cachedPermissions.value.maxUserStickers =
                permissions['permission-user-stickers'].max;
        }
        if (permissions['permission-user-emoji']?.max) {
            cachedPermissions.value.maxUserEmoji =
                permissions['permission-user-emoji'].max;
        }
        if (permissions['permission-user-gallery']?.max) {
            cachedPermissions.value.maxUserGallery =
                permissions['permission-user-gallery'].max;
        }
        if (permissions['permission-user-icons']?.max) {
            cachedPermissions.value.maxUserIcons =
                permissions['permission-user-icons'].max;
        }
        if (permissions['permission-user-prints']?.max) {
            cachedPermissions.value.maxUserPrints =
                permissions['permission-user-prints'].max;
        }
    }

    return {
        state,

        loginForm,
        enablePrimaryPasswordDialog,
        credentialsToSave,
        authenticatedUserId,
        currentTotpIdentity,
        twoFactorAuthDialogVisible,
        cachedConfig,
        cachedPermissions,
        enableCustomEndpoint,
        attemptingAutoLogin,

        clearCookiesTryLogin,
        resendEmail2fa,
        enablePrimaryPasswordChange,
        setPrimaryPassword,
        updateStoredUser,
        queueSaveCredentials,
        migrateStoredUsers,
        checkPrimaryPassword,
        autoLoginAfterMounted,
        toggleCustomEndpoint,
        logout,
        switchPrimaryAccount,
        relogin,
        deleteSavedLogin,
        login,
        handleAutoLogin,
        handleLogoutEvent,
        handleCurrentUserUpdate,
        loginComplete,
        waitForLoginComplete,
        getAllSavedCredentials,
        getSavedCredentials,
        setCachedConfig,
        setAttemptingAutoLogin,
        getPermissions
    };
});
