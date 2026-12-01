import { expect, it, vi } from 'vitest';
import { useDesktopFriendsSidebar } from '../useDesktopFriendsSidebar';

const preferences = () => ({
    value: null,
    getItem() { return this.value; },
    setItem(_key, value) { this.value = value; }
});

const openPopup = () => ({ root: document.createElement('div'), close: vi.fn() });

it('only activates the desktop layout after the native window is ready', async () => {
    let complete;
    const native = vi.fn(() => new Promise((resolve) => (complete = resolve)));
    const sidebar = useDesktopFriendsSidebar({ SetDesktopFriendsSidebarWindow: native }, preferences(), openPopup);
    const entered = sidebar.configure(true);
    expect(sidebar.busy.value).toBe(true);
    expect(sidebar.active.value).toBe(false);

    await Promise.resolve();
    complete(true);
    await expect(entered).resolves.toBe(true);
    expect(native).toHaveBeenCalledExactlyOnceWith(true, true, 'right', '');
    expect(sidebar.active.value).toBe(true);
    expect(sidebar.busy.value).toBe(false);
});

it('restores after a pending transition and keeps its auto-hide choice', async () => {
    const native = vi.fn().mockResolvedValue(true);
    const sidebar = useDesktopFriendsSidebar({ SetDesktopFriendsSidebarWindow: native }, preferences(), openPopup);
    const entering = sidebar.configure(true, false);
    const restoring = sidebar.configure(false);
    await expect(entering).resolves.toBe(true);
    await expect(restoring).resolves.toBe(true);
    expect(native.mock.calls).toEqual([[true, false, 'right', ''], [false, false, '', '']]);
    expect(sidebar.active.value).toBe(false);
    expect(sidebar.autoHide.value).toBe(false);
    expect(sidebar.busy.value).toBe(false);
});

it('keeps the previous layout when the host refuses and supports hosts without the feature', async () => {
    const native = vi.fn().mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('closing'));
    const sidebar = useDesktopFriendsSidebar({ SetDesktopFriendsSidebarWindow: native }, preferences(), openPopup);
    await sidebar.configure(true);
    await expect(sidebar.configure(false)).resolves.toBe(false);
    expect(sidebar.active.value).toBe(true);
    expect(sidebar.busy.value).toBe(false);

    const unsupported = useDesktopFriendsSidebar({}, preferences(), openPopup);
    expect(unsupported.supported).toBe(false);
    await expect(unsupported.configure(true)).resolves.toBe(false);
});

it('remembers docking and auto-hide across sessions, including moves made in the native window', async () => {
    const api = { SetDesktopFriendsSidebarWindow: vi.fn().mockResolvedValue(true) };
    const storage = preferences();
    const sidebar = useDesktopFriendsSidebar(api, storage, openPopup);
    await sidebar.configure(false, false, 'left');
    await sidebar.configure(true);
    expect(api.SetDesktopFriendsSidebarWindow).toHaveBeenLastCalledWith(true, false, 'left', '');

    sidebar.rememberDock('right');
    const restored = useDesktopFriendsSidebar(api, storage, openPopup);
    await restored.configure(true);
    expect(api.SetDesktopFriendsSidebarWindow).toHaveBeenLastCalledWith(true, false, 'right', '');
    await restored.configure(true, true);
    expect(api.SetDesktopFriendsSidebarWindow).toHaveBeenLastCalledWith(true, true, '', '');
    await restored.configure(true, undefined, 'left');
    expect(api.SetDesktopFriendsSidebarWindow).toHaveBeenLastCalledWith(true, true, 'left', '');
});

it('leaves the switch off when the popup is blocked', async () => {
    const native = vi.fn().mockResolvedValue(true);
    const sidebar = useDesktopFriendsSidebar(
        { SetDesktopFriendsSidebarWindow: native }, preferences(), () => null
    );

    await expect(sidebar.configure(true)).resolves.toBe(false);
    expect(sidebar.active.value).toBe(false);
    expect(sidebar.target.value).toBeNull();
});
