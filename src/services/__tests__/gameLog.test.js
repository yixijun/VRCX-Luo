import { LogWatcherService } from '../gameLog.js';
import { parseRawGameLog } from '../gameLogParser.js';
import sqliteService from '../sqlite.js';

vi.mock('../sqlite.js', () => ({
    default: { forScope: vi.fn() }
}));

const svc = new LogWatcherService();

describe('game log recording start', () => {
    afterEach(() => vi.unstubAllGlobals());

    test.each([
        [null, '1970-01-01T00:00:00.000Z'],
        [false, '2026-10-22T12:00:00.000Z'],
        [true, null]
    ])('chooses the history cutoff when the saved setting is %s', async (disabled, start) => {
        const setDateTill = vi.fn();
        vi.stubGlobal('LogWatcher', { SetDateTill: setDateTill });
        const config = {
            getBool: vi.fn().mockResolvedValue(disabled),
            getString: vi.fn().mockResolvedValue('2026-10-22T12:00:00.000Z'),
            setString: vi.fn()
        };

        await svc.startRecording(config);

        if (start) expect(setDateTill).toHaveBeenCalledExactlyOnceWith(start);
        else expect(setDateTill).not.toHaveBeenCalled();
        expect(config.setString).not.toHaveBeenCalled();
    });
});

describe('current room logs', () => {
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.clearAllMocks();
    });

    test('does not read a journal when the host cannot verify the room owner', async () => {
        const getCurrentRoomLog = vi.fn().mockResolvedValue('');
        vi.stubGlobal('LogWatcher', { GetCurrentRoomLog: getCurrentRoomLog });

        await expect(svc.getCurrentRoomLogs('scope-a', 'usr_a')).resolves.toBeNull();
        expect(getCurrentRoomLog).toHaveBeenCalledWith('usr_a');
        expect(sqliteService.forScope).not.toHaveBeenCalled();
    });

    test('reads processed events from the verified room in the account journal', async () => {
        vi.stubGlobal('LogWatcher', {
            GetCurrentRoomLog: vi.fn().mockResolvedValue(JSON.stringify({
                source: 'log-a', line: 22, lastLine: 45
            }))
        });
        const execute = vi.fn()
            .mockImplementationOnce((read) => read([1]))
            .mockImplementationOnce((read) => {
                read([JSON.stringify(['log', 'date', 'location', 'wrld_a:42', 'Room'])]);
                read([JSON.stringify(['log', 'date', 'player-joined', 'Player', 'usr_b'])]);
            });
        sqliteService.forScope.mockReturnValue({ execute });

        await expect(svc.getCurrentRoomLogs('scope-a', 'usr_a')).resolves.toMatchObject({
            source: 'log-a',
            logs: [
                { type: 'location', location: 'wrld_a:42' },
                { type: 'player-joined', userId: 'usr_b' }
            ]
        });
        expect(sqliteService.forScope).toHaveBeenCalledWith('scope-a');
        expect(execute).toHaveBeenLastCalledWith(
            expect.any(Function),
            expect.stringContaining('line_number BETWEEN @line AND @lastLine AND processed = 1'),
            { '@source': 'log-a', '@line': 22, '@lastLine': 45 }
        );
    });

    test('falls back to the host live room state when the account journal has no player events', async () => {
        const getCurrentRoomLog = vi.fn().mockResolvedValue(JSON.stringify({
            source: 'log-a', line: 22, lastLine: 45
        }));
        const getCurrentRoomState = vi.fn().mockResolvedValue(JSON.stringify({
            source: 'log-a',
            location: 'wrld_a:42',
            worldName: 'Room',
            date: '2026-11-28T12:00:00.000Z',
            players: [{ displayName: 'Player', userId: 'usr_b', joinTime: '2026-11-28T12:01:00.000Z' }]
        }));
        vi.stubGlobal('LogWatcher', { GetCurrentRoomLog: getCurrentRoomLog, GetCurrentRoomState: getCurrentRoomState });
        const execute = vi.fn()
            .mockImplementationOnce((read) => read([1]))
            .mockImplementationOnce(() => {});
        sqliteService.forScope.mockReturnValue({ execute });

        await expect(svc.getCurrentRoomLogs('scope-a', 'usr_a')).resolves.toMatchObject({
            source: 'log-a',
            logs: [
                { type: 'location', location: 'wrld_a:42' },
                { type: 'player-joined', userId: 'usr_b' }
            ]
        });
        expect(getCurrentRoomState).toHaveBeenCalledWith('usr_a');
    });
});

