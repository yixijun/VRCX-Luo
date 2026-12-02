/**
 * @param {Record<string, string>} variables
 * @param {{fallback?: Record<string, string>, background?: string}} [options]
 */
export function readNativeThemeColors(
    variables,
    { fallback = {}, background } = {}
) {
    const theme = { ...fallback };
    if (typeof document === 'undefined' || !document.body || typeof CanvasRenderingContext2D === 'undefined')
        return theme;
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return theme;

    const probe = document.createElement('span');
    probe.style.cssText =
        'position:fixed;visibility:hidden;pointer-events:none';
    document.body.appendChild(probe);
    try {
        const rootStyle = getComputedStyle(document.documentElement);
        for (const [key, variable] of Object.entries(variables)) {
            if (!rootStyle.getPropertyValue(variable).trim()) continue;
            context.clearRect(0, 0, 1, 1);
            if (background && theme[background] && key !== background) {
                context.fillStyle = theme[background];
                context.fillRect(0, 0, 1, 1);
            }
            probe.style.color = `var(${variable})`;
            context.fillStyle = getComputedStyle(probe).color;
            context.fillRect(0, 0, 1, 1);
            const [red, green, blue, alpha] = context.getImageData(
                0,
                0,
                1,
                1
            ).data;
            if (alpha !== 0)
                theme[key] =
                    `#${[red, green, blue].map((value) => value.toString(16).padStart(2, '0')).join('')}`;
        }
    } catch {
        // Native consumers fill in defaults if colors cannot be resolved.
    } finally {
        probe.remove();
    }
    return theme;
}
