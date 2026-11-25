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
    getFriendLocations = () => ({ ready: false, rows: [] }),
    getCurrentRoom = () => null,
    getFavoriteGroups = () => ({ ready: false }),
    getGroups,
    getKnownEvents,
    getFavoriteWorlds = () => ({ ready: false, ids: [] }),
    getReferenceEntries = () => [],
    entityName,
    requestAction,
    closeActions,
    albumOnly = false,
    signal,
    archived = null
}) {
    if (!isAnalysisAccountCurrent(account)) throw new Error('account_changed');
    signal.throwIfAborted();
    if (archived && archived.mode !== config.mode)
        throw new Error('history_mode_changed');
    const catalog = analysisDataCatalog(config.mode, { albumOnly });
    const registry = createAnalysisEntities(entityName);
    const publicKeysById = new Map();
    const publicWorlds = new Map();
    const publicRooms = new Map();
    const publicRoomKeysByTag = new Map();
    let closed = false;
    const assertAccount = (requestSignal) => {
        requestSignal.throwIfAborted();
        if (closed || !isAnalysisAccountCurrent(account))
            throw new Error('account_changed');
    };
    const agent = config.model && createSocialAnalysisAgent({
        catalog,
        config,
        priorTurns: archived?.turns,
        actions: Boolean(requestAction),
        publicWorlds: !albumOnly,
        liveData: !albumOnly,
        transport: (body, requestSignal) => {
            assertAccount(requestSignal);
            return sendRequest(config, body, requestSignal);
        }
    });

    function actionEntity(alias) {
        if (publicWorlds.has(alias)) return publicWorlds.get(alias);
        if (registry.exposedAliases.has(alias) || registry.referenceAliases.has(alias))
            return registry.entities.get(alias);
        return null;
    }

    function registerPublicWorld(id, label) {
        let key = publicKeysById.get(id);
        if (!key) {
            key = registry.newAlias('world');
            publicKeysById.set(id, key);
        }
        publicWorlds.set(key, { kind: 'world', id, label });
        return key;
    }

    async function lookupWorlds({ search, world }, requestSignal, question = '') {
        const assertActive = () => assertAccount(requestSignal);
        assertActive();
        if (Boolean(search) === Boolean(world)) return { error: 'choose_world_or_search' };
        let id = world;
        if (world?.startsWith('world_')) {
            const explicitReference = question.match(/\bworld_[a-f0-9]{12}\b/g)?.includes(world);
            const ref = publicWorlds.get(world) ??
                (config.mode === 'local' || explicitReference ? actionEntity(world) : null);
            if (ref?.kind !== 'world') return { error: 'public_search_or_explicit_world_required' };
            id = ref.id;
        }
        try {
            const { readPublicWorldDetails } = await import('./socialAnalysisPublicWorlds');
            return await readPublicWorldDetails({ search: search?.trim(), id }, {
                assertActive, register: registerPublicWorld
            });
        } catch {
            assertActive();
            return { error: 'world_source_unavailable' };
        }
    }

    async function lookupLiveData(name, args, requestSignal) {
        const assertActive = () => assertAccount(requestSignal);
        assertActive();
        if (albumOnly) return { error: 'source_unavailable' };
        try {
            const { readPublicWorldRooms, readGroupAnnouncements } = await import('./socialAnalysisLiveData');
            if (name === 'get_public_world_rooms') {
                const id = args.world.startsWith('world_') ? publicWorlds.get(args.world)?.id : args.world;
                return await readPublicWorldRooms(
                    { id, availableOnly: args.available_only, offset: args.offset },
                    {
                        assertActive,
                        registerWorld: registerPublicWorld,
                        registerRoom(tag) {
                            if (!publicRoomKeysByTag.has(tag)) {
                                const key = registry.newAlias('room');
                                publicRoomKeysByTag.set(tag, key);
                                publicRooms.set(key, { kind: 'room', id: tag });
                            }
                            return publicRoomKeysByTag.get(tag);
                        }
                    }
                );
            }
            if (name !== 'get_group_announcements') return { error: 'source_unavailable' };
            const group = args.group && actionEntity(args.group);
            if (args.group && group?.kind !== 'group') return { error: 'unknown_group_reference' };
            return await readGroupAnnouncements({
                groupId: group?.id, from: args.from, through: args.through,
                offset: args.offset, postOffset: args.post_offset
            }, {
                assertActive, getGroups, local: config.mode === 'local',
                registerGroup(id, label) {
                    const key = registry.entity('group', id, label);
                    registry.exposedAliases.add(key);
                    return key;
                },
                redact: (value) => redactAnalysisQuestion(
                    config.key ? value.replaceAll(config.key, '[redacted]') : value, registry
                )
            });
        } catch {
            assertActive();
            return { error: 'source_unavailable' };
        }
    }

    function resolveReference(kind, label) {
        assertAccount(signal);
        const normalized = (value) => value.trim().normalize('NFC').toLowerCase();
        const name = normalized(label);
        if (kind === 'event') {
            const matches = [...registry.exposedAliases].filter((alias) => {
                const event = registry.entities.get(alias);
                return event?.kind === 'event' && [...event.labels].some((candidate) => normalized(candidate) === name);
            });
            return matches.length === 1 ? { alias: matches[0] } :
                { error: matches.length ? 'ambiguous_reference' : 'unknown_reference' };
        }
        const matches = getReferenceEntries(kind).filter(([, candidate]) =>
            typeof candidate === 'string' && normalized(candidate) === name);
        if (matches.length !== 1) return { error: matches.length ? 'ambiguous_reference' : 'unknown_reference' };
        const [id, displayName] = matches[0];
        const alias = registry.entity(kind, id, displayName);
        registry.referenceAliases.add(alias);
        return { alias };
    }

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
            if (!event?.id || !event.ownerId || !event.title || event.isDraft || event.deletedAt) continue;
            if (config.mode === 'local' || isPublicCalendarEvent(event)) {
                const alias = registry.registerEvent(event, Date.parse(event.startsAt));
                registry.referenceAliases.add(alias);
            }
        }
        return redactAnalysisQuestion(
            config.key ? text.replaceAll(config.key, '[redacted]') : text,
            registry,
            names
        );
    }

    async function withQuery(requestSignal, perform) {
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
                const { enabled, range, key, person } = selection;
                const friendIds = new Set(getFriendIds());
                const target = person && actionEntity(person);
                if (person && (target?.kind !== 'person' || !friendIds.has(target.id)))
                    return { error: 'unknown_friend_reference' };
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
                        requestSignal,
                        range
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
                    if (enabled.locations) {
                        source.locations = getFriendLocations(target ? [target.id] : friendIds);
                        const missingNames = [...new Set(source.locations.rows.map(([, location]) => location.worldId))]
                            .filter((id) => id && !getKnownWorlds().get(id)?.name).slice(0, 4);
                        if (missingNames.length) {
                            const { default: worldRequest } = await import('../api/world');
                            assertAccount(requestSignal);
                            const worlds = await Promise.allSettled(missingNames.map((worldId) => worldRequest.getWorld({ worldId })));
                            assertAccount(requestSignal);
                            const names = new Map(worlds.flatMap((result, index) => {
                                const world = result.status === 'fulfilled' && result.value?.json;
                                return world?.id === missingNames[index] && typeof world.name === 'string'
                                    ? [[world.id, world.name]] : [];
                            }));
                            for (const [, location] of source.locations.rows) location.label = names.get(location.worldId);
                        }
                    }
                    if (enabled.groups) source.groups = getGroups();
                    if (enabled.currentRoom) source.currentRoom = getCurrentRoom(friendIds);
                    if (enabled.favoriteGroups) source.favoriteGroups = getFavoriteGroups();
                    if (enabled.calendar) {
                        source.calendar = await readSocialAnalysisCalendar(
                            range,
                            () => assertAccount(requestSignal)
                        );
                    }
                    if (enabled.discover || enabled.groupRooms || enabled.worldDirectory || enabled.album) {
                        const { readAnalysisExtras } = await import('./socialAnalysisExtraSources');
                        const extra = await readAnalysisExtras(selection, { getGroups, getFavoriteWorlds, getKnownWorlds },
                            () => assertAccount(requestSignal));
                        source.extra = { ...source.extra, ...extra, coverage: { ...source.extra.coverage, ...extra.coverage } };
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
            return await perform(query);
        } finally {
            await releaseSnapshot();
        }
    }
    return {
        account,
        catalog,
        close: () => {
            closed = true;
            closeActions?.(registry);
            publicKeysById.clear();
            publicWorlds.clear();
            publicRooms.clear();
            publicRoomKeysByTag.clear();
            registry.locationWorlds.clear();
        },
        mode: config.mode,
        preview,
        ask: (question, { signal: requestSignal, onEvent }) =>
            withQuery(requestSignal, (query) => agent.ask(question, {
                signal: requestSignal,
                onEvent,
                query,
                lookupWorlds: (input) => lookupWorlds(input, requestSignal, question),
                lookupLiveData: (name, args) => lookupLiveData(name, args, requestSignal),
                action: requestAction && ((name, args) =>
                    requestAction(name, args, { account, owner: registry, signal: requestSignal, entity: actionEntity, source: 'ai' }))
            })),
        query: (sql, input, requestSignal) => withQuery(requestSignal, (query) => query(sql, input)),
        lookupWorlds,
        lookupLiveData,
        actionEntity,
        resolveReference,
        entity: (alias) =>
            publicWorlds.get(alias) ?? publicRooms.get(alias) ?? registry.locationWorlds.get(alias) ?? (registry.exposedAliases.has(alias)
                ? registry.entities.get(alias)
                : null)
    };
}

export { activeAnalysisAccount, isAnalysisAccountCurrent };
