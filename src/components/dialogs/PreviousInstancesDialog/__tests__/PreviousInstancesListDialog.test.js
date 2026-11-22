import { flushPromises, shallowMount } from '@vue/test-utils';
import { expect, test, vi } from 'vitest';
import { ref } from 'vue';
import PreviousInstancesListDialog from '../PreviousInstancesListDialog.vue';

vi.mock('@/components/ui/dialog', () => ({
    DialogHeader: {
        name: 'DialogHeader',
        template: '<header><slot /></header>'
    },
    DialogTitle: { template: '<h2><slot /></h2>' }
}));

vi.mock('@/components/ui/input-group', () => ({
    InputGroupField: { template: '<input />' }
}));

vi.mock('@/components/ui/data-table', () => ({
    DataTableLayout: {
        name: 'DataTableLayout',
        props: ['table'],
        template: '<div />'
    }
}));

vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));
vi.mock('@/api', () => ({ queryRequest: {} }));
vi.mock('@/shared/utils', () => ({
    compareByCreatedAt: () => 0,
    localeIncludes: () => false,
    parseLocation: (location) => ({ tag: location }),
    removeFromArray: vi.fn(),
    timeToText: vi.fn()
}));
vi.mock('../previousInstancesColumns.jsx', () => ({
    createPreviousInstancesColumns: () => [
        { id: 'created_at', accessorKey: 'created_at' }
    ]
}));
vi.mock('@/services/database', () => ({
    database: { getPreviousInstancesByWorldId: vi.fn() }
}));
vi.mock('@/stores', () => ({
    useInstanceStore: () => ({
        previousInstancesListDialog: ref({
            visible: false,
            worldRef: { id: 'wrld_from_dialog' }
        }),
        previousInstancesListState: ref({})
    }),
    useLaunchStore: () => ({}),
    useModalStore: () => ({}),
    useSearchStore: () => ({ stringComparer: ref(null) }),
    useUiStore: () => ({ shiftHeld: ref(false) }),
    useUserStore: () => ({ currentUser: ref({}) }),
    useVrcxStore: () => ({})
}));

import { database } from '@/services/database';

function worldRows(location) {
    return new Map([[location, { location }]]);
}

test('loads the embedded world history and drops results from the previously selected world', async () => {
    const firstQuery = Promise.withResolvers();
    database.getPreviousInstancesByWorldId
        .mockReturnValueOnce(firstQuery.promise)
        .mockResolvedValueOnce(worldRows('wrld_second:12345'));
    const wrapper = shallowMount(PreviousInstancesListDialog, {
        props: { variant: 'world', worldId: 'wrld_first' }
    });

    expect(wrapper.findComponent({ name: 'DialogHeader' }).exists()).toBe(
        false
    );
    expect(database.getPreviousInstancesByWorldId).toHaveBeenNthCalledWith(1, {
        id: 'wrld_first'
    });

    await wrapper.setProps({ worldId: 'wrld_second' });
    await flushPromises();
    expect(database.getPreviousInstancesByWorldId).toHaveBeenNthCalledWith(2, {
        id: 'wrld_second'
    });

    firstQuery.resolve(worldRows('wrld_first:12345'));
    await flushPromises();
    const table = wrapper
        .findComponent({ name: 'DataTableLayout' })
        .props('table');
    expect(
        table.getRowModel().rows.map((row) => row.original.location)
    ).toEqual(['wrld_second:12345']);
    wrapper.unmount();
});
