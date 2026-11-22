import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, test, vi } from 'vitest';
import { ref } from 'vue';

import FriendActivity from '../FriendActivity.vue';

const { getRows, getStatusRows } = vi.hoisted(() => ({
    getRows: vi.fn(),
    getStatusRows: vi.fn()
}));

vi.mock('@/services/database', () => ({
    database: {
        getFriendActivityRows: getRows,
        getFriendActivityStatusRows: getStatusRows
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
    getStatusRows.mockReset();
});

function openRoomActivity(rows, statuses = []) {
    getRows.mockImplementation(async ({ fromIso, toIso }) =>
        rows.filter((row) => row.createdAt >= fromIso && row.createdAt <= toIso)
    );
    getStatusRows.mockResolvedValue(statuses);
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

test('finds an older room outside the visible page by name, group, or instance ID', async () => {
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
    expect(getRows).toHaveBeenCalledTimes(1);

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
    expect(getRows).toHaveBeenCalledTimes(1);
});

test('keeps both slices of a visit split by a status change across the page boundary', async () => {
    const rows = Array.from({ length: 24 }, (_, index) => makeVisit(index));
    rows.push(makeVisit(24, { worldName: '房间跨页', time: 35 * 60_000 }));
    const view = openRoomActivity(rows, [
        {
            createdAt: new Date(Date.now() - 40 * 60_000).toISOString(),
            status: 'busy'
        }
    ]);
    await flushPromises();
    expect(
        view.findAll('article').filter((row) => row.text().includes('房间跨页'))
    ).toHaveLength(1);

    await view
        .findAll('button')
        .find((button) => button.text() === 'common.load_more')
        .trigger('click');
    await flushPromises();
    expect(
        view.findAll('article').filter((row) => row.text().includes('房间跨页'))
    ).toHaveLength(2);
});
