import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    createSocialAnalysisAgent,
    resolveAnalysisEndpoint
} from '../socialAnalysisAgent';
import {
    createSocialAnalysisSnapshot,
    redactAnalysisQuestion
} from '../socialAnalysisSnapshot';
import { analysisDataCatalog, selectAnalysisData } from '../socialAnalysisData';

const friendId = 'usr_demo_friend';
const worldId = 'wrld_demo_world';
const days = ['01', '08', '15', '22'];
const at = (day, time) => `2026-11-${day}T${time}:00.000Z`;
const room = `${worldId}:private-room`;
const range = { from: at('01', '00:00'), to: at('29', '00:00') };
const enabled = {
    visits: true,
    encounters: true,
    friends: true,
    favorites: true
};
const sources = {
    visits: [
        ...days.map((day) => [
            at(day, '10:00'),
            room,
            worldId,
            'Example World',
            3_600_000
        ]),
        [
            at('24', '10:00'),
            'private-rare-room',
            'wrld_rare',
            'Rare World',
            1_800_000
        ]
    ],
    encounters: days.flatMap((day, index) => [
        [
            at(day, '10:10'),
            'OnPlayerJoined',
            friendId,
            index === 0 ? 'Former Name' : 'Demo Friend',
            room
        ],
        [at(day, '10:40'), 'OnPlayerLeft', friendId, 'Demo Friend', room],
        [
            at(day, '10:45'),
            'OnPlayerJoined',
            'usr_stranger',
            'Private Stranger',
            room
        ]
    ]),
    friends: days.map((day) => [
        at(day, '09:00'),
        friendId,
        'Demo Friend',
        'Online'
    ]),
    favorites: [[worldId, at('02', '09:00')]],
    truncated: ['friends']
};
const options = {
    accountId: 'usr_demo_self',
    range,
    enabled,
    friendIds: new Set([friendId])
};

function buildFixture(mode) {
    return createSocialAnalysisSnapshot(sources, { ...options, mode });
}

it('emits a local receipt when the model proposes a room', async () => {
    const proposal = { id: 'action-fixture', status: 'pending' };
    const onEvent = vi.fn();
    const transport = vi
        .fn()
        .mockResolvedValueOnce({
            choices: [
                {
                    message: {
                        tool_calls: [
                            {
                                id: 'tool-fixture',
                                type: 'function',
                                function: {
                                    name: 'propose_create_room',
                                    arguments:
                                        '{"world":"world_010203040506","access":"friends+","region":"jp"}'
                                }
                            }
                        ]
                    }
                }
            ]
        })
        .mockResolvedValueOnce({
            choices: [{ message: { content: 'Waiting for confirmation.' } }]
        });
    const agent = createSocialAnalysisAgent({
        catalog: analysisDataCatalog('cloud'),
        config: { provider: 'openai', model: 'fixture' },
        transport,
        actions: true
    });
    await agent.ask('Create a friends+ room', {
        signal: new AbortController().signal,
        onEvent,
        action: async () => proposal
    });
    expect(onEvent).toHaveBeenCalledWith({ type: 'action', id: proposal.id });
});

