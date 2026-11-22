import { ref, shallowRef, watch } from 'vue';
import { defineStore } from 'pinia';
import { database } from '../services/database';
import { primaryFeedRevision } from '../services/database/feed.js';
import { useFriendStore } from './friend';
import { useVrcxStore } from './vrcx';
import { watchState } from '../services/watchState';
import { accountHub } from '../services/accountHub.js';
import { lookupAggregatedFeed } from '../services/aggregatedView.js';
import configRepository from '../services/config';
export const useFeedStore = defineStore('Feed', () => {
    const friendStore = useFriendStore();
    const vrcxStore = useVrcxStore();

    const feedTableData = shallowRef([]);
    let lookupVersion = 0;
    let automaticRefreshPending = false;
    let automaticRefreshRunning = false;
    const feedTable = ref({
        search: '',
        dateFrom: '',
        dateTo: '',
        vip: false,
        loading: false,
        filter: [],
        pageSize: 20,
        pageSizeLinked: true
    });

    watch(
        () => watchState.isLoggedIn,
        (isLoggedIn) => {
            lookupVersion++;
            automaticRefreshPending = false;
            feedTableData.value = [];
            feedTable.value.loading = false;
            if (isLoggedIn) {
                initFeedTable();
            }
        },
        { flush: 'sync' }
    );

    watch(
        [
            () => accountHub.viewMode,
            () => accountHub.isMergedView ? accountHub.allSessions.map((session) => session.databaseScope).join(',') : ''
        ],
        () => {
            lookupVersion++;
            automaticRefreshPending = false;
            if (watchState.isLoggedIn) {
                feedTableData.value = [];
                initFeedTable();
            }
        },
        { flush: 'sync' }
    );

    watch(primaryFeedRevision, () => {
        if (accountHub.viewMode === 'primary' || accountHub.isMergedView) requestFeedRefresh();
    });
    watch(() => accountHub.selectedFeedRevision, () => {
        if (accountHub.viewMode !== 'primary') requestFeedRefresh();
    });

    watch(
        () => watchState.isFavoritesLoaded,
        (isFavoritesLoaded) => {
            if (isFavoritesLoaded && feedTable.value.vip) {
                feedTableLookup(); // re-apply VIP filter after friends are loaded
            }
        }
    );

    async function init() {
        feedTable.value.filter = JSON.parse(
            await configRepository.getString('VRCX_feedTableFilters', '[]')
        );
        feedTable.value.vip = await configRepository.getBool(
            'VRCX_feedTableVIPFilter',
            false
        );
    }

    init();

    function feedSearch(row) {
        const value = feedTable.value.search.trim().toUpperCase();
        if (!value) {
            return true;
        }
        if (
            (value.startsWith('wrld_') || value.startsWith('grp_')) &&
            String(row.location).toUpperCase().includes(value)
        ) {
            return true;
        }
        switch (row.type) {
            case 'GPS':
                if (String(row.displayName).toUpperCase().includes(value)) {
                    return true;
                }
                if (String(row.worldName).toUpperCase().includes(value)) {
                    return true;
                }
                return false;
            case 'Online':
                if (String(row.displayName).toUpperCase().includes(value)) {
                    return true;
                }
                if (String(row.worldName).toUpperCase().includes(value)) {
                    return true;
                }
                return false;
            case 'Offline':
                if (String(row.displayName).toUpperCase().includes(value)) {
                    return true;
                }
                if (String(row.worldName).toUpperCase().includes(value)) {
                    return true;
                }
                return false;
            case 'Status':
                if (String(row.displayName).toUpperCase().includes(value)) {
                    return true;
                }
                if (String(row.status).toUpperCase().includes(value)) {
                    return true;
                }
                if (
                    String(row.statusDescription).toUpperCase().includes(value)
                ) {
                    return true;
                }
                return false;
            case 'Avatar':
                if (String(row.displayName).toUpperCase().includes(value)) {
                    return true;
                }
                if (String(row.avatarName).toUpperCase().includes(value)) {
                    return true;
                }
                return false;
            case 'Bio':
                if (String(row.displayName).toUpperCase().includes(value)) {
                    return true;
                }
                if (String(row.bio).toUpperCase().includes(value)) {
                    return true;
                }
                if (String(row.previousBio).toUpperCase().includes(value)) {
                    return true;
                }
                if (
                    row.bioLinks?.some((link) =>
                        String(link).toUpperCase().includes(value)
                    )
                ) {
                    return true;
                }
                return false;
        }
        return true;
    }

    async function loadFeed(persistFilters, background = false) {
        const version = ++lookupVersion;
        const secondary = accountHub.selectedSecondary;
        const accounts = secondary ? [secondary]
            : accountHub.isMergedView ? accountHub.allSessions : [];
        const search = feedTable.value.search.trim();
        const { dateFrom, dateTo, vip, filter } = feedTable.value;
        if (!background) feedTable.value.loading = true;
        try {
            if (persistFilters) {
                await configRepository.setString('VRCX_feedTableFilters', JSON.stringify(filter));
                await configRepository.setBool('VRCX_feedTableVIPFilter', vip);
            }
            if (version !== lookupVersion) return;

            let rows;
            if (accounts.length) {
                rows = await lookupAggregatedFeed(
                    accounts,
                    filter,
                    search || dateFrom || dateTo ? vrcxStore.searchLimit : vrcxStore.maxTableSize,
                    { search, dateFrom, dateTo }
                );
            } else if (accountHub.viewMode === 'primary') {
                const vipList = vip ? Array.from(friendStore.localFavoriteFriends.values()) : [];
                rows =
                    search || dateFrom || dateTo
                        ? await database.searchFeedDatabase(
                              search,
                              filter,
                              vipList,
                              vrcxStore.searchLimit,
                              dateFrom,
                              dateTo
                          )
                        : await database.lookupFeedDatabase(
                              filter,
                              vipList
                          );
            } else {
                rows = [];
            }
            if (version === lookupVersion) feedTableData.value = rows;
        } finally {
            if (!background && version === lookupVersion) {
                feedTable.value.loading = false;
                void flushFeedRefresh();
            }
        }
    }

    async function flushFeedRefresh() {
        if (automaticRefreshRunning || !automaticRefreshPending || feedTable.value.loading) return;
        automaticRefreshRunning = true;
        try {
            while (automaticRefreshPending && watchState.isLoggedIn && !feedTable.value.loading) {
                automaticRefreshPending = false;
                try {
                    await loadFeed(false, true);
                } catch (error) {
                    console.error('[Feed] Failed to refresh activity', error);
                }
            }
        } finally {
            automaticRefreshRunning = false;
        }
    }

    function requestFeedRefresh() {
        if (!watchState.isLoggedIn) return;
        automaticRefreshPending = true;
        void flushFeedRefresh();
    }

    function feedTableLookup() {
        return loadFeed(true);
    }

    /**
     * Displays an entry without a pending write, or handles a pending write error.
     * Does NOT trigger notifications or shared feed — that is the caller's responsibility.
     * @param {object} feed The feed entry to add.
     * @param {Promise<unknown>} [persistence] Pending write for a new entry.
     */
    function addFeedEntry(feed, persistence) {
        if (persistence) {
            void persistence.catch((error) => console.error('[Feed] Failed to save activity', error));
            return; // The committed write refreshes the account's feed.
        }
        if (!watchState.isLoggedIn || accountHub.viewMode !== 'primary') return;
        if (
            feedTable.value.filter.length > 0 &&
            !feedTable.value.filter.includes(feed.type)
        ) {
            return;
        }
        if (
            feedTable.value.vip &&
            !friendStore.localFavoriteFriends.has(feed.userId)
        ) {
            return;
        }
        if (!feedSearch(feed)) {
            return;
        }
        if (
            feedTable.value.dateFrom &&
            feed.created_at < feedTable.value.dateFrom
        ) {
            return;
        }
        if (
            feedTable.value.dateTo &&
            feed.created_at > feedTable.value.dateTo
        ) {
            return;
        }
        feedTableData.value = [feed, ...feedTableData.value];
        sweepFeed();
    }

    function sweepFeed() {
        const j = feedTableData.value.length;
        if (j > vrcxStore.maxTableSize + 50) {
            feedTableData.value = feedTableData.value.slice(0, -50);
        }
    }

    function initFeedTable() {
        return loadFeed(false).catch((error) => console.error('[Feed] Failed to load account data', error));
    }

    return {
        feedTable,
        feedTableData,
        initFeedTable,
        feedTableLookup,
        addFeedEntry
    };
});
