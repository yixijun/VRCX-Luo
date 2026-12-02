/**
 * AccountSession - manages a single secondary VRChat account.
 *
 * Responsibilities:
 *  - Maintain an independent HTTP client (via WebApi secondary client)
 *  - Connect a WebSocket for real-time friend/user events
 *  - Keep a local friendsCache (Map<userId, ctx>) from the secondary account's perspective
 *  - Write GPS / Online / Offline feed events to the secondary account's DB tables
 *  - Run a lightweight periodic poll for friends list refresh
 *
 * Intentionally does NOT touch the global Stores (friendStore, userStore, etc.),
 * so the primary account's UI is completely unaffected.
 */

import { reactive, ref } from 'vue';
import { parseLocation } from '../shared/utils/locationParser.js';
import { AppDebug } from './appConfig';
import webApiService from './webapi.js';
import * as workerTimers from 'worker-timers';
import { useModalStore } from '../stores/modal';
import { computeUserPrefix } from './accountDatabaseScope.js';

// ── Utility ────────────────────────────────────────────────────────────────────

/**
 * @typedef {{
 *   method?: string,
 *   params?: Record<string, any>,
 *   headers?: Record<string, any>,
 *   body?: string,
 *   uploadImage?: boolean
 * }} SecondaryRequestOptions
 *
 * @typedef {{
 *   id: string,
 *   state: string,
 *   name?: string,
 *   ref?: any,
 *   $accountId?: string,
 *   $accountIds?: string[],
 *   isVIP?: boolean,
 *   memo?: string,
 *   pendingOffline?: boolean,
 *   $nickName?: string
 * }} SecondaryFriendContext
 */

function isDetailedLoc(loc) {
    const { worldId, instanceId } = parseLocation(loc);
    return worldId.startsWith('wrld_') && Boolean(instanceId);
}

function nowIso() {
    return new Date().toJSON();
}

// ── AccountSession ─────────────────────────────────────────────────────────────

let nextClientId = 0;

export class AccountSession {
    constructor(userId) {
        this.userId = userId;
        /** e.g. "usr1234abc" → "usr1234abc" (underscores/dashes stripped, leading digit → "_X") */
        this.userPrefix = computeUserPrefix(userId);
        this.databaseScope = '';
        this.userInfo = reactive({ id: userId, displayName: '' });
        this.label = '?';
        /** @type {Map<string, SecondaryFriendContext>} */
        this.friendsCache = reactive(new Map());
        this._worldNames = new Map();
        this._feedRevision = ref(0);
        this._clientId = `${userId}:${++nextClientId}`;
        this._clientReady = null;
        this._cleanup = null;

        this._ws = null;
        this._pollTimer = null;
        this._friendChanges = null;
        this._reconnectTimer = null;
        this._destroyed = false;
    }

    get feedRevision() {
        return this._feedRevision.value;
    }

    _checkOpen() {
        if (this._destroyed) throw new Error('Account session closed');
    }

    // ── Session lifecycle ──────────────────────────────────────────────────────

