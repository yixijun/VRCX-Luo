import { expect, it, vi } from 'vitest';
import { projectArchivedGameLog } from '../gameLogArchiveProjection.js';

it('replays room and player history into the owning database with its source location', async () => {
    const firstRoom = 'wrld_game:123';
    const archive = {
        addGamelogLocationToDatabase: vi.fn(),
        addGamelogJoinLeaveToDatabase: vi.fn(),
        addGamelogResourceLoadToDatabase: vi.fn()
    };
    const dt = '2026-11-19T02:00:00.000Z';
    await projectArchivedGameLog(archive, { type: 'location', dt, location: firstRoom, worldName: 'World' }, firstRoom, {});
    await projectArchivedGameLog(archive,
        { type: 'player-joined', dt, displayName: 'Friend', userId: 'usr_other' }, firstRoom, {});
    await projectArchivedGameLog(archive, { type: 'resource-load-image', dt }, firstRoom, { logResourceLoad: false });

    expect(archive.addGamelogLocationToDatabase).toHaveBeenCalledWith(expect.objectContaining({
        location: firstRoom, worldId: 'wrld_game', created_at: dt
    }));
    expect(archive.addGamelogJoinLeaveToDatabase).toHaveBeenCalledWith(expect.objectContaining({
        location: firstRoom, userId: 'usr_other', type: 'OnPlayerJoined'
    }));
    expect(archive.addGamelogResourceLoadToDatabase).not.toHaveBeenCalled();
});
