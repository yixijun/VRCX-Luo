import { flushPromises, mount } from '@vue/test-utils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';

const mocks = vi.hoisted(() => ({
    captureAccount: vi.fn(),
    disposeAccount: vi.fn(),
    getFavorite: vi.fn(),
    moveFavorites: vi.fn(),
    previewMove: vi.fn()
}));

vi.mock('vue-i18n', () => ({
    useI18n: () => ({
        t: (key, values) =>
            values ? `${key} ${Object.values(values).join(' ')}` : key
    })
}));

vi.mock('@/components/ui/dialog', () => {
    const slot = { template: '<div><slot /></div>' };
    return {
        Dialog: slot,
        DialogContent: slot,
        DialogDescription: slot,
        DialogFooter: slot,
        DialogHeader: slot,
        DialogTitle: slot
    };
});

vi.mock('@/coordinators/favoriteBatchMove', () => ({
    captureFavoriteBatchMoveAccount: mocks.captureAccount,
    moveFavoritesBatch: mocks.moveFavorites,
    previewFavoriteBatchMove: mocks.previewMove
}));

vi.mock('@/stores/favorite', () => ({
    useFavoriteStore: () => ({
        cachedFavorites: new Map(),
        getCachedFavoritesByObjectId: mocks.getFavorite
    })
}));

import FavoritesBatchMoveDialog from '../FavoritesBatchMoveDialog.vue';

const source = {
    key: 'world:source',
    displayName: 'Source',
    count: 3,
    capacity: 8
};
const target = {
    key: 'world:target',
    displayName: 'Target',
    count: 3,
    capacity: 5
};
const full = { key: 'world:full', displayName: 'Full', count: 4, capacity: 5 };
const ids = ['wrld_a', 'wrld_b', 'wrld_c'];

function mountDialog() {
    return mount(FavoritesBatchMoveDialog, {
        props: {
            source,
            groups: [source, target, full],
            items: ids.map((id) => ({ id, name: `Name ${id}` })),
            selectedIds: ids
        },
        global: {
            stubs: {
                Select: {
                    props: ['modelValue'],
                    emits: ['update:modelValue'],
                    template:
                        '<select :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><slot /></select>'
                },
                SelectTrigger: true,
                SelectValue: true,
                SelectContent: { template: '<slot />' },
                SelectItem: {
                    props: ['value'],
                    template: '<option :value="value"><slot /></option>'
                }
            }
        }
    });
}

function confirmButton(wrapper) {
    return wrapper
        .findAll('button')
        .find((button) =>
            button.text().startsWith('view.favorite.batch_move.confirm')
        );
}

describe('FavoritesBatchMoveDialog', () => {
    let validAccount;

    beforeEach(() => {
        vi.resetAllMocks();
        validAccount = ref(true);
        mocks.captureAccount.mockImplementation(() => ({
            isCurrent: () => validAccount.value,
            dispose: mocks.disposeAccount
        }));
        mocks.previewMove.mockImplementation(({ target: group }) => ({
            entries: [{ id: ids[0] }, { id: ids[1] }],
            skipped: [{ id: ids[2], reason: 'sourceChanged' }],
            freeSlots: group.capacity - group.count,
            canMove: group.key === target.key,
            status: group.key === target.key ? 'ready' : 'capacity'
        }));
    });

    it('excludes the source from destinations and blocks moves above capacity', async () => {
        const wrapper = mountDialog();
        const select = wrapper.get('select');
        expect(
            wrapper.findAll('option').map((option) => option.element.value)
        ).toEqual([target.key, full.key]);
        expect(confirmButton(wrapper).element.disabled).toBe(true);

        await select.setValue(full.key);
        expect(wrapper.text()).toContain(
            'view.favorite.batch_move.insufficient_capacity 1'
        );
        expect(wrapper.text()).toContain(
            'view.favorite.batch_move.reasons.sourceChanged'
        );
        expect(confirmButton(wrapper).element.disabled).toBe(true);
        expect(mocks.moveFavorites).not.toHaveBeenCalled();

        await select.setValue(target.key);
        expect(confirmButton(wrapper).text()).toContain(
            'view.favorite.batch_move.confirm 2'
        );
        expect(confirmButton(wrapper).element.disabled).toBe(false);
        wrapper.unmount();
    });

    it('reports partial outcomes and reselects restored favorites still in the source', async () => {
        mocks.getFavorite.mockImplementation((id) =>
            id === ids[1] ? { $groupKey: source.key } : undefined
        );
        let finish;
        mocks.moveFavorites.mockImplementation(({ onProgress }) => {
            onProgress({ completed: 1, total: 2 });
            return new Promise((resolve) => {
                finish = resolve;
            });
        });
        const wrapper = mountDialog();
        await wrapper.get('select').setValue(target.key);
        await confirmButton(wrapper).trigger('click');
        expect(wrapper.text()).toContain(
            'view.favorite.batch_move.progress 1 2'
        );
        expect(confirmButton(wrapper)).toBeUndefined();
        await wrapper.setProps({ selectedIds: [] });

        finish({
            status: 'complete',
            moved: [{ id: ids[0] }],
            skipped: [],
            restored: [{ id: ids[1], reason: 'addFailed' }],
            failed: []
        });
        await flushPromises();
        expect(mocks.moveFavorites).toHaveBeenCalledTimes(1);
        expect(mocks.moveFavorites).toHaveBeenCalledWith(
            expect.objectContaining({ ids: ids.slice(0, 2), source, target })
        );
        expect(wrapper.text()).toContain(
            'view.favorite.batch_move.summary 1 1 1 0'
        );
        expect(wrapper.text()).toContain(
            'view.favorite.batch_move.reasons.addFailed'
        );
        expect(wrapper.emitted('update:selectedIds')).toEqual([[[ids[1]]]]);
        wrapper.unmount();
    });

    it('closes when the captured account changes and disposes the operation scope', async () => {
        const wrapper = mountDialog();
        await wrapper.get('select').setValue(target.key);
        validAccount.value = false;
        expect(wrapper.emitted('close')).toEqual([[]]);
        await confirmButton(wrapper).trigger('click');
        expect(mocks.moveFavorites).not.toHaveBeenCalled();
        wrapper.unmount();
        expect(mocks.disposeAccount).toHaveBeenCalledOnce();
    });

    it('disposes the dialog scope and ignores in-flight results after unmount', async () => {
        let finish;
        mocks.moveFavorites.mockImplementation(
            () =>
                new Promise((resolve) => {
                    finish = resolve;
                })
        );
        const wrapper = mountDialog();
        await wrapper.get('select').setValue(target.key);
        await confirmButton(wrapper).trigger('click');
        wrapper.unmount();
        expect(mocks.disposeAccount).toHaveBeenCalledOnce();

        finish({
            status: 'complete',
            moved: [],
            skipped: [],
            restored: [],
            failed: []
        });
        await flushPromises();
        expect(mocks.disposeAccount).toHaveBeenCalledOnce();
        expect(wrapper.emitted('update:selectedIds')).toBeUndefined();
    });
});
