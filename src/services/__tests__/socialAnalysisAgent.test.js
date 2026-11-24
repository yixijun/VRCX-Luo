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

describe('social analysis snapshot', () => {
    it('keeps supporting visit records out when only time with friends is selected', () => {
        const snapshot = createSocialAnalysisSnapshot(sources, {
            ...options,
            mode: 'local',
            enabled: { encounters: true }
        });
        expect(Object.keys(snapshot.payload.tables)).toEqual([
            'shared_activity'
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
            'friend_activity'
        ]);
        expect(Object.keys(local.payload.tables)).toContain('world_favorites');
        expect(local.payload.tables.room_visits).toHaveLength(5);
        expect(snapshot.coverage.suppressedRows).toEqual({
            world_activity: 1,
            shared_activity: 0,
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
                    calls('query_database', { sql }, 'query')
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
                snapshot,
                config: { provider, model: 'fixture' },
                transport,
                query
            });
            const onEvent = vi.fn();
            const request = { signal: new AbortController().signal, onEvent };
            const first = await agent.ask(
                'How has the mix of friends changed over four weeks? Does it vary by world?',
                request
            );
            expect(first).toContain(alias);
            expect(
                await agent.ask('How many minutes in total?', request)
            ).toContain('120 minutes');
            expect(query).toHaveBeenCalledExactlyOnceWith(sql);
            const bodies = transport.mock.calls.map(([body]) => body);
            for (const body of bodies) {
                expect(body).not.toMatch(
                    /usr_demo|wrld_demo|Demo Friend|Example World|private-room/
                );
            }
            const last = JSON.parse(bodies.at(-1));
            expect(last.messages.at(-2)).toMatchObject({ role: 'assistant' });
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
                                        arguments: JSON.stringify({ sql })
                                    }
                                }
                            ]
                        }
                    }
                ]
            })
            .mockRejectedValueOnce(new Error('network'));
        const agent = createSocialAnalysisAgent({
            snapshot: buildFixture('local'),
            config: { provider: 'openai', model: 'fixture' },
            transport,
            query
        });
        const onEvent = vi.fn();
        await expect(
            agent.ask('Explain visits', { signal: control.signal, onEvent })
        ).rejects.toThrow('network');
        expect(onEvent).toHaveBeenCalledWith(
            expect.objectContaining({ type: 'query', sql })
        );
        control.abort();
        await expect(
            agent.ask('Continue', { signal: control.signal, onEvent })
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
