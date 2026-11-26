import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { defineComponent, h, nextTick, ref } from 'vue';
import { getCoreRowModel, useVueTable } from '@tanstack/vue-table';
import { i18n } from '../../../../plugins/i18n';
import { TooltipProvider } from '../../tooltip';
import BackToTop from '../../../BackToTop.vue';
import DataTableLayout from '../DataTableLayout.vue';

vi.mock('@/stores/', () => ({
    useAppearanceSettingsStore: () => ({ isDataTableStriped: ref(false) })
}));

let wrapper;
afterEach(() => wrapper?.unmount());

describe('DataTableLayout scroll controls', () => {
    it('reuses BackToTop for the table viewport and forwards its scroll events', async () => {
        const onScroll = vi.fn();
        const layoutRef = ref(null);
        const host = defineComponent({
            setup() {
                const table = useVueTable({
                    data: [{ name: 'Friend activity' }],
                    columns: [{ accessorKey: 'name', header: 'Name' }],
                    getCoreRowModel: getCoreRowModel()
                });
                return () =>
                    h(TooltipProvider, null, {
                        default: () =>
                            h(DataTableLayout, {
                                ref: layoutRef,
                                table,
                                backToTop: true,
                                showPagination: false,
                                enableColumnReorder: false,
                                enableColumnVisibility: false,
                                onScroll
                            })
                    });
            }
        });
        wrapper = mount(host, { global: { plugins: [i18n] } });
        await nextTick();
        const button = wrapper.findComponent(BackToTop);
        const viewport = button.props('target');
        expect(layoutRef.value.getScrollTop()).toBe(0);
        expect(button.find('button').exists()).toBe(false);

        viewport.scrollTop = 280;
        viewport.dispatchEvent(new Event('scroll'));
        await nextTick();
        expect(onScroll).toHaveBeenCalledOnce();
        expect(layoutRef.value.getScrollTop()).toBe(280);
        expect(button.find('button').exists()).toBe(true);

        viewport.scrollTo = vi.fn(({ top }) => {
            viewport.scrollTop = top;
            viewport.dispatchEvent(new Event('scroll'));
        });
        await button.get('button').trigger('click');
        expect(viewport.scrollTo).toHaveBeenCalledWith({
            top: 0,
            behavior: 'smooth'
        });
        expect(layoutRef.value.getScrollTop()).toBe(0);
        expect(button.find('button').exists()).toBe(false);
    });
});
