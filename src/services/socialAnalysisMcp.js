import { shallowRef } from 'vue';
import adapter from '../mcp/vrcx-mcp.cjs?raw';
import {
    cancelAnalysisActions,
    requestAnalysisAction
} from './socialAnalysisActions';
import { createAnalysisMcpProtocol } from './socialAnalysisMcpProtocol';
import {
    activeAnalysisAccount,
    isAnalysisAccountCurrent,
    openSocialAnalysisSession
} from './socialAnalysisSession';
import { analysisStoreSources } from './socialAnalysisStoreSources';

const state = shallowRef('off');
export const analysisMcpState = state;
let active;

export async function stopAnalysisMcp() {
    const stopped = active;
    if (!stopped) return;
    active = null;
    stopped.controller.abort();
    stopped.session?.close();
    stopped.album?.close();
    cancelAnalysisActions(stopped);
    clearTimeout(stopped.timer);
    state.value = 'off';
    if (stopped.pipe) await AppApi.StopSocialAnalysisMcp(stopped.pipe);
}

export async function startAnalysisMcp({ writes, album }) {
    const account = activeAnalysisAccount();
    if (active || !account) return;
    const runtime = {
        account,
        controller: new AbortController(),
        options: { writes, album }
    };
    active = runtime;
    state.value = 'starting';
    const { signal } = runtime.controller;
    try {
        const bindings = { account, ...analysisStoreSources(account), signal };
        runtime.session = await openSocialAnalysisSession({
            ...bindings,
            config: { mode: 'cloud' }
        });
        if (album)
            runtime.album = await openSocialAnalysisSession({
                ...bindings,
                config: { mode: 'local' },
                albumOnly: true
            });
        signal.throwIfAborted();
        const { pipe, token } = JSON.parse(
            await AppApi.StartSocialAnalysisMcp()
        );
        if (signal.aborted || !isAnalysisAccountCurrent(account)) {
            await AppApi.StopSocialAnalysisMcp(pipe);
            throw new Error('account_changed');
        }
        runtime.pipe = pipe;
        runtime.token = token;
        const dispatch = createAnalysisMcpProtocol({
            catalog: { ...runtime.session.catalog, ...runtime.album?.catalog },
            publicWorlds: (args) => runtime.session.lookupWorlds(args, AbortSignal.any([
                signal, AbortSignal.timeout(23_000)
            ])),
            liveData: (name, args) => runtime.session.lookupLiveData(name, args, AbortSignal.any([
                signal, AbortSignal.timeout(23_000)
            ])),
            query(args) {
                const requestSignal = AbortSignal.any([
                    signal,
                    AbortSignal.timeout(23_000)
                ]);
                if (args.datasets.includes('screenshot_activity')) {
                    if (!runtime.album || args.datasets.length !== 1)
                        return { error: 'query_album_separately' };
                    return runtime.album.query(args.sql, args, requestSignal);
                }
                return runtime.session.query(args.sql, args, requestSignal);
            },
            action:
                writes &&
                ((name, args) =>
                    requestAnalysisAction(name, args, {
                        account,
                        owner: runtime,
                        signal: AbortSignal.any([
                            signal,
                            AbortSignal.timeout(23_000)
                        ]),
                        entity: runtime.session.actionEntity,
                        source: 'mcp'
                    })),
            reference: writes && runtime.session.resolveReference
        });
        runtime.timer = setTimeout(poll, 0);
        state.value = 'running';

        async function poll() {
            if (signal.aborted || active !== runtime) return;
            if (!isAnalysisAccountCurrent(account)) {
                await stopAnalysisMcp().catch(() => {});
                return;
            }
            try {
                const job = JSON.parse(
                    await AppApi.PollSocialAnalysisMcp(pipe)
                );
                if (job && !signal.aborted) {
                    const response = await dispatch(job.message);
                    if (!signal.aborted)
                        await AppApi.ReplySocialAnalysisMcp(
                            pipe,
                            job.id,
                            JSON.stringify(response)
                        );
                }
            } catch {
                if (active === runtime) {
                    await stopAnalysisMcp().catch(() => {});
                    state.value = 'error';
                }
            } finally {
                if (active === runtime) runtime.timer = setTimeout(poll, 300);
            }
        }
    } catch {
        runtime.session?.close();
        runtime.album?.close();
        if (active === runtime) {
            await stopAnalysisMcp().catch(() => {});
            state.value = 'error';
        }
    }
}

export function analysisMcpConfiguration(client) {
    if (state.value !== 'running') return null;
    const server = {
        command: 'node',
        args: ['-e', adapter],
        env: { VRCX_MCP_PIPE: active.pipe, VRCX_MCP_TOKEN: active.token }
    };
    if (client === 'codex') {
        return [
            '[mcp_servers.vrcx-luo]',
            'command = "node"',
            `args = ${JSON.stringify(server.args)}`,
            '',
            '[mcp_servers.vrcx-luo.env]',
            ...Object.entries(server.env).map(
                ([key, val]) => `${key} = ${JSON.stringify(val)}`
            ),
            ''
        ].join('\n');
    }
    const section = client === 'vscode' ? 'servers' : 'mcpServers';
    return JSON.stringify({ [section]: { 'vrcx-luo': server } }, null, 2);
}

export function analysisMcpOptions() {
    return active?.options;
}
