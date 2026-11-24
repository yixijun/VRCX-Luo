import { languageCodes } from '../localization/locales';

export const desktopChatboxFormats = [
    'translation',
    'original-first',
    'translation-first',
    'custom'
];

export const desktopChatboxDefaults = Object.freeze({
    shortcut: Object.freeze({ key: 89, modifiers: 0 }),
    sendShortcut: Object.freeze({ key: 13, modifiers: 2 }),
    target: 'inherit',
    format: 'translation',
    template: '{original}\n{translation}',
    autoSize: true
});

export function validDesktopChatboxShortcut(shortcut, mode = 'open') {
    const { key, modifiers } = shortcut ?? {};
    const alphaNumeric = (key >= 48 && key <= 57) || (key >= 65 && key <= 90);
    const functionKey = key >= 112 && key <= 122;
    const validKey =
        mode === 'send'
            ? key === 13 ||
              functionKey ||
              (alphaNumeric && (modifiers & 3) !== 0)
            : alphaNumeric || functionKey;
    return (
        Number.isInteger(key) &&
        validKey &&
        Number.isInteger(modifiers) &&
        modifiers >= 0 &&
        modifiers <= 7 &&
        !(key === 115 && modifiers & 1)
    );
}

export function readDesktopChatboxShortcut(event, mode = 'open') {
    if (event.isComposing || event.metaKey || event.repeat) return null;
    const pressed = event.key.toUpperCase();
    let key;
    if (pressed === 'ENTER') key = 13;
    else if (/^[A-Z0-9]$/.test(pressed)) key = pressed.charCodeAt(0);
    else if (/^Digit[0-9]$/.test(event.code))
        key = Number(event.code.slice(-1)) + 48;
    else if (/^F(?:[1-9]|10|11)$/.test(pressed))
        key = Number(pressed.slice(1)) + 111;
    const modifiers =
        Number(event.altKey) |
        (Number(event.ctrlKey) << 1) |
        (Number(event.shiftKey) << 2);
    const shortcut = { key, modifiers };
    return validDesktopChatboxShortcut(shortcut, mode) ? shortcut : null;
}

export function formatDesktopChatboxShortcut({ key, modifiers }) {
    const names = [];
    if (modifiers & 2) names.push('Ctrl');
    if (modifiers & 1) names.push('Alt');
    if (modifiers & 4) names.push('Shift');
    names.push(
        key === 13
            ? 'Enter'
            : key >= 112
              ? `F${key - 111}`
              : String.fromCharCode(key)
    );
    return names.join('+');
}

export function normalizeDesktopChatboxSettings(value) {
    return {
        shortcut: validDesktopChatboxShortcut(value?.shortcut)
            ? { key: value.shortcut.key, modifiers: value.shortcut.modifiers }
            : desktopChatboxDefaults.shortcut,
        sendShortcut: validDesktopChatboxShortcut(value?.sendShortcut, 'send')
            ? {
                  key: value.sendShortcut.key,
                  modifiers: value.sendShortcut.modifiers
              }
            : desktopChatboxDefaults.sendShortcut,
        target: languageCodes.includes(value?.target)
            ? value.target
            : desktopChatboxDefaults.target,
        format: desktopChatboxFormats.includes(value?.format)
            ? value.format
            : desktopChatboxDefaults.format,
        template:
            typeof value?.template === 'string' &&
            value.template.length <= 500 &&
            !value.template.includes('\0') &&
            value.template.includes('{translation}')
                ? value.template
                : desktopChatboxDefaults.template,
        autoSize:
            typeof value?.autoSize === 'boolean'
                ? value.autoSize
                : desktopChatboxDefaults.autoSize
    };
}

export function formatDesktopChatboxTranslation(
    original,
    translation,
    settings
) {
    switch (settings.format) {
        case 'original-first':
            return `${original}\n${translation}`;
        case 'translation-first':
            return `${translation}\n${original}`;
        case 'custom':
            return settings.template.replace(
                /\{(original|translation)\}/g,
                (_, token) => (token === 'original' ? original : translation)
            );
        default:
            return translation;
    }
}
