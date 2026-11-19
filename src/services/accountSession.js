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
 *   $accountIds?: string[],
 *   isVIP?: boolean,
 *   memo?: string,
 *   pendingOffline?: boolean,
 *   $nickName?: string
 * }} SecondaryFriendContext
 */

function isDetailedLoc(loc) {
    return loc && loc !== 'private' && !(typeof loc === 'string' && loc.startsWith('offline')) && loc !== ':';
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
        this.userInfo = reactive({ id: userId, displayName: '' });
        this.label = '?';
        /** @type {Map<string, SecondaryFriendContext>} */
        this.friendsCache = reactive(new Map());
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
        this._sqlite = (await import('./sqlite.js')).default;
        this._checkOpen();
        await this._initTables();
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
        this._cleanup = this._clientReady
            ? this._clientReady.catch(() => {}).then(() => webApiService.destroySecondaryClient(this._clientId))
                  .catch((error) => console.warn('[AccountSession] Client cleanup failed', error))
            : Promise.resolve();
        return this._cleanup;
    }

    // ── HTTP helpers ──────────────────────────────────────────────────────────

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

    async _initTables() {
        const p = this.userPrefix;
        const sqliteService = this._sqlite;
        await sqliteService.executeNonQuery(
            `CREATE TABLE IF NOT EXISTS ${p}_feed_gps (id INTEGER PRIMARY KEY, created_at TEXT, user_id TEXT, display_name TEXT, location TEXT, world_name TEXT, previous_location TEXT, time INTEGER, group_name TEXT)`
        );
        await sqliteService.executeNonQuery(
            `CREATE TABLE IF NOT EXISTS ${p}_feed_status (id INTEGER PRIMARY KEY, created_at TEXT, user_id TEXT, display_name TEXT, status TEXT, status_description TEXT, previous_status TEXT, previous_status_description TEXT)`
        );
        await sqliteService.executeNonQuery(
            `CREATE TABLE IF NOT EXISTS ${p}_feed_bio (id INTEGER PRIMARY KEY, created_at TEXT, user_id TEXT, display_name TEXT, bio TEXT, previous_bio TEXT)`
        );
        await sqliteService.executeNonQuery(
            `CREATE TABLE IF NOT EXISTS ${p}_feed_avatar (id INTEGER PRIMARY KEY, created_at TEXT, user_id TEXT, display_name TEXT, owner_id TEXT, avatar_name TEXT, current_avatar_image_url TEXT, current_avatar_thumbnail_image_url TEXT, previous_current_avatar_image_url TEXT, previous_current_avatar_thumbnail_image_url TEXT)`
        );
        await sqliteService.executeNonQuery(
            `CREATE TABLE IF NOT EXISTS ${p}_feed_online_offline (id INTEGER PRIMARY KEY, created_at TEXT, user_id TEXT, display_name TEXT, type TEXT, location TEXT, world_name TEXT, time INTEGER, group_name TEXT)`
        );
        await sqliteService.executeNonQuery(
            `CREATE INDEX IF NOT EXISTS ${p}_feed_online_offline_user_created_idx ON ${p}_feed_online_offline (user_id, created_at)`
        );
        await sqliteService.executeNonQuery(
            `CREATE TABLE IF NOT EXISTS ${p}_friend_log_current (user_id TEXT PRIMARY KEY, display_name TEXT, trust_level TEXT, friend_number INTEGER)`
        );
        await sqliteService.executeNonQuery(
            `CREATE TABLE IF NOT EXISTS ${p}_notifications (id TEXT PRIMARY KEY, created_at TEXT, type TEXT, sender_user_id TEXT, sender_username TEXT, receiver_user_id TEXT, message TEXT, world_id TEXT, world_name TEXT, image_url TEXT, invite_message TEXT, request_message TEXT, response_message TEXT, expired INTEGER)`
        );
    }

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

    _applyFriendUser(user, defaultState) {
        if (!user || !user.id) return;
        const existing = this.friendsCache.get(user.id);
        const state = user.state || defaultState || existing?.state || 'offline';
        if (existing) {
            Object.assign(existing.ref, user);
            existing.state = state;
        } else {
            this.friendsCache.set(user.id, {
                id: user.id,
                name: user.displayName,
                state,
                ref: reactive({ ...user }),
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
                    id: content.userId,
                    platform: content.platform,
                    state: 'online',
                    location: content.location,
                    ...(content.user || {})
                };
                const prev = this.friendsCache.get(user.id);
                const prevLoc = prev?.ref?.location || '';
                this._applyFriendUser(user, 'online');
                if (isDetailedLoc(user.location)) {
                    this._writeGPS(user.id, user.displayName, user.location, '', prevLoc, '');
                }
                this._writeOnlineOffline(user.id, user.displayName || '', 'Online', user.location, '', '');
                break;
            }
            case 'friend-active': {
                const user = {
                    id: content.userId,
                    platform: content.platform,
                    state: 'active',
                    location: 'offline',
                    ...(content.user || {})
                };
                this._applyFriendUser(user, 'active');
                break;
            }
            case 'friend-offline': {
                const ctx = this.friendsCache.get(content.userId);
                if (ctx) {
                    const prevLoc = ctx.ref?.location || '';
                    ctx.state = 'offline';
                    ctx.ref.location = 'offline';
                    this._writeOnlineOffline(content.userId, ctx.ref?.displayName || '', 'Offline', prevLoc, '', '');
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
                const $loc = parseLocation(content.location);
                const user = {
                    id: content.userId,
                    location: content.location,
                    worldId: $loc.worldId,
                    ...(content.user || {})
                };
                const prev = this.friendsCache.get(user.id);
                const prevLoc = prev?.ref?.location || '';
                this._applyFriendUser(user, 'online');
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

// ── Helpers ────────────────────────────────────────────────────────────────────

export function computeUserPrefix(userId) {
    if (typeof userId !== 'string' || !/^[a-z0-9_-]+$/i.test(userId)) {
        throw new Error('Invalid account ID');
    }
    let prefix = userId.replaceAll('-', '').replaceAll('_', '');
    if (!prefix) throw new Error('Invalid account database prefix');
    if (/^\d/.test(prefix)) {
        prefix = '_' + prefix;
    }
    return prefix;
}
