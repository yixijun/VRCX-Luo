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
        targetDocument.body.style.backgroundColor = window.getComputedStyle(document.body).backgroundColor;
    }

    const mirroredStyles = new Map();
    const initialLinks = new Set();
    let firstSync = true;
    let revealTimer;

    function reveal() {
        root.style.visibility = '';
        window.clearTimeout(revealTimer);
    }

    function styleSettled(link) {
        if (initialLinks.delete(link) && !initialLinks.size && !firstSync) reveal();
    }

    function syncStyles() {
        const sources = new Set(document.head.querySelectorAll('link[rel="stylesheet"], style'));
        for (const [source, { clone }] of mirroredStyles) {
            if (!sources.has(source)) {
                clone.remove();
                styleSettled(clone);
                mirroredStyles.delete(source);
            }
        }

        let previous = base;
        for (const source of sources) {
            const signature = source.outerHTML;
            let mirror = mirroredStyles.get(source);
            if (mirror?.signature !== signature) {
                const clone = targetDocument.importNode(source, true);
                if (source instanceof HTMLLinkElement) {
                    clone.setAttribute('href', source.href);
                    if (firstSync) {
                        initialLinks.add(clone);
                        clone.addEventListener('load', () => styleSettled(clone), { once: true });
                        clone.addEventListener('error', () => styleSettled(clone), { once: true });
                    }
                }
                mirror?.clone.remove();
                if (mirror) styleSettled(mirror.clone);
                mirror = { signature, clone };
                mirroredStyles.set(source, mirror);
            }
            if (previous.nextSibling !== mirror.clone) previous.after(mirror.clone);
            previous = mirror.clone;
        }
    }
    syncTheme();
    syncStyles();
    firstSync = false;
    if (initialLinks.size) {
        root.style.visibility = 'hidden';
        revealTimer = window.setTimeout(reveal, 2500);
    }

    const themeObserver = new MutationObserver(syncTheme);
    const styleObserver = new MutationObserver(syncStyles);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['class', 'style', 'lang', 'dir'] });
    styleObserver.observe(document.head, { childList: true, subtree: true, characterData: true, attributes: true });

    function release() {
        themeObserver.disconnect();
        styleObserver.disconnect();
        popup.removeEventListener('pagehide', handlePageHide);
        window.clearTimeout(revealTimer);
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
