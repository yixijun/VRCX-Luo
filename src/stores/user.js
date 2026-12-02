import { computed, reactive, ref, shallowReactive, watch } from 'vue';
import { defineStore } from 'pinia';
import {
    compareByCreatedAt,
    compareByDisplayName,
    compareByLocationAt,
    compareByName,
    compareByUpdatedAt,
    isRealInstance,
    parseLocation,
    replaceBioSymbols
} from '../shared/utils';
import { getAllUserMemos } from '../coordinators/memoCoordinator';
import {
    cosmeticsRequest,
    instanceRequest,
    userRequest,
    marketplaceRequest
} from '../api';
import { AppDebug } from '../services/appConfig';
import { database } from '../services/database';
import { processBulk } from '../services/request';
import { runUpdateCurrentUserLocationFlow } from '../coordinators/locationCoordinator';
import { getProfileEditorSeed } from '../shared/utils/profileEditor';
import { useAppearanceSettingsStore } from './settings/appearance';
import { useFriendStore } from './friend';
import { useInstanceStore } from './instance';
import { useLocationStore } from './location';
import { syncFriendSearchIndex } from '../coordinators/searchIndexCoordinator';
import { useUiStore } from './ui';
import { watchState } from '../services/watchState';
import { accountHub } from '../services/accountHub';
import {
    captureMarketplaceAccount,
    isPrimaryMarketplaceAccount
} from '../services/marketplaceAccount';
import * as workerTimers from 'worker-timers';
export const useUserStore = defineStore('User', () => {
    const appearanceSettingsStore = useAppearanceSettingsStore();
    const friendStore = useFriendStore();
    const locationStore = useLocationStore();
    const instanceStore = useInstanceStore();
    const uiStore = useUiStore();

    const currentUser = ref({
        acceptedPrivacyVersion: 0,
        acceptedTOSVersion: 0,
        accountDeletionDate: null,
        accountDeletionLog: null,
        accountStanding: '',
        activeFriends: [],
        ageVerificationStatus: '',
        ageVerified: false,
        allowAvatarCopying: false,
        badges: [],
        bannerColor: '',
        bannerType: 'color',
        bannerUrl: '',
        bio: '',
        bioLinks: [],
        currentAvatar: '',
        currentAvatarImageUrl: '',
        currentAvatarTags: [],
        currentAvatarThumbnailImageUrl: '',
        date_joined: '',
        developerType: '',
        discordDetails: {
            global_name: '',
            id: ''
        },
        discordId: '',
        displayName: '',
        emailVerified: false,
        fallbackAvatar: '',
        friendGroupNames: [],
        friendKey: '',
        friends: [],
        googleId: '',
        hasBirthday: false,
        hasDiscordFriendsOptOut: false,
        hasEmail: false,
        hasLoggedInFromClient: false,
        hasPendingEmail: false,
        hasSharedConnectionsOptOut: false,
        hideContentFilterSettings: false,
        homeLocation: '',
        iconUrl: '',
        id: '',
        isAdult: true,
        isBoopingEnabled: false,
        isFriend: false,
        last_activity: '',
        last_login: '',
        last_mobile: null,
        last_platform: '',
        obfuscatedEmail: '',
        obfuscatedPendingEmail: '',
        oculusId: '',
        offlineFriends: [],
        onlineFriends: [],
        pastDisplayNames: [],
        picoId: '',
        presence: {
            avatarThumbnail: '',
            currentAvatarTags: '',
            debugflag: '',
            displayName: '',
            groups: [],
            id: '',
            instance: '',
            instanceType: '',
            platform: '',
            profilePicOverride: '',
            status: '',
            travelingToInstance: '',
            travelingToWorld: '',
            userIcon: '',
            world: ''
        },
        profilePicOverride: '',
        profilePicOverrideThumbnail: '',
        pronouns: '',
        queuedInstance: '',
        state: '',
        status: '',
        statusDescription: '',
        statusFirstTime: false,
        statusHistory: [],
        steamDetails: {},
        steamId: '',
        tags: [],
        twoFactorAuthEnabled: false,
        twoFactorAuthEnabledDate: null,
        unsubscribe: false,
        updated_at: '',
        userIcon: '',
        userLanguage: '',
        userLanguageCode: '',
        username: '',
        viveId: '',
        // VRCX
        $online_for: Date.now(),
        $offline_for: null,
        $location_at: Date.now(),
        $travelingToTime: Date.now(),
        $previousAvatarSwapTime: null,
        $homeLocation: {},
        $isVRCPlus: false,
        $isModerator: false,
        $isTroll: false,
        $isProbableTroll: false,
        $trustLevel: 'Visitor',
        $trustClass: 'x-tag-untrusted',
        $userColour: '',
        $trustSortNum: 1,
        $languages: [],
        $locationTag: '',
        $travelingToLocation: ''
    });

    const userDialog = ref({
        visible: false,
        loading: false,
        activeTab: 'Info',
        lastActiveTab: 'Info',
        id: '',
        ref: {},
        publicProfileRef: {},
        // Incremented after a profile bio snapshot is persisted so the
        // profile tab can refresh its diff after the asynchronous write.
        bioSnapshotVersion: 0,
        theme: {
            iconColor: 'var(--muted-foreground)',
            buttonColor: 'var(--primary)',
            subtextColor: 'var(--muted-foreground)'
        },
        friend: {},
        isFriend: false,
        note: '',
        incomingRequest: false,
        outgoingRequest: false,
        isBlock: false,
        isMute: false,
        isHideAvatar: false,
        isShowAvatar: false,
        isInteractOff: false,
        isMuteChat: false,
        isFavorite: false,
        $location: {},
        $homeLocationName: '',
        users: [],
        instance: {
            id: '',
            tag: '',
            $location: {},
            friendCount: 0,
            users: [],
            shortName: '',
            ref: {}
        },
        worlds: [],
        avatars: [],
        licensedAvatars: [],
        isWorldsLoading: false,
        isFavoriteWorldsLoading: false,
        isAvatarsLoading: false,
        isGroupsLoading: false,
        userFavoriteWorlds: [],
        userGroups: {
            groups: [],
            ownGroups: [],
            mutualGroups: [],
            remainingGroups: []
        },

        worldSorting: {
            name: 'dialog.user.worlds.sorting.updated',
            value: 'updated'
        },
        worldOrder: {
            name: 'dialog.user.worlds.order.descending',
            value: 'descending'
        },
        groupSorting: {
            name: 'dialog.user.groups.sorting.alphabetical',
            value: 'alphabetical'
        },
        mutualFriendSorting: {
            name: 'dialog.user.mutual_friends.sorting.alphabetical',
            value: 'alphabetical'
        },
        avatarSorting: 'update',
        avatarReleaseStatus: 'all',
        memo: '',
        $avatarInfo: {
            ownerId: '',
            avatarName: '',
            fileCreatedAt: ''
        },
        representedGroup: {
            bannerId: '',
            bannerUrl: '',
            description: '',
            discriminator: '',
            groupId: '',
            iconUrl: '',
            id: '',
            isRepresenting: false,
            memberCount: 0,
            memberVisibility: '',
            name: '',
            ownerId: '',
            privacy: '',
            shortCode: '',
            $thumbnailUrl: '',
            $memberId: ''
        },
        isRepresentedGroupLoading: false,
        joinCount: 0,
        timeSpent: 0,
        lastSeen: '',
        avatarModeration: 0,
        previousDisplayNames: [],
        dateFriended: '',
        unFriended: false,
        dateFriendedInfo: [],
        trustLevelHistory: [],
        trustLevelHistoryLoading: false,
        mutualFriendCount: 0,
        mutualGroupCount: 0,
        mutualFriends: [],
        isMutualFriendsLoading: false
    });

    const currentTravelers = reactive(new Map());
    const subsetOfLanguages = ref([]);
    const languageDialog = ref({
        visible: false,
        loading: false,
        languageChoice: false,
        languages: []
    });
    const editProfileDialog = ref({
        visible: false,
        loading: false,
        cosmeticsOnly: false,
        selfProfileRef: {},
        status: '',
        statusDescription: '',
        pronouns: '',
        bio: '',
        bioLinks: [],
        socialStatusHistoryTable: [],
        bannerColor: '',
        bannerUrl: '',
        bannerType: '',
        userIcon: '',
        iconUrl: '',
        themes: [],
        themeId: '',
        themeName: '',
        themeButtonColor: '',
        themeIconColor: '',
        themeSubtextColor: '',
        backgroundType: 'default',
        backgroundTextureId: '',
        backgroundGradientBottom: '',
        backgroundGradientTop: '',
        nameplateEffect: '',
        profileEffect: '',
        iconFrame: ''
    });
    const sendBoopDialog = ref({
        visible: false,
        userId: ''
    });
    const showUserDialogHistory = reactive(new Set());
    const customUserTags = reactive(new Map());

    const state = reactive({
        instancePlayerCount: new Map(),
        lastNoteCheck: null,
        lastDbNoteDate: null,
        notes: new Map()
    });

    const currentUserCredits = ref(null);
    const cachedUsers = shallowReactive(new Map());
    const cachedProfiles = ref(new Map());
    const cachedUserIdsByDisplayName = shallowReactive(new Map());
    // Public profile cosmetics are optional on older/local API responses. Keep
    // the caches available so the upstream profile header can render safely
    // even before cosmetic metadata has been synchronized.
    const cachedProfileEffects = shallowReactive(new Map());
    const cachedNameplateEffects = shallowReactive(new Map());
    const cachedIconFrames = shallowReactive(new Map());

    const cachedPurchases = ref(new Map());
    const activePurchases = computed(() =>
        Array.from(cachedPurchases.value.values()).filter(
            (purchase) =>
                purchase.purchaseActive &&
                purchase.buyerId === currentUser.value.id
        )
    );
    const ownedListingIds = computed(
        () =>
            new Set(activePurchases.value.map((purchase) => purchase.listingId))
    );
    const ownedProductIds = computed(
        () =>
            new Set(
                activePurchases.value.flatMap((purchase) =>
                    (purchase.products ?? []).map((product) => product.id)
                )
            )
    );

    const currentUserClientConfig = ref({
        accessReduceDecorAnim: false,
        configString: ''
    });

    function addCachedUserDisplayNameEntry(displayName, userId) {
        if (!displayName || !userId) {
            return;
        }
        let userIds = cachedUserIdsByDisplayName.get(displayName);
        if (!userIds) {
            userIds = new Set();
            cachedUserIdsByDisplayName.set(displayName, userIds);
        }
        userIds.add(userId);
    }

    function removeCachedUserDisplayNameEntry(displayName, userId) {
        if (!displayName || !userId) {
            return;
        }
        const userIds = cachedUserIdsByDisplayName.get(displayName);
        if (!userIds) {
            return;
        }
        userIds.delete(userId);
        if (userIds.size === 0) {
            cachedUserIdsByDisplayName.delete(displayName);
        }
    }

    function syncCachedUserDisplayName(ref, previousDisplayName = '') {
        if (!ref?.id) {
            return;
        }
        if (previousDisplayName && previousDisplayName !== ref.displayName) {
            removeCachedUserDisplayNameEntry(previousDisplayName, ref.id);
        }
        addCachedUserDisplayNameEntry(ref.displayName, ref.id);
    }

    function setCachedUser(
        ref,
        previousDisplayName = '',
        { skipIndex = false } = {}
    ) {
        if (!ref?.id) {
            return;
        }
        cachedUsers.set(ref.id, ref);
        if (!skipIndex) {
            syncCachedUserDisplayName(ref, previousDisplayName);
        }
    }

    function deleteCachedUser(userId) {
        const ref = cachedUsers.get(userId);
        if (!ref) {
            return false;
        }
        removeCachedUserDisplayNameEntry(ref.displayName, userId);
        return cachedUsers.delete(userId);
    }

    function deleteCachedProfile(userId) {
        const ref = cachedProfiles.value.get(userId);
        if (!ref) {
            return false;
        }
        return cachedProfiles.value.delete(userId);
    }

    function clearCachedUsers() {
        cachedUsers.clear();
        cachedProfiles.value.clear();
        cachedUserIdsByDisplayName.clear();
        cachedPurchases.value.clear();
        currentUserCredits.value = null;
    }

    function setCachedPurchases(purchases) {
        for (const purchase of purchases) {
            cachedPurchases.value.set(purchase.purchaseId, purchase);
        }
    }

    async function getAllProductPurchases() {
        if (!isPrimaryMarketplaceAccount(currentUser.value.id)) return;
        const account = captureMarketplaceAccount(() => currentUser.value.id);
        try {
            await processBulk({
                fn: (params) =>
                    account.isCurrent()
                        ? marketplaceRequest.getProductPurchases(params)
                        : Promise.resolve({ json: [], params }),
                N: 0,
                params: {
                    buyerId: account.userId,
                    order: 'desc',
                    sort: 'purchaseDate',
                    n: 50,
                    offset: 0
                }
            });
        } finally {
            account.dispose();
        }
    }

    function rebuildCachedUserDisplayNameIndex() {
        cachedUserIdsByDisplayName.clear();
        for (const ref of cachedUsers.values()) {
            addCachedUserDisplayNameEntry(ref.displayName, ref.id);
        }
    }

    const isLocalUserVrcPlusSupporter = computed(
        () => currentUser.value.$isVRCPlus || AppDebug.debugVrcPlus
    );

    watch(
        () => watchState.isLoggedIn,
        (isLoggedIn) => {
            if (!isLoggedIn) {
                currentTravelers.clear();
                showUserDialogHistory.clear();
                state.instancePlayerCount.clear();
                customUserTags.clear();
                state.notes.clear();
                subsetOfLanguages.value = [];
                uiStore.clearDialogCrumbs();
                clearCachedUsers();
            }
        },
        { flush: 'sync' }
    );

    watch(
        () => accountHub.viewMode,
        () => {
            if (watchState.isLoggedIn) {
                clearCachedUsers();
                initUserNotes();
            }
        }
    );

    watch(
        [() => currentUser.value.id, () => accountHub.viewMode],
        () => {
            currentUserCredits.value = null;
            cachedPurchases.value.clear();
        },
        { flush: 'sync' }
    );

    watch(
        () => watchState.isLoggedIn,
        (isLoggedIn) => {
            if (isLoggedIn) {
                getCosmetics();
            }
        },
        { flush: 'sync' }
    );

    watch(
        () => watchState.isFriendsLoaded,
        (isFriendsLoaded) => {
            if (isFriendsLoaded) {
                getAllUserMemos();
                initUserNotes();
            }
        },
        { flush: 'sync' }
    );

    /**
     * @param {object} ref
     */
    function applyUserLanguage(ref) {
        if (!ref || !ref.tags || !subsetOfLanguages.value) {
            return;
        }

        ref.$languages = [];
        const languagePrefix = 'language_';
        const prefixLength = languagePrefix.length;

        for (const tag of ref.tags) {
            if (tag.startsWith(languagePrefix)) {
                const key = tag.substring(prefixLength);
                const value = subsetOfLanguages.value[key];

                if (value !== undefined) {
                    ref.$languages.push({ key, value });
                }
            }
        }
    }

    /**
     * @param {object} ref
     */
    function applyPresenceLocation(ref) {
        const presence = ref.presence;
        if (isRealInstance(presence.world)) {
            ref.$locationTag = `${presence.world}:${presence.instance}`;
        } else {
            ref.$locationTag = presence.world;
        }
        if (isRealInstance(presence.travelingToWorld)) {
            ref.$travelingToLocation = `${presence.travelingToWorld}:${presence.travelingToInstance}`;
        } else {
            ref.$travelingToLocation = presence.travelingToWorld;
        }
        runUpdateCurrentUserLocationFlow();
    }

    /**
     * @param {boolean} updateInstanceOccupants
     */
    function applyUserDialogLocation(updateInstanceOccupants = false) {
        let addUser;
        let friend;
        let ref;
        const D = userDialog.value;
        if (!D.visible) {
            return;
        }
        const L = parseLocation(D.ref.$location?.tag);
        if (updateInstanceOccupants && L.isRealInstance) {
            instanceRequest.getInstance({
                worldId: L.worldId,
                instanceId: L.instanceId
            });
        }
        D.$location = L;
        L.user = {};
        if (L.userId) {
            ref = cachedUsers.get(L.userId);
            if (typeof ref === 'undefined') {
                userRequest
                    .getUser({
                        userId: L.userId
                    })
                    .then((args) => {
                        if (args.ref.id === L.userId) {
                            Object.assign(L.user, args.ref);
                            D.$location = L;
                            applyUserDialogLocation();
                        }
                    });
            } else {
                L.user = ref;
            }
        }
        const users = [];
        let friendCount = 0;
        const playersInInstance = locationStore.lastLocation.playerList;
        const cachedCurrentUser = cachedUsers.get(currentUser.value.id);
        const currentLocation = cachedCurrentUser?.$location?.tag;
        if (!L.isOffline && currentLocation === L.tag) {
            ref = cachedUsers.get(currentUser.value.id);
            if (typeof ref !== 'undefined') {
                users.push(ref); // add self
            }
        }
        // dont use gamelog when using api location
        if (
            locationStore.lastLocation.location === L.tag &&
            playersInInstance.size > 0
        ) {
            const friendsInInstance = locationStore.lastLocation.friendList;
            for (friend of friendsInInstance.values()) {
                // if friend isn't in instance add them
                addUser = !users.some(function (user) {
                    return friend.userId === user.id;
                });
                if (addUser) {
                    ref = cachedUsers.get(friend.userId);
                    if (typeof ref !== 'undefined') {
                        users.push(ref);
                    }
                }
            }
            friendCount = users.length - 1;
        }
        if (!L.isOffline) {
            for (friend of friendStore.friends.values()) {
                if (typeof friend.ref === 'undefined') {
                    continue;
                }
                if (
                    friend.ref.location === locationStore.lastLocation.location
                ) {
                    // don't add friends to currentUser gameLog instance (except when traveling)
                    continue;
                }
                if (friend.ref.$location.tag === L.tag) {
                    if (
                        friend.state !== 'online' &&
                        friend.ref.location === 'private'
                    ) {
                        // don't add offline friends to private instances
                        continue;
                    }
                    // if friend isn't in instance add them
                    addUser = !users.some(function (user) {
                        return friend.name === user.displayName;
                    });
                    if (addUser) {
                        users.push(friend.ref);
                    }
                }
            }
            friendCount = users.length;
        }
        if (appearanceSettingsStore.instanceUsersSortAlphabetical) {
            users.sort(compareByDisplayName);
        } else {
            users.sort(compareByLocationAt);
        }
        D.users = users;
        if (
            (L.worldId &&
                currentLocation === L.tag &&
                playersInInstance.size > 0) ||
            !L.isRealInstance
        ) {
            D.instance = {
                id: L.instanceId,
                tag: L.tag,
                $location: L,
                friendCount: 0,
                users: [],
                shortName: '',
                ref: {}
            };
        }
        const instanceRef = instanceStore.cachedInstances.get(L.tag) || {};
        Object.assign(D.instance.ref, instanceRef);
        D.instance.friendCount = friendCount;
    }

    /**
     * @param array
     */
    function getUserDialogAvatarComparator() {
        const { avatarSorting } = userDialog.value;
        if (avatarSorting === 'update') {
            return compareByUpdatedAt;
        }
        if (avatarSorting === 'createdAt') {
            return compareByCreatedAt;
        }
        return compareByName;
    }

    function sortUserDialogAvatars(array) {
        userDialog.value.avatars = array.sort(getUserDialogAvatarComparator());
    }

    function sortUserDialogLicensedAvatars(array) {
        userDialog.value.licensedAvatars = array.sort(
            getUserDialogAvatarComparator()
        );
    }

    /**
     */
    async function initUserNotes() {
        state.lastNoteCheck = new Date();
        state.lastDbNoteDate = null;
        state.notes.clear();
        try {
            const users = cachedUsers;
            const dbNotes = await database.getAllUserNotes();
            for (const note of dbNotes) {
                state.notes.set(note.userId, note.note);
                const user = users.get(note.userId);
                if (user) {
                    user.note = note.note;
                    const friendCtx = friendStore.friends.get(note.userId);
                    if (friendCtx) {
                        syncFriendSearchIndex(friendCtx);
                    }
                }
                if (
                    !state.lastDbNoteDate ||
                    state.lastDbNoteDate < note.createdAt
                ) {
                    state.lastDbNoteDate = note.createdAt;
                }
            }
            await getLatestUserNotes();
        } catch (error) {
            console.error('Error initializing user notes:', error);
        }
    }

    /**
     */
    async function getLatestUserNotes() {
        state.lastNoteCheck = new Date();
        const params = {
            offset: 0,
            n: 10
        };
        const newNotes = new Map();
        let done = false;
        try {
            for (let i = 0; i < 100; i++) {
                params.offset = i * params.n;
                const args = await userRequest.getUserNotes(params);
                for (const note of args.json) {
                    if (
                        state.lastDbNoteDate &&
                        state.lastDbNoteDate > note.createdAt
                    ) {
                        done = true;
                    }
                    if (
                        !state.lastDbNoteDate ||
                        state.lastDbNoteDate < note.createdAt
                    ) {
                        state.lastDbNoteDate = note.createdAt;
                    }
                    note.note = replaceBioSymbols(note.note);
                    newNotes.set(note.targetUserId, note);
                }
                if (done || args.json.length === 0) {
                    break;
                }
                params.n = 100;
                await new Promise((resolve) => {
                    workerTimers.setTimeout(resolve, 1000);
                });
            }
        } catch (error) {
            console.error('Error fetching user notes:', error);
        }
        const users = cachedUsers;

        for (const note of newNotes.values()) {
            const newNote = {
                userId: note.targetUserId,
                displayName: note.targetUser?.displayName || note.targetUserId,
                note: note.note,
                createdAt: note.createdAt
            };
            await database.addUserNote(newNote);
            state.notes.set(note.targetUserId, note.note);
            const user = users.get(note.targetUserId);
            if (user) {
                user.note = note.note;
                const friendCtx = friendStore.friends.get(note.targetUserId);
                if (friendCtx) {
                    syncFriendSearchIndex(friendCtx);
                }
            }
        }
    }

    /**
     * @param userId
     * @param newNote
     */
    async function checkNote(userId, newNote) {
        if (
            !state.lastNoteCheck ||
            state.lastNoteCheck.getTime() + 5 * 60 * 1000 > Date.now()
        ) {
            return;
        }
        const existingNote = state.notes.get(userId);
        if (typeof existingNote !== 'undefined' && !newNote) {
            console.log('deleting note', userId);
            state.notes.delete(userId);
            await database.deleteUserNote(userId);
            return;
        }
        if (typeof existingNote === 'undefined' || existingNote !== newNote) {
            console.log('detected note change', userId, newNote);
            await getLatestUserNotes();
        }
    }

    /**
     * @param userId
     */
    function showSendBoopDialog(userId) {
        sendBoopDialog.value.userId = userId;
        sendBoopDialog.value.visible = true;
    }

    /**
     * @param {string} value
     */
    function setUserDialogMemo(value) {
        userDialog.value.memo = value;
    }

    /**
     * @param {boolean} value
     */
    function setUserDialogVisible(value) {
        userDialog.value.visible = value;
    }

    /**
     * @param {boolean} value
     */
    function setUserDialogIsFavorite(value) {
        userDialog.value.isFavorite = value;
    }

    /**
     * @param {string} value
     */
    function setCurrentUserColour(value) {
        currentUser.value.$userColour = value;
    }

    /**
     * @param {string} location
     * @param {string} travelingToLocation
     * @param {number} timestamp
     */
    function setCurrentUserLocationState(
        location,
        travelingToLocation,
        timestamp = Date.now()
    ) {
        currentUser.value.$location_at = timestamp;
        currentUser.value.$travelingToTime = timestamp;
        currentUser.value.$locationTag = location;
        currentUser.value.$travelingToLocation = travelingToLocation;
    }

    /**
     * @param {number} value
     */
    function setCurrentUserTravelingToTime(value) {
        currentUser.value.$travelingToTime = value;
    }

    /**
     * @param {number} value
     */
    function setCurrentUserLocationAt(value) {
        currentUser.value.$location_at = value;
    }

    /**
     * @param {object} value
     */
    function setCurrentUser(value) {
        currentUser.value = value;
    }

    /**
     * @param {number | null} value
     */
    function setCurrentUserCredits(value) {
        currentUserCredits.value = value;
    }

    /**
     * @param {object} value
     */
    function setSubsetOfLanguages(value) {
        subsetOfLanguages.value = value;
    }

    /**
     * Open and hydrate the local VRChat profile editor.
     * @param {string} [view] Use 'cosmetics' for the dedicated cosmetic editor.
     */
    function showEditProfileDialog(view = '') {
        const D = editProfileDialog.value;
        D.cosmeticsOnly = view === 'cosmetics';
        const statusHistory = currentUser.value?.statusHistory || [];
        D.socialStatusHistoryTable = statusHistory.map((status, index) => ({
            no: index + 1,
            status
        }));
        Object.assign(
            D,
            getProfileEditorSeed(currentUser.value, userDialog.value)
        );
        D.loading = true;
        D.visible = true;

        userRequest
            .getSelfProfile()
            .then(({ json }) => {
                const profile = json || {};
                D.selfProfileRef = { ...D.selfProfileRef, ...profile };
                D.status = profile.status ?? D.status;
                D.statusDescription =
                    profile.statusDescription ?? D.statusDescription;
                D.pronouns = profile.pronouns ?? D.pronouns;
                D.bio = profile.bio ?? D.bio;
                if (Array.isArray(profile.bioLinks)) {
                    D.bioLinks = profile.bioLinks.slice();
                }
                D.bannerColor = profile.bannerColor ?? D.bannerColor;
                D.bannerUrl = profile.bannerUrl ?? D.bannerUrl;
                D.bannerType = profile.bannerType ?? D.bannerType;
                D.iconUrl = profile.userIcon ?? profile.iconUrl ?? D.iconUrl;
                if (Array.isArray(profile.themes)) {
                    D.themes = profile.themes;
                }
                D.themeId = profile.themeId ?? D.themeId;
                const selectedTheme = D.themes.find(
                    (theme) => theme.id === D.themeId
                );
                D.themeName = selectedTheme?.name ?? D.themeName;
                D.themeButtonColor =
                    profile.themeButtonColor ??
                    selectedTheme?.buttonColor ??
                    D.themeButtonColor;
                D.themeIconColor =
                    profile.themeIconColor ??
                    selectedTheme?.iconColor ??
                    D.themeIconColor;
                D.themeSubtextColor =
                    profile.themeSubtextColor ??
                    selectedTheme?.subtextColor ??
                    D.themeSubtextColor;
                D.backgroundType = profile.backgroundType ?? D.backgroundType;
                D.backgroundTextureId =
                    profile.backgroundTextureId ?? D.backgroundTextureId;
                D.backgroundGradientBottom =
                    profile.backgroundGradientBottom ??
                    D.backgroundGradientBottom;
                D.backgroundGradientTop =
                    profile.backgroundGradientTop ?? D.backgroundGradientTop;
                D.nameplateEffect =
                    profile.nameplateEffect ?? D.nameplateEffect;
                D.profileEffect = profile.profileEffect ?? D.profileEffect;
                D.iconFrame = profile.iconFrame ?? D.iconFrame;
            })
            .catch((error) => {
                console.warn('Failed to load profile editor data:', error);
            })
            .finally(() => {
                D.loading = false;
            });
    }

    function getCosmetics() {
        cosmeticsRequest
            .getProfileEffects()
            .then(({ json }) => {
                for (const effect of Array.isArray(json) ? json : []) {
                    cachedProfileEffects.set(effect.id, effect);
                }
            })
            .catch(() => {});
        cosmeticsRequest
            .getIconFrames()
            .then(({ json }) => {
                for (const frame of Array.isArray(json) ? json : []) {
                    cachedIconFrames.set(frame.id, frame);
                }
            })
            .catch(() => {});
        cosmeticsRequest
            .getNameplateEffects()
            .then(({ json }) => {
                for (const effect of Array.isArray(json) ? json : []) {
                    cachedNameplateEffects.set(effect.id, effect);
                }
            })
            .catch(() => {});
    }

    /**
     * @param {Array} value
     */
    function setLanguageDialogLanguages(value) {
        languageDialog.value.languages = value;
    }

    /**
     */
    function markCurrentUserGameStarted(timestamp = Date.now()) {
        currentUser.value.$online_for = timestamp;
        currentUser.value.$offline_for = '';
        currentUser.value.$previousAvatarSwapTime = Date.now();
    }

    /**
     */
    function markCurrentUserGameStopped() {
        currentUser.value.$online_for = 0;
        currentUser.value.$offline_for = Date.now();
        currentUser.value.$previousAvatarSwapTime = null;
    }

    /**
     */
    function toggleSharedConnectionsOptOut() {
        return userRequest.saveCurrentUser({
            hasSharedConnectionsOptOut:
                !currentUser.value.hasSharedConnectionsOptOut
        });
    }

    /**
     */
    function toggleDiscordFriendsOptOut() {
        userRequest.saveCurrentUser({
            hasDiscordFriendsOptOut: !currentUser.value.hasDiscordFriendsOptOut
        });
    }

    function toggleAvatarCopying() {
        return userRequest.saveCurrentUser({
            allowAvatarCopying: !currentUser.value.allowAvatarCopying
        });
    }

    function toggleAllowBooping() {
        return userRequest.saveCurrentUser({
            isBoopingEnabled: !currentUser.value.isBoopingEnabled
        });
    }

    async function toggleReducedProfileAnimations() {
        const accessReduceDecorAnim =
            !currentUserClientConfig.value.accessReduceDecorAnim;
        const { json } = await userRequest.saveClientConfig({
            accessReduceDecorAnim
        });
        currentUserClientConfig.value = json;
    }

    function getClientConfig() {
        userRequest.getClientConfig().then(({ json }) => {
            currentUserClientConfig.value = json;
        });
    }

    function changePassword(currentPassword, password) {
        return userRequest.saveCurrentUser({
            currentPassword,
            password
        });
    }

    // check `currentUser.hideContentFilterSettings` before showing content filter settings in UI
    function changeContentFilterSettings(contentFilters) {
        return userRequest.saveCurrentUser({
            contentFilters
        });
    }

    watch(
        () => watchState.isLoggedIn,
        (isLoggedIn) => {
            if (isLoggedIn) {
                getCosmetics();
                getClientConfig();
                getAllProductPurchases();
            }
        },
        { flush: 'sync' }
    );

    return {
        state,

        currentUser,
        currentUserCredits,
        currentTravelers,
        userDialog,
        editProfileDialog,
        subsetOfLanguages,
        languageDialog,
        sendBoopDialog,
        showUserDialogHistory,
        customUserTags,
        cachedUsers,
        cachedProfiles,
        cachedUserIdsByDisplayName,
        cachedProfileEffects,
        cachedNameplateEffects,
        cachedIconFrames,
        isLocalUserVrcPlusSupporter,
        cachedPurchases,
        ownedListingIds,
        ownedProductIds,
        currentUserClientConfig,
        applyUserLanguage,
        applyPresenceLocation,
        applyUserDialogLocation,
        setCachedUser,
        setCachedPurchases,
        getAllProductPurchases,
        syncCachedUserDisplayName,
        deleteCachedUser,
        deleteCachedProfile,
        clearCachedUsers,
        rebuildCachedUserDisplayNameIndex,
        sortUserDialogAvatars,
        sortUserDialogLicensedAvatars,
        initUserNotes,
        showSendBoopDialog,
        showEditProfileDialog,
        setUserDialogMemo,
        setUserDialogVisible,
        setUserDialogIsFavorite,
        setCurrentUserColour,
        setCurrentUserLocationState,
        setCurrentUserLocationAt,
        setCurrentUserTravelingToTime,
        setCurrentUser,
        setSubsetOfLanguages,
        setLanguageDialogLanguages,
        setCurrentUserCredits,
        markCurrentUserGameStarted,
        markCurrentUserGameStopped,
        checkNote,
        toggleSharedConnectionsOptOut,
        toggleDiscordFriendsOptOut,
        toggleAllowBooping,
        toggleReducedProfileAnimations,
        toggleAvatarCopying,
        changePassword,
        changeContentFilterSettings,
        getCosmetics
    };
});
