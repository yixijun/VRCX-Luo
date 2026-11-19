import { parseLocation } from '../../shared/utils/locationParser.js';

/** Persist history without replaying old notifications or touching the live room. */
export function projectArchivedGameLog(
    database,
    log,
    location,
    { logResourceLoad }
) {
    const base = { created_at: log.dt, location };
    const player = {
        displayName: log.displayName || '',
        userId: log.userId || ''
    };
    switch (log.type) {
        case 'location':
            return database.addGamelogLocationToDatabase({
                ...base,
                location: log.location,
                worldId: parseLocation(log.location).worldId,
                worldName: log.worldName || '',
                time: 0,
                groupName: ''
            });
        case 'player-joined':
        case 'player-left':
            return database.addGamelogJoinLeaveToDatabase({
                ...base,
                ...player,
                type:
                    log.type === 'player-joined'
                        ? 'OnPlayerJoined'
                        : 'OnPlayerLeft',
                time: 0
            });
        case 'portal-spawn':
            return database.addGamelogPortalSpawnToDatabase({
                ...base,
                ...player,
                instanceId: '',
                worldName: ''
            });
        case 'video-play':
            return database.addGamelogVideoPlayToDatabase({
                ...base,
                ...player,
                videoUrl: log.videoUrl || '',
                videoName: log.videoName || '',
                videoId: ''
            });
        case 'resource-load-string':
        case 'resource-load-image':
            if (logResourceLoad) {
                return database.addGamelogResourceLoadToDatabase({
                    ...base,
                    type:
                        log.type === 'resource-load-string'
                            ? 'StringLoad'
                            : 'ImageLoad',
                    resourceUrl: log.resourceUrl
                });
            }
            break;
        case 'event':
            return database.addGamelogEventToDatabase({
                ...base,
                data: log.event
            });
    }
}
