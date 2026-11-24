import { beforeEach, describe, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({
    cachedConfig: require('vue').ref({ dynamicWorldRows: [] }),
    cachedWorlds: new Map(),
    replaceBioSymbols: vi.fn((text) => text),
    getWorlds: vi.fn(),
    getWorld: vi.fn()
}));

vi.mock('pinia', () => ({
    storeToRefs: (store) => store
}));

vi.mock('../../../../stores', () => ({
    useAuthStore: () => ({
        cachedConfig: mocks.cachedConfig
    }),
    useWorldStore: () => ({
        cachedWorlds: mocks.cachedWorlds
    })
}));

vi.mock('../../../../shared/utils', () => ({
    replaceBioSymbols: (...args) => mocks.replaceBioSymbols(...args)
}));

vi.mock('../../../../api', () => ({
    worldRequest: {
        getWorlds: (...args) => mocks.getWorlds(...args),
        getWorld: (...args) => mocks.getWorld(...args)
    }
}));

import { useSearchWorld } from '../useSearchWorld';

describe('useSearchWorld', () => {
    beforeEach(() => {
        mocks.cachedConfig.value = { dynamicWorldRows: [] };
        mocks.cachedWorlds.clear();
        mocks.replaceBioSymbols.mockReset();
        mocks.replaceBioSymbols.mockImplementation((text) => text);
        mocks.getWorlds.mockReset();
        mocks.getWorld.mockReset();
    });

    it('creates relevance params and appends system_approved tag', async () => {
        mocks.cachedWorlds.set('wrld_1', { id: 'wrld_1', name: 'World One' });
        mocks.getWorlds.mockResolvedValue({
            json: [{ id: 'wrld_1' }, { id: 'wrld_missing' }]
        });

        const api = useSearchWorld();
        api.searchWorldText.value = '  home world  ';
        await api.submitWorldSearch();

        expect(mocks.getWorlds).toHaveBeenCalledWith(
            {
                n: 24,
                offset: 0,
                sort: 'relevance',
                search: 'home world',
                order: 'descending',
                tag: 'system_approved'
            },
            ''
        );
        expect(api.searchWorldParams.value.search).toBe('home world');
    });

    it('selects category row and uses row sort settings', async () => {
        mocks.cachedConfig.value = {
            dynamicWorldRows: [
                {
                    index: 2,
                    sortHeading: 'featured',
                    sortOrder: 'ascending',
                    platform: 'android',
                    tag: 'party'
                }
            ]
        };
        mocks.getWorlds.mockResolvedValue({ json: [] });

        const api = useSearchWorld();
        await api.handleSearchWorldCategorySelect(2);

        expect(api.searchWorldCategoryIndex.value).toBe(2);
        expect(mocks.getWorlds).toHaveBeenCalledWith(
            {
                n: 24,
                offset: 0,
                sort: 'order',
                featured: true,
                platform: 'android',
                order: 'ascending',
                tag: 'party',
                notag: 'system_labs'
            },
            ''
        );
    });

    it('normalizes custom tags without broadening them to all approved worlds', async () => {
        mocks.getWorlds.mockResolvedValue({ json: [] });
        const api = useSearchWorld();
        api.searchWorldText.value = 'night';
        api.searchWorldTags.value =
            ' Game，author_tag_GAME, chill、content_horror ';
        await api.submitWorldSearch();
        expect(mocks.getWorlds).toHaveBeenLastCalledWith(
            expect.objectContaining({
                search: 'night',
                tag: 'author_tag_game,author_tag_chill,content_horror',
                notag: 'system_labs',
                offset: 0
            }),
            ''
        );
        expect(api.searchWorldParams.value.tag).not.toContain(
            'system_approved'
        );
    });

    it('can search by tags alone, include labs, and keep tags on the next page', async () => {
        mocks.getWorlds.mockResolvedValue({
            json: Array.from({ length: 24 }, (_, id) => ({
                id: `wrld_${id}`,
                name: `World ${id}`
            }))
        });
        const api = useSearchWorld();
        api.searchWorldTags.value = 'sleep';
        api.searchWorldLabs.value = true;
        await api.submitWorldSearch();
        expect(api.searchWorldParams.value.search).toBe('');
        expect(api.searchWorldParams.value).not.toHaveProperty('notag');
        await api.moreSearchWorld();
        expect(mocks.getWorlds).toHaveBeenLastCalledWith(
            expect.objectContaining({ offset: 24, tag: 'author_tag_sleep' }),
            ''
        );
    });

    it('resets tag input for category browsing and clears all filters on clear', async () => {
        mocks.cachedConfig.value = {
            dynamicWorldRows: [
                { index: 2, sortHeading: 'labs', tag: 'system_labs' }
            ]
        };
        mocks.getWorlds.mockResolvedValue({ json: [] });
        const api = useSearchWorld();
        api.searchWorldTags.value = 'game';
        await api.handleSearchWorldCategorySelect(2);
        expect(api.searchWorldTags.value).toBe('');
        expect(api.worldCategoryIncludesLabs.value).toBe(true);
        expect(api.searchWorldLabs.value).toBe(false);
        expect(api.searchWorldParams.value.tag).toBe('system_labs');
        expect(api.searchWorldParams.value).not.toHaveProperty('notag');
        api.searchWorldTags.value = 'chill';
        await api.submitWorldSearch();
        expect(api.searchWorldParams.value.notag).toBe('system_labs');
        expect(api.searchWorldCategoryIndex.value).toBe(null);
        api.clearWorldSearch();
        expect(api.searchWorldTags.value).toBe('');
        expect(api.searchWorldResults.value).toEqual([]);
    });

    it('ignores results from an older tag search after switching tags', async () => {
        let resolveOld;
        mocks.getWorlds.mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    resolveOld = resolve;
                })
        );
        mocks.getWorlds.mockResolvedValueOnce({ json: [{ id: 'wrld_new' }] });
        mocks.cachedWorlds.set('wrld_old', {
            id: 'wrld_old',
            name: 'Old world'
        });
        mocks.cachedWorlds.set('wrld_new', {
            id: 'wrld_new',
            name: 'New world'
        });
        const api = useSearchWorld();
        api.searchWorldTags.value = 'game';
        const old = api.submitWorldSearch();
        api.searchWorldTags.value = 'chill';
        await api.submitWorldSearch();
        resolveOld({ json: [{ id: 'wrld_old' }] });
        await old;
        expect(api.searchWorldResults.value.map((world) => world.id)).toEqual([
            'wrld_new'
        ]);
        expect(api.searchWorldParams.value.tag).toBe('author_tag_chill');
    });

    it('requeries applied terms and tags when sort, platform, or Labs change', async () => {
        mocks.getWorlds.mockResolvedValue({ json: [] });
        const api = useSearchWorld();
        api.searchWorldText.value = 'night';
        api.searchWorldTags.value = 'game';
        await api.submitWorldSearch();
        api.searchWorldText.value = 'unsubmitted';
        api.searchWorldTags.value = 'sleep';
        api.searchWorldSort.value = 'updated';
        api.searchWorldPlatform.value = 'ios';
        api.searchWorldLabs.value = true;
        await api.refreshWorldSearch();
        expect(mocks.getWorlds).toHaveBeenLastCalledWith(
            expect.objectContaining({
                offset: 0,
                search: 'night',
                tag: 'author_tag_game',
                platform: 'ios',
                sort: 'updated'
            }),
            ''
        );
        expect(api.searchWorldParams.value).not.toHaveProperty('notag');
    });

    it.each([
        'wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd',
        'https://vrchat.com/home/world/wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd',
        'https://vrchat.com/home/launch?worldId=wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd&instanceId=12345'
    ])('looks up exactly one world for %s', async (query) => {
        const worldId = 'wrld_4432ea9b-729c-46e3-8eaf-846aa0a37fdd';
        const world = { id: worldId, name: 'Exact world' };
        mocks.getWorld.mockResolvedValue({ ref: world });
        const api = useSearchWorld();
        api.searchWorldText.value = query;
        await api.submitWorldSearch();
        expect(mocks.getWorld).toHaveBeenCalledExactlyOnceWith({ worldId });
        expect(mocks.getWorlds).not.toHaveBeenCalled();
        expect(api.searchWorldResults.value).toEqual([world]);
        expect(api.hasMoreWorldResults.value).toBe(false);
    });

    it('keeps results after a page error and stops on a duplicate-only page', async () => {
        const page = Array.from({ length: 24 }, (_, index) => ({
            id: `wrld_${index}`,
            name: `World ${index}`
        }));
        mocks.getWorlds
            .mockResolvedValueOnce({ json: page })
            .mockRejectedValueOnce(new Error('connection reset'))
            .mockResolvedValueOnce({ json: page });
        const api = useSearchWorld();
        await api.submitWorldSearch();
        await api.moreSearchWorld();
        await api.moreSearchWorld();
        expect(mocks.getWorlds).toHaveBeenCalledTimes(2);
        expect(api.searchWorldResults.value).toHaveLength(24);
        expect(api.searchWorldError.value).toBe(true);
        await api.retryWorldSearch();
        expect(
            mocks.getWorlds.mock.calls.map(([params]) => params.offset)
        ).toEqual([0, 24, 24]);
        expect(api.searchWorldResults.value).toHaveLength(24);
        expect(api.hasMoreWorldResults.value).toBe(false);
    });
});
