import { computed, ref } from 'vue';
import { storeToRefs } from 'pinia';
import { replaceBioSymbols } from '../../../shared/utils';
import { useAuthStore, useWorldStore } from '../../../stores';
import { worldRequest } from '../../../api';

const pageSize = 24;
const platforms = ['standalonewindows', 'android', 'ios'];
const searchSorts = ['relevance', 'popularity', 'updated'];
/** @typedef {Parameters<typeof worldRequest.getWorlds>[0]} WorldListParams */
/** @type {Record<string, Partial<WorldListParams>>} */
const categoryOptions = {
    featured: { sort: 'order', featured: true },
    trending: { sort: 'popularity', featured: false },
    updated: { sort: 'updated' },
    created: { sort: 'created' },
    publication: { sort: 'publicationDate' },
    shuffle: { sort: 'shuffle' },
    labs: { sort: 'labsPublicationDate' },
    heat: { sort: 'heat', featured: false }
};
const categoryEndpoints = {
    active: 'active',
    recent: 'recent',
    favorite: 'favorites'
};
const worldIdPattern = /^wrld_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function extractWorldId(input) {
    if (worldIdPattern.test(input)) return input.toLowerCase();
    if (!URL.canParse(input)) return '';
    const url = new URL(input);
    if (
        url.protocol !== 'https:' ||
        !['vrchat.com', 'www.vrchat.com'].includes(url.hostname)
    )
        return '';
    const pathId = /^\/home\/world\/([^/]+)/.exec(url.pathname)?.[1];
    const id =
        pathId ??
        (url.pathname === '/home/launch'
            ? url.searchParams.get('worldId')
            : '');
    return id && worldIdPattern.test(id) ? id.toLowerCase() : '';
}

function normalizeTags(input) {
    return [
        ...new Set(
            input
                .split(/[,，、;；\n]+/)
                .map((tag) => tag.trim().toLowerCase())
                .filter(Boolean)
                .map((tag) =>
                    /^(author_tag_|system_|admin_|content_)/.test(tag)
                        ? tag
                        : `author_tag_${tag}`
                )
                .filter((tag) => tag !== 'author_tag_')
        )
    ].join(',');
}

function categoryIncludesLabs(row) {
    return (
        row?.sortHeading === 'labs' ||
        row?.tag?.split(',').some((tag) => tag.trim() === 'system_labs')
    );
}

