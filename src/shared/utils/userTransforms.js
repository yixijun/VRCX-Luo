import { removeEmojis, replaceBioSymbols } from './base/string';

const TRUST_RANKS = [
    { tag: 'system_trust_veteran', level: 'Trusted User', color: 'veteran', order: 5 },
    { tag: 'system_trust_trusted', level: 'Known User', color: 'trusted', order: 4 },
    { tag: 'system_trust_known', level: 'User', color: 'known', order: 3 },
    { tag: 'system_trust_basic', level: 'New User', color: 'basic', order: 2 }
];

/** Keep cached rank tags when a partial user update has no rank information. */
export function mergeUserTrustTags(json, previousTags, trustTagsComplete) {
    const { tags } = json;
    if (!Array.isArray(tags) || (!trustTagsComplete && tags.length === 0)) {
        delete json.tags;
        return false;
    }
    if (trustTagsComplete || TRUST_RANKS.some(({ tag }) => tags.includes(tag))) return true;

    const cachedRankTags = TRUST_RANKS.filter(({ tag }) => previousTags?.includes(tag)).map(({ tag }) => tag);
    if (cachedRankTags.length) json.tags = [...tags, ...cachedRankTags];
    return false;
}

/**
 * Sanitize user JSON fields before applying to cache.
 * Applies replaceBioSymbols to statusDescription, bio, note;
 * removeEmojis to statusDescription;
 * strips robot avatar URL.
 * @param {object} json - Raw user API response
 * @param {string} robotUrl - The robot/default avatar URL to strip
 * @returns {object} The mutated json (same reference)
 */
export function sanitizeUserJson(json, robotUrl) {
    if (json.statusDescription) {
        json.statusDescription = replaceBioSymbols(json.statusDescription);
        json.statusDescription = removeEmojis(json.statusDescription);
    }
    if (typeof json.bio === 'string') {
        json.bio = replaceBioSymbols(json.bio);
    } else {
        // Missing/null profile fields are not evidence that a Bio was cleared.
        delete json.bio;
    }
    if (json.note) {
        json.note = replaceBioSymbols(json.note);
    }
    if (robotUrl && json.currentAvatarImageUrl === robotUrl) {
        delete json.currentAvatarImageUrl;
        delete json.currentAvatarThumbnailImageUrl;
    }
    return json;
}

/**
 * Compute trust level, moderator status, and troll status from user tags.
 * Pure function — no store dependencies.
 * @param {string[]} tags - User tags array
 * @param {string} developerType - User's developerType field
 * @returns {{
 *   trustLevel: string,
 *   trustClass: string,
 *   trustSortNum: number,
 *   isModerator: boolean,
 *   isTroll: boolean,
 *   isProbableTroll: boolean,
 *   trustColorKey: string
 * }}
 */
export function computeTrustLevel(tags, developerType) {
    let isModerator = Boolean(developerType) && developerType !== 'none';
    let isTroll = false;
    let isProbableTroll = false;
    const rank = TRUST_RANKS.find(({ tag }) => tags.includes(tag));
    const trustLevel = rank?.level || 'Visitor';
    let trustColorKey = rank?.color || 'untrusted';
    const trustClass = `x-tag-${trustColorKey}`;
    let trustSortNum = rank?.order || 1;

    if (tags.includes('admin_moderator')) {
        isModerator = true;
    }
    if (tags.includes('system_troll')) {
        isTroll = true;
    }
    if (tags.includes('system_probable_troll') && !isTroll) {
        isProbableTroll = true;
    }

    if (isTroll || isProbableTroll) {
        trustColorKey = 'troll';
        trustSortNum += 0.1;
    }
    if (isModerator) {
        trustColorKey = 'vip';
        trustSortNum += 0.3;
    }

    return {
        trustLevel,
        trustClass,
        trustSortNum,
        isModerator,
        isTroll,
        isProbableTroll,
        trustColorKey
    };
}

/**
 * Determine the effective user platform.
 * @param {string} platform - Current platform
 * @param {string} lastPlatform - Last known platform
 * @returns {string} Resolved platform
 */
export function computeUserPlatform(platform, lastPlatform) {
    if (platform && platform !== 'offline' && platform !== 'web') {
        return platform;
    }
    return lastPlatform || '';
}

