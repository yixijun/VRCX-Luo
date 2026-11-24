export const AUTO_STATUS_PRESENCES = [
    'any',
    'alone',
    'withOthers',
    'noFriends',
    'withFriends'
];

export const AUTO_STATUS_INSTANCE_TYPES = [
    'invite',
    'invite+',
    'friends',
    'friends+',
    'public',
    'groupPublic',
    'groupPlus',
    'groupOnly'
];

export const AUTO_STATUS_VALUES = ['join me', 'active', 'ask me', 'busy'];

/**
 * @typedef {object} AutoStatusRule
 * @property {string} id
 * @property {boolean} enabled
 * @property {string} presence
 * @property {string[]} instanceTypes
 * @property {string[]} favoriteGroups
 * @property {string} status
 * @property {boolean} overrideDescription
 * @property {string} description
 */

/**
 * @typedef {object} AutoStatusWorkflow
 * @property {boolean} enabled
 * @property {AutoStatusRule[]} rules
 */

/**
 * @returns {AutoStatusRule}
 */
export function createAutoStatusRule() {
    const id =
        globalThis.crypto?.randomUUID?.() ??
        `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    return {
        id: `rule-${id}`,
        enabled: false,
        presence: 'alone',
        instanceTypes: [],
        favoriteGroups: [],
        status: 'active',
        overrideDescription: false,
        description: ''
    };
}

/**
 * @param {unknown} value
 * @returns {AutoStatusWorkflow | null}
 */
export function normalizeAutoStatusWorkflow(value) {
    if (!value || typeof value !== 'object') {
        return null;
    }

    const { enabled, rules } = /** @type {Partial<AutoStatusWorkflow>} */ (
        value
    );
    if (typeof enabled !== 'boolean' || !Array.isArray(rules)) {
        return null;
    }

    const ids = new Set();
    const validRules = [];
    for (const rule of rules) {
        if (
            !rule ||
            typeof rule.id !== 'string' ||
            !rule.id.trim() ||
            ids.has(rule.id) ||
            typeof rule.enabled !== 'boolean' ||
            !AUTO_STATUS_PRESENCES.includes(rule.presence) ||
            !Array.isArray(rule.instanceTypes) ||
            !rule.instanceTypes.every((type) =>
                AUTO_STATUS_INSTANCE_TYPES.includes(type)
            ) ||
            !Array.isArray(rule.favoriteGroups) ||
            !rule.favoriteGroups.every(
                (key) => typeof key === 'string' && key.trim()
            ) ||
            !AUTO_STATUS_VALUES.includes(rule.status) ||
            typeof rule.overrideDescription !== 'boolean' ||
            typeof rule.description !== 'string'
        ) {
            continue;
        }

        ids.add(rule.id);
        validRules.push({
            id: rule.id,
            enabled: rule.enabled,
            presence: rule.presence,
            instanceTypes: [...new Set(rule.instanceTypes)],
            favoriteGroups: [...new Set(rule.favoriteGroups)],
            status: rule.status,
            overrideDescription: rule.overrideDescription,
            description: rule.description
        });
    }

    return { enabled, rules: validRules };
}

/**
 * @param {object} legacy
 * @param {boolean} legacy.enabled
 * @param {string[]} legacy.allowedInstanceTypes
 * @param {boolean} legacy.noFriends
 * @param {string[]} legacy.selectedGroups
 * @param {string} legacy.companyStatus
 * @param {string} legacy.aloneStatus
 * @param {boolean} legacy.companyDescEnabled
 * @param {string} legacy.companyDesc
 * @param {boolean} legacy.aloneDescEnabled
 * @param {string} legacy.aloneDesc
 * @returns {AutoStatusWorkflow}
 */
export function migrateLegacyAutoStateWorkflow({
    enabled,
    allowedInstanceTypes,
    noFriends,
    selectedGroups,
    companyStatus,
    aloneStatus,
    companyDescEnabled,
    companyDesc,
    aloneDescEnabled,
    aloneDesc
}) {
    const validInstanceTypes = allowedInstanceTypes.filter((type) =>
        AUTO_STATUS_INSTANCE_TYPES.includes(type)
    );
    const instanceScopeAvailable =
        !allowedInstanceTypes.length || validInstanceTypes.length > 0;
    const favoriteGroups = selectedGroups.filter(
        (key) => typeof key === 'string' && key.trim()
    );
    const friendScopeAvailable =
        !noFriends || !selectedGroups.length || favoriteGroups.length > 0;
    const sharedScope = {
        enabled: instanceScopeAvailable && friendScopeAvailable,
        instanceTypes: validInstanceTypes,
        favoriteGroups
    };

    return normalizeAutoStatusWorkflow({
        enabled: enabled === true,
        rules: [
            {
                ...sharedScope,
                id: 'legacy-alone',
                presence: noFriends ? 'noFriends' : 'alone',
                status: aloneStatus,
                overrideDescription: aloneDescEnabled,
                description: aloneDesc
            },
            {
                ...sharedScope,
                id: 'legacy-company',
                presence: noFriends ? 'withFriends' : 'withOthers',
                status: companyStatus,
                overrideDescription: companyDescEnabled,
                description: companyDesc
            }
        ]
    });
}
