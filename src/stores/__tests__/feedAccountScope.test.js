import { createPinia, setActivePinia } from 'pinia';
import { flushPromises } from '@vue/test-utils';
import { reactive } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ primaryFeed: vi.fn(), scopedFeed: vi.fn(), insertFeed: vi.fn() }));
const hub = reactive({
    viewMode: 'primary',
    isMergedView: false,
    allSessions: [],
    selectedSecondary: undefined,
    selectedFeedRevision: 0
});
const authState = reactive({ isLoggedIn: false, isFavoritesLoaded: false });
const secondary = {
    userId: 'usr_secondary',
    userPrefix: 'usrsecondary',
    databaseScope: 'secondary-file'
};

vi.mock('../../services/accountHub.js', () => ({ accountHub: hub }));
vi.mock('../../services/watchState', () => ({ watchState: authState }));
vi.mock('../../services/aggregatedView.js', () => ({
    lookupAggregatedFeed: mocks.scopedFeed
}));
vi.mock('../../services/database', () => ({
    dbVars: { userPrefix: 'usrprimary' },
    database: { lookupFeedDatabase: mocks.primaryFeed }
}));
vi.mock('../../services/sqlite.js', () => ({
    default: { scope: 'primary-file', executeInsert: mocks.insertFeed }
}));
vi.mock('../../services/config', () => ({
    default: { getString: async () => '[]', getBool: async () => false }
}));
vi.mock('../friend', () => ({
    useFriendStore: () => ({ localFavoriteFriends: new Set() })
}));
vi.mock('../vrcx', () => ({
    useVrcxStore: () => ({ maxTableSize: 500, searchLimit: 100 })
}));

const { useFeedStore } = await import('../feed');
const { feed: feedDatabase } = await import('../../services/database/feed.js');

describe('Feed account scope', () => {
    let pinia;
    beforeEach(() => {
        vi.resetAllMocks();
        hub.viewMode = 'primary';
        hub.isMergedView = false;
        hub.allSessions = [];
        hub.selectedSecondary = undefined;
        hub.selectedFeedRevision = 0;
        authState.isLoggedIn = false;
        pinia = createPinia();
        setActivePinia(pinia);
    });

    afterEach(() => useFeedStore(pinia).$dispose());

    it('refreshes after a database-only write without the user pressing All', async () => {
        const pendingWrite = Promise.withResolvers();
        const status = { type: 'Status', userId: 'primary-friend' };
        const persisted = { ...status, rowId: 1 };
        mocks.primaryFeed.mockResolvedValueOnce([]).mockResolvedValue([persisted]);
        mocks.insertFeed.mockReturnValue(pendingWrite.promise);
        const store = useFeedStore();
        authState.isLoggedIn = true;
        await flushPromises();

        const write = feedDatabase.addStatusToDatabase(status);
        await flushPromises();
        expect(mocks.primaryFeed).toHaveBeenCalledOnce();
        pendingWrite.resolve(1);
        await write;
        await flushPromises();

        expect(mocks.primaryFeed).toHaveBeenCalledTimes(2);
        expect(store.feedTableData).toEqual([persisted]);
    });

    it('keeps a newly persisted primary entry when an older merged lookup finishes late', async () => {
        const oldLookup = Promise.withResolvers();
        const pendingWrite = Promise.withResolvers();
        const live = { type: 'Online', userId: 'primary-friend', $accountId: 'usr_primary' };
        const primary = { userId: 'usr_primary', databaseScope: 'primary-file' };
        mocks.scopedFeed.mockReturnValueOnce(oldLookup.promise).mockResolvedValue([live]);
        mocks.insertFeed.mockReturnValue(pendingWrite.promise);
        hub.allSessions = [primary, secondary];
        hub.isMergedView = true;
        hub.viewMode = 'merged';
        const feed = useFeedStore();
        authState.isLoggedIn = true;

        const write = feedDatabase.addOnlineOfflineToDatabase(live);
        feed.addFeedEntry(live, write);
        await flushPromises();
        expect(mocks.scopedFeed).toHaveBeenCalledTimes(1);
        pendingWrite.resolve(1);
        await write;
        await flushPromises();
        oldLookup.resolve([]);
        await flushPromises();

        expect(mocks.scopedFeed).toHaveBeenCalledTimes(2);
        expect(feed.feedTableData).toEqual([live]);
    });

    it('refreshes the selected secondary account only when its own feed changes', async () => {
        const live = { type: 'Offline', userId: 'secondary-friend', $accountId: secondary.userId };
        hub.selectedSecondary = secondary;
        hub.viewMode = 'account:usr_secondary';
        mocks.scopedFeed.mockResolvedValueOnce([]).mockResolvedValue([live]);
        mocks.insertFeed.mockResolvedValue(1);
        const store = useFeedStore();
        authState.isLoggedIn = true;
        await flushPromises();

        await feedDatabase.addStatusToDatabase({ userId: 'primary-friend' });
        await flushPromises();
        expect(mocks.scopedFeed).toHaveBeenCalledOnce();

        hub.selectedFeedRevision++;
        await flushPromises();
        expect(mocks.scopedFeed).toHaveBeenCalledTimes(2);
        expect(store.feedTableData).toEqual([live]);
    });
    it('only displays the selected account when the primary lookup finishes late', async () => {
        const pending = Promise.withResolvers();
        mocks.primaryFeed.mockReturnValue(pending.promise);
        const secondaryRow = {
            userId: 'friend-of-secondary',
            $accountId: 'usr_secondary'
        };
        mocks.scopedFeed.mockResolvedValue([secondaryRow]);
        const feed = useFeedStore();
        authState.isLoggedIn = true;
        hub.selectedSecondary = secondary;
        hub.viewMode = 'account:usr_secondary';
        expect(mocks.scopedFeed).toHaveBeenCalledWith([secondary], [], 500, {
            search: '',
            dateFrom: '',
            dateTo: ''
        });

        feed.addFeedEntry({ type: 'Online', userId: 'friend-of-primary' });
        pending.resolve([{ userId: 'friend-of-primary' }]);
        await pending.promise;
        expect(feed.feedTableData).toEqual([secondaryRow]);
    });

    it('discards a secondary result from a previous selection of the same view', async () => {
        const old = Promise.withResolvers();
        const primaryRow = { userId: 'friend-of-primary' };
        const currentRow = { userId: 'new-secondary-friend' };
        mocks.primaryFeed.mockResolvedValue([primaryRow]);
        mocks.scopedFeed
            .mockReturnValueOnce(old.promise)
            .mockResolvedValueOnce([currentRow]);
        const feed = useFeedStore();
        authState.isLoggedIn = true;
        hub.selectedSecondary = secondary;
        hub.viewMode = 'account:usr_secondary';
        hub.selectedSecondary = undefined;
        hub.viewMode = 'primary';
        hub.selectedSecondary = secondary;
        hub.viewMode = 'account:usr_secondary';

        old.resolve([{ userId: 'stale-secondary-friend' }]);
        await old.promise;
        expect(feed.feedTableData).toEqual([currentRow]);
        authState.isLoggedIn = false;
        expect(feed.feedTableData).toEqual([]);
    });
});
