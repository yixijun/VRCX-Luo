<template>
    <div class="x-container x-container--auto-height">
        <div class="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col">
            <header class="flex shrink-0 flex-wrap items-center gap-2 border-b px-1 pb-3">
                <Button
                    variant="ghost"
                    size="icon-sm"
                    :title="t('nav_tooltip.tools')"
                    :aria-label="t('nav_tooltip.tools')"
                    @click="router.push({ name: 'tools' })">
                    <ArrowLeft aria-hidden="true" />
                </Button>
                <h1 class="flex items-center gap-2 text-lg font-semibold">
                    <Sparkles class="size-4 text-primary" aria-hidden="true" />{{ t(key('title')) }}
                </h1>
                <span v-if="displayMode" class="rounded-full border px-2 py-0.5 text-xs text-muted-foreground">
                    {{ t(key(displayMode)) }}
                </span>
                <div class="ms-auto flex items-center gap-1">
                    <SocialAnalysisHistory
                        v-if="account"
                        :items="historyItems"
                        :loading="historyLoading"
                        :selected="currentChat?.id"
                        @select="openHistory"
                        @remove="deleteHistory" />
                    <Button
                        v-if="config || turns.length"
                        variant="ghost"
                        size="icon-sm"
                        :title="t(key('settings'))"
                        :aria-label="t(key('settings'))"
                        @click="openSettings">
                        <Settings2 aria-hidden="true" />
                    </Button>
                    <Button
                        v-if="turns.length || coverage || currentChat"
                        size="sm"
                        variant="outline"
                        @click="newConversation">
                        <SquarePen aria-hidden="true" />{{ t(key('clear')) }}
                    </Button>
                </div>
            </header>

            <div ref="conversation" class="min-h-0 flex-1 overflow-y-auto px-1 py-5 sm:px-3">
                <div
                    v-if="!turns.length"
                    class="mx-auto flex h-full max-w-lg flex-col items-center justify-center gap-3 py-4 text-center">
                    <span class="grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
                        <Sparkles class="size-5" aria-hidden="true" />
                    </span>
                    <h2 class="text-lg font-semibold">{{ t(key('welcome')) }}</h2>
                    <template v-if="!config">
                        <p class="text-sm text-muted-foreground">{{ t(key('setup_required')) }}</p>
                        <Button size="sm" variant="outline" @click="openSettings">
                            <Settings2 />{{ t(key('settings')) }}
                        </Button>
                    </template>
                    <Button
                        v-else
                        size="sm"
                        variant="outline"
                        class="h-auto whitespace-normal text-start"
                        @click="useExample">
                        {{ t(key('example_short')) }}<ArrowUpRight aria-hidden="true" />
                    </Button>
                </div>
                <div v-else class="mx-auto max-w-3xl space-y-6" role="log">
                    <SocialAnalysisTurn
                        v-for="(turn, index) in turns"
                        :key="index"
                        :turn="turn"
                        :entity="turn.archived ? noEntity : (session?.entity ?? noEntity)"
                        :can-retry="canSendQuestion && turn === retryableTurn"
                        @retry="retryLastQuestion"
                        @open-entity="openEntity" />
                </div>
            </div>

            <form class="mx-auto w-full max-w-3xl shrink-0 space-y-2 pb-1" @submit.prevent="submitQuestion">
                <p v-if="historyNotice" class="text-xs text-muted-foreground" role="status">{{ historyNotice }}</p>
                <p v-if="displayNotice" class="text-xs text-muted-foreground" role="status">{{ displayNotice }}</p>
                <div class="rounded-2xl border bg-card p-2.5 shadow-sm focus-within:border-primary/55">
                    <Textarea
                        ref="composer"
                        v-model="draft"
                        :disabled="!canUseConfig || !account || historyOpening"
                        :aria-label="t(key('question'))"
                        :placeholder="t(key('question'))"
                        rows="1"
                        data-autosize
                        maxlength="2000"
                        class="max-h-36 min-h-10 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0 dark:bg-transparent"
                        @keydown="handleComposerKey" />
                    <div class="flex items-center gap-2 px-1 pt-1">
                        <Button
                            v-if="operation && !preparing"
                            type="button"
                            size="sm"
                            variant="outline"
                            class="ms-auto"
                            @click="operation.abort()">
                            <Square aria-hidden="true" />{{ t(key('stop')) }}
                        </Button>
                        <Button
                            v-else
                            type="submit"
                            size="sm"
                            class="ms-auto"
                            :disabled="!canUseConfig || !account || preparing || historyOpening || !draft.trim()">
                            <LoaderCircle v-if="preparing" class="animate-spin" aria-hidden="true" />
                            <Send v-else aria-hidden="true" />{{
                                t(key(config?.mode === 'cloud' ? 'send_cloud' : 'send'))
                            }}
                        </Button>
                    </div>
                </div>
                <details
                    v-if="config || coverage"
                    :open="showPreview"
                    class="px-1 text-xs text-muted-foreground"
                    @toggle="showPreview = $event.currentTarget.open">
                    <summary class="w-fit cursor-pointer">{{ t(key('privacy_details')) }}</summary>
                    <div class="mt-1 space-y-1.5">
                        <p v-if="config">{{ t(key(config.mode === 'cloud' ? 'cloud_notice' : 'privacy')) }}</p>
                        <p>{{ t(key('history_privacy')) }}</p>
                        <div v-if="coverage" class="flex flex-wrap gap-x-3 gap-y-1">
                            <span v-if="coverage.fromDay">{{
                                t(key('coverage'), { from: coverage.fromDay, through: coverage.throughDay })
                            }}</span>
                            <span v-if="coverage.presence">{{
                                t(key(coverage.presence === 'not_ready' ? 'presence_not_ready' : 'presence_source'))
                            }}</span>
                            <span v-if="coverage.groups === 'not_ready'">{{ t(key('groups_not_ready')) }}</span>
                            <span
                                v-if="
                                    coverage.calendar &&
                                    (coverage.calendar.calendar !== 'complete' ||
                                        coverage.calendar.following !== 'complete')
                                ">
                                {{ t(key('calendar_partial')) }}
                            </span>
                            <span v-if="suppressedRows">{{ t(key('suppressed'), { count: suppressedRows }) }}</span>
                            <span v-if="coverage.truncatedSources.length">{{ t(key('source_limit')) }}</span>
                            <span v-if="coverage.skippedEvents">{{
                                t(key('unpaired'), { count: coverage.skippedEvents })
                            }}</span>
                        </div>
                        <div
                            v-if="showPreview && session?.mode === 'cloud' && draft.trim()"
                            class="rounded-md bg-muted/60 p-2">
                            <p class="font-medium text-foreground">{{ t(key('preview')) }}</p>
                            <p class="mt-1 max-h-28 overflow-y-auto whitespace-pre-wrap break-words">
                                {{ outboundPreview }}
                            </p>
                        </div>
                    </div>
                </details>
            </form>
        </div>
    </div>
