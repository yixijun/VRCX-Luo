import {
    activeAnalysisAccount,
    isAnalysisAccountCurrent,
    readAnalysisVisitEvents,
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
import { favoriteAvatarIds } from './socialAnalysisAccountData';
import { findAnalysisAlbumPhotos } from './socialAnalysisAlbum';
import { projectVisitTimeline } from './socialAnalysisVisitTimeline';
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
    getFriendLocations = (_ids) => ({ ready: false, rows: [] }),
    getCurrentRoom = (_ids) => null,
    getFavoriteGroups = (_includeEntries) => ({ ready: false }),
    getGroups,
    getKnownEvents,
    getFavoriteWorlds = () => ({ ready: false, ids: [] }),
    getReferenceEntries = (_kind) => [],
    entityName,
    requestAction = undefined,
    closeActions = undefined,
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
    const publicGroups = new Map();
    const publicGroupKeysById = new Map();
    const publicRooms = new Map();
    const publicRoomKeysByTag = new Map();
    const visitPeople = new Map();
    const visitPersonKeys = new Map();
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

    function registerPublicRoom(tag) {
        if (!publicRoomKeysByTag.has(tag)) {
            const key = registry.newAlias('room');
            publicRoomKeysByTag.set(tag, key);
            publicRooms.set(key, { kind: 'room', id: tag });
        }
        return publicRoomKeysByTag.get(tag);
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

    async function lookupLiveData(name, args, requestSignal, question = '', onEvent) {
        const assertActive = () => assertAccount(requestSignal);
        assertActive();
        if (albumOnly) return { error: 'source_unavailable' };
        try {
            if (name === 'get_room_visit_timeline') {
                const ref = actionEntity(args.visit);
                const match = ref?.kind === 'visit' && /^game-session:(\d+)$/.exec(ref.id);
                const id = match && Number(match[1]);
                if (!Number.isSafeInteger(id) || id <= 0) return { error: 'unknown_visit_reference' };
                const source = await readAnalysisVisitEvents(account, id, requestSignal, Date.now());
                assertActive();
                if (!source) return { error: 'visit_source_unavailable' };
                const world = registry.entity('world', source.world, source.worldName);
                registry.exposedAliases.add(world);
                const { data, deviceView } = projectVisitTimeline(source, {
                    visit: args.visit, world, accountId: account.userId, offset: args.offset,
                    local: config.mode === 'local',
                    register(visit, id, label) {
                        const key = JSON.stringify([visit, id, id ? '' : label]);
                        if (!visitPersonKeys.has(key)) visitPersonKeys.set(key, registry.newAlias('person'));
                        const alias = visitPersonKeys.get(key);
                        const existing = visitPeople.get(alias);
                        visitPeople.set(alias, { kind: id ? 'person' : 'visit_participant', id, label: label || existing?.label });
                        return alias;
                    }
                });
                onEvent?.({ type: 'visit-timeline', data: deviceView, offset: args.offset ?? 0 });
                return data;
            }
            if (name === 'compare_shared_time' || name === 'get_play_period_report') {
                const { readAnalysisPeriod } = await import('./socialAnalysisPeriods');
                assertActive();
                const data = await readAnalysisPeriod({
                    name, args, now: Date.now(), account, mode: config.mode, catalog,
                    friendIds: new Set(getFriendIds()), registry, signal: requestSignal
                });
                assertActive();
                return data;
            }
            if (name === 'find_screenshot_album') {
                if (config.mode !== 'local') return { error: 'local_model_required' };
                if ([args.world, args.person, args.name].filter(Boolean).length > 1 ||
                    Boolean(args.name) !== Boolean(args.match_by))
                    return { error: 'invalid_photo_selector' };
                const selector = args.name && { term: args.name.trim(), mode: args.match_by === 'world' ? 2 : 0 };
                const alias = args.world ?? args.person;
                const ref = alias && (actionEntity(alias) ?? registry.locationWorlds.get(alias));
                if (alias && ref?.kind !== (args.world ? 'world' : 'person'))
                    return { error: 'unknown_photo_reference' };
                return await findAnalysisAlbumPhotos(args, {
                    assertActive,
                    selector: ref ? { term: ref.id, mode: args.world ? 3 : 1 } : selector,
                    register(id, day) {
                        const key = registry.entity('photo', id, day);
                        registry.exposedAliases.add(key);
                        return key;
                    }
                });
            }
            const { readPublicWorldRooms, readGroupAnnouncements, readPublicGroupDetails } = await import('./socialAnalysisLiveData');
            const redact = (value) => redactAnalysisQuestion(
                config.key ? value.replaceAll(config.key, '[redacted]') : value, registry
            );
            if (name === 'get_public_world_rooms') {
                const id = args.world.startsWith('world_') ? publicWorlds.get(args.world)?.id : args.world;
                return await readPublicWorldRooms(
                    { id, availableOnly: args.available_only, offset: args.offset },
                    {
                        assertActive,
                        registerWorld: registerPublicWorld,
                        registerRoom: registerPublicRoom
                    }
                );
            }
            if (name === 'get_public_group_details') {
                let id = args.group;
                if (id?.startsWith('group_')) {
                    const explicit = question.match(/\bgroup_[a-f0-9]{12}\b/g)?.includes(id);
                    const group = publicGroups.get(id) ?? (explicit ? actionEntity(id) : null);
                    if (group?.kind !== 'group') return { error: 'public_search_or_explicit_group_required' };
                    id = group.id;
                }
                return await readPublicGroupDetails({
                    search: args.search?.trim(), id, language: args.language,
                    offset: args.offset, withActivity: args.with_activity
                }, {
                    assertActive, redact,
                    registerRoom: registerPublicRoom,
                    registerEvent(event, starts) {
                        const key = registry.registerEvent(event, starts);
                        registry.exposedAliases.add(key);
                        return key;
                    },
                    registerGroup(groupId, label) {
                        if (!publicGroupKeysById.has(groupId))
                            publicGroupKeysById.set(groupId, registry.newAlias('group'));
                        const key = publicGroupKeysById.get(groupId);
                        publicGroups.set(key, { kind: 'group', id: groupId, label });
                        return key;
                    }
                });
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
                redact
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
                    const favoriteGroups = (enabled.favoriteGroups || enabled.favoriteEntries)
                        ? getFavoriteGroups(enabled.favoriteEntries) : null;
                    const source = await readSocialAnalysisSource(
                        account,
                        sourceRange,
                        enabled,
                        friendIds,
                        requestSignal,
                        range,
                        favoriteAvatarIds(favoriteGroups)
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
                    if (favoriteGroups) source.favoriteGroups = favoriteGroups;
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
            publicGroupKeysById.clear();
            publicGroups.clear();
            publicRooms.clear();
            publicRoomKeysByTag.clear();
            registry.locationWorlds.clear();
            registry.media.clear();
            visitPeople.clear();
            visitPersonKeys.clear();
        },
        mode: config.mode,
        preview,
        ask: (question, { signal: requestSignal, onEvent }) =>
            withQuery(requestSignal, (query) => agent.ask(question, {
                signal: requestSignal,
                onEvent,
                query,
                lookupWorlds: (input) => lookupWorlds(input, requestSignal, question),
                lookupLiveData: (name, args) => lookupLiveData(name, args, requestSignal, question, onEvent),
                action: requestAction && ((name, args) =>
                    requestAction(name, args, { account, owner: registry, signal: requestSignal, entity: actionEntity, source: 'ai' }))
            })),
        query: (sql, input, requestSignal) => withQuery(requestSignal, (query) => query(sql, input)),
        lookupWorlds,
        lookupLiveData,
        actionEntity,
        resolveReference,
        entity: (alias) =>
            publicWorlds.get(alias) ?? publicGroups.get(alias) ?? publicRooms.get(alias) ?? registry.locationWorlds.get(alias) ?? registry.media.get(alias) ?? visitPeople.get(alias) ?? (registry.exposedAliases.has(alias)
                ? registry.entities.get(alias)
                : null)
    };
}

export { activeAnalysisAccount, isAnalysisAccountCurrent };