describe('parseRawGameLog', () => {
    test('parses location type', () => {
        const log = parseRawGameLog('2024-01-01', 'location', [
            'wrld_123:456',
            'Test World'
        ]);
        expect(log).toEqual({
            dt: '2024-01-01',
            type: 'location',
            location: 'wrld_123:456',
            worldName: 'Test World'
        });
    });

    test('parses location-destination type', () => {
        const log = parseRawGameLog('2024-01-01', 'location-destination', [
            'wrld_abc:789'
        ]);
        expect(log).toEqual({
            dt: '2024-01-01',
            type: 'location-destination',
            location: 'wrld_abc:789'
        });
    });

    test('parses player-joined type', () => {
        const log = parseRawGameLog('2024-01-01', 'player-joined', [
            'TestUser',
            'usr_123'
        ]);
        expect(log).toEqual({
            dt: '2024-01-01',
            type: 'player-joined',
            displayName: 'TestUser',
            userId: 'usr_123'
        });
    });

    test('parses player-left type', () => {
        const log = parseRawGameLog('2024-01-01', 'player-left', [
            'TestUser',
            'usr_123'
        ]);
        expect(log).toEqual({
            dt: '2024-01-01',
            type: 'player-left',
            displayName: 'TestUser',
            userId: 'usr_123'
        });
    });

    test('parses notification type', () => {
        const json = '{"type":"invite"}';
        const log = parseRawGameLog('2024-01-01', 'notification', [json]);
        expect(log).toEqual({
            dt: '2024-01-01',
            type: 'notification',
            json
        });
    });

    test('parses event type', () => {
        const log = parseRawGameLog('2024-01-01', 'event', ['some-event']);
        expect(log).toEqual({
            dt: '2024-01-01',
            type: 'event',
            event: 'some-event'
        });
    });

    test('parses video-play type', () => {
        const log = parseRawGameLog('2024-01-01', 'video-play', [
            'https://example.com/video.mp4',
            'Player1'
        ]);
        expect(log).toEqual({
            dt: '2024-01-01',
            type: 'video-play',
            videoUrl: 'https://example.com/video.mp4',
            displayName: 'Player1'
        });
    });

    test('parses resource-load-string type', () => {
        const log = parseRawGameLog('2024-01-01', 'resource-load-string', [
            'https://example.com/res'
        ]);
        expect(log).toEqual({
            dt: '2024-01-01',
            type: 'resource-load-string',
            resourceUrl: 'https://example.com/res'
        });
    });

    test('parses resource-load-image type', () => {
        const log = parseRawGameLog('2024-01-01', 'resource-load-image', [
            'https://example.com/img.png'
        ]);
        expect(log).toEqual({
            dt: '2024-01-01',
            type: 'resource-load-image',
            resourceUrl: 'https://example.com/img.png'
        });
    });

    test('parses avatar-change type', () => {
        const log = parseRawGameLog('2024-01-01', 'avatar-change', [
            'User1',
            'CoolAvatar'
        ]);
        expect(log).toEqual({
            dt: '2024-01-01',
            type: 'avatar-change',
            displayName: 'User1',
            avatarName: 'CoolAvatar'
        });
    });

    test('parses photon-id type', () => {
        const log = parseRawGameLog('2024-01-01', 'photon-id', [
            'User1',
            '42'
        ]);
        expect(log).toEqual({
            dt: '2024-01-01',
            type: 'photon-id',
            displayName: 'User1',
            photonId: '42'
        });
    });

    test('parses screenshot type', () => {
        const log = parseRawGameLog('2024-01-01', 'screenshot', [
            '/path/to/screenshot.png'
        ]);
        expect(log).toEqual({
            dt: '2024-01-01',
            type: 'screenshot',
            screenshotPath: '/path/to/screenshot.png'
        });
    });

    test('parses sticker-spawn type', () => {
        const log = parseRawGameLog('2024-01-01', 'sticker-spawn', [
            'usr_abc',
            'StickerUser',
            'inv_123'
        ]);
        expect(log).toEqual({
            dt: '2024-01-01',
            type: 'sticker-spawn',
            userId: 'usr_abc',
            displayName: 'StickerUser',
            inventoryId: 'inv_123'
        });
    });

    test('parses video-sync type', () => {
        const log = parseRawGameLog('2024-01-01', 'video-sync', [
            '123.456'
        ]);
        expect(log).toEqual({
            dt: '2024-01-01',
            type: 'video-sync',
            timestamp: '123.456'
        });
    });

    test('parses vrcx type', () => {
        const log = parseRawGameLog('2024-01-01', 'vrcx', ['some-data']);
        expect(log).toEqual({
            dt: '2024-01-01',
            type: 'vrcx',
            data: 'some-data'
        });
    });

    test('parses api-request type', () => {
        const log = parseRawGameLog('2024-01-01', 'api-request', [
            'https://api.vrchat.cloud/api/1/users'
        ]);
        expect(log).toEqual({
            dt: '2024-01-01',
            type: 'api-request',
            url: 'https://api.vrchat.cloud/api/1/users'
        });
    });

    test('parses udon-exception type', () => {
        const log = parseRawGameLog('2024-01-01', 'udon-exception', [
            'NullRef'
        ]);
        expect(log).toEqual({
            dt: '2024-01-01',
            type: 'udon-exception',
            data: 'NullRef'
        });
    });

    test('handles types with no extra fields', () => {
        for (const type of [
            'portal-spawn',
            'vrc-quit',
            'openvr-init',
            'desktop-mode'
        ]) {
            const log = parseRawGameLog('2024-01-01', type, []);
            expect(log).toEqual({ dt: '2024-01-01', type });
        }
    });

    test('handles unknown type gracefully', () => {
        const log = parseRawGameLog('2024-01-01', 'unknown-type', ['foo']);
        expect(log).toEqual({ dt: '2024-01-01', type: 'unknown-type' });
    });

    test('keeps the service method as a compatibility delegate', () => {
        expect(
            svc.parseRawGameLog('2024-01-01', 'event', ['some-event'])
        ).toEqual(parseRawGameLog('2024-01-01', 'event', ['some-event']));
    });
});
