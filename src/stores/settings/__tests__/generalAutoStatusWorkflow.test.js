import { flushPromises } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useGeneralSettingsStore } from '../general';

const mocks = vi.hoisted(() => ({
    configs: new Map(),
    setObject: vi.fn()
}));

vi.mock('../../../services/config', () => ({
    default: {
        getString: async (key, fallback = null) =>
            mocks.configs.get(key) ?? fallback,
        getBool: async (key, fallback = null) =>
            mocks.configs.get(key) ?? fallback,
        getInt: async (_key, fallback) => fallback,
        setObject: mocks.setObject
    }
}));
vi.mock('../../friend', () => ({ useFriendStore: () => ({}) }));
vi.mock('../../modal', () => ({ useModalStore: () => ({}) }));
vi.mock('../../vrcxUpdater', () => ({ useVRCXUpdaterStore: () => ({}) }));
vi.mock('../../vrcx', () => ({ useVrcxStore: () => ({}) }));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));

const workflowKey = 'VRCX_autoStateWorkflow';

function createSettingsStore() {
    setActivePinia(createPinia());
    return useGeneralSettingsStore();
}

describe('automatic status workflow settings', () => {
    beforeEach(() => {
        mocks.configs.clear();
        mocks.setObject.mockReset().mockImplementation(async (key, value) => {
            mocks.configs.set(key, JSON.stringify(value));
        });
        mocks.configs.set('VRCX_autoStateChangeEnabled', true);
    });

    it('loads migrated rules and remembers an explicitly saved empty list', async () => {
        mocks.configs.set('VRCX_autoStateChangeNoFriends', true);
        mocks.configs.set('VRCX_autoStateChangeGroups', '["local:trusted"]');
        const store = createSettingsStore();
        await flushPromises();

        expect(store.autoStateWorkflow).toMatchObject({
            enabled: true,
            rules: [
                {
                    presence: 'noFriends',
                    favoriteGroups: ['local:trusted'],
                    status: 'join me'
                },
                {
                    presence: 'withFriends',
                    favoriteGroups: ['local:trusted'],
                    status: 'busy'
                }
            ]
        });
        expect(mocks.setObject).not.toHaveBeenCalled();

        await store.saveAutoStateWorkflow({ enabled: false, rules: [] });
        const reloadedStore = createSettingsStore();
        await flushPromises();

        expect(reloadedStore.autoStateWorkflow).toEqual({
            enabled: false,
            rules: []
        });
        expect(mocks.configs.get('VRCX_autoStateChangeEnabled')).toBe(true);
    });

    it('keeps the active workflow when a save fails and allows a retry', async () => {
        const store = createSettingsStore();
        await flushPromises();

        mocks.setObject.mockRejectedValueOnce(new Error('Write failed'));
        const draft = { enabled: false, rules: [] };
        await expect(store.saveAutoStateWorkflow(draft)).rejects.toThrow(
            'Write failed'
        );
        expect(store.autoStateWorkflow.enabled).toBe(true);

        await store.saveAutoStateWorkflow(draft);

        expect(store.autoStateWorkflow).toEqual(draft);
        expect(mocks.setObject).toHaveBeenLastCalledWith(workflowKey, draft);
    });

    it('does not enable automation from legacy settings when a saved workflow is corrupt', async () => {
        mocks.configs.set(workflowKey, '{invalid');
        const store = createSettingsStore();
        await flushPromises();

        expect(store.autoStateWorkflow).toEqual({ enabled: false, rules: [] });
    });

    it('disables a legacy workflow whose room filter cannot be read', async () => {
        mocks.configs.set('VRCX_autoStateChangeInstanceTypes', 'null');
        const store = createSettingsStore();
        await flushPromises();

        expect(store.autoStateWorkflow.enabled).toBe(false);
    });
});
