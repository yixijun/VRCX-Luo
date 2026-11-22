import { expect, test } from 'vitest';
import { collectRecordedRoomVisits, getCurrentRoomVisit } from '../gameLogRoomActivity.js';

const room = 'wrld_room:42';
const event = (file, id, second, type, location, ...args) => [
    file, id, location, JSON.stringify(['log', `2026-11-21T12:00:${second}.000Z`, type, ...args])
];

test('does not carry incomplete or unrelated visits across files or rooms', () => {
    const rows = [
        event('a', 1, '00', 'location', room, room, 'Lobby'),
        event('a', 2, '01', 'player-joined', room, 'Self', 'usr_self'),
        event('b', 3, '10', 'vrc-quit', room),
        event('c', 4, '11', 'location', room, room, 'Lobby'),
        event('c', 5, '12', 'player-joined', room, 'Other', 'usr_other'),
        event('c', 6, '13', 'vrc-quit', room),
        event('d', 7, '20', 'location', room, room, 'Lobby'),
        event('d', 8, '21', 'player-joined', room, 'Self', 'usr_self'),
        event('d', 9, '22', 'location-destination', ''),
        event('d', 10, '24', 'vrc-quit', room),
        event('e', 11, '30', 'location', room, room, 'Lobby'),
        event('e', 12, '31', 'player-joined', room, 'Self', 'usr_self'),
        event('e', 13, '32', 'player-joined', room, 'Self', 'usr_self'),
        event('e', 14, '51', 'player-left', room, 'Self', 'usr_self'),
        event('e', 15, '52', 'vrc-quit', room)
    ];
    expect(collectRecordedRoomVisits(rows, 'usr_self')).toEqual([
        ['journal:14', '2026-11-21T12:00:51.000Z', 'OnPlayerLeft', 'Self', room, 'usr_self', 20000, 'Lobby', Date.parse('2026-11-21T12:00:30.000Z')]
    ]);
});

test('counts a current room only while its explicitly identified owner is inside', () => {
    const dt = (second) => `2026-11-22T12:00:${second}.000Z`;
    const verified = {
        source: 'active-log',
        logs: [
            { dt: dt('00'), type: 'location', location: room, worldName: 'Lobby' },
            { dt: dt('01'), type: 'player-joined', userId: 'usr_other' },
            { dt: dt('02'), type: 'player-joined', userId: 'usr_self' },
            { dt: dt('03'), type: 'player-joined', userId: 'usr_self' },
            { dt: dt('04'), type: 'player-left', userId: 'usr_other' }
        ]
    };
    expect(getCurrentRoomVisit(null, 'usr_self')).toBeNull();
    expect(getCurrentRoomVisit(verified, 'usr_other')).toBeNull();
    expect(getCurrentRoomVisit(verified, 'usr_self')).toMatchObject({
        user_id: 'usr_self', location: room, joinedAt: Date.parse(dt('02')), world_name: 'Lobby'
    });
    verified.logs.push({ dt: dt('05'), type: 'player-left', userId: 'usr_self' });
    expect(getCurrentRoomVisit(verified, 'usr_self')).toBeNull();
});
