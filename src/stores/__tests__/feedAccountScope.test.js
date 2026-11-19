import { createPinia, setActivePinia } from 'pinia';
import { reactive } from 'vue';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ primaryFeed: vi.fn(), scopedFeed: vi.fn() }));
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
    database: { lookupFeedDatabase: mocks.primaryFeed }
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

describe('Feed account scope', () => {
    let pinia;
    beforeEach(() => {
        vi.resetAllMocks();
        hub.viewMode = 'primary';
        hub.selectedSecondary = undefined;
        authState.isLoggedIn = false;
        pinia = createPinia();
        setActivePinia(pinia);
    });

    afterEach(() => useFeedStore(pinia).$dispose());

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
