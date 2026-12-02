import { i18n } from '../plugins/i18n';
import { closeWebSocket, initWebsocket } from '../services/websocket';
import { redirectToLogin } from '../services/routerAdapter';
import { showLogoutGreeting } from '../services/logoutNotification';
import { queryCache } from '../queries';
import { useAuthStore } from '../stores/auth';
import { useNotificationStore } from '../stores/notification';
import { useUpdateLoopStore } from '../stores/updateLoop';
import { useUserStore } from '../stores/user';
import { applyCurrentUser } from './userCoordinator';
import { watchState } from '../services/watchState';
import { accountHub } from '../services/accountHub';
import { queuePrimaryAccountSwitch } from '../services/accountSelection';
import configRepository from '../services/config';
import webApiService from '../services/webapi';
import sqliteService from '../services/sqlite';
/**
 * Runs the shared logout side effects (including goodbye notification).
 */
export async function runLogoutFlow(nextAccounts = []) {
    const authStore = useAuthStore();
    const userStore = useUserStore();
    const notificationStore = useNotificationStore();
    const t = i18n.global.t;

    if (watchState.isLoggedIn) {
        showLogoutGreeting({
            displayName: userStore.currentUser.displayName,
            translate: t
        });
    }

    userStore.setUserDialogVisible(false);
    accountHub.reset();
    watchState.isLoggedIn = false;
    watchState.isFriendsLoaded = false;
    watchState.isFavoritesLoaded = false;
    notificationStore.setNotificationInitStatus(false);
    await authStore.updateStoredUser(userStore.currentUser);
    await queryCache.cancelAll();
    queryCache.clear();
    await webApiService.clearCookies();
    authStore.loginForm.lastUserLoggedIn = '';
    await configRepository.remove('lastUserLoggedIn');
    authStore.setAttemptingAutoLogin(false);
    authStore.state.autoLoginAttempts.clear();
    closeWebSocket();
    if (nextAccounts.length && sqliteService.hasPrimaryScope) {
        queuePrimaryAccountSwitch(nextAccounts);
        window.location.reload();
        return;
    }
    await redirectToLogin();
    // A renderer keeps its first account's database binding. Any pending work
    // can complete only against that binding before the next sign-in.
    if (sqliteService.hasPrimaryScope) window.location.reload();
}

/**
 * Runs post-login side effects after a successful auth response.
 * @param {object} json Current user payload from auth API.
 */
export function runLoginSuccessFlow(json) {
    const updateLoopStore = useUpdateLoopStore();
    const authStore = useAuthStore();

    updateLoopStore.setNextCurrentUserRefresh(420); // 7mins
    applyCurrentUser(json);
    initWebsocket();
    void authStore.getPermissions();
}