    /**
     * Initialises the HTTP client and logs in using saved credentials.
     * @param {{ user: object, loginParams: { username: string, password: string, endpoint?: string, websocket?: string }, cookies?: string }} savedEntry
     * @param {(params: { password: string }) => Promise<string>} [resolvePassword]
     */
    async login(savedEntry, resolvePassword = async ({ password }) => password) {
        this._checkOpen();
        const loginParams = savedEntry.loginParams;
        this._apiEndpoint = loginParams?.endpoint || AppDebug.endpointDomainVrchat;
        this._wsEndpoint = loginParams?.websocket || AppDebug.websocketDomainVrchat;
        this._clientReady = Promise.resolve(webApiService.createSecondaryClient(this._clientId));
        await this._clientReady;
        this._checkOpen();

        // Apply saved cookies first (fast-path: skip full login)
        if (savedEntry.cookies) {
            try {
                await webApiService.setSecondaryCookies(this._clientId, savedEntry.cookies);
            } catch {
                // ignore – will try fresh login below
            }
        }

        // Try /auth/user with existing cookies
        let currentUser = null;
        try {
            currentUser = await this._requestRaw('auth/user');
            // Ensure the cookie actually belongs to this secondary account
        } catch {
            currentUser = null;
        }
        this._checkOpen();

        // CookieContainer.Add merges cookies. Recreate the client before using
        // credentials if the restored session belongs to a different account.
        if (savedEntry.cookies && currentUser?.id !== this.userId) {
            await webApiService.destroySecondaryClient(this._clientId);
            this._checkOpen();
            this._clientReady = Promise.resolve(webApiService.createSecondaryClient(this._clientId));
            await this._clientReady;
            this._checkOpen();
            currentUser = null;
        }

        // Fresh login if cookies expired / missing
        if (currentUser?.id !== this.userId || currentUser.requiresTwoFactorAuth) {
            if (!loginParams?.username || !loginParams.password) {
                throw new Error(`Secondary account ${this.userId}: no credentials available`);
            }
            const password = await resolvePassword(loginParams);
            this._checkOpen();
            const auth = btoa(
                `${encodeURIComponent(loginParams.username)}:${encodeURIComponent(password)}`
            );
            currentUser = await this._requestRaw('auth/user', {
                method: 'GET',
                headers: { Authorization: `Basic ${auth}` }
            });
            if (currentUser?.requiresTwoFactorAuth) {
                currentUser = await this._completeTwoFactorAuth(currentUser, savedEntry);
            }

        }

        if (currentUser?.id !== this.userId || currentUser.requiresTwoFactorAuth) {
            throw new Error(`Secondary account ${this.userId}: login failed`);
        }

        Object.assign(this.userInfo, currentUser);
        this.label = currentUser.displayName || this.userId;

        // Initialise DB tables for this account
        const { openAccountDatabase } = await import('./database/index.js');
        this._checkOpen();
        this._sqlite = await openAccountDatabase(this.userId, this._apiEndpoint);
        this.databaseScope = this._sqlite.scope;
        this._checkOpen();

        // Load friends list
        await this._loadFriends();
        this._checkOpen();

        // Connect WebSocket
        this._connectWS();

        // Start periodic poll (every 5 minutes)
        this._startPolling();
    }

    /**
     * Cleanly shut down this session.
     */
    destroy() {
        if (this._cleanup) return this._cleanup;
        this._destroyed = true;
        if (this._pollTimer !== null) {
            workerTimers.clearInterval(this._pollTimer);
            this._pollTimer = null;
        }
        if (this._ws) {
            this._ws.onmessage = this._ws.onclose = this._ws.onerror = null;
            try { this._ws.close(); } catch { /* ignore */ }
            this._ws = null;
        }
        if (this._reconnectTimer !== null) {
            workerTimers.clearTimeout(this._reconnectTimer);
            this._reconnectTimer = null;
        }
        this.friendsCache.clear();
        this._worldNames.clear();
        this._cleanup = this._clientReady
            ? this._clientReady.catch(() => {}).then(() => webApiService.destroySecondaryClient(this._clientId))
                  .catch((error) => console.warn('[AccountSession] Client cleanup failed', error))
            : Promise.resolve();
        return this._cleanup;
    }

    // ── HTTP helpers ──────────────────────────────────────────────────────────

    getWorldName(worldId) {
        if (!this._worldNames.has(worldId)) {
            const result = this._requestRaw(`worlds/${encodeURIComponent(worldId)}`)
                .then((world) => typeof world?.name === 'string' ? world.name : '')
                .catch(() => '');
            this._worldNames.set(worldId, result);
            if (this._worldNames.size > 256) {
                this._worldNames.delete(this._worldNames.keys().next().value);
            }
        }
        return this._worldNames.get(worldId);
    }

    /**
     * Makes an API request using this account's secondary HTTP client.
     * Returns the parsed JSON response body.
     * @param {string} endpoint
     * @param {SecondaryRequestOptions} [options={}]
     * @returns {Promise<any>}
     */
    async _requestRaw(endpoint, options = {}) {
        this._checkOpen();
        const apiBase = this._apiEndpoint || AppDebug.endpointDomain;
        const init = {
            url: `${apiBase}/${endpoint}`,
            method: options.method || 'GET',
            ...options
        };

        // Build query string for GET
        if (init.method === 'GET' && init.params === Object(init.params)) {
            const url = new URL(init.url);
            for (const key in init.params) {
                url.searchParams.set(key, init.params[key]);
            }
            init.url = url.toString();
        } else if (init.method !== 'GET' && !options.uploadImage) {
            init.headers = { 'Content-Type': 'application/json;charset=utf-8', ...init.headers };
            init.body = init.params === Object(init.params) ? JSON.stringify(init.params) : '{}';
        }

        const response = await webApiService.executeAs(this._clientId, init);
        this._checkOpen();
        if (!response || response.status < 200 || response.status >= 300) {
            throw new Error(`Secondary request failed: ${endpoint}`);
        }

        try {
            return JSON.parse(response.data);
        } catch {
            return response.data;
        }
    }

