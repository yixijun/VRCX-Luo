const SNAPSHOT_KEY = 'VRCX_currentRoomSnapshot';

function normalizeSnapshot(value) {
    if (!value || typeof value !== 'object') return null;
    if (!value.location || !Number.isFinite(value.date)) return null;
    const players = Array.isArray(value.players)
        ? value.players.filter(
              (player) =>
                  player && player.userId && Number.isFinite(player.joinTime)
          )
        : [];
    return {
        ownerUserId: String(value.ownerUserId || ''),
        location: String(value.location),
        worldName: String(value.worldName || ''),
        date: value.date,
        savedAt: Number.isFinite(value.savedAt) ? value.savedAt : Date.now(),
        players
    };
}

export async function loadCurrentRoomSnapshot(config) {
    return normalizeSnapshot(await config.getObject(SNAPSHOT_KEY, null));
}

export async function saveCurrentRoomSnapshot(config, snapshot) {
    const normalized = normalizeSnapshot({ ...snapshot, savedAt: Date.now() });
    if (!normalized) return;
    await config.setObject(SNAPSHOT_KEY, normalized);
}

export async function clearCurrentRoomSnapshot(config) {
    await config.remove(SNAPSHOT_KEY);
}

export { SNAPSHOT_KEY, normalizeSnapshot };
