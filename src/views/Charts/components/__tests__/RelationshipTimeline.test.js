import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
    enableAutoUnmount,
    flushPromises,
    shallowMount
} from '@vue/test-utils';
import { nextTick, ref } from 'vue';

const mocks = vi.hoisted(() => ({
    friends: null,
    cachedUsers: null,
    getData: vi.fn(),
    setOption: vi.fn(),
    chart: { dispose: vi.fn(), resize: vi.fn(), on: vi.fn() }
}));

vi.mock('../../../../services/database', () => ({
    database: { getRelationshipTimelineData: mocks.getData }
}));
vi.mock('../../../../stores', () => ({
    useFriendStore: () => ({ friends: mocks.friends }),
    useUserStore: () => ({ cachedUsers: mocks.cachedUsers }),
    useAppearanceSettingsStore: () => ({ isDarkMode: ref(false) })
}));
vi.mock('pinia', () => ({ storeToRefs: (store) => store }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));
vi.mock('../../../../shared/utils', () => ({ debounce: (fn) => fn }));
vi.mock('echarts', () => ({
    init: () => ({ ...mocks.chart, setOption: mocks.setOption })
}));

import RelationshipTimeline from '../RelationshipTimeline.vue';

enableAutoUnmount(afterEach);

const record = (day, displayName) => ({
    userId: 'usr-friend',
    displayName,
    day,
    totalTime: 60000,
    joinCount: 1
});
const seriesName = () => mocks.setOption.mock.lastCall[0].series[0].name;

describe('relationship timeline names', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.friends = ref(new Map());
        mocks.cachedUsers = ref(new Map());
        mocks.getData.mockResolvedValue([
            record('2026-01-01', 'Original name'),
            record('2026-11-01', 'Recent historical name')
        ]);
    });

    it('uses the current friend profile and follows renames while open', async () => {
        mocks.friends.value.set('usr-friend', {
            name: 'Current name',
            ref: { displayName: 'Current name' }
        });
        shallowMount(RelationshipTimeline);
        await flushPromises();
        expect(seriesName()).toBe('Current name');

        mocks.friends.value.get('usr-friend').ref.displayName = 'Renamed again';
        await nextTick();
        expect(seriesName()).toBe('Renamed again');
        expect(mocks.getData).toHaveBeenCalledOnce();
    });

    it('prefers a cached user profile and reacts when it arrives after loading', async () => {
        mocks.friends.value.set('usr-friend', { name: 'Saved friend name' });
        shallowMount(RelationshipTimeline);
        await flushPromises();
        expect(seriesName()).toBe('Saved friend name');

        mocks.cachedUsers.value.set('usr-friend', {
            displayName: 'Current cached name'
        });
        await nextTick();
        expect(seriesName()).toBe('Current cached name');
    });

    it('uses the latest known historical name when no current profile is available', async () => {
        mocks.getData.mockResolvedValue([
            record('2026-11-01', 'Recent historical name'),
            record('2026-01-01', 'Original name'),
            record('2026-11-02', '')
        ]);
        shallowMount(RelationshipTimeline);
        await flushPromises();
        expect(seriesName()).toBe('Recent historical name');
    });

    it('falls back to the user id if no name is available', async () => {
        mocks.getData.mockResolvedValue([record('2026-11-01', '')]);
        shallowMount(RelationshipTimeline);
        await flushPromises();
        expect(seriesName()).toBe('usr-friend');
    });
});
