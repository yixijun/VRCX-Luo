import dayjs from 'dayjs';
import { watch } from 'vue';
import {
    createJoinLeaveEntry,
    createLocationEntry,
    createPortalSpawnEntry,
    createResourceLoadEntry,
    findUserByDisplayName,
    parseLocation,
    parseInventoryFromUrl,
    parsePrintFromUrl,
    replaceBioSymbols,
    getGroupName
} from '../shared/utils';
import { i18n } from '../plugins/i18n';
import { AppDebug, logWebRequest } from '../services/appConfig';
import { database } from '../services/database';
import { projectArchivedGameLog } from '../services/database/gameLogArchiveProjection';
import { accountHub } from '../services/accountHub.js';
import {
    runLastLocationResetFlow,
    runUpdateCurrentUserLocationFlow
} from './locationCoordinator';
import { userRequest } from '../api';
import { watchState } from '../services/watchState';
import { toast } from '../services/toastAdapter';
import { useAdvancedSettingsStore } from '../stores/settings/advanced';
import { useFriendStore } from '../stores/friend';
import { useGalleryStore } from '../stores/gallery';
import { useGameStore } from '../stores/game';
import { useGameLogStore } from '../stores/gameLog';
import { useGeneralSettingsStore } from '../stores/settings/general';
import { useInstanceStore } from '../stores/instance';
import { useLocationStore } from '../stores/location';
import { useModalStore } from '../stores/modal';
import { useNotificationStore } from '../stores/notification';
import { usePhotonStore } from '../stores/photon';
import { useSharedFeedStore } from '../stores/sharedFeed';
import { useUserStore } from '../stores/user';
import { useVrStore } from '../stores/vr';
import { useVrcxStore } from '../stores/vrcx';
import gameLogService from '../services/gameLog.js';
import { useManualRelationsStore } from '../stores/manualRelations';
import configRepository from '../services/config';
import {
    clearCurrentRoomSnapshot,
    loadCurrentRoomSnapshot,
    saveCurrentRoomSnapshot
} from '../services/currentRoomSnapshot';
import { applyRoomPlayerArrival, recordRoomPlayerDeparture } from '../services/friendLocationTime';
import { trackFriendLocationTime } from './friendLocationCoordinator';

let liveGameSource = '';
let currentRoomSnapshotWrite = Promise.resolve();

function updateCurrentRoomSnapshot(mutator) {
    currentRoomSnapshotWrite = currentRoomSnapshotWrite
        .then(async () => {
            const snapshot = await loadCurrentRoomSnapshot(configRepository);
            const next = await mutator(snapshot);
            if (next) await saveCurrentRoomSnapshot(configRepository, next);
            else await clearCurrentRoomSnapshot(configRepository);
        })
        .catch((error) => console.error('[GameLog] Current room snapshot failed', error));
    return currentRoomSnapshotWrite;
}
/**
 * Loads the player list from game log history and syncs it to
 * locationStore, instanceStore, vrStore, and userStore.
 */
export function tryLoadPlayerList() {
    return gameLogService.enqueueDrain(restoreCurrentRoom).catch(() => {});
}

