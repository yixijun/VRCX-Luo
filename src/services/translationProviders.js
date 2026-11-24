export const claudeTranslationDefaults = Object.freeze({
    endpoint: 'https://api.anthropic.com/v1',
    model: 'claude-haiku-4-5',
    key: '',
    prompt: ''
});

export function normalizeClaudeTranslationConfig(config) {
    return Object.fromEntries(
        Object.entries(claudeTranslationDefaults).map(([key, fallback]) => [
            key,
            typeof config?.[key] === 'string'
                ? config[key].trim() || fallback
                : fallback
        ])
    );
}

export function resolveClaudeEndpoint(endpoint, resource) {
    const url = new URL(endpoint);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        throw new Error('Invalid translation endpoint protocol');
    }
    const path = url.pathname.replace(/\/+$/, '');
    const base = path.replace(/\/(messages|models)$/, '');
    const needsVersion = base === path && !/\/v\d+$/.test(base);
    url.pathname = `${base}${needsVersion ? '/v1' : ''}/${resource}`;
    url.hash = '';
    return url.toString();
}

export function claudeHeaders(key) {
    return {
        'x-api-key': key,
        'anthropic-version': '2023-06-01'
    };
}

function readTokenCount(value) {
    return Number.isSafeInteger(value) && value >= 0 ? value : null;
}

export function normalizeTranslationUsage(provider, usage) {
    const claude = provider === 'claude';
    let input = readTokenCount(
        claude ? usage?.input_tokens : usage?.prompt_tokens
    );
    const output = readTokenCount(
        claude ? usage?.output_tokens : usage?.completion_tokens
    );
    if (claude && input !== null) {
        input +=
            (readTokenCount(usage?.cache_creation_input_tokens) ?? 0) +
            (readTokenCount(usage?.cache_read_input_tokens) ?? 0);
    }
    const sum = input !== null && output !== null ? input + output : null;
    const reportedTotal = readTokenCount(usage?.total_tokens);
    const total = claude ? sum ?? reportedTotal : reportedTotal ?? sum;
    return input === null && output === null && total === null
        ? null
        : { input, output, total };
}
