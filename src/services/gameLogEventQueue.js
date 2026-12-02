/**
 * Preserve log order across asynchronous room resets and database writes.
 * A failed entry must not prevent later entries from being processed.
 * @param {(json: string) => Promise<void>} process
 */
export function createGameLogEventQueue(process) {
    let tail = Promise.resolve();
    return (json) => {
        const next = tail.then(() => process(json));
        tail = next.catch((error) =>
            console.error('Game log event failed:', error)
        );
        return next;
    };
}