async function restoreCurrentRoom() {
    const primary = accountHub.primarySession;
    const gameStore = useGameStore();
    const advancedSettings = useAdvancedSettingsStore();
    const isCurrent = () =>
        watchState.isLoggedIn &&
        accountHub.primarySession === primary &&
        gameStore.isGameRunning &&
        !advancedSettings.gameLogDisabled;

    if (!primary?.databaseScope || !isCurrent()) return;
    const userStore = useUserStore();
    const roomFromJournal = await gameLogService.getCurrentRoomLogs(
        primary.databaseScope,
        primary.userId
    );
    const snapshot = roomFromJournal ? null : await loadCurrentRoomSnapshot(configRepository);
    if ((!roomFromJournal && !snapshot) || !isCurrent()) return;

    const room = roomFromJournal || {
        source: 'device-snapshot',
        logs: [
            {
                type: 'location',
                dt: new Date(snapshot.date).toISOString(),
                location: snapshot.location,
                worldName: snapshot.worldName
            },
            ...(snapshot.ownerUserId
                ? [{
                    type: 'player-joined',
                    dt: new Date(snapshot.date).toISOString(),
                    userId: userStore.currentUser.id,
                    displayName: userStore.currentUser.displayName
                }]
                : []),
            ...snapshot.players.map((player) => ({
                type: 'player-joined',
                dt: new Date(player.joinTime).toISOString(),
                userId: player.userId,
                displayName: player.displayName || ''
            }))
        ]
    };

    const [location, ...events] = room.logs;
    const locationStore = useLocationStore();
    const friendStore = useFriendStore();
    const instanceStore = useInstanceStore();
    const vrStore = useVrStore();
    const date = Date.parse(location.dt);
    const previous = locationStore.lastLocation;
    const previousPlayers =
        previous.date === date && previous.location === location.location
            ? previous.playerList
            : new Map();
    const playerList = new Map();
    const friendList = new Map();
    const restoredRoom = { date, location: location.location, playerList, friendList };
    for (const event of events) {
        const userId = event.userId || findUserByDisplayName(
            userStore.cachedUsers,
            event.displayName,
            userStore.cachedUserIdsByDisplayName
        )?.id || '';
        const key = userId || event.displayName;
        if (event.type === 'player-left') {
            recordRoomPlayerDeparture(restoredRoom, key);
            playerList.delete(key);
            friendList.delete(key);
            continue;
        }
        const player = {
            displayName: event.displayName,
            userId,
            joinTime: Date.parse(event.dt),
            lastAvatar: previousPlayers.get(key)?.lastAvatar || ''
        };
        playerList.set(key, player);
        if (userId !== userStore.currentUser.id) {
            const ref = userStore.cachedUsers.get(userId);
            if (snapshot && ref) {
                ref.$location_at = player.joinTime;
            } else {
                applyRoomPlayerArrival(restoredRoom, ref, key, player.joinTime, friendStore.friends.has(userId));
            }
        }
        if (friendStore.friends.has(userId)) friendList.set(key, player);
    }

    liveGameSource = room.source;
    locationStore.setLastLocation({
        ...restoredRoom,
        name: replaceBioSymbols(location.worldName),
        playerList,
        friendList
    });
    locationStore.setIsLeavingInstance(false);
    for (const { userId } of playerList.values()) {
        if (!userId) continue;
        if (!userStore.cachedUsers.has(userId)) userRequest.getUser({ userId });
        else if (friendStore.friends.has(userId)) {
            void trackFriendLocationTime(userStore.cachedUsers.get(userId), true);
        }
        if (!userStore.cachedProfiles.has(userId)) userRequest.getPublicProfile({ userId });
    }

    runUpdateCurrentUserLocationFlow();
    instanceStore.updateCurrentInstanceWorld();
    vrStore.updateVRLastLocation();
    instanceStore.getCurrentInstanceUserList();
    userStore.applyUserDialogLocation();
    instanceStore.applyWorldDialogInstances();
    instanceStore.applyGroupDialogInstances();
    void updateCurrentRoomSnapshot(() => ({
        ownerUserId: userStore.currentUser.id,
        location: location.location,
        worldName: location.worldName,
        date,
        players: [...playerList.values()].filter((player) => player.userId !== userStore.currentUser.id)
    }));
}

/**
 * Core game log entry processor. Dispatches game log events to the
 * appropriate stores based on type.
 * @param {object} gameLog
 * @param {string} location
 */
