import {
    activeAnalysisAccount,
    isAnalysisAccountCurrent,
    readSocialAnalysisSource
} from './database/socialAnalysisSource';
import {
    createSocialAnalysisAgent,
    decodeAnalysisHostResponse,
    resolveAnalysisEndpoint
} from './socialAnalysisAgent';
import {
    createSocialAnalysisSnapshot,
    redactAnalysisQuestion
} from './socialAnalysisSnapshot';

const dayMilliseconds = 86_400_000;

export function analysisDateRange(from, through) {
    const validDay = (day) =>
        /^\d{4}-\d{2}-\d{2}$/.test(day) &&
        Number.isFinite(Date.parse(day)) &&
        new Date(day).toISOString().slice(0, 10) === day;
    if (!validDay(from) || !validDay(through)) return null;
    const start = Date.parse(from);
    const inclusiveEnd = Date.parse(through);
    if (inclusiveEnd < start || inclusiveEnd - start >= 366 * dayMilliseconds)
        return null;
    return {
        from: new Date(start).toISOString(),
        to: new Date(inclusiveEnd + dayMilliseconds).toISOString()
    };
}

export function defaultAnalysisDays() {
    const now = Date.now();
    return {
        from: new Date(now - 27 * dayMilliseconds).toISOString().slice(0, 10),
        through: new Date(now).toISOString().slice(0, 10)
    };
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
    range,
    enabled,
    friendIds,
    entityName,
    signal
}) {
    if (!isAnalysisAccountCurrent(account)) throw new Error('account_changed');
    const endpoint = resolveAnalysisEndpoint(
        config.endpoint,
        config.provider,
        config.mode
    );
    const connection = { ...config, endpoint };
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
    if (!Object.values(snapshot.catalog).some((entry) => entry.rows > 0)) {
        return {
            empty: true,
            catalog: snapshot.catalog,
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
        config: connection,
        transport: (body, requestSignal) => {
            assertAccount();
            return sendRequest(connection, body, requestSignal);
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
        endpoint,
        mode: config.mode,
        catalog: snapshot.catalog,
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
