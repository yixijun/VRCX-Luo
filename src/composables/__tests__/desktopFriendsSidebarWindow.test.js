import { expect, it, vi } from 'vitest';
import { openDesktopFriendsSidebarWindow } from '../desktopFriendsSidebarWindow';

it('waits for the initial stylesheet and keeps it attached through unrelated head mutations', async () => {
    const popupDocument = document.implementation.createHTMLDocument();
    const popup = Object.assign(new EventTarget(), { document: popupDocument, closed: false, close: vi.fn() });
    const open = vi.spyOn(window, 'open').mockReturnValue(popup);
    const source = document.createElement('link');
    source.rel = 'stylesheet';
    source.href = '/assets/sidebar.css';
    const title = document.createElement('meta');
    document.head.append(source);
    const host = openDesktopFriendsSidebarWindow('Sidebar', vi.fn());

    try {
        const cloned = popupDocument.head.querySelector('link');
        expect(host.root.style.visibility).toBe('hidden');
        expect(cloned.href).toBe(source.href);
        cloned.dispatchEvent(new Event('load'));
        expect(host.root.style.visibility).toBe('');

        document.head.append(title);
        await Promise.resolve();
        expect(popupDocument.head.querySelector('link')).toBe(cloned);
    } finally {
        host.close();
        source.remove();
        title.remove();
        open.mockRestore();
    }
});
