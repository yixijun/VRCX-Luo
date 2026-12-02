export const PLAYER_LEAVE_TYPES = new Set([
    'OnPlayerLeft',
    'BlockedOnPlayerLeft',
    'MutedOnPlayerLeft'
]);

/**
 * VRChat can report remote players leaving before reporting our own departure.
 * Wait for that evidence, then discard departures from a room we have left.
 * @param {{ getContext: () => { location: string, date: number|null, leaving: boolean, running: boolean, userId: string }, notify: (entry: any, shouldDisplay: () => boolean) => void }} deps
 */
export function createPlayerLeaveNotifications({ getContext, notify }) {
    return (entry) => {
        const room = getContext();
        if (
            room.leaving ||
            !room.running ||
            !room.location.startsWith('wrld_') ||
            !entry.userId ||
            entry.userId === room.userId ||
            entry.location !== room.location
        )
            return;

        const shouldDisplay = () => {
            const current = getContext();
            return (
                current.running &&
                !current.leaving &&
                current.userId === room.userId &&
                current.location === room.location &&
                current.date === room.date
            );
        };
        setTimeout(() => {
            if (shouldDisplay()) notify(entry, shouldDisplay);
        }, 1500);
    };
}
