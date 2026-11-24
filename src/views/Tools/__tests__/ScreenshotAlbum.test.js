import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';

const mocks = vi.hoisted(() => ({
    list: vi.fn(),
    preview: vi.fn(),
    display: vi.fn(),
    export: vi.fn(),
    exportZip: vi.fn(),
    zipProgress: vi.fn(),
    openFolder: vi.fn(),
    openSource: vi.fn(),
    chooseDestination: vi.fn(),
    choosePhoto: vi.fn(),
    search: vi.fn(),
    meta: vi.fn(),
    info: vi.fn(),
    copy: vi.fn(),
    confirm: vi.fn(),
    remove: vi.fn(),
    dates: vi.fn(),
    favorites: vi.fn(),
    setFavorite: vi.fn()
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
    openDirectoryDialog: mocks.chooseDestination,
    openFileDialog: mocks.choosePhoto
}));
vi.mock('@/api', () => ({ vrcPlusImageRequest: {} }));
vi.mock('@/services/accountHub', () => ({ accountHub: {} }));
vi.mock('@/coordinators/userCoordinator', () => ({ lookupUser: vi.fn() }));
vi.mock('@/stores', () => ({
    useVrcxStore: () => ({ currentlyDroppingFile: ref(null) }),
    useGalleryStore: () => ({ handleGalleryImageAdd: vi.fn() }),
    useModalStore: () => ({ confirm: mocks.confirm }),
    useUserStore: () => ({ isLocalUserVrcPlusSupporter: ref(false) })
}));
vi.mock('@/components/ui/select', () => ({
    Select: {
        props: ['modelValue'],
        emits: ['update:modelValue'],
        template: `<select :value="modelValue" @change="$emit('update:modelValue', $event.target.value)"><slot /></select>`
    },
    SelectItem: {
        props: ['value'],
        template: '<option :value="value"><slot /></option>'
    },
    SelectContent: { template: '<slot />' },
    SelectTrigger: { template: '<template />' },
    SelectValue: { template: '<template />' }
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
    sourceFile: 'C:/Photos/2026-11/first.png',
    modifiedUtc: '2026-11-24T00:00:00Z'
};
const second = {
    id: '2026-11/second.png',
    fileName: 'second.png',
    sourceFile: 'C:/Photos/2026-11/second.png',
    modifiedUtc: '2026-11-23T00:00:00Z'
};

function button(wrapper, text) {
    const match = wrapper
        .findAll('button')
        .find((item) => item.text().includes(text));
    expect(match).toBeDefined();
    return match;
}

async function chooseAlbumAction(wrapper, key) {
    const trigger = wrapper.get(
        '[aria-label="view.tools.screenshot_album.album_actions"]'
    );
    await trigger.trigger('keydown', { key: 'Enter' });
    await flushPromises();
    expect(trigger.attributes('aria-expanded')).toBe('true');
    const item = Array.from(
        document.querySelectorAll('[role="menuitem"]')
    ).find((element) => element.textContent.endsWith(key));
    expect(item).toBeDefined();
    item.click();
    await flushPromises();
    expect(trigger.attributes('aria-expanded')).toBe('false');
}

function mountAlbum(attachTo) {
    return mount(ScreenshotAlbum, {
        attachTo,
        global: {
            stubs: {
                Location: {
                    props: ['hint'],
                    template: '<span>{{ hint }}</span>'
                },
                DisplayName: {
                    props: ['hint'],
                    template: '<span>{{ hint }}</span>'
                }
            }
        }
    });
}

describe('ScreenshotAlbum', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.list.mockResolvedValue(JSON.stringify([first, second]));
        mocks.preview.mockResolvedValue('data:image/jpeg;base64,YQ==');
        mocks.display.mockResolvedValue(
            JSON.stringify({ url: 'data:image/jpeg;base64,Yg==' })
        );
        mocks.dates.mockResolvedValue('{}');
        mocks.openSource.mockResolvedValue(true);
        mocks.favorites.mockResolvedValue(
            JSON.stringify({ starredIds: [], missing: [] })
        );
        mocks.meta.mockResolvedValue(
            JSON.stringify({
                world: { id: 'wrld_a', name: 'Test world' },
                players: [{ id: 'usr_a', displayName: 'Test player' }]
            })
        );
        mocks.info.mockResolvedValue(
            JSON.stringify({ fileResolution: '1920x1080' })
        );
        vi.stubGlobal('AppApi', {
            ListScreenshotAlbum: mocks.list,
            GetScreenshotAlbumPreview: mocks.preview,
            GetScreenshotAlbumDisplay: mocks.display,
            GetScreenshotAlbumDates: mocks.dates,
            GetScreenshotAlbumFavorites: mocks.favorites,
            SetScreenshotAlbumFavorite: mocks.setFavorite,
            ExportScreenshotAlbum: mocks.export,
            ExportScreenshotAlbumZip: mocks.exportZip,
            GetScreenshotAlbumZipProgress: mocks.zipProgress,
            OpenFolderAndSelectItem: mocks.openFolder,
            OpenVrcPhotosFolder: mocks.openSource,
            FindScreenshotsBySearch: mocks.search,
            GetScreenshotMetadata: mocks.meta,
            GetExtraScreenshotData: mocks.info,
            CopyImageToClipboard: mocks.copy,
            GetVRChatPhotosLocation: () => Promise.resolve('C:/Photos'),
            GetFileBase64: () => Promise.resolve('YQ=='),
            DeleteScreenshotMetadata: mocks.remove
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('opens a larger preview in browse mode and filters by file name', async () => {
        const wrapper = mountAlbum();
        await flushPromises();
        await button(wrapper, first.fileName).trigger('click');
        await flushPromises();
        expect(mocks.display).toHaveBeenCalledWith(first.id, true);
        expect(wrapper.get('img[alt="first.png"]').exists()).toBe(true);
        expect(wrapper.text()).toContain('Test world');
        expect(wrapper.text()).toContain('Test player');
        expect(wrapper.text()).toContain('1920x1080');
        await button(wrapper, 'screenshot_metadata.copy_image').trigger(
            'click'
        );
        expect(mocks.copy).toHaveBeenCalledWith(first.sourceFile);
        await wrapper
            .get('[aria-label="view.tools.screenshot_album.next_photo"]')
            .trigger('click');
        await flushPromises();
        expect(wrapper.get('img[alt="second.png"]').exists()).toBe(true);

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
        const wrapper = mountAlbum();
        await flushPromises();
        await button(wrapper, 'screenshot_album.select').trigger('click');
        await button(wrapper, first.fileName).trigger('click');
        await button(wrapper, second.fileName).trigger('click');
        expect(mocks.display).not.toHaveBeenCalledWith(first.id, true);

        await button(wrapper, 'screenshot_album.export_folder').trigger(
            'click'
        );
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

    it('uses single-character metadata matches as selectable album cards for exporting', async () => {
        vi.useFakeTimers();
        mocks.search.mockResolvedValue(JSON.stringify([second.sourceFile]));
        mocks.chooseDestination.mockResolvedValue('C:/export');
        mocks.export.mockResolvedValue(
            JSON.stringify({ exported: 1, failedIds: [] })
        );
        const wrapper = mountAlbum();
        await flushPromises();
        await wrapper.get('select').setValue('world_name');
        await vi.advanceTimersByTimeAsync(350);
        expect(mocks.search).not.toHaveBeenCalled();
        await wrapper.get('input').setValue(' 界 ');
        await vi.advanceTimersByTimeAsync(350);

        expect(mocks.search).toHaveBeenCalledWith('界', 2);
        expect(
            wrapper
                .findAll('button')
                .some((item) => item.text().includes(first.fileName))
        ).toBe(false);
        await button(wrapper, 'screenshot_album.select').trigger('click');
        await button(wrapper, 'screenshot_album.select_page').trigger('click');
        await button(wrapper, 'screenshot_album.export_folder').trigger(
            'click'
        );
        await flushPromises();
        expect(mocks.export).toHaveBeenCalledWith(
            JSON.stringify([second.id]),
            'C:/export'
        );
        wrapper.unmount();
    });

    it('opens a manually selected image outside the album', async () => {
        mocks.choosePhoto.mockResolvedValue('D:/Other/outside.jpg');
        const wrapper = mountAlbum(document.body);
        await flushPromises();
        await chooseAlbumAction(wrapper, 'screenshot_metadata.browse');
        expect(
            wrapper.get('img[alt="outside.jpg"]').attributes('src')
        ).toContain('data:image/jpeg;base64,');
        expect(mocks.info).toHaveBeenCalledWith('D:/Other/outside.jpg', true);
        wrapper.unmount();
    });

    it('keeps the source folder and latest screenshot available in the album menu', async () => {
        const wrapper = mountAlbum(document.body);
        await flushPromises();
        await chooseAlbumAction(wrapper, 'screenshot_album.source');
        expect(mocks.openSource).toHaveBeenCalledOnce();
        await chooseAlbumAction(wrapper, 'screenshot_album.latest_photo');
        expect(mocks.display).toHaveBeenCalledWith(first.id, true);
        wrapper.unmount();
    });

    it('fits portraits in the thumbnail row and switches a print between photo and paper', async () => {
        const photoUrl = 'data:image/jpeg;base64,Yg==';
        const paperUrl = 'data:image/jpeg;base64,YQ==';
        mocks.display.mockImplementation((id) =>
            Promise.resolve(
                JSON.stringify({
                    url: photoUrl,
                    hasPaper: id === first.id,
                    portrait: id === second.id
                })
            )
        );
        const wrapper = mountAlbum();
        await flushPromises();
        expect(button(wrapper, second.fileName).get('img').classes()).toContain(
            'object-contain'
        );
        expect(button(wrapper, second.fileName).get('img').classes()).toContain(
            'absolute'
        );
        await button(wrapper, first.fileName).trigger('click');
        await flushPromises();
        const image = () => wrapper.get('img[alt="first.png"]');
        expect(image().attributes('src')).toBe(photoUrl);
        await button(wrapper, 'screenshot_album.show_full_paper').trigger(
            'click'
        );
        await flushPromises();
        expect(image().attributes('src')).toBe(paperUrl);
        expect(mocks.preview).toHaveBeenCalledWith(first.id, true);
        await button(wrapper, 'screenshot_album.show_photo_only').trigger(
            'click'
        );
        expect(image().attributes('src')).toBe(photoUrl);
        wrapper.unmount();
    });

    it('confirms metadata removal and reloads the open details', async () => {
        mocks.confirm.mockResolvedValue({ ok: true });
        mocks.remove.mockResolvedValue(true);
        const wrapper = mountAlbum();
        await flushPromises();
        await button(wrapper, first.fileName).trigger('click');
        await flushPromises();
        mocks.meta.mockResolvedValue(JSON.stringify({ error: 'No metadata' }));
        await button(wrapper, 'screenshot_metadata.delete_metadata').trigger(
            'click'
        );
        await flushPromises();
        expect(mocks.confirm).toHaveBeenCalledWith(
            expect.objectContaining({ destructive: true })
        );
        expect(mocks.remove).toHaveBeenCalledWith(first.sourceFile);
        expect(wrapper.text()).toContain('screenshot_album.no_metadata');
        expect(wrapper.get('img[alt="first.png"]').exists()).toBe(true);
        wrapper.unmount();
    });

    it('stars from the grid and details and filters the same library', async () => {
        const wrapper = mountAlbum();
        await flushPromises();
        await wrapper
            .findAll('[aria-label="view.tools.screenshot_album.star_photo"]')[0]
            .trigger('click');
        await flushPromises();
        expect(mocks.setFavorite).toHaveBeenCalledWith(first.id, true);
        await button(wrapper, 'screenshot_album.starred_only').trigger('click');
        expect(wrapper.text()).not.toContain(second.fileName);
        await button(wrapper, first.fileName).trigger('click');
        await button(wrapper, 'screenshot_album.unstar_photo').trigger('click');
        await flushPromises();
        expect(mocks.setFavorite).toHaveBeenLastCalledWith(first.id, false);
        expect(wrapper.text()).toContain('screenshot_album.no_starred');
        wrapper.unmount();
    });

    it('groups the timeline by local capture date with filename and metadata fallbacks', async () => {
        const dated = {
            ...first,
            fileName: 'VRChat_2026-02-03_00-20-00.001_2048x1440.png'
        };
        mocks.list.mockResolvedValue(
            JSON.stringify([
                dated,
                { ...second, modifiedUtc: '2026-01-01T00:00:00Z' }
            ])
        );
        mocks.dates.mockResolvedValue(
            JSON.stringify({ [second.id]: '2026-03-08T12:00:00' })
        );
        const wrapper = mountAlbum();
        await flushPromises();
        await button(wrapper, 'screenshot_album.timeline').trigger('click');
        const headings = wrapper.findAll('h2').map((item) => item.text());
        expect(headings[0]).toContain('March 8, 2026');
        expect(headings[1]).toContain('February 3, 2026');
        expect(mocks.dates).toHaveBeenCalledWith(JSON.stringify([second.id]));
        const february = wrapper.get('[data-album-day="2026-02-03"]');
        february.element.scrollIntoView = vi.fn();
        await wrapper.findAll('select').at(-1).setValue('2026-02');
        await flushPromises();
        expect(february.element.scrollIntoView).toHaveBeenCalledWith({
            block: 'start'
        });
        wrapper.unmount();
    });

    it('packs across pages, reports progress, and retains a failed photo across refresh', async () => {
        vi.useFakeTimers();
        const photos = Array.from({ length: 37 }, (_, index) => ({
            ...first,
            id: `capture_${index}.png`,
            fileName: `capture_${index}.png`
        }));
        mocks.list.mockResolvedValue(JSON.stringify(photos));
        mocks.chooseDestination.mockResolvedValue('C:/export');
        mocks.zipProgress.mockResolvedValue(12);
        let completeZip;
        mocks.exportZip.mockImplementation(
            () => new Promise((resolve) => (completeZip = resolve))
        );
        const wrapper = mountAlbum();
        await flushPromises();
        await button(wrapper, 'screenshot_album.select').trigger('click');
        await button(wrapper, 'screenshot_album.select_page').trigger('click');
        await wrapper
            .get('[aria-label="view.tools.screenshot_album.next"]')
            .trigger('click');
        await button(wrapper, photos[36].fileName).trigger('click');
        await button(wrapper, 'screenshot_album.export_zip').trigger('click');
        await flushPromises();

        expect(mocks.exportZip).toHaveBeenCalledWith(
            JSON.stringify(photos.map((photo) => photo.id)),
            'C:/export',
            expect.stringMatching(/^[0-9a-f-]+$/i)
        );
        await vi.advanceTimersByTimeAsync(250);
        expect(wrapper.text()).toContain('screenshot_album.zip_progress 12 37');
        const archivePath = 'C:/export/VRChat-Screenshots.zip';
        completeZip(
            JSON.stringify({
                exported: 36,
                failedIds: [photos[36].id],
                archivePath
            })
        );
        await flushPromises();
        expect(wrapper.text()).toContain('screenshot_album.export_result 36 1');
        expect(wrapper.text()).toContain(photos[36].id);
        await button(wrapper, 'screenshot_album.destination').trigger('click');
        expect(mocks.openFolder).toHaveBeenCalledWith(archivePath);

        mocks.list.mockResolvedValue(JSON.stringify(photos.slice(0, 36)));
        await wrapper
            .get('[aria-label="view.tools.screenshot_album.refresh"]')
            .trigger('click');
        await flushPromises();
        expect(wrapper.text()).toContain('screenshot_album.selected 1');
        wrapper.unmount();
    });

    it('preserves the full selection if the ZIP request is interrupted', async () => {
        mocks.chooseDestination.mockResolvedValue('C:/export');
        mocks.exportZip.mockRejectedValue(new Error('Interrupted'));
        const wrapper = mountAlbum();
        await flushPromises();
        await button(wrapper, 'screenshot_album.select').trigger('click');
        await button(wrapper, 'screenshot_album.select_page').trigger('click');
        await button(wrapper, 'screenshot_album.export_zip').trigger('click');
        await flushPromises();
        expect(button(wrapper, first.fileName).attributes('aria-pressed')).toBe(
            'true'
        );
        expect(
            button(wrapper, second.fileName).attributes('aria-pressed')
        ).toBe('true');
        expect(wrapper.text()).not.toContain('screenshot_album.zip_progress');
        wrapper.unmount();
    });
});
