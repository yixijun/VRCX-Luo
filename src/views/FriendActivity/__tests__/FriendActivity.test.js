import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import { ref } from 'vue';

import FriendActivity from '../FriendActivity.vue';

const { getRows } = vi.hoisted(() => ({ getRows: vi.fn() }));

vi.mock('@/services/database', () => ({
    database: {
        getFriendActivityRows: getRows,
        getFriendActivityStatusRows: async () => []
    }
}));
vi.mock('vue-router', () => ({
    useRoute: () => ({ params: {}, query: {} }),
    useRouter: () => ({})
}));
vi.mock('vue-i18n', () => ({
    useI18n: () => ({ t: (key) => key, locale: ref('en') })
}));
vi.mock('pinia', () => ({ storeToRefs: (store) => store }));
vi.mock('@/stores', () => ({
    useUserStore: () => ({ cachedUsers: ref(new Map()) }),
    useFriendStore: () => ({ friends: new Map() })
}));
vi.mock('@/stores/world', () => ({
    useWorldStore: () => ({ cachedWorlds: new Map() })
}));
vi.mock('@/coordinators/worldCoordinator', () => ({
    showWorldDialog: vi.fn()
}));
vi.mock('@/shared/utils', async () => ({
    ...(await import('@/shared/utils/locationParser')),
    copyToClipboard: vi.fn(),
    timeToText: () => '1 min'
}));

let wrapper;

afterEach(() => {
    wrapper?.unmount();
    getRows.mockReset();
});

function openRoomActivity(rows) {
    getRows.mockImplementation(async ({ fromIso, limit }) => {
        const inRange = rows.filter((row) => row.createdAt >= fromIso);
        return limit < 0 ? inRange : inRange.slice(0, limit);
    });
    wrapper = mount(FriendActivity, {
        props: { userId: 'usr_friend', embedded: true }
    });
    return wrapper;
}

function makeVisit(index, names = {}) {
    return {
        kind: 'offline',
        sourceId: index,
        createdAt: new Date(Date.now() - (index + 1) * 60_000).toISOString(),
        location: `wrld_${index}:room${index}`,
        worldName: 'Japan Shrine',
        time: 60_000,
        ...names
    };
}

test('finds an older room outside the initial fetch by name, group, or instance ID', async () => {
    const rows = Array.from({ length: 501 }, (_, index) => makeVisit(index));
    rows.push(
        makeVisit(501, {
            worldName: 'Café Lounge',
            groupName: '中文新人社区',
            createdAt: new Date(Date.now() - 10 * 86_400_000).toISOString()
        })
    );
    const view = openRoomActivity(rows);
    await flushPromises();
    expect(view.findAll('article')).toHaveLength(25);
    expect(view.text()).not.toContain('Café Lounge');

    const search = view.get(
        'input[aria-label="dialog.user.activity.room_activity.search_placeholder"]'
    );
    for (const query of ['  CAFÉ  ', '中文新人', 'ROOM501']) {
        await search.setValue(query);
        await flushPromises();
        expect(view.findAll('article')).toHaveLength(1);
        expect(view.get('article').text()).toContain('Café Lounge');
    }
    expect(getRows.mock.calls.map(([options]) => options.limit)).toEqual([
        500, -1
    ]);

    await view.setProps({ initialPeriod: '7' });
    await flushPromises();
    expect(search.element.value).toBe('ROOM501');
    expect(view.text()).toContain('common.no_matching_records');

    await search.setValue('missing room');
    await flushPromises();
    expect(view.text()).toContain('common.no_matching_records');

    await view.get('button:has(.sr-only)').trigger('click');
    await flushPromises();
    expect(search.element.value).toBe('');
    expect(view.findAll('article')).toHaveLength(25);
});

test('paginates the matching rooms and keeps unknown locations out of the results', async () => {
    const rows = Array.from({ length: 30 }, (_, index) => makeVisit(index));
    rows.push(makeVisit(30, { location: 'private' }));
    const view = openRoomActivity(rows);
    await flushPromises();
    await view.get('input').setValue('Japan Shrine');
    await flushPromises();
    expect(view.findAll('article')).toHaveLength(25);

    const more = view
        .findAll('button')
        .find((button) => button.text() === 'common.load_more');
    await more.trigger('click');
    expect(view.findAll('article')).toHaveLength(30);
    expect(getRows).toHaveBeenCalledTimes(2);
});