    async _completeTwoFactorAuth(currentUser, savedEntry) {
        const methods = Array.isArray(currentUser.requiresTwoFactorAuth)
            ? currentUser.requiresTwoFactorAuth
            : [];
        const accountName =
            savedEntry?.user?.displayName ||
            savedEntry?.user?.username ||
            savedEntry?.loginParams?.username ||
            this.userId;

        const identity = savedEntry?.loginParams?.username
            ? {
                  username: savedEntry.loginParams.username,
                  endpoint:
                      this._apiEndpoint ||
                      savedEntry.loginParams.endpoint ||
                      AppDebug.endpointDomainVrchat
              }
            : null;
        if (this._destroyed) throw new Error('Account session closed');
        const { ok, value: method } = await useModalStore().otpPrompt({
            mode: 'choice',
            methods,
            title: accountName,
            description: ''
        });
        if (this._destroyed) throw new Error('Account session closed');
        if (!ok || !methods.includes(method))
            throw new Error('Two-factor authentication cancelled');
        if (method === 'emailOtp') {
            await this._promptAndVerifyTwoFactor({
                mode: 'emailOtp',
                title: `Email 2FA - ${accountName}`,
                description: `Enter the email verification code for ${accountName}.`,
                endpoint: 'auth/twofactorauth/emailotp/verify'
            });
        } else {
            await this._promptAndVerifyTwoFactor({
                mode: 'totp',
                totpIdentity: identity || undefined,
                title: `Two-factor code - ${accountName}`,
                description: `Enter the two-factor code for ${accountName}.`,
                endpoint: 'auth/twofactorauth/totp/verify',
                cancelText: 'Use recovery code',
                fallback: {
                    mode: 'otp',
                    title: `Recovery code - ${accountName}`,
                    description: `Enter the recovery code for ${accountName}.`,
                    endpoint: 'auth/twofactorauth/otp/verify',
                    cancelText: 'Use two-factor code'
                }
            });
        }

        return this._requestRaw('auth/user');
    }

    async _promptAndVerifyTwoFactor(options) {
        const modalStore = useModalStore();
        const { ok, reason, value } = await modalStore.otpPrompt({
            title: options.title,
            description: options.description,
            mode: options.mode,
            totpIdentity: options.totpIdentity,
            cancelText: options.cancelText || 'Cancel',
            confirmText: 'Verify'
        });

        if (reason === 'cancel' && options.fallback) {
            return this._promptAndVerifyTwoFactor({
                ...options.fallback,
                fallback: options
            });
        }
        if (!ok) {
            throw new Error(
                `Secondary account ${this.userId}: two-factor authentication cancelled`
            );
        }

        const code =
            options.mode === 'otp'
                ? `${value.slice(0, 4)}-${value.slice(4)}`
                : value.trim();
        if (this._destroyed) throw new Error('Account session closed');
        const verification = await this._requestRaw(options.endpoint, {
            method: 'POST',
            params: { code }
        });
        if (verification?.verified !== true)
            throw new Error('Two-factor verification failed');
    }

    // ── DB helpers ────────────────────────────────────────────────────────────

    _writeGPS(userId, displayName, location, worldName, previousLocation, groupName) {
        const p = this.userPrefix;
        this._writeFeed(
            `INSERT OR IGNORE INTO ${p}_feed_gps (created_at, user_id, display_name, location, world_name, previous_location, time, group_name) VALUES (@ca, @uid, @dn, @loc, @wn, @pl, @t, @gn)`,
            {
                '@ca': nowIso(),
                '@uid': userId,
                '@dn': displayName,
                '@loc': location || '',
                '@wn': worldName || '',
                '@pl': previousLocation || '',
                '@t': 0,
                '@gn': groupName || ''
            }
        );
    }