</template>

<script setup>
    import {
        ArrowLeft,
        ArrowUpRight,
        LoaderCircle,
        Send,
        Settings2,
        Sparkles,
        Square,
        SquarePen
    } from 'lucide-vue-next';
    import {
        computed,
        onActivated,
        onBeforeUnmount,
        onDeactivated,
        onMounted,
        reactive,
        ref,
        shallowRef,
        watch,
        nextTick
    } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { onBeforeRouteLeave, useRouter } from 'vue-router';
    import { Button } from '@/components/ui/button';
    import { Textarea } from '@/components/ui/textarea';
    import { showUserDialog } from '@/coordinators/userCoordinator';
    import { showWorldDialog } from '@/coordinators/worldCoordinator';
    import { showGroupDialog } from '@/coordinators/groupCoordinator';
    import { createSocialAnalysisHistory } from '@/services/socialAnalysisHistory';
    import {
        activeAnalysisAccount,
        configuredAnalysisModel,
        isAnalysisAccountCurrent,
        openSocialAnalysisSession
    } from '@/services/socialAnalysisSession';
    import { watchState } from '@/services/watchState';
    import { useFriendStore } from '@/stores/friend';
    import { useGroupStore } from '@/stores/group';
    import { useAdvancedSettingsStore } from '@/stores/settings/advanced';
    import { useModalStore } from '@/stores/modal';
    import { useUserStore } from '@/stores/user';
    import { useWorldStore } from '@/stores/world';
    import SocialAnalysisHistory from './components/SocialAnalysisHistory.vue';
    import SocialAnalysisTurn from './components/SocialAnalysisTurn.vue';

    const router = useRouter();
    const { t, te } = useI18n();
    const key = (name) => `view.tools.social_analysis.${name}`;
    const settings = useAdvancedSettingsStore();
    const modal = useModalStore();
    const history = createSocialAnalysisHistory();
    const userStore = useUserStore();
    const worldStore = useWorldStore();
    const friendStore = useFriendStore();
    const groupStore = useGroupStore();
    const account = computed(activeAnalysisAccount);
    const config = computed(() => configuredAnalysisModel(settings));
    const operation = shallowRef(null);
    const preparing = ref(false);
    const session = shallowRef(null);
    const coverage = shallowRef(null);
    const notice = ref('');
    const draft = ref('');
    const currentChat = shallowRef(null);
    const historyItems = shallowRef([]);
    const historyLoading = ref(false);
    const historyOpening = ref(false);
    const historyNotice = ref('');
    const showPreview = ref(false);
    const turns = reactive([]);
    const conversation = ref(null);
    const composer = ref(null);
    const displayMode = computed(() => currentChat.value?.mode ?? config.value?.mode);
    const canUseConfig = computed(() =>
        Boolean(config.value && (!currentChat.value || displayMode.value === config.value.mode))
    );
    const displayNotice = computed(() =>
        historyOpening.value
            ? t(key('history_loading'))
            : currentChat.value && config.value && !canUseConfig.value
              ? t(key('errors.history_mode_changed'))
              : notice.value
    );
    const suppressedRows = computed(() =>
        Object.values(coverage.value?.suppressedRows ?? {}).reduce((sum, count) => sum + count, 0)
    );
    const retryableTurn = computed(() => {
        const latest = turns.at(-1);
        return latest?.error && !latest.pending ? latest : null;
    });
    const canSendQuestion = computed(() =>
        Boolean(session.value && canUseConfig.value && !operation.value && isAnalysisAccountCurrent(session.value.account))
    );
    const outboundPreview = computed(() => {
        const question = draft.value.trim();
        return session.value && sanitizeQuestion(session.value, draftRetryTurn(question)?.question ?? question);
    });
    const noEntity = () => null;
    let active = false;
    let archivedChat = null;
    let selectionRevision = 0;
    let historyRevision = 0;

    function openSettings() {
        return router.push({ name: 'settings', query: { tab: 'integrations', item: 'translation-api' } });
    }

    function activate() {
        if (active) return;
        active = true;
        void refreshHistory();
        void prepare();
    }

    function deactivate() {
        active = false;
        clearSession();
        clearHistoryList();
    }

    onMounted(activate);
    onActivated(activate);
    onBeforeRouteLeave(deactivate);
    onDeactivated(deactivate);
    onBeforeUnmount(deactivate);
    watch(
        account,
        () => {
            clearSession();
            clearHistoryList();
            if (active) {
                void refreshHistory();
                void prepare();
            }
        },
        { flush: 'sync' }
    );
    watch(
        config,
        () => {
            clearSession();
            if (active) void prepare();
        },
        { flush: 'sync' }
    );

    function clearHistoryList() {
        historyRevision++;
        historyItems.value = [];
        historyLoading.value = false;
    }

    function clearSession() {
        selectionRevision++;
        archivedChat = null;
        currentChat.value = null;
        historyOpening.value = false;
        historyNotice.value = '';
        operation.value?.abort();
        operation.value = null;
        preparing.value = false;
        const current = session.value;
        session.value = null;
        if (current)
            void Promise.resolve()
                .then(current.close)
                .catch(() => {});
        turns.splice(0);
        draft.value = '';
        showPreview.value = false;
        notice.value = '';
        coverage.value = null;
    }

    function newConversation() {
        clearSession();
        void prepare();
        composer.value?.$el.focus?.();
    }

    function useExample() {
        draft.value = t(key('example'));
        composer.value?.$el.focus?.();
    }

    async function refreshHistory() {
        const currentAccount = account.value;
        if (!active || !currentAccount) return;
        const revision = ++historyRevision;
        historyLoading.value = true;
        try {
            const items = await history.list(currentAccount.scope);
            if (revision === historyRevision && isAnalysisAccountCurrent(currentAccount)) historyItems.value = items;
        } catch {
            if (revision === historyRevision) historyNotice.value = t(key('history_read_failed'));
        } finally {
            if (revision === historyRevision) historyLoading.value = false;
        }
    }

    async function openHistory(id) {
        const currentAccount = account.value;
        if (!currentAccount || currentChat.value?.id === id) return;
        clearSession();
        const revision = selectionRevision;
        historyOpening.value = true;
        try {
            const saved = await history.load(currentAccount.scope, id);
            if (revision !== selectionRevision || !isAnalysisAccountCurrent(currentAccount)) return;
            if (!saved) {
                historyNotice.value = t(key('history_read_failed'));
                void refreshHistory();
                return;
            }
            archivedChat = saved;
            currentChat.value = { id, mode: saved.mode, saved: true };
            for (const turn of saved.turns) turns.push({ ...turn, archived: true, records: [] });
            void scrollToLatest(true);
        } catch {
            if (revision === selectionRevision) historyNotice.value = t(key('history_read_failed'));
        } finally {
            if (revision === selectionRevision) {
                historyOpening.value = false;
                void prepare();
            }
        }
    }

    async function deleteHistory(item) {
        const currentAccount = account.value;
        if (!currentAccount) return;
        const { ok } = await modal.confirm({
            title: t(key('history_delete')),
            description: t(key('history_delete_confirm'), { title: item.title }),
            destructive: true
        });
        if (!ok || !active || !isAnalysisAccountCurrent(currentAccount)) return;
        const selected = currentChat.value?.id === item.id;
        if (selected) clearSession();
        try {
            await history.remove(currentAccount.scope, item.id);
            if (isAnalysisAccountCurrent(currentAccount)) void refreshHistory();
        } catch {
            if (active && isAnalysisAccountCurrent(currentAccount))
                historyNotice.value = t(key('history_delete_failed'));
        } finally {
            if (selected && isAnalysisAccountCurrent(currentAccount)) void prepare();
        }
    }

    function errorMessage(error, controller) {
        const code = controller.signal.aborted ? 'stopped' : (error.code ?? error.message);
        const translationKey = key(`errors.${code}`);
        return te(translationKey) ? t(translationKey, { status: error.status ?? '' }) : t(key('errors.generic'));
    }

    async function prepare() {
        if (
            !active ||
            !account.value ||
            !canUseConfig.value ||
            historyOpening.value ||
            session.value ||
            operation.value
        )
            return;
        const controller = new AbortController();
        operation.value = controller;
        preparing.value = true;
        notice.value = t(key('preparing'));
        const currentAccount = account.value;
        try {
            const created = await openSocialAnalysisSession({
                account: currentAccount,
                config: config.value,
                archived: archivedChat,
                getFriendIds: () =>
                    userStore.currentUser.id === currentAccount.userId
                        ? (userStore.currentUser.friends ?? []).filter((id) => id !== currentAccount.userId)
                        : [],
                getKnownWorlds: () => worldStore.cachedWorlds,
                getGroups: () => ({ ready: groupStore.currentUserGroupsInit, groups: groupStore.currentUserGroups }),
                getKnownEvents: () => (groupStore.groupDialog.visible ? (groupStore.groupDialog.calendar ?? []) : []),
                getPresence: (ids) => ({
                    ready: watchState.isFriendsLoaded && userStore.currentUser.id === currentAccount.userId,
                    states: [...ids].map((id) => [id, friendStore.friends.get(id)?.state])
                }),
                entityName: (kind, id) => {
                    if (kind === 'person')
                        return userStore.cachedUsers.get(id)?.displayName ?? friendStore.friends.get(id)?.name;
                    if (kind === 'group')
                        return groupStore.currentUserGroups.get(id)?.name ?? groupStore.cachedGroups.get(id)?.name;
                    if (kind === 'world') return worldStore.cachedWorlds.get(id)?.name;
                },
                signal: controller.signal
            });
            if (operation.value !== controller || !isAnalysisAccountCurrent(currentAccount)) {
                if (created.close) await created.close();
                return;
            }
            session.value = created;
            notice.value = '';
        } catch (error) {
            if (operation.value === controller) notice.value = errorMessage(error, controller);
        } finally {
            if (operation.value === controller) {
                preparing.value = false;
                operation.value = null;
            }
        }
    }

    function sanitizeQuestion(current, question) {
        const known = [current.account.userId, userStore.currentUser.displayName];
        for (const [id, player] of userStore.cachedUsers) known.push(id, player.displayName);
        for (const [id, world] of worldStore.cachedWorlds) known.push(id, world.name);
        return current.preview(question, known);
    }

    function handleComposerKey(event) {
        if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        void submitQuestion();
    }

    async function scrollToLatest(force = false) {
        const viewport = conversation.value;
        if (!viewport || (!force && viewport.scrollHeight - viewport.scrollTop - viewport.clientHeight > 120)) return;
        await nextTick();
        viewport.scrollTop = viewport.scrollHeight;
    }

    function draftRetryTurn(question) {
        const command =
            /^(?:继续(?:一下|查)?|繼續(?:一下|查)?|接[着著]查|重[试試]|continue|retry|try again)[.!?。！？]*$/i;
        return command.test(question) ? retryableTurn.value : null;
    }

    async function submitQuestion() {
        const question = draft.value.trim();
        if (!question || operation.value || !canUseConfig.value || !account.value || historyOpening.value) return;
        const revision = selectionRevision;
        if (!session.value) {
            await prepare();
        }
        const current = session.value;
        if (!canSendQuestion.value || revision !== selectionRevision || draft.value.trim() !== question) return;
        const retry = draftRetryTurn(question);
        const turn = retry ?? reactive({ question, answer: '', records: [], pending: true, error: '' });
        if (!retry) turns.push(turn);
        draft.value = '';
        await runQuestion(current, turn);
    }

    function retryLastQuestion() {
        if (canSendQuestion.value && retryableTurn.value) return runQuestion(session.value, retryableTurn.value);
    }

    async function runQuestion(current, turn) {
        const outbound = sanitizeQuestion(current, turn.question);
        const chat = currentChat.value ?? { id: crypto.randomUUID(), mode: current.mode, saved: false };
        currentChat.value = chat;
        const controller = new AbortController();
        operation.value = controller;
        historyNotice.value = '';
        coverage.value = null;
        showPreview.value = false;
        turn.error = '';
        turn.pending = true;
        void scrollToLatest(true);
        try {
            turn.answer = await current.ask(outbound, {
                signal: controller.signal,
                onEvent(event) {
                    if (operation.value !== controller) return;
                    if (event.type === 'query' && event.data.coverage) coverage.value = event.data.coverage;
                    if (event.type === 'usage')
                        turn.records.findLast((record) => record.type === 'request').tokens = event.tokens;
                    else turn.records.push(event);
                }
            });
            if (operation.value === controller && isAnalysisAccountCurrent(current.account)) {
                const answer = sanitizeQuestion(current, turn.answer);
                try {
                    await history.saveTurn(current.account.scope, chat, { question: outbound, answer });
                    chat.saved = true;
                    if (isAnalysisAccountCurrent(current.account)) void refreshHistory();
                } catch {
                    if (operation.value === controller) historyNotice.value = t(key('history_save_failed'));
                }
            }
        } catch (error) {
            turn.error = errorMessage(error, controller);
        } finally {
            turn.pending = false;
            if (operation.value === controller) {
                operation.value = null;
                void scrollToLatest();
            }
        }
    }

    function openEntity(entity) {
        if (!session.value || !isAnalysisAccountCurrent(session.value.account)) return;
        if (entity.kind === 'person') showUserDialog(entity.id);
        else if (entity.kind === 'world') showWorldDialog(entity.id);
        else if (entity.kind === 'group') showGroupDialog(entity.id);
    }
</script>
