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
    createSocialAnalysisSnapshot,
    redactAnalysisQuestion
} from './socialAnalysisSnapshot';

export function recentAnalysisRange() {
    const dayMilliseconds = 86_400_000;
    const today = Math.floor(Date.now() / dayMilliseconds) * dayMilliseconds;
    return {
        from: new Date(today - 364 * dayMilliseconds).toISOString(),
        to: new Date(today + dayMilliseconds).toISOString()
    };
}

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
    friendIds,
    entityName,
    signal,
    archived = null
}) {
    if (!isAnalysisAccountCurrent(account)) throw new Error('account_changed');
    if (archived && archived.mode !== config.mode)
        throw new Error('history_mode_changed');
    const range = recentAnalysisRange();
    const enabled = {
        visits: true,
        encounters: true,
        friends: true,
        favorites: config.mode === 'local'
    };
    const source = await readSocialAnalysisSource(
        account,
        range,
        enabled,
        friendIds,
        signal
    );
    const snapshot = createSocialAnalysisSnapshot(source, {
        mode: config.mode,
        accountId: account.userId,
        range,
        enabled,
        friendIds,
        entityName
    });
    signal.throwIfAborted();
    if (!isAnalysisAccountCurrent(account)) throw new Error('account_changed');
    if (
        !archived?.turns.length &&
        !Object.values(snapshot.catalog).some((entry) => entry.rows > 0)
    ) {
        return {
            empty: true,
            coverage: snapshot.coverage
        };
    }
    const { id } = decodeAnalysisHostResponse(
        await AppApi.OpenSocialAnalysisSnapshot(
            JSON.stringify(snapshot.payload)
        )
    );
    const close = () => AppApi.CloseSocialAnalysisSnapshot(id);
    if (signal.aborted || !isAnalysisAccountCurrent(account)) {
        await close();
        signal.throwIfAborted();
        throw new Error('account_changed');
    }

    const assertAccount = () => {
        if (!isAnalysisAccountCurrent(account))
            throw new Error('account_changed');
    };
    const agent = createSocialAnalysisAgent({
        snapshot,
        config,
        priorTurns: archived?.turns,
        transport: (body, requestSignal) => {
            assertAccount();
            return sendRequest(config, body, requestSignal);
        },
        query: async (sql) => {
            assertAccount();
            return JSON.parse(
                await AppApi.QuerySocialAnalysisSnapshot(id, sql)
            );
        }
    });
    return {
        account,
        close,
        mode: config.mode,
        coverage: snapshot.coverage,
        preview: (text, names) => redactAnalysisQuestion(text, snapshot, names),
        ask: agent.ask,
        entity: (alias) =>
            snapshot.exposedAliases.has(alias)
                ? snapshot.entities.get(alias)
                : null
    };
}

export { activeAnalysisAccount, isAnalysisAccountCurrent };