    _writeOnlineOffline(userId, displayName, type, location, worldName, groupName) {
        const p = this.userPrefix;
        this._writeFeed(
            `INSERT OR IGNORE INTO ${p}_feed_online_offline (created_at, user_id, display_name, type, location, world_name, time, group_name) VALUES (@ca, @uid, @dn, @t, @loc, @wn, @tm, @gn)`,
            {
                '@ca': nowIso(),
                '@uid': userId,
                '@dn': displayName,
                '@t': type,
                '@loc': location || '',
                '@wn': worldName || '',
                '@tm': 0,
                '@gn': groupName || ''
            }
        );
    }

    _writeFeed(sql, params) {
        if (this._destroyed) return;
        this._sqlite.executeNonQuery(sql, params).then((changes) => {
            if (!this._destroyed && Number(changes) > 0) this._feedRevision.value++;
        }).catch((error) => console.warn('[AccountSession] Feed write failed', error));
    }

    // ── Friends loading ────────────────────────────────────────────────────────

    refreshFriends() {
        return this._loadFriends();
    }

    async _loadFriends() {
        if (this._friendChanges) return;
        const changes = new Set();
        this._friendChanges = changes;
        try {
            const snapshot = new Map();
            const pageSize = 100;
            for (const state of ['online', 'offline']) {
                const seen = new Set();
                for (let offset = 0; ; offset += pageSize) {
                    const users = await this._requestRaw('auth/user/friends', {
                        params: { n: pageSize, offset, ...(state === 'offline' ? { offline: true } : {}) }
                    });
                    if (!Array.isArray(users)) throw new Error('Invalid secondary friends response');
                    const previousSize = seen.size;
                    for (const user of users) {
                        if (!user?.id) continue;
                        seen.add(user.id);
                        if (!snapshot.has(user.id)) snapshot.set(user.id, { user, state });
                    }
                    if (users.length < pageSize) break;
                    if (previousSize === seen.size) throw new Error('Secondary friends pagination did not advance');
                }
            }
            this._checkOpen();
            for (const [id, { user, state }] of snapshot) {
                if (!changes.has(id)) this._applyFriendUser(user, state);
            }
            for (const id of this.friendsCache.keys()) {
                if (!snapshot.has(id) && !changes.has(id)) this.friendsCache.delete(id);
            }
        } finally {
            this._friendChanges = null;
        }
    }

    _applyFriendUser(user, defaultState, locationObservedAt) {
        if (!user || !user.id) return;
        const existing = this.friendsCache.get(user.id);
        const state = user.state || defaultState || existing?.state || 'offline';
        if (existing) {
            if (typeof user.location === 'string' && user.location !== existing.ref.location) {
                existing.ref.$location_at = locationObservedAt;
                if (parseLocation(user.location).worldId !== parseLocation(existing.ref.location).worldId) {
                    existing.ref.worldName = '';
                }
            }
            Object.assign(existing.ref, user);
            if (user.displayName) existing.name = user.displayName;
            existing.state = state;
        } else {
            this.friendsCache.set(user.id, {
                id: user.id,
                name: user.displayName,
                state,
                ref: reactive({ ...user, $location_at: locationObservedAt }),
                $accountId: this.userId,
                $accountIds: [this.userId],
                isVIP: false,
                memo: '',
                pendingOffline: false,
                $nickName: ''
            });
        }
    }

    // ── WebSocket ─────────────────────────────────────────────────────────────

