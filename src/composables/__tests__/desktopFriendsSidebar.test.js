import { expect, it, vi } from 'vitest';
import { useDesktopFriendsSidebar } from '../useDesktopFriendsSidebar';

it('only activates the desktop layout after the native window is ready', async () => {
    let complete;
    const native = vi.fn(() => new Promise((resolve) => (complete = resolve)));
    const sidebar = useDesktopFriendsSidebar({ SetDesktopFriendsSidebar: native });
    const entered = sidebar.configure(true);
    expect(sidebar.busy.value).toBe(true);
    expect(sidebar.active.value).toBe(false);

    await Promise.resolve();
    complete(true);
    await expect(entered).resolves.toBe(true);
    expect(native).toHaveBeenCalledExactlyOnceWith(true, true);
    expect(sidebar.active.value).toBe(true);
    expect(sidebar.busy.value).toBe(false);
});

it('restores after a pending transition and keeps its auto-hide choice', async () => {
    const native = vi.fn().mockResolvedValue(true);
    const sidebar = useDesktopFriendsSidebar({ SetDesktopFriendsSidebar: native });
    const entering = sidebar.configure(true, false);
    const restoring = sidebar.configure(false);
    await expect(entering).resolves.toBe(true);
    await expect(restoring).resolves.toBe(true);
    expect(native.mock.calls).toEqual([[true, false], [false, false]]);
    expect(sidebar.active.value).toBe(false);
    expect(sidebar.autoHide.value).toBe(false);
    expect(sidebar.busy.value).toBe(false);
});

it('keeps the previous layout when the host refuses and supports hosts without the feature', async () => {
    const native = vi.fn().mockResolvedValueOnce(true).mockRejectedValueOnce(new Error('closing'));
    const sidebar = useDesktopFriendsSidebar({ SetDesktopFriendsSidebar: native });
    await sidebar.configure(true);
    await expect(sidebar.configure(false)).resolves.toBe(false);
    expect(sidebar.active.value).toBe(true);
    expect(sidebar.busy.value).toBe(false);

    const unsupported = useDesktopFriendsSidebar({});
    expect(unsupported.supported).toBe(false);
    await expect(unsupported.configure(true)).resolves.toBe(false);
});