describe('social analysis snapshot', () => {
    it('accepts bounded future calendar dates without allowing future historical dates', () => {
        const catalog = analysisDataCatalog('cloud');
        const now = new Date(2026, 10, 24, 12).getTime();
        const selection = { from: '2026-11-30', through: '2026-12-10' };
        expect(
            selectAnalysisData(
                catalog,
                { ...selection, datasets: ['group_calendar', 'my_groups'] },
                now
            )?.enabled
        ).toEqual({ calendar: true, groups: true });
        expect(
            selectAnalysisData(
                catalog,
                { ...selection, datasets: ['friend_history'] },
                now
            )
        ).toBeNull();
        expect(
            selectAnalysisData(
                catalog,
                {
                    ...selection,
                    through: '2027-01-05',
                    datasets: ['group_calendar']
                },
                now
            )
        ).toBeNull();
    });

    it('keeps only selected days after evaluating cloud disclosure across the source window', () => {
        const selectedDay = new Date(2026, 10, 22);
        const nextDay = new Date(2026, 10, 23);
        const snapshot = createSocialAnalysisSnapshot(sources, {
            ...options,
            mode: 'cloud',
            range: {
                from: selectedDay.toISOString(),
                to: nextDay.toISOString()
            },
            sourceRange: range
        });
        expect(
            snapshot.payload.tables.person_activity.map((row) => row[0])
        ).toEqual(['2026-11-22']);
        expect(
            snapshot.payload.tables.shared_activity.map((row) => row[0])
        ).toEqual(['2026-11-22']);
    });

    it('validates dataset and date selection without opening the raw database', () => {
        const catalog = analysisDataCatalog('cloud');
        const now = new Date(2026, 10, 24, 12).getTime();
        expect(
            selectAnalysisData(catalog, { datasets: ['gamelog_location'] }, now)
        ).toBeNull();
        expect(
            selectAnalysisData(catalog, { datasets: ['world_favorites'] }, now)
        ).toBeNull();
        expect(
            selectAnalysisData(
                catalog,
                { datasets: ['friend_presence'], from: '2026-11-23' },
                now
            )
        ).toBeNull();
        expect(
            selectAnalysisData(
                catalog,
                { datasets: ['friend_history'], from: '2026-02-30' },
                now
            )
        ).toBeNull();
        expect(
            selectAnalysisData(
                catalog,
                {
                    datasets: ['friend_presence', 'friend_history'],
                    from: '2026-11-23',
                    through: '2026-11-23'
                },
                now
            )?.enabled
        ).toEqual({ friends: true, presence: true });
    });
    it('preserves natural first-person questions even when a known world has that name', () => {
        const snapshot = createSocialAnalysisSnapshot(
            {
                ...sources,
                visits: sources.visits.map((visit) =>
                    visit[2] === worldId
                        ? [visit[0], visit[1], visit[2], '我', visit[4]]
                        : visit
                )
            },
            { ...options, mode: 'cloud' }
        );
        const world = snapshot.payload.tables.world_activity[0][1];
        expect(
            redactAnalysisQuestion('我昨天和谁玩的最多', snapshot, [
                '昨天',
                '谁'
            ])
        ).toBe('我昨天和谁玩的最多');
        expect(redactAnalysisQuestion('昨天去过「我」吗？', snapshot)).toBe(
            `昨天去过「${world}」吗？`
        );
    });

    it('combines known friend durations across worlds and splits them at local midnight', () => {
        const date = (day, hour, minute = 0) =>
            new Date(2026, 10, day, hour, minute).toISOString();
        const visits = [
            [date(21, 10), 'room-one', worldId, 'First', 3_600_000],
            [date(22, 23, 45), 'room-two', 'wrld_b', 'Second', 1_800_000],
            [date(23, 12), 'room-three', 'wrld_c', 'Third', 3_600_000]
        ];
        const encounters = [
            [
                date(21, 10, 10),
                'OnPlayerJoined',
                friendId,
                'Friend',
                'room-one'
            ],
            [date(21, 10, 20), 'OnPlayerLeft', friendId, 'Friend', 'room-one'],
            [
                date(22, 23, 50),
                'OnPlayerJoined',
                friendId,
                'Friend',
                'room-two'
            ],
            [date(23, 0, 10), 'OnPlayerLeft', friendId, 'Friend', 'room-two'],
            [
                date(23, 12, 1),
                'OnPlayerJoined',
                'usr_rare_guest',
                'Guest',
                'room-three'
            ],
            [
                date(23, 12, 10),
                'OnPlayerLeft',
                'usr_rare_guest',
                'Guest',
                'room-three'
            ],
            [
                date(23, 12, 15),
                'OnPlayerJoined',
                friendId,
                'Friend',
                'room-three'
            ]
        ];
        const snapshot = createSocialAnalysisSnapshot(
            { visits, encounters, friends: [], favorites: [], truncated: [] },
            {
                ...options,
                mode: 'cloud',
                friendIds: new Set([friendId, 'usr_rare_guest'])
            }
        );
        expect(snapshot.payload.tables.shared_activity).toEqual([]);
        const rows = snapshot.payload.tables.person_activity;
        const friend = rows[0][1];
        expect(rows).toEqual([
            ['2026-11-21', friend, 1, 10, 0],
            ['2026-11-22', friend, 1, 10, 0],
            ['2026-11-23', friend, 1, 10, 1]
        ]);
        expect(snapshot.coverage.suppressedRows.person_activity).toBe(1);
    });

    it('keeps supporting visit records out when only time with friends is selected', () => {
        const snapshot = createSocialAnalysisSnapshot(sources, {
            ...options,
            mode: 'local',
            enabled: { encounters: true }
        });
        expect(Object.keys(snapshot.payload.tables)).toEqual([
            'shared_activity',
            'person_activity'
        ]);
        expect(snapshot.payload.tables.shared_activity).toHaveLength(4);
    });

    it('uses new, consistent aliases and sends only eligible day aggregates to cloud models', () => {
        const snapshot = buildFixture('cloud');
        const local = buildFixture('local');
        const { tables } = snapshot.payload;
        const person = tables.shared_activity[0][1];
        const world = tables.world_activity[0][1];
        expect(
            tables.shared_activity.every(
                (row) => row[1] === person && row[2] === world && row[4] === 30
            )
        ).toBe(true);
        expect(tables.friend_activity.every((row) => row[1] === person)).toBe(
            true
        );
        expect(tables.world_activity).toHaveLength(4);
        expect(Object.keys(tables)).toEqual([
            'world_activity',
            'shared_activity',
            'person_activity',
            'friend_activity'
        ]);
        expect(Object.keys(local.payload.tables)).toContain('world_favorites');
        expect(local.payload.tables.room_visits).toHaveLength(5);
        expect(snapshot.coverage.suppressedRows).toEqual({
            world_activity: 1,
            shared_activity: 0,
            person_activity: 0,
            friend_activity: 0
        });
        expect(snapshot.coverage.truncatedSources).toEqual(['friends']);
        expect(local.entities.has(person)).toBe(false);
        const data = JSON.stringify(snapshot.payload);
        for (const privateValue of [
            friendId,
            worldId,
            'Former Name',
            'private-room',
            'Private Stranger',
            'Example World'
        ]) {
            expect(data).not.toContain(privateValue);
        }
        const prompt =
            'Compare Former Name and Demo Friend in Example World vs Rare World. usr_demo_self, https://example.org/path, person@example.org';
        expect(redactAnalysisQuestion(prompt, snapshot)).toBe(
            `Compare ${person} and ${person} in ${world} vs [redacted]. [redacted], [redacted] [redacted]`
        );
    });
});

