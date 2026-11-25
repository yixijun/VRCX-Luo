import { analysisCalendar } from './socialAnalysisDates';
import {
    analysisActionTools,
    analysisLiveDataTools,
    analysisPublicWorldTool,
    analysisReadTools,
    analysisReferenceTool,
    validateAnalysisTool
} from './socialAnalysisTools';

const versions = new Set([
    '2024-11-05',
    '2025-03-26',
    '2025-06-18',
    '2025-11-25'
]);
const latest = '2025-11-25';

export function createAnalysisMcpProtocol({
    catalog,
    query,
    action,
    reference,
    publicWorlds,
    liveData
}) {
    const tools = [
        ...analysisReadTools(catalog),
        ...(publicWorlds ? [analysisPublicWorldTool] : []),
        ...(liveData ? analysisLiveDataTools : []),
        ...(action ? analysisActionTools : []),
        ...(reference ? [analysisReferenceTool] : [])
    ];
    return async function dispatch(message) {
        const { id, method, params } = message;
        const envelope = { jsonrpc: '2.0', id: id ?? null };
        const success = (result) => ({ ...envelope, result });
        const error = (code, detail) => ({
            ...envelope,
            error: { code, message: detail }
        });
        if (
            message.jsonrpc !== '2.0' ||
            typeof method !== 'string' ||
            (id !== undefined &&
                typeof id !== 'number' &&
                typeof id !== 'string')
        )
            return { ...error(-32600, 'Invalid request'), id: null };
        if (id === undefined) return null;
        if (method === 'initialize') {
            return success({
                protocolVersion: versions.has(params?.protocolVersion)
                    ? params.protocolVersion
                    : latest,
                capabilities: { tools: {} },
                serverInfo: { name: 'vrcx-luo', version: '1.0.0' },
                instructions:
                    'Read-only de-identified queries use local calendar dates. Mutations are previews that require approval inside VRCX-Luo. Use aliases from this connection.'
            });
        }
        if (method === 'ping') return success({});
        if (method === 'tools/list') {
            return success({
                tools: tools.map(({ name, description, parameters }) => ({
                    name,
                    description,
                    inputSchema: parameters,
                    annotations: { readOnlyHint: !name.startsWith('propose_') }
                }))
            });
        }
        if (method !== 'tools/call') return error(-32601, 'Method not found');
        const tool = tools.find((entry) => entry.name === params?.name);
        if (!tool) return error(-32602, 'Unknown tool');
        const args = params.arguments === undefined ? {} : params.arguments;
        if (!validateAnalysisTool(tool, args))
            return error(-32602, 'Invalid tool arguments');
        let data;
        try {
            if (tool.name === 'describe_database') {
                data = {
                    datasets: catalog,
                    historical_window_days: 365,
                    calendar: analysisCalendar()
                };
            } else if (tool.name === 'query_database') {
                data = await query(args);
            } else if (tool.name === analysisPublicWorldTool.name) {
                data = await publicWorlds(args);
            } else if (analysisLiveDataTools.includes(tool)) {
                data = await liveData(tool.name, args);
            } else if (tool.name === analysisReferenceTool.name) {
                data = reference(args.kind, args.name);
            } else {
                data = await action(tool.name, args);
            }
        } catch {
            data = { error: 'request_cancelled_or_unavailable' };
        }
        return success({
            content: [{ type: 'text', text: JSON.stringify(data) }],
            structuredContent: data,
            ...(data.error && { isError: true })
        });
    };
}
