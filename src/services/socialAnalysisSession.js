import {
    activeAnalysisAccount,
    isAnalysisAccountCurrent,
    readSocialAnalysisSource
} from './database/socialAnalysisSource';
import {
    createSocialAnalysisAgent,
    decodeAnalysisHostResponse,
    isAnalysisLoopback,
    resolveAnalysisEndpoint
} from './socialAnalysisAgent';
import {
    createAnalysisEntities,
    createSocialAnalysisSnapshot,
    isPublicCalendarEvent,
    redactAnalysisQuestion
} from './socialAnalysisSnapshot';
import { readSocialAnalysisCalendar } from './socialAnalysisCalendar';
import {
    analysisDataCatalog,
    analysisSourceRange,
    selectAnalysisData
} from './socialAnalysisData';

const presenceCodes = new Map([
    ['offline', 0],
    ['online', 1],
    ['active', 2]
]);

export function configuredAnalysisModel(settings) {
    const provider = settings.translationApiType;
    if (provider !== 'openai' && provider !== 'claude') return null;
    const profile =
        provider === 'claude'
            ? settings.claudeTranslationConfig
            : {
                  endpoint: settings.translationApiEndpoint,
                  model: settings.translationApiModel,
                  key: settings.translationApiKey
              };
    const model = profile?.model?.trim();
    const key = profile?.key?.trim() ?? '';
    if (!model || (provider === 'claude' && !key)) return null;
    try {
        const endpoint = new URL(profile.endpoint);
        const mode = isAnalysisLoopback(endpoint.hostname) ? 'local' : 'cloud';
        return {
            provider,
            mode,
            model,
            key,
            endpoint: resolveAnalysisEndpoint(
                endpoint.toString(),
                provider,
                mode
            )
        };
    } catch {
        return null;
    }
}

async function sendRequest(config, body, signal) {
    signal.throwIfAborted();
    const id = crypto.randomUUID().replaceAll('-', '');
    const cancel = () => {
        void Promise.resolve(AppApi.CancelSocialAnalysisRequest(id)).catch(
            () => {}
        );
    };
    signal.addEventListener('abort', cancel, { once: true });
    try {
        const envelope = await AppApi.SendSocialAnalysisRequest(
            id,
            config.endpoint,
            config.provider,
            config.key,
            body,
            config.mode === 'local'
        );
        signal.throwIfAborted();
        return JSON.parse(decodeAnalysisHostResponse(envelope).data);
    } finally {
        signal.removeEventListener('abort', cancel);
    }
}

export async function openSocialAnalysisSession({
    account,
    config,
    getFriendIds,
    getKnownWorlds,
    getPresence,
    getGroups,
    getKnownEvents,
    entityName,
    signal,
    archived = null
}) {
    if (!isAnalysisAccountCurrent(account)) throw new Error('account_changed');
    signal.throwIfAborted();
    if (archived && archived.mode !== config.mode)
        throw new Error('history_mode_changed');
    const catalog = analysisDataCatalog(config.mode);
    const registry = createAnalysisEntities(entityName);
    let closed = false;
    const assertAccount = (requestSignal) => {
        requestSignal.throwIfAborted();
        if (closed || !isAnalysisAccountCurrent(account))
            throw new Error('account_changed');
    };
    const agent = createSocialAnalysisAgent({
        catalog,
        config,
        priorTurns: archived?.turns,
        transport: (body, requestSignal) => {
            assertAccount(requestSignal);
            return sendRequest(config, body, requestSignal);
        }
    });

    function preview(text, names) {
        if (closed || !isAnalysisAccountCurrent(account)) return '';
        for (const id of getFriendIds())
            registry.referenceAliases.add(registry.entity('person', id));
        for (const [id, world] of getKnownWorlds()) {
            if (world?.name)
                registry.referenceAliases.add(
                    registry.entity('world', id, world.name)
                );
        }
        for (const [id, group] of getGroups().groups)
            registry.referenceAliases.add(
                registry.entity('group', id, group?.name)
            );
        for (const event of getKnownEvents()) {
            if (!event?.id || !event.title) continue;
            const alias = registry.entity('event', event.id, event.title);
            if (config.mode === 'local' || isPublicCalendarEvent(event))
                registry.referenceAliases.add(alias);
        }
        return redactAnalysisQuestion(
            config.key ? text.replaceAll(config.key, '[redacted]') : text,
            registry,
            names
        );
    }

    async function ask(question, { signal: requestSignal, onEvent }) {
        const now = Date.now();
        let snapshot = null;
        async function releaseSnapshot() {
            const opened = snapshot;
            snapshot = null;
            if (opened) await AppApi.CloseSocialAnalysisSnapshot(opened.id);
        }

        async function query(sql, request) {
            assertAccount(requestSignal);
            const selection = selectAnalysisData(catalog, request, now);
            if (!selection) return { error: 'invalid_data_selection' };
            if (snapshot?.key !== selection.key) {
                await releaseSnapshot();
                const { enabled, range, key } = selection;
                const friendIds = new Set(getFriendIds());
                try {
                    const sourceRange = analysisSourceRange(
                        selection,
                        config.mode,
                        now
                    );
                    const source = await readSocialAnalysisSource(
                        account,
                        sourceRange,
                        enabled,
                        friendIds,
                        requestSignal
                    );
                    assertAccount(requestSignal);
                    if (enabled.presence) {
                        const presence = getPresence(friendIds);
                        source.presence = {
                            ready: presence.ready,
                            states: new Map(
                                [...presence.states].flatMap(([id, state]) =>
                                    presenceCodes.has(state)
                                        ? [[id, presenceCodes.get(state)]]
                                        : []
                                )
                            )
                        };
                    }
                    if (enabled.groups) source.groups = getGroups();
                    if (enabled.calendar) {
                        source.calendar = await readSocialAnalysisCalendar(
                            range,
                            () => assertAccount(requestSignal)
                        );
                    }
                    const rows = createSocialAnalysisSnapshot(source, {
                        mode: config.mode,
                        accountId: account.userId,
                        range,
                        sourceRange,
                        enabled,
                        friendIds,
                        registry
                    });
                    const { id } = decodeAnalysisHostResponse(
                        await AppApi.OpenSocialAnalysisSnapshot(
                            JSON.stringify(rows.payload)
                        )
                    );
                    snapshot = { id, key, coverage: rows.coverage };
                } catch {
                    assertAccount(requestSignal);
                    return { error: 'source_unavailable' };
                }
            }
            assertAccount(requestSignal);
            const result = JSON.parse(
                await AppApi.QuerySocialAnalysisSnapshot(snapshot.id, sql)
            );
            assertAccount(requestSignal);
            return { ...result, coverage: snapshot.coverage };
        }

        try {
            return await agent.ask(question, {
                signal: requestSignal,
                onEvent,
                query
            });
        } finally {
            await releaseSnapshot();
        }
    }
    return {
        account,
        close: () => {
            closed = true;
        },
        mode: config.mode,
        preview,
        ask,
        entity: (alias) =>
            registry.exposedAliases.has(alias)
                ? registry.entities.get(alias)
                : null
    };
}

export { activeAnalysisAccount, isAnalysisAccountCurrent };
