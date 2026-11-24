import { beforeEach, describe, expect, test, vi } from 'vitest';
import { reactive, ref } from 'vue';
import { flushPromises, mount } from '@vue/test-utils';

const push = vi.fn();
const showGalleryPage = vi.fn();
const showVRChatConfig = vi.fn();
const showLaunchOptions = vi.fn();
const showRegistryBackupDialog = vi.fn();
const openDialog = vi.fn();
const getString = vi.fn();
const setString = vi.fn();
const friends = ref([]);
const desktopChatbox = reactive({
    supported: true,
    enabled: false,
    ready: true,
    setupFailed: false,
    setEnabled: vi.fn(),
    updateSettings: vi.fn(),
    settings: {
        shortcut: { key: 89, modifiers: 0 },
        target: 'inherit',
        format: 'translation',
        template: '{original}\n{translation}',
        autoSize: true
    }
});
let routeName = 'not-tools';

vi.mock('vue-router', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        useRouter: () => ({ push }),
        useRoute: () => ({
            get name() {
                return routeName;
            }
        })
    };
});

vi.mock('vue-i18n', () => ({
    useI18n: () => ({ t: (key) => key })
}));

vi.mock('pinia', async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        storeToRefs: (store) => store
    };
});

vi.mock('../../../stores', () => ({
    useFriendStore: () => ({ friends }),
    useGalleryStore: () => ({ showGalleryPage }),
    useToolsStore: () => ({ openDialog }),
    useAdvancedSettingsStore: () => ({ showVRChatConfig, translationApi: false, setTranslationApi: vi.fn() }),
    useLaunchStore: () => ({ showLaunchOptions }),
    useVrcxStore: () => ({ showRegistryBackupDialog })
}));

vi.mock('../../../stores/desktopChatbox', () => ({
    useDesktopChatboxStore: () => desktopChatbox
}));

vi.mock('../../../composables/useToolNavPinning', () => ({
    useToolNavPinning: () => ({
        pinToolToNav: vi.fn(),
        pinnedToolKeys: new Set(),
        refreshPinnedState: vi.fn().mockResolvedValue(undefined),
        unpinToolFromNav: vi.fn()
    })
}));

vi.mock('../../../services/config.js', () => ({
    default: {
        getString: (...args) => getString(...args),
        setString: (...args) => setString(...args)
    }
}));

vi.mock('../dialogs/AutoChangeStatusDialog.vue', () => ({
    default: { template: '<div />' }
}));

vi.mock('../../../components/ui/tooltip', () => ({
    TooltipWrapper: {
        template: '<div><slot /></div>',
        props: ['content', 'disabled', 'side']
    }
}));

import Tools from '../Tools.vue';
import FloatingWindows from '../FloatingWindows.vue';

function findToolItemByTitle(wrapper, titleKey) {
    return wrapper
        .findAllComponents({ name: 'ToolItem' })
        .find((component) => component.props('title') === titleKey);
}

function findCategoryHeaderByTitle(wrapper, titleKey) {
    return wrapper
        .findAll('div.cursor-pointer')
        .find((node) => node.text().includes(titleKey));
}

describe('Tools.vue', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        routeName = 'not-tools';
        getString.mockResolvedValue('{}');
    });

    test('opens the single screenshot album tool', async () => {
        const wrapper = mount(Tools);
        await flushPromises();

        const screenshotItem = findToolItemByTitle(
            wrapper,
            'view.tools.pictures.screenshot_album'
        );

        expect(screenshotItem).toBeTruthy();
        await screenshotItem.trigger('click');

        expect(push).toHaveBeenCalledWith({ name: 'screenshot-album' });
        expect(
            findToolItemByTitle(wrapper, 'view.tools.pictures.screenshot')
        ).toBeUndefined();
    });

    test('opens Floating Windows from its own tool entry', async () => {
        const wrapper = mount(Tools);
        await flushPromises();
        await findToolItemByTitle(
            wrapper,
            'view.tools.floating_windows.title'
        ).trigger('click');
        expect(push).toHaveBeenCalledWith({ name: 'floating-windows' });
    });

    test('clicking gallery tool calls showGalleryPage', async () => {
        const wrapper = mount(Tools);
        await flushPromises();

        const galleryItem = findToolItemByTitle(
            wrapper,
            'view.tools.pictures.gallery'
        );

        expect(galleryItem).toBeTruthy();
        await galleryItem.trigger('click');

        expect(push).toHaveBeenCalledWith({ name: 'gallery' });
    });

    test('toggle category persists collapsed state', async () => {
        const wrapper = mount(Tools);
        await flushPromises();

        const imageCategoryHeader = findCategoryHeaderByTitle(
            wrapper,
            'view.tools.pictures.header'
        );

        expect(imageCategoryHeader).toBeTruthy();
        await imageCategoryHeader.trigger('click');

        expect(setString).toHaveBeenCalledWith(
            'VRCX_toolsCategoryCollapsed',
            expect.stringContaining('"image":true')
        );
    });

    test('loads stored collapsed state before toggling category', async () => {
        getString.mockResolvedValue('{"image":true}');

        const wrapper = mount(Tools);
        await flushPromises();

        const imageCategoryHeader = findCategoryHeaderByTitle(
            wrapper,
            'view.tools.pictures.header'
        );

        expect(imageCategoryHeader).toBeTruthy();
        await imageCategoryHeader.trigger('click');

        expect(setString).toHaveBeenCalledWith(
            'VRCX_toolsCategoryCollapsed',
            expect.stringContaining('"image":false')
        );
    });

    test('clicking memory cleanup tool opens memory cleanup dialog', async () => {
        const wrapper = mount(Tools);
        await flushPromises();

        const memoryCleanupItem = findToolItemByTitle(
            wrapper,
            'view.tools.system_tools.memory_cleanup'
        );

        expect(memoryCleanupItem).toBeTruthy();
        await memoryCleanupItem.trigger('click');

        expect(openDialog).toHaveBeenCalledWith('memoryCleanup');
    });
});

describe('FloatingWindows.vue', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        desktopChatbox.supported = true;
        desktopChatbox.enabled = true;
    });

    test('reads and updates the existing quick chat setting', async () => {
        const wrapper = mount(FloatingWindows);
        const toggle = wrapper.get('[role="switch"]');
        expect(toggle.attributes('aria-checked')).toBe('true');
        await toggle.trigger('click');
        expect(desktopChatbox.setEnabled).toHaveBeenCalledExactlyOnceWith(false);
        wrapper.unmount();
    });

    test('disables quick chat when the host capability is unavailable', () => {
        desktopChatbox.supported = false;
        const wrapper = mount(FloatingWindows);
        expect(wrapper.get('[role="switch"]').attributes('disabled')).toBeDefined();
        expect(wrapper.text()).toContain('view.tools.floating_windows.quick_chat_unavailable');
        wrapper.unmount();
    });

    test('records a replacement shortcut without changing the enable switch', async () => {
        const wrapper = mount(FloatingWindows);
        const record = wrapper.get('button[aria-labelledby="quick-chat-shortcut-label quick-chat-shortcut-value"]');
        await record.trigger('click');
        await record.trigger('keydown', { key: 'k', code: 'KeyK', ctrlKey: true, altKey: true });
        expect(desktopChatbox.updateSettings).toHaveBeenCalledExactlyOnceWith({ shortcut: { key: 75, modifiers: 3 } });
        expect(desktopChatbox.setEnabled).not.toHaveBeenCalled();
        wrapper.unmount();
    });
});
