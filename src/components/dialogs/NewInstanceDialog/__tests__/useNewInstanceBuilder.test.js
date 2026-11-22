import { flushPromises } from '@vue/test-utils';
import { effectScope, ref } from 'vue';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const state = vi.hoisted(() => ({
    storedLayout: undefined,
    layoutRead: null,
    layoutWrites: vi.fn()
}));

vi.mock('@/services/config', () => ({
    default: {
        getBool: async (key, fallback) =>
            key === 'instanceDialogVerticalLayout'
                ? (state.layoutRead ?? state.storedLayout ?? fallback)
                : fallback,
        getString: async (_key, fallback) => fallback,
        getArray: async (_key, fallback) => fallback,
        setBool: async (key, value) => {
            if (key === 'instanceDialogVerticalLayout')
                await state.layoutWrites(value);
        },
        setString: vi.fn(),
        setArray: vi.fn()
    }
}));
vi.mock('@/stores', () => ({
    useGroupStore: () => ({ cachedGroups: new Map() }),
    useInstanceStore: () => ({}),
    useUserStore: () => ({
        currentUser: ref({ id: 'usr_self' }),
        isLocalUserVrcPlusSupporter: ref(false)
    })
}));
vi.mock('@/api', () => ({
    groupRequest: { getGroupPermissions: vi.fn(async () => ({})) },
    instanceRequest: {
        getInstanceCategories: vi.fn(async () => ({ json: [] })),
        getInstanceVibes: vi.fn(async () => ({ json: [] }))
    }
}));
vi.mock('@/coordinators/groupCoordinator', () => ({
    handleGroupPermissions: vi.fn()
}));
vi.mock('@/shared/utils', () => ({
    isRealInstance: (tag) => tag.startsWith('wrld_'),
    parseLocation: (tag) => ({ worldId: tag.split(':')[0], tag }),
    buildLegacyInstanceTag: () => '12345',
    getLaunchURL: ({ tag }) => tag
}));

const scopes = [];
let useNewInstanceBuilder;

function openDialog(worldId) {
    const scope = effectScope();
    scopes.push(scope);
    const location = ref('');
    const builder = scope.run(() => useNewInstanceBuilder(location));
    location.value = worldId;
    return builder;
}

beforeEach(async () => {
    vi.resetModules();
    ({ useNewInstanceBuilder } = await import('../useNewInstanceBuilder'));
    state.storedLayout = undefined;
    state.layoutRead = null;
    state.layoutWrites.mockReset().mockImplementation((value) => {
        state.storedLayout = value;
    });
});

afterEach(() => scopes.splice(0).forEach((scope) => scope.stop()));

test('restores the saved vertical layout before showing the normal creation tab', async () => {
    const read = Promise.withResolvers();
    state.layoutRead = read.promise;
    const { newInstanceDialog, verticalLayout } = openDialog('wrld_first');
    await flushPromises();
    expect(newInstanceDialog.value.visible).toBe(false);

    read.resolve(true);
    await flushPromises();
    expect(newInstanceDialog.value).toMatchObject({
        visible: true,
        selectedTab: 'Normal'
    });
    expect(verticalLayout.value).toBe(true);
    expect(state.layoutWrites).not.toHaveBeenCalled();
});

test('keeps the creation tab and form values when changing layout', async () => {
    const {
        newInstanceDialog,
        newInstanceTabClick,
        setVerticalLayout,
        verticalLayout
    } = openDialog('wrld_first');
    await flushPromises();
    expect(verticalLayout.value).toBe(false);

    newInstanceDialog.value.selectedTab = 'Legacy';
    newInstanceTabClick('Legacy');
    newInstanceDialog.value.instanceName = '54321';
    setVerticalLayout(true);
    expect(newInstanceDialog.value).toMatchObject({
        selectedTab: 'Legacy',
        instanceName: '54321'
    });

    const other = openDialog('wrld_second');
    await flushPromises();
    expect(other.verticalLayout.value).toBe(true);
    expect(other.newInstanceDialog.value.selectedTab).toBe('Normal');
});

test('saves rapid changes in order and restores the most recent layout after a reload', async () => {
    const first = openDialog('wrld_first');
    await flushPromises();
    const pendingWrite = Promise.withResolvers();
    state.layoutWrites.mockImplementationOnce(async (layout) => {
        await pendingWrite.promise;
        state.storedLayout = layout;
    });

    first.setVerticalLayout(true);
    first.setVerticalLayout(false);
    first.setVerticalLayout(true);
    await flushPromises();
    expect(state.layoutWrites.mock.calls).toEqual([[true]]);
    pendingWrite.resolve();
    await flushPromises();
    expect(state.layoutWrites.mock.calls).toEqual([[true], [false], [true]]);

    vi.resetModules();
    ({ useNewInstanceBuilder } = await import('../useNewInstanceBuilder'));
    const reloaded = openDialog('wrld_first');
    await flushPromises();
    expect(reloaded.verticalLayout.value).toBe(true);
});
