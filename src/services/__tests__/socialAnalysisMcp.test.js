import { expect, it, vi } from 'vitest';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { createAnalysisMcpProtocol } from '../socialAnalysisMcpProtocol';
import { analysisDataCatalog } from '../socialAnalysisData';

const request = (method, params) => ({ jsonrpc: '2.0', id: 1, method, params });
const call = (name, args) => request('tools/call', { name, arguments: args });

it('negotiates stdio MCP and exposes only the selected de-identified datasets and tools', async () => {
    const catalog = analysisDataCatalog('cloud');
    const query = vi.fn().mockResolvedValue({ rows: [[4]] });
    const dispatch = createAnalysisMcpProtocol({ catalog, query });
    expect(
        (
            await dispatch(
                request('initialize', { protocolVersion: '2025-06-18' })
            )
        ).result.protocolVersion
    ).toBe('2025-06-18');
    expect(
        await dispatch({ jsonrpc: '2.0', method: 'notifications/initialized' })
    ).toBeNull();
    const listed = (await dispatch(request('tools/list'))).result.tools;
    expect(listed.map(({ name }) => name)).toEqual([
        'describe_database',
        'query_database'
    ]);
    expect(Object.keys(catalog)).toEqual(
        expect.arrayContaining([
            'public_events',
            'live_group_rooms',
            'world_directory',
            'play_timeline',
            'social_counts'
        ])
    );
    expect(catalog).not.toHaveProperty('screenshot_activity');
    expect(
        await dispatch(
            call('query_database', {
                datasets: ['gamelog_location'],
                sql: 'SELECT * FROM gamelog_location'
            })
        )
    ).toHaveProperty('error.code', -32602);
    expect(query).not.toHaveBeenCalled();
    const queryArgs = {
        datasets: ['public_events'],
        sql: 'SELECT count(*) FROM public_events'
    };
    expect(await dispatch(call('query_database', queryArgs))).toHaveProperty(
        'result.structuredContent.rows',
        [[4]]
    );
    expect(query).toHaveBeenCalledExactlyOnceWith(queryArgs);
});

it('gates write proposals and rejects raw IDs and forged confirmations', async () => {
    const action = vi
        .fn()
        .mockResolvedValue({ id: 'fixture', status: 'pending' });
    const reference = vi.fn().mockReturnValue({ alias: 'person_010203040506' });
    const dispatch = createAnalysisMcpProtocol({
        catalog: analysisDataCatalog('cloud'),
        action,
        reference
    });
    const args = {
        world: 'world_010203040506',
        access: 'invite',
        region: 'jp'
    };
    await expect(
        dispatch(call('propose_create_room', { ...args, confirm: true }))
    ).resolves.toHaveProperty('error.code', -32602);
    await expect(
        dispatch(call('propose_create_room', { ...args, world: 'wrld_actual' }))
    ).resolves.toHaveProperty('error.code', -32602);
    expect(action).not.toHaveBeenCalled();
    await expect(
        dispatch(call('propose_create_room', args))
    ).resolves.toHaveProperty('result.structuredContent.status', 'pending');
    expect(action).toHaveBeenCalledExactlyOnceWith('propose_create_room', args);
    const { tools } = (await dispatch(request('tools/list'))).result;
    expect(tools.map(({ name }) => name)).toEqual(expect.arrayContaining([
        'propose_update_friend_note', 'propose_send_boop', 'propose_update_status', 'propose_set_event_follow'
    ]));
    await expect(
        dispatch(
            call('resolve_named_reference', {
                kind: 'person',
                name: 'Known Friend'
            })
        )
    ).resolves.toHaveProperty('result.structuredContent', {
        alias: 'person_010203040506'
    });
});