    _connectWS() {
        if (this._ws !== null || this._destroyed) return;

        this._requestRaw('auth').then((authData) => {
            if (this._destroyed) return;
            if (!authData?.token) {
                this._scheduleReconnect();
                return;
            }
            const wsBase = this._wsEndpoint || AppDebug.websocketDomain;
            const socket = new WebSocket(`${wsBase}/?auth=${authData.token}`);
            socket.onopen = () => {
                if (AppDebug.debugWebSocket) {
                    console.log(`[WS:secondary:${this.userId}] connected`);
                }
            };
            socket.onclose = () => {
                if (this._ws !== socket) return;
                this._ws = null;
                this._scheduleReconnect();
            };
            socket.onerror = () => socket.close();
            socket.onmessage = ({ data }) => {
                if (this._ws !== socket || this._destroyed) return;
                try {
                    let json;
                    try {
                        json = JSON.parse(data);
                        json.content = JSON.parse(json.content);
                    } catch { /* ignore */ }
                    if (json) {
                        this._handleWsMessage(json);
                    }
                } catch (e) {
                    console.error(`[WS:secondary:${this.userId}]`, e);
                }
            };
            this._ws = socket;
        }).catch((e) => {
            if (!this._destroyed) {
                console.warn(`[AccountSession:${this.userId}] WS auth failed`, e);
                this._scheduleReconnect();
            }
        });
    }

    _scheduleReconnect() {
        if (this._destroyed || this._reconnectTimer !== null) return;
        this._reconnectTimer = workerTimers.setTimeout(() => {
            this._reconnectTimer = null;
            this._connectWS();
        }, 10000);
    }

    _handleWsMessage({ type, content }) {
        if (!content || typeof type !== 'string' || this._destroyed) return;
        const friendId = content.userId || content.user?.id;
        if (type.startsWith('friend-') && friendId) this._friendChanges?.add(friendId);

        switch (type) {
            case 'friend-online': {
                const user = {
                    ...content.user,
                    id: friendId,
                    platform: content.platform || content.user?.platform,
                    state: 'online',
                    location: content.location ?? content.user?.location ?? ''
                };
                const prev = this.friendsCache.get(user.id);
                const prevLoc = prev?.ref?.location || '';
                this._applyFriendUser(user, 'online', isDetailedLoc(user.location) ? Date.now() : undefined);
                if (isDetailedLoc(user.location) && user.location !== prevLoc) {
                    this._writeGPS(user.id, user.displayName, user.location, '', prevLoc, '');
                }
                this._writeOnlineOffline(user.id, user.displayName || '', 'Online', user.location, '', '');
                break;
            }
            case 'friend-active': {
                const user = {
                    ...content.user,
                    id: friendId,
                    platform: content.platform || content.user?.platform,
                    state: 'active',
                    location: 'offline'
                };
                this._applyFriendUser(user, 'active');
                break;
            }
            case 'friend-offline': {
                const ctx = this.friendsCache.get(friendId);
                if (ctx) {
                    const prevLoc = ctx.ref?.location || '';
                    ctx.state = 'offline';
                    ctx.ref.location = 'offline';
                    this._writeOnlineOffline(friendId, ctx.ref?.displayName || '', 'Offline', prevLoc, '', '');
                }
                break;
            }
            case 'friend-update': {
                if (content.user) {
                    this._applyFriendUser(content.user, undefined);
                }
                break;
            }
            case 'friend-add':
                if (content.user) this._applyFriendUser(content.user, undefined);
                break;
            case 'friend-delete':
                this.friendsCache.delete(friendId);
                break;
            case 'friend-location': {
                const location = content.location ?? content.user?.location ?? '';
                const user = {
                    ...content.user,
                    id: friendId,
                    location,
                    state: 'online',
                    worldId: parseLocation(location).worldId
                };
                const prev = this.friendsCache.get(user.id);
                const prevLoc = prev?.ref?.location || '';
                this._applyFriendUser(user, 'online', isDetailedLoc(user.location) ? Date.now() : undefined);
                if (isDetailedLoc(user.location) && user.location !== prevLoc) {
                    this._writeGPS(user.id, user.displayName || user.id, user.location, '', prevLoc, '');
                }
                break;
            }
            case 'user-update': {
                if (content.user?.id === this.userId) {
                    Object.assign(this.userInfo, content.user);
                }
                break;
            }
            default:
                break;
        }
    }

    // ── Polling ───────────────────────────────────────────────────────────────

    _startPolling() {
        if (this._pollTimer !== null) return;
        // Poll friends list every 5 minutes
        this._pollTimer = workerTimers.setInterval(() => {
            if (!this._destroyed) {
                this._loadFriends().catch((error) => {
                    if (!this._destroyed) console.warn('[AccountSession] Friends refresh failed', error);
                });
            }
        }, 5 * 60 * 1000);
    }
}
