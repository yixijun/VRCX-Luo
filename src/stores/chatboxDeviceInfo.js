const gibibyte = 1024 ** 3;

export const chatboxDeviceFields = [
    'cpuName',
    'cpuLoad',
    'gpuName',
    'gpuLoad',
    'vramUsed',
    'vramTotal',
    'ramUsed',
    'ramTotal'
];

function formatUsage(load) {
    return Number.isFinite(load) && load >= 0
        ? `${Math.round(Math.min(load, 100))}%`
        : '';
}

function formatName(model) {
    return typeof model === 'string'
        ? model.replaceAll('\0', '').replace(/\s+/g, ' ').trim()
        : '';
}

function deviceLine(label, model, load) {
    const name = formatName(model);
    const usage = formatUsage(load);
    return {
        prefix: `${label}: `,
        name,
        suffix: name && usage ? ` · ${usage}` : usage
    };
}

export function formatChatboxDeviceSummary(info, limit) {
    if (!info || limit <= 0) return '';

    const cpu = formatUsage(info.cpuLoad);
    const gpu = formatUsage(info.gpuLoad);
    const cpuName = formatName(info.cpuName);
    const gpuName = formatName(info.gpuName);
    const parts = [
        cpu && `CPU ${cpu}`,
        gpu && `GPU ${gpu}`,
        memoryLine('VRAM', info.vramUsed, info.vramTotal),
        memoryLine('RAM', info.ramUsed, info.ramTotal),
        cpuName && `CPU: ${cpuName}`,
        gpuName && `GPU: ${gpuName}`
    ];
    let summary = '';
    for (const part of parts) {
        if (!part) continue;
        const next = summary ? `${summary} · ${part}` : part;
        if (next.length <= limit) summary = next;
    }
    return summary;
}

function memoryLine(label, used, total) {
    const format = (bytes) =>
        Number.isFinite(bytes) && bytes >= 0
            ? (bytes / gibibyte).toFixed(1)
            : '';
    const usedText = format(used);
    const totalText = format(total);
    if (usedText && totalText) return `${label}: ${usedText}/${totalText} GiB`;
    if (usedText) return `${label} used: ${usedText} GiB`;
    return totalText ? `${label} total: ${totalText} GiB` : '';
}

export function formatChatboxDeviceInfo(info, limit) {
    if (!info || typeof info !== 'object') return '';

    const devices = [
        deviceLine('CPU', info.cpuName, info.cpuLoad),
        deviceLine('GPU', info.gpuName, info.gpuLoad)
    ].filter(({ name, suffix }) => name || suffix);
    const memory = [
        memoryLine('VRAM', info.vramUsed, info.vramTotal),
        memoryLine('RAM', info.ramUsed, info.ramTotal)
    ].filter(Boolean);
    const fixedLength = [
        ...devices.map(({ prefix, suffix }) => prefix + suffix),
        ...memory
    ].join('\n').length;
    let remainingNames = devices.filter(({ name }) => name).length;
    let remainingSpace = limit - fixedLength;

    const lines = devices.map(({ prefix, name, suffix }) => {
        if (!name) return prefix + suffix;
        const budget = Math.floor(remainingSpace / remainingNames);
        remainingNames--;
        const truncated =
            name.length > budget
                ? `${name
                      .slice(0, Math.max(0, budget - 1))
                      .replace(/[\uD800-\uDBFF]$/, '')
                      .trimEnd()}…`
                : name;
        remainingSpace -= truncated.length;
        return prefix + truncated + suffix;
    });
    return [...lines, ...memory].join('\n');
}
