import { flushPromises, shallowMount } from '@vue/test-utils';
import { expect, test, vi } from 'vitest';
import { ref } from 'vue';
import PreviousInstancesListDialog from '../PreviousInstancesListDialog.vue';

const mocks = vi.hoisted(() => ({ listState: null }));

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
    localeIncludes: (value, query) => value.toLowerCase().includes(query),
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
        previousInstancesListState: (mocks.listState ??= ref({}))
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
    mocks.listState = ref({});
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

test('embedded world history uses the header query and resets pagination after filtering', async () => {
    mocks.listState = ref({});
    database.getPreviousInstancesByWorldId.mockResolvedValue(
        new Map([
            ['wrld_test:12345', { location: 'wrld_test:12345' }],
            ['wrld_test:98765', { location: 'wrld_test:98765' }]
        ])
    );
    const wrapper = shallowMount(PreviousInstancesListDialog, {
        props: { variant: 'world', worldId: 'wrld_test' }
    });
    await flushPromises();

    const layout = wrapper.findComponent({ name: 'DataTableLayout' });
    expect(layout.vm.$slots.toolbar).toBeUndefined();
    const table = layout.props('table');
    table.setPageIndex(6);
    mocks.listState.value.world.pageIndex = 6;
    mocks.listState.value.world.search = '98765';
    await flushPromises();

    expect(table.getState().pagination.pageIndex).toBe(0);
    expect(mocks.listState.value.world.pageIndex).toBe(0);
    expect(table.getRowModel().rows.map((row) => row.original.location)).toEqual(['wrld_test:98765']);
    wrapper.unmount();
});