export async function addGameLogEntry(gameLog, location) {
    const gameLogStore = useGameLogStore();
    const locationStore = useLocationStore();
    const instanceStore = useInstanceStore();
    const userStore = useUserStore();
    const friendStore = useFriendStore();
    const vrStore = useVrStore();
    const gameStore = useGameStore();
    const vrcxStore = useVrcxStore();
    const advancedSettingsStore = useAdvancedSettingsStore();
    const generalSettingsStore = useGeneralSettingsStore();
    const galleryStore = useGalleryStore();
    const photonStore = usePhotonStore();
    const sharedFeedStore = useSharedFeedStore();
    const notificationStore = useNotificationStore();
    const manualRelationsStore = useManualRelationsStore();

    let entry = undefined;
    let persistedEntryPromise;
    if (advancedSettingsStore.gameLogDisabled) {
        return;
    }
    let userId = String(gameLog.userId || '');
    if (!userId && gameLog.displayName) {
        userId =
            findUserByDisplayName(
                userStore.cachedUsers,
                gameLog.displayName,
                userStore.cachedUserIdsByDisplayName
            )?.id ?? '';
    }
    switch (gameLog.type) {
        case 'location-destination':
            if (gameStore.isGameRunning) {
                gameLogStore.addGameLog({
                    created_at: gameLog.dt,
                    type: 'LocationDestination',
                    location: gameLog.location
                });
                await runLastLocationResetFlow(gameLog.dt);
                locationStore.setLastLocationLocation('traveling');
                locationStore.setLastLocationDestination(gameLog.location);
                locationStore.setLastLocationDestinationTime(
                    Date.parse(gameLog.dt)
                );
                gameLogStore.state.lastLocationAvatarList.clear();
                instanceStore.removeQueuedInstance(gameLog.location);
                runUpdateCurrentUserLocationFlow();
                gameLogStore.clearNowPlaying();
                gameLogStore.resetNowPlayingProducers();
                instanceStore.updateCurrentInstanceWorld();
                userStore.applyUserDialogLocation();
                instanceStore.applyWorldDialogInstances();
                instanceStore.applyGroupDialogInstances();
                void clearCurrentRoomSnapshot(configRepository);
            }
            break;
        case 'location':
            instanceStore.addInstanceJoinHistory(
                locationStore.lastLocation.location,
                gameLog.dt
            );
            const worldName = replaceBioSymbols(gameLog.worldName);
            if (gameStore.isGameRunning) {
                await runLastLocationResetFlow(gameLog.dt);
                gameLogStore.clearNowPlaying();
                gameLogStore.resetNowPlayingProducers();
                locationStore.setLastLocation({
                    date: Date.parse(gameLog.dt),
                    location: gameLog.location,
                    name: worldName,
                    playerList: new Map(),
                    friendList: new Map()
                });
                locationStore.setIsLeavingInstance(false);
                instanceStore.removeQueuedInstance(gameLog.location);
                runUpdateCurrentUserLocationFlow();
                vrStore.updateVRLastLocation();
                instanceStore.updateCurrentInstanceWorld();
                userStore.applyUserDialogLocation();
                instanceStore.applyWorldDialogInstances();
                instanceStore.applyGroupDialogInstances();
                void updateCurrentRoomSnapshot(() => ({
                    ownerUserId: userStore.currentUser.id,
                    location: gameLog.location,
                    worldName,
                    date: Date.parse(gameLog.dt),
                    players: []
                }));
            }
            instanceStore.addInstanceJoinHistory(gameLog.location, gameLog.dt);
            const L = parseLocation(gameLog.location);
            entry = createLocationEntry(
                gameLog.dt,
                gameLog.location,
                L.worldId,
                worldName
            );
            getGroupName(gameLog.location).then((groupName) => {
                entry.groupName = groupName;
            });
            persistedEntryPromise =
                gameLogStore.addGamelogLocationToDatabase(entry);
            break;
        case 'player-joined':
            const joinTime = Date.parse(gameLog.dt);
            const userMap = {
                displayName: gameLog.displayName,
                userId,
                joinTime,
                lastAvatar: ''
            };
            locationStore.lastLocation.playerList.set(userId, userMap);
            if (userId !== userStore.currentUser.id) {
                void updateCurrentRoomSnapshot((snapshot) => ({
                    ownerUserId: snapshot?.ownerUserId || userStore.currentUser.id,
                    location: locationStore.lastLocation.location,
                    worldName: snapshot?.worldName || '',
                    date: snapshot?.date || Date.now(),
                    players: [
                        ...(snapshot?.players || []).filter((player) => player.userId !== userId),
                        { userId, displayName: gameLog.displayName, joinTime }
                    ]
                }));
            }
            const ref = userStore.cachedUsers.get(userId);
            if (!userId) {
                console.error('Missing userId:', gameLog.displayName);
            } else if (userId === userStore.currentUser.id) {
                locationStore.setIsLeavingInstance(false);
            } else if (
                friendStore.friends.has(userId) &&
                typeof ref !== 'undefined'
            ) {
                locationStore.lastLocation.friendList.set(userId, userMap);
                friendStore.updateFriendLastSeen(userId, gameLog.dt);
            } else if (typeof ref === 'undefined') {
                if (AppDebug.debugGameLog || AppDebug.debugWebRequests) {
                    console.log('Fetching user from gameLog:', userId);
                }
                userRequest.getUser({ userId });
                userRequest.getPublicProfile({ userId });
            }
            if (userId !== userStore.currentUser.id) {
                applyRoomPlayerArrival(locationStore.lastLocation, ref, userId,
                    joinTime, friendStore.friends.has(userId));
                if (ref && friendStore.friends.has(userId)) {
                    void trackFriendLocationTime(ref);
                }
            }
            vrStore.updateVRLastLocation();
            instanceStore.getCurrentInstanceUserList();
            entry = createJoinLeaveEntry(
                'OnPlayerJoined',
                gameLog.dt,
                gameLog.displayName,
                location,
                userId
            );
            persistedEntryPromise = database.addGamelogJoinLeaveToDatabase(entry);

            // 检查当前进房玩家是否与房间内的某人存在推荐关系
            if (
                manualRelationsStore.cachedSuggestions &&
                manualRelationsStore.cachedSuggestions.length > 0
            ) {
                const suggestions =
                    manualRelationsStore.cachedSuggestions.filter(
                        (s) =>
                            !manualRelationsStore.ignoredSuggestionKeys.has(
                                s.key
                            ) &&
                            (s.userIdA === userId || s.userIdB === userId)
                    );

                const t = i18n.global.t;
                for (const suggestion of suggestions) {
                    const otherUserId =
                        suggestion.userIdA === userId
                            ? suggestion.userIdB
                            : suggestion.userIdA;
                    // 如果对方也在房间里，触发通知
                    if (
                        locationStore.lastLocation.playerList.has(otherUserId)
                    ) {
                        const noty = {
                            type: 'External',
                            created_at: new Date().toJSON(),
                            message: t('message.gamelog.recommended_pair', {
                                nameA: suggestion.nameA,
                                nameB: suggestion.nameB,
                                score: suggestion.displayScore
                            })
                        };
                        notificationStore.playNoty(noty);
                    }
                }
            }
            break;
        case 'player-left':
            recordRoomPlayerDeparture(locationStore.lastLocation, userId);
            if (userId === userStore.currentUser.id) {
                locationStore.setIsLeavingInstance(true);
                void clearCurrentRoomSnapshot(configRepository);
            } else {
                void updateCurrentRoomSnapshot((snapshot) => snapshot && ({
                    ...snapshot,
                    players: snapshot.players.filter((player) => player.userId !== userId)
                }));
            }
            const ref1 = locationStore.lastLocation.playerList.get(userId);
            if (typeof ref1 === 'undefined') {
                break;
            }
            const time = dayjs(gameLog.dt).valueOf() - ref1.joinTime;
            locationStore.lastLocation.playerList.delete(userId);
            locationStore.lastLocation.friendList.delete(userId);
            friendStore.updateFriendLastSeen(userId, gameLog.dt);
            gameLogStore.state.lastLocationAvatarList.delete(
                gameLog.displayName
            );
            photonStore.photonLobbyAvatars.delete(userId);
            vrStore.updateVRLastLocation();
            instanceStore.getCurrentInstanceUserList();
            entry = createJoinLeaveEntry(
                'OnPlayerLeft',
                gameLog.dt,
                gameLog.displayName,
                location,
                userId,
                time
            );
            persistedEntryPromise =
                database.addGamelogJoinLeaveToDatabase(entry);
            break;
        case 'portal-spawn':
            entry = createPortalSpawnEntry(gameLog.dt, location);
            persistedEntryPromise =
                database.addGamelogPortalSpawnToDatabase(entry);
            break;
        case 'nowplaying':
            await gameLogStore.handleNowPlayingEvent(gameLog, location);
            break;
        case 'video-play':
            if (gameLogStore.hasNowPlayingProducer()) {
                break;
            }
            gameLog.videoUrl = decodeURI(gameLog.videoUrl);
            if (gameLogStore.lastVideoUrl === gameLog.videoUrl) {
                break;
            }
            gameLogStore.setLastVideoUrl(gameLog.videoUrl);
            await gameLogStore.addGameLogVideo(gameLog, location, userId);
            break;
        case 'video-sync':
            const timestamp = gameLog.timestamp.replace(/,/g, '');
            if (gameLogStore.nowPlaying.playing) {
                gameLogStore.nowPlaying.offset = parseInt(timestamp, 10);
            }
            break;
        case 'resource-load-string':
        case 'resource-load-image':
            if (
                !generalSettingsStore.logResourceLoad ||
                gameLogStore.lastResourceloadUrl === gameLog.resourceUrl
            ) {
                break;
            }
            gameLogStore.setLastResourceloadUrl(gameLog.resourceUrl);
            entry = createResourceLoadEntry(
                gameLog.type,
                gameLog.dt,
                gameLog.resourceUrl,
                location
            );
            persistedEntryPromise =
                database.addGamelogResourceLoadToDatabase(entry);
            break;
        case 'screenshot':
            vrcxStore.processScreenshot(gameLog.screenshotPath);
            break;
        case 'api-request':
            logWebRequest('[GAMELOG API]', gameLog.url);
            if (advancedSettingsStore.saveInstanceEmoji) {
                const inv = parseInventoryFromUrl(gameLog.url);
                if (inv) {
                    galleryStore.queueCheckInstanceInventory(
                        inv.inventoryId,
                        inv.userId
                    );
                }
            }
            if (advancedSettingsStore.saveInstancePrints) {
                const printId = parsePrintFromUrl(gameLog.url);
                if (printId) {
                    galleryStore.queueSavePrintToFile(printId);
                }
            }
            break;
        case 'avatar-change':
            if (!gameStore.isGameRunning) {
                break;
            }
            let avatarName = gameLogStore.state.lastLocationAvatarList.get(
                gameLog.displayName
            );
            if (
                photonStore.photonLoggingEnabled ||
                avatarName === gameLog.avatarName
            ) {
                break;
            }
            if (!avatarName) {
                avatarName = gameLog.avatarName;
                gameLogStore.state.lastLocationAvatarList.set(
                    gameLog.displayName,
                    avatarName
                );
                break;
            }
            avatarName = gameLog.avatarName;
            gameLogStore.state.lastLocationAvatarList.set(
                gameLog.displayName,
                avatarName
            );
            entry = {
                created_at: gameLog.dt,
                type: 'AvatarChange',
                userId,
                name: avatarName,
                displayName: gameLog.displayName
            };
            break;
        case 'vrcx':
            const type = gameLog.data.substr(0, gameLog.data.indexOf(' '));
            if (
                type === 'VideoPlay(PyPyDance)' &&
                !gameLogStore.hasNowPlayingProducer()
            ) {
                await gameLogStore.addGameLogPyPyDance(gameLog, location);
            } else if (
                type === 'VideoPlay(ZuwaZuwaDance)' &&
                !gameLogStore.hasNowPlayingProducer()
            ) {
                await gameLogStore.addGameLogZuwaZuwaDance(gameLog, location);
            } else if (type === 'VideoPlay(VRDancing)') {
                await gameLogStore.addGameLogVRDancing(gameLog, location);
            } else if (type === 'LSMedia') {
                await gameLogStore.addGameLogLSMedia(gameLog, location);
            } else if (type === 'VideoPlay(PopcornPalace)') {
                await gameLogStore.addGameLogPopcornPalace(gameLog, location);
            }
            break;
        case 'photon-id':
            if (!gameStore.isGameRunning || !watchState.isFriendsLoaded) {
                break;
            }
            const photonId = parseInt(gameLog.photonId, 10);
            const ref2 = photonStore.photonLobby.get(photonId);
            if (typeof ref2 === 'undefined') {
                const foundUser = findUserByDisplayName(
                    userStore.cachedUsers,
                    gameLog.displayName,
                    userStore.cachedUserIdsByDisplayName
                );
                if (foundUser) {
                    photonStore.photonLobby.set(photonId, foundUser);
                    photonStore.photonLobbyCurrent.set(photonId, foundUser);
                }
                const ctx1 = {
                    displayName: gameLog.displayName
                };
                photonStore.photonLobby.set(photonId, ctx1);
                photonStore.photonLobbyCurrent.set(photonId, ctx1);
                instanceStore.getCurrentInstanceUserList();
            }
            break;
        case 'notification':
            break;
        case 'event':
            entry = {
                created_at: gameLog.dt,
                type: 'Event',
                data: gameLog.event
            };
            persistedEntryPromise = database.addGamelogEventToDatabase(entry);
            if (
                gameStore.isGameRunning &&
                gameLog.event.startsWith('VideoError: ')
            ) {
                checkYoutubeBotError(gameLog.event);
            }
            break;
        case 'vrc-quit':
            // Use the logged end before process polling or a later startup can
            // extend this visit. Ignore stale quits predating the current room.
            if (
                locationStore.lastLocation.date > 0 &&
                locationStore.lastLocation.date <= Date.parse(gameLog.dt)
            ) {
                await runLastLocationResetFlow(gameLog.dt);
            }
            if (!gameStore.isGameRunning) {
                break;
            }
            if (advancedSettingsStore.vrcQuitFix) {
                const bias = Date.parse(gameLog.dt) + 3000;
                if (bias < Date.now()) {
                    console.log('QuitFix: Bias too low, not killing VRC');
                    break;
                }
                AppApi.QuitGame().then((processCount) => {
                    if (processCount > 1) {
                        console.log(
                            'QuitFix: More than 1 process running, not killing VRC'
                        );
                    } else if (processCount === 1) {
                        console.log('QuitFix: Killed VRC');
                    } else {
                        console.log(
                            'QuitFix: Nothing to kill, no VRC process running'
                        );
                    }
                });
            }
            break;
        case 'openvr-init':
            gameStore.setIsGameNoVR(false);
            configRepository.setBool('isGameNoVR', gameStore.isGameNoVR);
            vrStore.updateOpenVR();
            break;
        case 'desktop-mode':
            gameStore.setIsGameNoVR(true);
            configRepository.setBool('isGameNoVR', gameStore.isGameNoVR);
            vrStore.updateOpenVR();
            break;
        case 'udon-exception':
            if (generalSettingsStore.udonExceptionLogging) {
                console.log('UdonException', gameLog.data);
            }
            break;
        case 'sticker-spawn':
            if (!advancedSettingsStore.saveInstanceStickers) {
                break;
            }
            galleryStore.trySaveStickerToFile(
                gameLog.displayName,
                gameLog.userId,
                gameLog.inventoryId
            );
            break;
    }
    if (typeof entry !== 'undefined') {
        sharedFeedStore.addEntry(entry);
        notificationStore.queueGameLogNoty(entry, String(gameLog.userId || ''));
        if (persistedEntryPromise) {
            const persistedEntry = await persistedEntryPromise;
            if (persistedEntry) {
                gameLogStore.addGameLog(persistedEntry);
            }
        } else {
            gameLogStore.addGameLog(entry);
        }
    }
}