describe('social analysis model loop', () => {
    let database;
    afterEach(() => {
        database?.close();
        database = null;
        vi.useRealTimers();
    });

    it('anchors relative dates to the device day and keeps broad rankings across all worlds', async () => {
        vi.setSystemTime(new Date(2026, 10, 23, 23, 55));
        const question = '我昨天和谁玩的最多';
        const transport = vi.fn(async () => ({
            choices: [{ message: { content: '测试回复' } }]
        }));
        const agent = createSocialAnalysisAgent({
            catalog: analysisDataCatalog('cloud'),
            config: { provider: 'openai', model: 'fixture' },
            transport
        });
        vi.setSystemTime(new Date(2026, 10, 24, 0, 5));
        await agent.ask(question, {
            signal: new AbortController().signal,
            onEvent: vi.fn(),
            query: vi.fn()
        });
        const [system, user] = JSON.parse(transport.mock.calls[0][0]).messages;
        expect(user.content).toBe(question);
        expect(system.content).toContain(
            'Today=2026-11-24; yesterday=2026-11-23'
        );
        expect(system.content).toContain('across all worlds');
        expect(system.content).toContain('person_activity');
    });

    it.each(['openai', 'claude'])(
        'follows multi-table model queries, reports usage and supports follow-up via %s',
        async (provider) => {
            const snapshot = buildFixture('cloud');
            database = new DatabaseSync(':memory:');
            for (const [name, values] of Object.entries(
                snapshot.payload.tables
            )) {
                database.exec(
                    `CREATE TABLE ${name} (${snapshot.catalog[name].columns})`
                );
                const insert = database.prepare(
                    `INSERT INTO ${name} VALUES (${values[0].map(() => '?').join(',')})`
                );
                for (const value of values) insert.run(...value);
            }
            const calls = (name, input, id) =>
                provider === 'claude'
                    ? {
                          usage: { input_tokens: 12, output_tokens: 3 },
                          content: [{ type: 'tool_use', id, name, input }]
                      }
                    : {
                          usage: { prompt_tokens: 12, completion_tokens: 3 },
                          choices: [
                              {
                                  message: {
                                      content: null,
                                      tool_calls: [
                                          {
                                              id,
                                              type: 'function',
                                              function: {
                                                  name,
                                                  arguments:
                                                      JSON.stringify(input)
                                              }
                                          }
                                      ]
                                  }
                              }
                          ]
                      };
            const answer = (text) =>
                provider === 'claude'
                    ? { content: [{ type: 'text', text }] }
                    : { choices: [{ message: { content: text } }] };
            const sql = `SELECT s.day, s.person_key, sum(s.minutes) AS minutes, sum(w.visits) AS visits
            FROM shared_activity s JOIN world_activity w USING(day, world_key) GROUP BY s.day, s.person_key ORDER BY s.day`;
            const alias = snapshot.payload.tables.shared_activity[0][1];
            const transport = vi
                .fn()
                .mockResolvedValueOnce(calls('describe_database', {}, 'schema'))
                .mockResolvedValueOnce(
                    calls(
                        'query_database',
                        { datasets: ['time_together', 'world_visits'], sql },
                        'query'
                    )
                )
                .mockResolvedValueOnce(
                    answer(`${alias} was observed in each of the four weeks.`)
                )
                .mockResolvedValueOnce(
                    answer('The four recorded overlaps total 120 minutes.')
                );
            const query = vi.fn(async (queryText) => {
                const rows = database.prepare(queryText).all();
                return {
                    columns: Object.keys(rows[0]),
                    rows: rows.map(Object.values),
                    truncated: false
                };
            });
            const agent = createSocialAnalysisAgent({
                catalog: analysisDataCatalog('cloud'),
                config: { provider, model: 'fixture' },
                transport
            });
            const onEvent = vi.fn();
            const request = {
                signal: new AbortController().signal,
                onEvent,
                query
            };
            const first = await agent.ask(
                'How has the mix of friends changed over four weeks? Does it vary by world?',
                request
            );
            expect(first).toContain(alias);
            expect(
                await agent.ask('How many minutes in total?', request)
            ).toContain('120 minutes');
            expect(query).toHaveBeenCalledExactlyOnceWith(sql, {
                datasets: ['time_together', 'world_visits'],
                from: undefined,
                through: undefined
            });
            const bodies = transport.mock.calls.map(([body]) => body);
            for (const body of bodies) {
                expect(body).not.toMatch(
                    /usr_demo|wrld_demo|Demo Friend|Example World|private-room/
                );
            }
            const last = JSON.parse(bodies.at(-1));
            expect(last.messages.at(-2)).toMatchObject({ role: 'assistant' });
            expect(bodies.at(-1)).not.toContain('2026-11-22');
            expect(bodies[2]).toContain(
                provider === 'claude' ? 'tool_result' : 'tool_call_id'
            );
            expect(bodies[2]).toContain('2026-11-22');
            expect(onEvent).toHaveBeenCalledWith({
                type: 'usage',
                tokens: { input: 12, output: 3, total: 15 }
            });
            expect(onEvent).toHaveBeenCalledWith(
                expect.objectContaining({
                    type: 'query',
                    data: expect.objectContaining({
                        rows: expect.arrayContaining([
                            ['2026-11-22', alias, 30, 1]
                        ])
                    })
                })
            );
        }
    );

    it('retains an issued query record on failure and stops sending after cancellation', async () => {
        const sql = 'SELECT 1';
        const control = new AbortController();
        const query = vi.fn(async () => ({ rows: [[1]], columns: ['1'] }));
        const transport = vi
            .fn()
            .mockResolvedValueOnce({
                choices: [
                    {
                        message: {
                            tool_calls: [
                                {
                                    id: 'call',
                                    function: {
                                        name: 'query_database',
                                        arguments: JSON.stringify({
                                            datasets: ['world_visits'],
                                            sql
                                        })
                                    }
                                }
                            ]
                        }
                    }
                ]
            })
            .mockRejectedValueOnce(new Error('network'));
        const agent = createSocialAnalysisAgent({
            catalog: analysisDataCatalog('local'),
            config: { provider: 'openai', model: 'fixture' },
            transport
        });
        const onEvent = vi.fn();
        await expect(
            agent.ask('Explain visits', {
                signal: control.signal,
                onEvent,
                query
            })
        ).rejects.toThrow('network');
        expect(onEvent).toHaveBeenCalledWith(
            expect.objectContaining({ type: 'query', sql })
        );
        control.abort();
        await expect(
            agent.ask('Continue', { signal: control.signal, onEvent, query })
        ).rejects.toMatchObject({ name: 'AbortError' });
        expect(transport).toHaveBeenCalledTimes(2);
    });

    it('restricts local inference to loopback and checks cloud HTTPS endpoints', () => {
        expect(
            resolveAnalysisEndpoint(
                'http://localhost:11434/v1',
                'openai',
                'local'
            )
        ).toBe('http://127.0.0.1:11434/v1/chat/completions');
        expect(
            resolveAnalysisEndpoint(
                'https://api.anthropic.com/v1',
                'claude',
                'cloud'
            )
        ).toBe('https://api.anthropic.com/v1/messages');
        expect(() =>
            resolveAnalysisEndpoint('https://example.org', 'openai', 'local')
        ).toThrow('invalid_endpoint');
        expect(() =>
            resolveAnalysisEndpoint('http://example.org', 'openai', 'cloud')
        ).toThrow('invalid_endpoint');
        expect(() =>
            resolveAnalysisEndpoint(
                'https://example.org/v1?secret=value',
                'openai',
                'cloud'
            )
        ).toThrow('invalid_endpoint');
    });
});
