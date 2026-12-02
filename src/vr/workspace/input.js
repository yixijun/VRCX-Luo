/** Map a full overlay point into the letterboxed VR viewport, rejecting borders. */
export function mapWorkspacePoint(
    root,
    image,
    x,
    y,
    width = 1024,
    height = 944
) {
    if (![x, y].every(Number.isFinite) || x < 0 || x > 1 || y < 0 || y > 1)
        return null;
    const scale = Math.min(image.width / width, image.height / height);
    if (!(scale > 0)) return null;
    const left = image.left + (image.width - width * scale) / 2;
    const top = image.top + (image.height - height * scale) / 2;
    const px = root.left + x * root.width;
    const py = root.top + y * root.height;
    if (
        px < left ||
        px > left + width * scale ||
        py < top ||
        py > top + height * scale
    )
        return null;
    return {
        x: Math.min((px - left) / (width * scale), 1),
        y: Math.min((py - top) / (height * scale), 1)
    };
}

export function isVrPointerPoint({ x, y }) {
    return [x, y].every(
        (value) => Number.isFinite(value) && value >= 0 && value <= 1
    );
}

/** Match a release to the enabled button that received the controller press. */
export function createVrButtonPointer(selector) {
    let pointed = null;
    let pressed = null;

    function clear() {
        pointed?.removeAttribute('data-vr-pointed');
        pressed?.removeAttribute('data-vr-pressed');
        pointed = pressed = null;
    }

    function update(root, event) {
        if (!root || !isVrPointerPoint(event) || event.phase === 'leave') {
            clear();
            return;
        }

        const rect = root.getBoundingClientRect();
        const target = root.ownerDocument
            .elementFromPoint?.(
                rect.left + Math.min(event.x * rect.width, rect.width - 0.5),
                rect.top + Math.min(event.y * rect.height, rect.height - 0.5)
            )
            ?.closest(selector);
        const button =
            target && root.contains(target) && !target.disabled ? target : null;
        if (button !== pointed) {
            pointed?.removeAttribute('data-vr-pointed');
            pointed = button;
            pointed?.setAttribute('data-vr-pointed', '');
        }

        if (event.button && event.button !== 'left') return;
        if (event.phase === 'down') {
            pressed?.removeAttribute('data-vr-pressed');
            pressed = pointed;
            pressed?.setAttribute('data-vr-pressed', '');
        }
        if (event.phase === 'up') {
            const activate = event.click && pressed && pressed === pointed;
            pressed?.removeAttribute('data-vr-pressed');
            pressed = null;
            if (activate) pointed.click();
        }
    }

    return { update, clear };
}