export function useSearchWorld() {
    const { cachedWorlds } = useWorldStore();
    const { cachedConfig } = storeToRefs(useAuthStore());
    const searchWorldText = ref('');
    const searchWorldLabs = ref(false);
    const searchWorldTags = ref('');
    const searchWorldSort = ref(
        /** @type {WorldListParams['sort']} */ ('relevance')
    );
    const searchWorldPlatform = ref('all');
    const searchWorldCategoryIndex = ref(null);
    const searchWorldParams = ref(
        /** @type {{ n?: number, offset?: number, worldId?: string, search?: string, [key: string]: any }} */ ({})
    );
    const searchWorldResults = ref([]);
    const isSearchWorldLoading = ref(false);
    const hasMoreWorldResults = ref(false);
    const searchWorldError = ref(false);
    const worldSearchVersion = ref(0);
    const worldCategories = computed(
        () =>
            /** @type {Partial<import('../../../types/api/auth').ConfigResponse>} */ (
                cachedConfig.value
            )?.dynamicWorldRows ?? []
    );
    const selectedWorldCategory = computed(() =>
        worldCategories.value.find(
            (row) => row.index === searchWorldCategoryIndex.value
        )
    );
    const worldCategoryIncludesLabs = computed(() =>
        Boolean(categoryIncludesLabs(selectedWorldCategory.value))
    );
    let appliedSearch;
    let requestKey = '';
    let activeRequest = null;

    function submitWorldSearch() {
        return startSearch(
            undefined,
            searchWorldText.value,
            searchWorldTags.value
        );
    }

    function handleSearchWorldCategorySelect(index) {
        const row = worldCategories.value.find(
            (entry) => entry.index === index
        );
        if (!row) return submitWorldSearch();
        searchWorldTags.value = '';
        return startSearch(row, '', '');
    }

    function refreshWorldSearch() {
        if (!appliedSearch) return submitWorldSearch();
        if (searchWorldParams.value.worldId) return;
        return startSearch(
            appliedSearch.row,
            appliedSearch.text,
            appliedSearch.tags
        );
    }

    function startSearch(row, text, tags) {
        const query = text.trim();
        const worldId = row ? '' : extractWorldId(query);
        const option = categoryEndpoints[row?.sortHeading] ?? '';
        const params = worldId
            ? { worldId }
            : createListParams(row, query, tags, option);
        const key = JSON.stringify([row?.index, option, params]);
        if (
            activeRequest?.generation === worldSearchVersion.value &&
            activeRequest.offset === 0 &&
            requestKey === key
        ) {
            return;
        }

        appliedSearch = { row, text: query, tags, option };
        requestKey = key;
        worldSearchVersion.value++;
        searchWorldCategoryIndex.value = row?.index ?? null;
        searchWorldParams.value = params;
        searchWorldResults.value = [];
        hasMoreWorldResults.value = false;
        return loadPage(0);
    }

    function createListParams(row, query, tags, option) {
        const platform =
            searchWorldPlatform.value === 'all'
                ? row?.platform
                : searchWorldPlatform.value;
        /** @type {WorldListParams} */
        const params = {
            n: pageSize,
            offset: 0,
            order: row?.sortOrder === 'ascending' ? 'ascending' : 'descending',
            ...(option
                ? {}
                : (categoryOptions[row?.sortHeading] ?? {
                      sort: row ? 'relevance' : searchWorldSort.value
                  }))
        };
        if (!row) params.search = replaceBioSymbols(query);
        if (row?.sortOwnership === 'mine') {
            params.user = 'me';
            params.releaseStatus = 'all';
        }
        if (platforms.includes(platform)) params.platform = platform;
        const tag =
            normalizeTags(tags) ||
            row?.tag ||
            (row?.sortHeading === 'labs' ? 'system_labs' : '');
        const includeLabs = searchWorldLabs.value || categoryIncludesLabs(row);
        if (tag) {
            params.tag = tag;
            // VRChat matches any included tag. Approval must not broaden tag searches.
            if (!includeLabs) params.notag = 'system_labs';
        } else if (!includeLabs) {
            params.tag = 'system_approved';
        }
        return params;
    }

    async function loadPage(offset) {
        const generation = worldSearchVersion.value;
        if (!appliedSearch || activeRequest?.generation === generation) return;
        const request = { generation, offset };
        activeRequest = request;
        const { worldId } = searchWorldParams.value;
        const params = /** @type {WorldListParams} */ ({
            ...searchWorldParams.value,
            offset
        });
        if (!worldId) searchWorldParams.value = params;
        isSearchWorldLoading.value = true;
        searchWorldError.value = false;
        try {
            const results = worldId
                ? await worldRequest
                      .getWorld({ worldId })
                      .then(({ ref, json }) => [ref ?? json])
                : await worldRequest
                      .getWorlds(params, appliedSearch.option)
                      .then(({ json }) => json);
            if (generation !== worldSearchVersion.value) return;

            const existing = offset ? searchWorldResults.value : [];
            const worlds = new Map(existing.map((world) => [world.id, world]));
            for (const item of results) {
                if (!item?.id) continue;
                const world = cachedWorlds.get(item.id) ?? item;
                if (world.name) worlds.set(world.id, { ...world });
            }
            searchWorldResults.value = [...worlds.values()];
            hasMoreWorldResults.value =
                !worldId &&
                results.length >= params.n &&
                worlds.size > existing.length;
        } catch {
            if (generation === worldSearchVersion.value)
                searchWorldError.value = true;
        } finally {
            if (activeRequest === request) {
                activeRequest = null;
                isSearchWorldLoading.value = false;
            }
        }
    }

    function moreSearchWorld() {
        if (!hasMoreWorldResults.value || searchWorldError.value) return;
        const { n, offset } = searchWorldParams.value;
        return loadPage(offset + n);
    }

    function retryWorldSearch() {
        if (searchWorldError.value)
            return loadPage(searchWorldParams.value.offset ?? 0);
    }

    function clearWorldSearch() {
        worldSearchVersion.value++;
        activeRequest = null;
        appliedSearch = undefined;
        requestKey = '';
        searchWorldText.value = '';
        searchWorldLabs.value = false;
        searchWorldTags.value = '';
        searchWorldSort.value = 'relevance';
        searchWorldPlatform.value = 'all';
        searchWorldParams.value = {};
        searchWorldCategoryIndex.value = null;
        searchWorldResults.value = [];
        hasMoreWorldResults.value = false;
        searchWorldError.value = false;
        isSearchWorldLoading.value = false;
    }

    return {
        searchWorldText,
        searchWorldLabs,
        searchWorldTags,
        searchWorldSort,
        searchWorldPlatform,
        searchWorldParams,
        searchWorldCategoryIndex,
        searchWorldResults,
        isSearchWorldLoading,
        hasMoreWorldResults,
        searchWorldError,
        worldSearchVersion,
        worldCategories,
        selectedWorldCategory,
        worldCategoryIncludesLabs,
        searchSorts,
        platforms,
        submitWorldSearch,
        refreshWorldSearch,
        moreSearchWorld,
        retryWorldSearch,
        handleSearchWorldCategorySelect,
        clearWorldSearch
    };
}