it('exposes public world details even when account writes are disabled', async () => {
    const raw = { worlds: [{ name: 'Public fixture', description: 'Overview', occupants: 47 }] };
    const publicWorlds = vi.fn().mockResolvedValue(raw);
    const dispatch = createAnalysisMcpProtocol({ catalog: analysisDataCatalog('cloud'), publicWorlds });
    const { tools } = (await dispatch(request('tools/list'))).result;
    expect(tools.find((tool) => tool.name === 'get_public_world_details')?.annotations.readOnlyHint).toBe(true);
    expect(tools.some((tool) => tool.name.startsWith('propose_'))).toBe(false);
    await expect(dispatch(call('get_public_world_details', { world: 'https://example.com' })))
        .resolves.toHaveProperty('error.code', -32602);
    await expect(dispatch(call('get_public_world_details', { search: 'Public fixture' })))
        .resolves.toHaveProperty('result.structuredContent', raw);
    expect(publicWorlds).toHaveBeenCalledExactlyOnceWith({ search: 'Public fixture' });
});

it('exposes room and announcement reads without enabling account actions', async () => {
    const catalog = analysisDataCatalog('cloud');
    const liveData = vi.fn().mockResolvedValue({ rooms: [] });
    const dispatch = createAnalysisMcpProtocol({ catalog, liveData });
    const { tools } = (await dispatch(request('tools/list'))).result;
    for (const name of [
        'get_public_world_rooms', 'get_group_announcements', 'get_public_group_details',
        'get_room_visit_timeline', 'compare_shared_time', 'get_play_period_report'
    ]) {
        expect(tools.find((tool) => tool.name === name)?.annotations.readOnlyHint).toBe(true);
    }
    expect(tools.some((tool) => tool.name === 'find_screenshot_album')).toBe(false);
    expect(Object.keys(catalog)).toEqual(expect.arrayContaining(['current_room', 'avatar_usage', 'favorite_groups']));
    await expect(dispatch(call('get_group_announcements', { group: 'grp_private' })))
        .resolves.toHaveProperty('error.code', -32602);
    const args = { world: 'world_010203040506', available_only: true };
    await expect(dispatch(call('get_public_world_rooms', args)))
        .resolves.toHaveProperty('result.structuredContent.rooms', []);
    expect(liveData).toHaveBeenCalledExactlyOnceWith('get_public_world_rooms', args);
    await expect(dispatch(call('get_room_visit_timeline', { visit: '59' })))
        .resolves.toHaveProperty('error.code', -32602);
    await expect(dispatch(call('get_play_period_report', { period: 'month' })))
        .resolves.toHaveProperty('result.structuredContent');
    expect(liveData).toHaveBeenLastCalledWith('get_play_period_report', { period: 'month' });
});

it('exchanges MCP messages over the IDE stdio entry point without writing non-protocol text', async () => {
    const pipe = 'vrcx-ai-' + crypto.randomUUID().replaceAll('-', '');
    const token = 'A'.repeat(64);
    const endpoint =
        process.platform === 'win32'
            ? '\\\\.\\pipe\\' + pipe
            : join(tmpdir(), 'CoreFxPipe_' + pipe);
    const dispatch = createAnalysisMcpProtocol({
        catalog: analysisDataCatalog('cloud')
    });
    const server = createServer((socket) => {
        const input = createInterface({ input: socket });
        input.once('line', async (line) => {
            const { token: credential, message } = JSON.parse(line);
            const result =
                credential === token ? await dispatch(message) : null;
            socket.end(JSON.stringify(result) + '\n');
        });
    });
    server.listen(endpoint);
    await once(server, 'listening');
    const child = spawn(process.execPath, [resolve('src/mcp/vrcx-mcp.cjs')], {
        env: { ...process.env, VRCX_MCP_PIPE: pipe, VRCX_MCP_TOKEN: token },
        stdio: ['pipe', 'pipe', 'ignore']
    });
    try {
        const output = createInterface({ input: child.stdout });
        const receive = once(output, 'line', {
            signal: AbortSignal.timeout(2_000)
        });
        child.stdin.end(
            JSON.stringify(
                request('initialize', { protocolVersion: '2025-11-25' })
            ) + '\n'
        );
        const [reply] = await receive;
        expect(JSON.parse(reply)).toMatchObject({
            jsonrpc: '2.0',
            id: 1,
            result: {
                protocolVersion: '2025-11-25',
                serverInfo: { name: 'vrcx-luo' }
            }
        });
    } finally {
        child.kill();
        server.close();
    }
});