let youtubeBotErrorPrompted = false;

/**
 * @param {string} videoError
 */
async function checkYoutubeBotError(videoError) {
    if (youtubeBotErrorPrompted || !videoError.includes('Sign in to confirm')) {
        return;
    }
    youtubeBotErrorPrompted = true;
    if (
        await configRepository.getBool('VRCX_hideYoutubeBotErrorPrompt', false)
    ) {
        return;
    }
    const t = i18n.global.t;
    const { ok, checked } = await useModalStore().confirm({
        description: t('confirm.youtube_bot_error'),
        title: t('confirm.youtube_bot_error_title'),
        checkboxLabel: t('dialog.alertdialog.dont_show_again')
    });
    if (checked) {
        configRepository.setBool('VRCX_hideYoutubeBotErrorPrompt', true);
    }
    if (ok) {
        AppApi.OpenSteamStorePage(4296960);
    }
}

/**
 * The host journals the batch before notifying either renderer. Only the
 * primary account's own journal can drive its game state and notifications.
 * @param {string} json
 */
export function addGameLogEvent(json) {
    return gameLogService.enqueueDrain(() => drainAccountGameLog(json));
}

async function drainAccountGameLog(json) {
    const primary = accountHub.primarySession;
    if (!watchState.isLoggedIn || !primary?.databaseScope || useAdvancedSettingsStore().gameLogDisabled) return;
    const pulse = JSON.parse(json);
    if (pulse?.live && pulse.owner !== primary.userId && liveGameSource) {
        liveGameSource = '';
        const locationStore = useLocationStore();
        locationStore.setLastLocation({ date: null, location: '', name: '', playerList: new Map(), friendList: new Map() });
        locationStore.setLastLocationDestination('');
        locationStore.setLastLocationDestinationTime(0);
        runUpdateCurrentUserLocationFlow();
    }

    let refreshHistory = false;
    const isCurrent = () => watchState.isLoggedIn && accountHub.primarySession === primary;
    while (isCurrent()) {
        const rows = await gameLogService.listPending(primary.databaseScope);
        if (!rows.length) break;
        for (const row of rows) {
            if (!isCurrent()) return;
            const [, dt, type, ...args] = JSON.parse(row.payload);
            const log = gameLogService.parseRawGameLog(dt, type, args);
            const age = Date.now() - Date.parse(dt);
            const live = pulse?.live && pulse.owner === primary.userId &&
                pulse.source === row.source && row.liveRun === pulse.run && age >= -1000 && age < 15000;
            if (live) {
                liveGameSource = row.source;
                if (AppDebug.debugGameLog && !['photon-id', 'api-request', 'udon-exception'].includes(type)) {
                    console.log('gameLog:', log);
                }
                await addGameLogEntry(log, row.location);
                if (type === 'vrc-quit') liveGameSource = '';
            } else {
                const persisted = await projectArchivedGameLog(database, log, row.location, useGeneralSettingsStore());
                refreshHistory ||= Boolean(persisted);
            }
            await gameLogService.markProcessed(primary.databaseScope, row.id);
        }
    }
    if (!isCurrent()) return;
    if (!useLocationStore().lastLocation.date) await restoreCurrentRoom();
    if (refreshHistory && isCurrent()) await useGameLogStore().initGameLogTable();
}