/**
 * Detect which properties changed between an existing ref and incoming JSON.
 * Compares primitives directly; arrays via arraysMatchFn.
 * @param {object} ref - The existing cached object
 * @param {object} json - The incoming update
 * @param {(a: any[], b: any[]) => boolean} arraysMatchFn - Function to compare arrays
 * @returns {{ hasPropChanged: boolean, changedProps: object }}
 */
export function diffObjectProps(ref, json, arraysMatchFn) {
    const changedProps = {};
    let hasPropChanged = false;

    // Only compare primitive values
    for (const prop in ref) {
        if (typeof json[prop] === 'undefined') {
            continue;
        }
        if (ref[prop] === null || typeof ref[prop] !== 'object') {
            changedProps[prop] = true;
        }
    }

    // Check json props against ref (including array comparison)
    for (const prop in json) {
        if (typeof ref[prop] === 'undefined') {
            continue;
        }
        if (Array.isArray(json[prop]) && Array.isArray(ref[prop])) {
            if (!arraysMatchFn(json[prop], ref[prop])) {
                changedProps[prop] = true;
            }
        } else if (json[prop] === null || typeof json[prop] !== 'object') {
            changedProps[prop] = true;
        }
    }

    // Resolve actual changes
    for (const prop in changedProps) {
        const asIs = ref[prop];
        const toBe = json[prop];
        if (asIs === toBe) {
            delete changedProps[prop];
        } else {
            hasPropChanged = true;
            changedProps[prop] = [toBe, asIs];
        }
    }

    return { hasPropChanged, changedProps };
}

/**
 * Create a default user ref object with all expected fields.
 * Returns a plain object (caller wraps in reactive() if needed).
 * @param {object} json - API response to merge
 * @returns {object} Default user object with json spread on top
 */
export function createDefaultUserRef(json) {
    return {
        acceptedPrivacyVersion: 0,
        acceptedTOSVersion: 0,
        accountDeletionDate: null,
        accountDeletionLog: null,
        ageVerificationStatus: '',
        ageVerified: false,
        allowAvatarCopying: false,
        appleDetails: {},
        badges: [],
        bannerColor: '',
        bannerType: '',
        bannerUrl: '',
        bio: '',
        bioLinks: [],
        iconUrl: '',
        currentAvatarImageUrl: '',
        currentAvatarTags: [],
        currentAvatarThumbnailImageUrl: '',
        date_joined: '',
        developerType: '',
        discordId: '',
        displayName: '',
        friendKey: '',
        friendRequestStatus: '',
        iconFrame: '',
        id: '',
        instanceId: '',
        isEconomyCreator: false,
        isFriend: false,
        last_activity: '',
        last_login: '',
        last_mobile: null,
        last_platform: '',
        location: '',
        nameplateEffect: '',
        platform: '',
        note: null,
        profileEffect: '',
        profilePicOverride: '',
        profilePicOverrideThumbnail: '',
        pronouns: '',
        state: '',
        status: '',
        statusDescription: '',
        tags: [],
        travelingToInstance: '',
        travelingToLocation: '',
        travelingToWorld: '',
        userIcon: '',
        worldId: '',
        // only in bulk request
        fallbackAvatar: '',
        // VRCX
        $location: {},
        $location_at: Date.now(),
        $online_for: Date.now(),
        $travelingToTime: Date.now(),
        $offline_for: null,
        $active_for: Date.now(),
        $isVRCPlus: false,
        $isModerator: false,
        $isTroll: false,
        $isProbableTroll: false,
        $trustLevel: 'Visitor',
        $trustLevelKnown: false,
        $trustClass: 'x-tag-untrusted',
        $userColour: '',
        $trustSortNum: 1,
        $languages: [],
        $joinCount: 0,
        $timeSpent: 0,
        $lastSeen: '',
        $mutualCount: 0,
        $mutualOptedOut: false,
        $nickName: '',
        $memo: '',
        $previousLocation: '',
        $customTag: '',
        $customTagColour: '',
        $friendNumber: 0,
        $platform: '',
        $moderations: {},
        //
        ...json
    };
}
