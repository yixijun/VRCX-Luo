const windowName = 'vrcx-desktop-friends-sidebar';

export function openDesktopFriendsSidebarWindow(title, onClosed) {
    const popup = window.open('', windowName, 'popup,width=420,height=720');
    if (!popup || popup.closed) return null;

    const targetDocument = popup.document;
    targetDocument.title = title;
    const base = targetDocument.createElement('base');
    base.href = document.baseURI;
    targetDocument.head.append(base);

    const root = targetDocument.createElement('div');
    root.className = 'h-dvh min-h-0 overflow-hidden';
    targetDocument.body.append(root);

    function syncTheme() {
        for (const name of ['class', 'style', 'lang', 'dir']) {
            const value = document.documentElement.getAttribute(name);
            if (value === null) targetDocument.documentElement.removeAttribute(name);
            else targetDocument.documentElement.setAttribute(name, value);
        }
    }

    let styles = [];
    function syncStyles() {
        for (const style of styles) style.remove();
        styles = Array.from(document.head.querySelectorAll('link[rel="stylesheet"], style'),
            (node) => targetDocument.importNode(node, true)
        );
        targetDocument.head.append(...styles);
    }
    syncTheme();
    syncStyles();

    const themeObserver = new MutationObserver(syncTheme);
    const styleObserver = new MutationObserver(syncStyles);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'lang', 'dir'] });
    styleObserver.observe(document.head, { childList: true, subtree: true, characterData: true });

    function release() {
        themeObserver.disconnect();
        styleObserver.disconnect();
        popup.removeEventListener('pagehide', handlePageHide);
        window.clearInterval(checkClosed);
    }

    function handlePageHide() {
        release();
        onClosed();
    }

    popup.addEventListener('pagehide', handlePageHide, { once: true });
    const checkClosed = window.setInterval(() => {
        if (popup.closed) handlePageHide();
    }, 500);

    return {
        root,
        close() {
            release();
            if (!popup.closed) popup.close();
        }
    };
}