/**
 * Starts game log processing from the database tail.
 */
export async function getGameLogTable() {
    const advancedSettings = useAdvancedSettingsStore();
    watch(() => watchState.isLoggedIn, (loggedIn) => {
        liveGameSource = '';
        if (loggedIn) void addGameLogEvent('null').catch(() => {});
    }, { immediate: true });
    watch(() => advancedSettings.gameLogDisabled, async (disabled) => {
        if (disabled) {
            await gameLogService.stopRecording();
        } else {
            const resume = new Date().toJSON();
            await configRepository.setString('VRCX_gameLogRecordingResumeAt', resume);
            await gameLogService.setDateTill(resume);
        }
    });
    if (!(await useVrcxStore().waitForDatabaseInit())) return;
    await gameLogService.startRecording(configRepository);
}

/**
 * Shows confirmation dialog before toggling the game log disabled setting.
 */
export async function disableGameLogDialog() {
    const gameStore = useGameStore();
    const advancedSettingsStore = useAdvancedSettingsStore();
    const modalStore = useModalStore();
    const t = i18n.global.t;

    if (gameStore.isGameRunning) {
        toast.error(t('message.gamelog.vrchat_must_be_closed'));
        return;
    }
    if (!advancedSettingsStore.gameLogDisabled) {
        modalStore
            .confirm({
                description: t('confirm.disable_gamelog'),
                title: t('confirm.title')
            })
            .then(({ ok }) => {
                if (!ok) return;
                advancedSettingsStore.setGameLogDisabled();
            })
            .catch(() => {});
    } else {
        advancedSettingsStore.setGameLogDisabled();
    }
}
