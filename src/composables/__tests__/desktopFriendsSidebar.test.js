import { expect, it, vi } from 'vitest';
import { useDesktopFriendsSidebar } from '../useDesktopFriendsSidebar';

const preferences = () => ({
    value: null,
    getItem() { return this.value; },
    setItem(_key, value) { this.value = value; }
});

it('only activates the desktop layout after the native window is ready', async () => {
    let complete;
    const native = vi.fn(() => new Promise((resolve) => (complete = resolve)));
    const sidebar = useDesktopFriendsSidebar({ SetDesktopFriendsSidebar: native }, preferences());
    const entered = sidebar.configure(true);
    expect(sidebar.busy.value).toBe(true);
    expect(sidebar.active.value).toBe(false);

    await Promise.resolve();
    complete(true);
    await expect(entered).resolves.toBe(true);
    expect(native).toHaveBeenCalledExactlyOnceWith(true, true, 'right');
    expect(sidebar.active.value).toBe(true);
    expect(sidebar.busy.value).toBe(false);
});

it('restores after a pending transition and keeps its auto-hide choice', async () => {
    const native = vi.fn().mockResolvedValue(true);
    const sidebar = useDesktopFriendsSidebar({ SetDesktopFriendsSidebar: native }, preferences());
    const entering = sidebar.configure(true, false);
    const restoring = sidebar.configure(false);
    await expect(entering).resolves.toBe(true);
    await expect(restoring).resolves.toBe(true);
    expect(native.mock.calls).toEqual([[true, false, 'right'], [false, false, '']]);
    expect(sidebar.active.value).toBe(false);
    expect(sidebar.autoHide.value).toBe(false);
    expect(sidebar.busy.value).toBe(false);
});

it('keeps the previous layout when the host refuses and supports hosts without the feature', async () => {
    const native = vi.fn().mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('closing'));
    const sidebar = useDesktopFriendsSidebar({ SetDesktopFriendsSidebar: native }, preferences());
    await sidebar.configure(true);
    await expect(sidebar.configure(false)).resolves.toBe(false);
    expect(sidebar.active.value).toBe(true);
    expect(sidebar.busy.value).toBe(false);

    const unsupported = useDesktopFriendsSidebar({}, preferences());
    expect(unsupported.supported).toBe(false);
    await expect(unsupported.configure(true)).resolves.toBe(false);
});

it('remembers docking and auto-hide across sessions, including moves made in the native window', async () => {
    const api = { SetDesktopFriendsSidebar: vi.fn().mockResolvedValue(true) };
    const storage = preferences();
    const sidebar = useDesktopFriendsSidebar(api, storage);
    await sidebar.configure(false, false, 'left');
    await sidebar.configure(true);
    expect(api.SetDesktopFriendsSidebar).toHaveBeenLastCalledWith(true, false, 'left');

    sidebar.rememberDock('right');
    const restored = useDesktopFriendsSidebar(api, storage);
    await restored.configure(true);
    expect(api.SetDesktopFriendsSidebar).toHaveBeenLastCalledWith(true, false, 'right');
    await restored.configure(true, true);
    expect(api.SetDesktopFriendsSidebar).toHaveBeenLastCalledWith(true, true, '');
    await restored.configure(true, undefined, 'left');
    expect(api.SetDesktopFriendsSidebar).toHaveBeenLastCalledWith(true, true, 'left');
});
