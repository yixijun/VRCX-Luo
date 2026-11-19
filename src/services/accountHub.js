/** Registry of authenticated sessions and the selected friends/Feed scope. */
import { markRaw, reactive } from 'vue';
import { AccountSession, computeUserPrefix } from './accountSession.js';

const colors = [
    '#4ade80',
    '#60a5fa',
    '#fb923c',
    '#f472b6',
    '#a78bfa',
    '#34d399',
    '#fbbf24',
    '#f87171'
];

/** @typedef {{ userId: string, userPrefix: string, userInfo: { id: string, displayName: string }, label: string, friendsCache: Map<string, object> }} PrimarySession */
const state = reactive({
    /** @type {Map<string, PrimarySession | AccountSession>} */
    sessions: new Map(),
    primaryId: '',
    viewMode: 'primary',
    accountColors: new Map(),
    colorIndex: 0
});

/** @type {Map<string, { session: AccountSession, result: Promise<void> }>} */
const pending = new Map();

function register(session) {
    state.sessions.set(session.userId, session);
    state.accountColors.set(
        session.userId,
        colors[state.colorIndex++ % colors.length]
    );
}

export const accountHub = {
    get sessions() {
        return state.sessions;
    },
    get primaryId() {
        return state.primaryId;
    },
    get primarySession() {
        return state.sessions.get(state.primaryId);
    },
    get viewMode() {
        return state.viewMode;
    },
    get isMergedView() {
        return state.viewMode === 'merged';
    },
    get allSessions() {
        return [...state.sessions.values()];
    },
    get primaryPrefix() {
        return this.primarySession?.userPrefix || '';
    },
    get secondarySessions() {
        return this.allSessions.filter(
            (session) => session.userId !== state.primaryId
        );
    },
    get hasSecondarySessions() {
        return state.sessions.size > (state.primaryId ? 1 : 0);
    },
    get allUserPrefixes() {
        return this.allSessions.map((session) => session.userPrefix);
    },

    get selectedSecondary() {
        if (!state.viewMode.startsWith('account:')) return undefined;
        const session = state.sessions.get(
            state.viewMode.slice('account:'.length)
        );
        return session instanceof AccountSession ? session : undefined;
    },

    get selectedFeedRevision() {
        const sessions = this.isMergedView
            ? this.secondarySessions
            : [this.selectedSecondary];
        return sessions.reduce(
            (revision, session) =>
                revision +
                (session instanceof AccountSession ? session.feedRevision : 0),
            0
        );
    },

    setPrimary(userId, userPrefix) {
        if (state.primaryId === userId) return;
        this.reset();
        state.primaryId = userId;
        register({
            userId,
            userPrefix,
            userInfo: { id: userId, displayName: '' },
            label: '',
            friendsCache: new Map()
        });
    },

    updatePrimaryInfo(userInfo) {
        const session = this.primarySession;
        if (session && userInfo?.id === session.userId) {
            session.userInfo = userInfo;
            session.label = userInfo.displayName;
        }
    },

    async addSession(savedEntry, resolvePassword) {
        if (!this.primarySession)
            throw new Error('Primary account is required');
        const userId = savedEntry?.user?.id;
        const prefix = computeUserPrefix(userId);
        if (state.sessions.has(userId)) return;
        const existing = pending.get(userId);
        if (existing) return existing.result;

        const current = [
            ...this.allSessions,
            ...[...pending.values()].map(({ session }) => session)
        ];
        if (
            current.some(
                (session) =>
                    session.userPrefix.toLowerCase() === prefix.toLowerCase()
            )
        ) {
            throw new Error('Account database prefix is already in use');
        }

        const session = markRaw(new AccountSession(userId));
        const result = Promise.resolve().then(async () => {
            try {
                if (pending.get(userId)?.session !== session)
                    throw new Error('Account session closed');
                await session.login(savedEntry, resolvePassword);
                if (pending.get(userId)?.session !== session)
                    throw new Error('Account session closed');
                register(session);
            } catch (error) {
                await session.destroy();
                throw error;
            } finally {
                if (pending.get(userId)?.session === session)
                    pending.delete(userId);
            }
        });
        pending.set(userId, { session, result });
        return result;
    },

    removeSession(userId) {
        if (userId === state.primaryId) return;
        const opening = pending.get(userId);
        pending.delete(userId);
        if (opening) void opening.session.destroy();
        const session = state.sessions.get(userId);
        if (session instanceof AccountSession) void session.destroy();
        state.sessions.delete(userId);
        state.accountColors.delete(userId);
        if (
            state.viewMode === `account:${userId}` ||
            (this.isMergedView && !this.hasSecondarySessions)
        ) {
            this.switchToPrimary();
        }
    },

    removeAllSessions() {
        for (const id of [...pending.keys(), ...state.sessions.keys()])
            this.removeSession(id);
    },

    switchToMerged() {
        if (this.hasSecondarySessions) state.viewMode = 'merged';
    },

    switchToAccount(userId) {
        if (!userId || userId === state.primaryId) {
            this.switchToPrimary();
        } else if (state.sessions.get(userId) instanceof AccountSession) {
            state.viewMode = `account:${userId}`;
        }
    },

    switchToPrimary() {
        state.viewMode = 'primary';
    },

    getAccountColor(userId) {
        return state.accountColors.get(userId) || '#888888';
    },

    reset() {
        this.removeAllSessions();
        state.sessions.clear();
        state.primaryId = '';
        state.viewMode = 'primary';
        state.accountColors.clear();
        state.colorIndex = 0;
    }
};
