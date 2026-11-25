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
    translationEnabled: false,
    sendTranslation: false,
    showPreview: true,
    targets: Object.freeze(['inherit']),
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

const translationToken = /\{translation(?::([\w-]+))?\}/g;

export function validDesktopChatboxTemplate(template) {
    return (
        typeof template === 'string' &&
        template.length <= 500 &&
        !template.includes('\0') &&
        Array.from(template.matchAll(translationToken)).some(
            ([, language]) => !language || languageCodes.includes(language)
        )
    );
}

export function normalizeDesktopChatboxSettings(value) {
    const targets = Array.isArray(value?.targets)
        ? value.targets
        : [value?.target];
    const explicitTargets = [
        ...new Set(targets.filter((target) => languageCodes.includes(target)))
    ];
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
        translationEnabled: value?.translationEnabled === true,
        sendTranslation: value?.sendTranslation === true,
        showPreview:
            typeof value?.showPreview === 'boolean'
                ? value.showPreview
                : desktopChatboxDefaults.showPreview,
        targets: explicitTargets.length
            ? explicitTargets
            : desktopChatboxDefaults.targets,
        format: desktopChatboxFormats.includes(value?.format)
            ? value.format
            : desktopChatboxDefaults.format,
        template: validDesktopChatboxTemplate(value?.template)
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
    translations,
    settings
) {
    const translation = translations.map(({ text }) => text).join('\n');
    switch (settings.format) {
        case 'original-first':
            return `${original}\n${translation}`;
        case 'translation-first':
            return `${translation}\n${original}`;
        case 'custom':
            return settings.template.replace(
                /\{(?:(original)|translation(?::([\w-]+))?)\}/g,
                (placeholder, isOriginal, language) => {
                    if (isOriginal) return original;
                    if (!language) return translation;
                    if (!languageCodes.includes(language)) return placeholder;
                    return translations.find((result) => result.language === language)?.text ?? '';
                }
            );
        default:
            return translation;
    }
}
