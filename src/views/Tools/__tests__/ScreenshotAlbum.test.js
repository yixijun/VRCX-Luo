import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
    list: vi.fn(),
    preview: vi.fn(),
    export: vi.fn(),
    chooseDestination: vi.fn()
}));

vi.mock('vue-i18n', () => ({
    useI18n: () => ({
        locale: { value: 'en' },
        t: (key, params) =>
            params ? `${key} ${Object.values(params).join(' ')}` : key
    })
}));
vi.mock('vue-router', () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock('@/services/fileDialogAdapter', () => ({
    openDirectoryDialog: mocks.chooseDestination
}));
vi.mock('@/components/ui/dialog', () => {
    const container = { template: '<div><slot /></div>' };
    return {
        Dialog: {
            props: ['open'],
            template: '<div v-if="open"><slot /></div>'
        },
        DialogContent: container,
        DialogDescription: container,
        DialogHeader: container,
        DialogTitle: container
    };
});

import ScreenshotAlbum from '../ScreenshotAlbum.vue';

const first = {
    id: '2026-11/first.png',
    fileName: 'first.png',
    modifiedUtc: '2026-11-24T00:00:00Z'
};
const second = {
    id: '2026-11/second.png',
    fileName: 'second.png',
    modifiedUtc: '2026-11-23T00:00:00Z'
};

function button(wrapper, text) {
    const match = wrapper
        .findAll('button')
        .find((item) => item.text().includes(text));
    expect(match).toBeDefined();
    return match;
}

describe('ScreenshotAlbum', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.list.mockResolvedValue(JSON.stringify([first, second]));
        mocks.preview.mockResolvedValue('data:image/jpeg;base64,YQ==');
        vi.stubGlobal('AppApi', {
            ListScreenshotAlbum: mocks.list,
            GetScreenshotAlbumPreview: mocks.preview,
            ExportScreenshotAlbum: mocks.export
        });
    });

    afterEach(() => vi.unstubAllGlobals());

    it('opens a larger preview in browse mode and filters by file name', async () => {
        const wrapper = mount(ScreenshotAlbum);
        await flushPromises();
        await button(wrapper, first.fileName).trigger('click');
        await flushPromises();
        expect(mocks.preview).toHaveBeenCalledWith(first.id, true);
        expect(wrapper.get('img[alt="first.png"]').exists()).toBe(true);

        await wrapper.get('input').setValue('SECOND');
        expect(
            wrapper
                .findAll('button')
                .some((item) => item.text().includes(first.fileName))
        ).toBe(false);
        expect(button(wrapper, second.fileName).exists()).toBe(true);
        wrapper.unmount();
    });

    it('exports the selection and keeps only failed photos selected', async () => {
        mocks.chooseDestination.mockResolvedValue('C:\\export');
        mocks.export.mockResolvedValue(
            JSON.stringify({ exported: 1, failedIds: [second.id] })
        );
        const wrapper = mount(ScreenshotAlbum);
        await flushPromises();
        await button(wrapper, 'screenshot_album.select').trigger('click');
        await button(wrapper, first.fileName).trigger('click');
        await button(wrapper, second.fileName).trigger('click');
        expect(mocks.preview).not.toHaveBeenCalledWith(first.id, true);

        await button(wrapper, 'screenshot_album.export').trigger('click');
        await flushPromises();

        expect(mocks.export).toHaveBeenCalledWith(
            JSON.stringify([first.id, second.id]),
            'C:\\export'
        );
        expect(button(wrapper, first.fileName).attributes('aria-pressed')).toBe(
            'false'
        );
        expect(
            button(wrapper, second.fileName).attributes('aria-pressed')
        ).toBe('true');
        expect(wrapper.text()).toContain('screenshot_album.export_result 1 1');
        wrapper.unmount();
    });
});
