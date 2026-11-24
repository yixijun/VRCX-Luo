<template>
    <div class="x-container x-container--auto-height">
        <div class="mx-auto flex min-h-0 w-full max-w-5xl flex-1 flex-col">
            <header class="flex shrink-0 flex-wrap items-center gap-2 border-b pb-3">
                <Button variant="ghost" size="sm" @click="router.push({ name: 'tools' })">
                    <ArrowLeft />{{ t('nav_tooltip.tools') }}
                </Button>
                <h1 class="header">{{ t(key('title')) }}</h1>
                <span v-if="config" class="rounded-full bg-muted px-2.5 py-1 text-xs text-muted-foreground">
                    {{ t(key(config.mode)) }}
                </span>
                <div class="ms-auto flex items-center gap-1">
                    <Button
                        v-if="config"
                        variant="ghost"
                        size="icon-sm"
                        :title="t(key('settings'))"
                        :aria-label="t(key('settings'))"
                        @click="openSettings">
                        <Settings2 />
                    </Button>
                    <Button v-if="turns.length || coverage" size="sm" variant="outline" @click="newConversation">
                        <SquarePen />{{ t(key('clear')) }}
                    </Button>
                </div>
            </header>

            <div ref="conversation" class="min-h-0 flex-1 overflow-y-auto px-1 py-5 sm:px-3">
                <div
                    v-if="!turns.length"
                    class="mx-auto flex h-full max-w-lg flex-col items-center justify-center gap-3 py-4 text-center">
                    <span class="grid size-12 place-items-center rounded-2xl bg-primary/10 text-primary">
                        <MessageSquareText class="size-6" aria-hidden="true" />
                    </span>
                    <h2 class="text-lg font-semibold">{{ t(key('welcome')) }}</h2>
                    <p class="text-sm text-muted-foreground">{{ t(key(config ? 'description' : 'setup_required')) }}</p>
                    <Button v-if="!config" size="sm" variant="outline" @click="openSettings">
                        <Settings2 />{{ t(key('settings')) }}
                    </Button>
                    <Button
                        v-else
                        size="sm"
                        variant="outline"
                        class="h-auto whitespace-normal text-start"
                        @click="draft = t(key('example'))">
                        {{ t(key('example')) }}
                    </Button>
                </div>
                <div v-else class="mx-auto max-w-3xl space-y-6" role="log">
                    <SocialAnalysisTurn
                        v-for="(turn, index) in turns"
                        :key="index"
                        :turn="turn"
                        :entity="session?.entity ?? noEntity"
                        @open-entity="openEntity" />
                </div>
            </div>

            <form class="mx-auto w-full max-w-3xl shrink-0 space-y-2 pb-1" @submit.prevent="submitQuestion">
                <details v-if="coverage" class="text-xs text-muted-foreground">
                    <summary class="w-fit cursor-pointer">{{ t(key('coverage_title')) }}</summary>
                    <div class="flex flex-wrap gap-x-3 gap-y-1 pt-1">
                        <span>{{ t(key('coverage'), { from: coverage.from.slice(0, 10), through }) }}</span>
                        <span v-if="suppressedRows">{{ t(key('suppressed'), { count: suppressedRows }) }}</span>
                        <span v-if="coverage.truncatedSources.length">{{ t(key('source_limit')) }}</span>
                        <span v-if="coverage.skippedEvents">{{
                            t(key('unpaired'), { count: coverage.skippedEvents })
                        }}</span>
                    </div>
                </details>
                <p v-if="notice" class="text-xs text-muted-foreground" role="status">{{ notice }}</p>
                <div class="rounded-xl border bg-card p-2.5 focus-within:border-ring">
                    <Textarea
                        ref="composer"
                        v-model="draft"
                        :disabled="!config || !account"
                        :aria-label="t(key('question'))"
                        :placeholder="t(key('question'))"
                        rows="2"
                        maxlength="2000"
                        class="min-h-12 resize-none border-0 bg-transparent shadow-none focus-visible:ring-0"
                        @keydown="handleComposerKey" />
                    <div class="flex flex-wrap items-center justify-between gap-2 px-1 pt-1">
                        <p class="text-xs text-muted-foreground">
                            {{ t(key(config?.mode === 'cloud' ? 'cloud_notice' : 'privacy')) }}
                        </p>
                        <Button
                            v-if="operation && !preparing"
                            type="button"
                            size="sm"
                            variant="outline"
                            class="ms-auto"
                            @click="operation.abort()">
                            <Square />{{ t(key('stop')) }}
                        </Button>
                        <Button
                            v-else
                            type="submit"
                            size="sm"
                            class="ms-auto"
                            :disabled="
                                !config || !account || preparing || !draft.trim() || (!session && Boolean(coverage))
                            ">
                            <LoaderCircle v-if="preparing" class="animate-spin" aria-hidden="true" />
                            <Send v-else aria-hidden="true" />{{
                                t(key(config?.mode === 'cloud' ? 'send_cloud' : 'send'))
                            }}
                        </Button>
                    </div>
                    <details
                        v-if="session?.mode === 'cloud' && draft.trim()"
                        class="mt-2 border-t px-1 pt-2 text-xs text-muted-foreground"
                        @toggle="showPreview = $event.currentTarget.open">
                        <summary class="w-fit cursor-pointer">{{ t(key('preview')) }}</summary>
                        <p v-if="showPreview" class="mt-1 whitespace-pre-wrap break-words">{{ outboundPreview }}</p>
                    </details>
                </div>
            </form>
        </div>
    </div>
</template>

<script setup>
    import { ArrowLeft, LoaderCircle, MessageSquareText, Send, Settings2, Square, SquarePen } from 'lucide-vue-next';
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
    import {
        activeAnalysisAccount,
        configuredAnalysisModel,
        isAnalysisAccountCurrent,
        openSocialAnalysisSession
    } from '@/services/socialAnalysisSession';
    import { useAdvancedSettingsStore } from '@/stores/settings/advanced';
    import { useUserStore } from '@/stores/user';
    import { useWorldStore } from '@/stores/world';
    import SocialAnalysisTurn from './components/SocialAnalysisTurn.vue';

    const router = useRouter();
    const { t, te } = useI18n();
    const key = (name) => `view.tools.social_analysis.${name}`;
    const settings = useAdvancedSettingsStore();
    const userStore = useUserStore();
    const worldStore = useWorldStore();
    const account = computed(activeAnalysisAccount);
    const config = computed(() => configuredAnalysisModel(settings));
    const operation = shallowRef(null);
    const preparing = ref(false);
    const session = shallowRef(null);
    const coverage = shallowRef(null);
    const notice = ref('');
    const draft = ref('');
    const showPreview = ref(false);
    const turns = reactive([]);
    const conversation = ref(null);
    const composer = ref(null);
    const through = computed(
        () => coverage.value && new Date(Date.parse(coverage.value.toExclusive) - 1).toISOString().slice(0, 10)
    );
    const suppressedRows = computed(() =>
        Object.values(coverage.value?.suppressedRows ?? {}).reduce((sum, count) => sum + count, 0)
    );
    const outboundPreview = computed(() => session.value && sanitizeQuestion(session.value, draft.value.trim()));
    const noEntity = () => null;
    let active = false;

    function openSettings() {
        return router.push({ name: 'settings', query: { tab: 'integrations', item: 'translation-api' } });
    }

    function activate() {
        if (active) return;
        active = true;
        void prepare();
    }

    function deactivate() {
        active = false;
        clearSession();
    }

    onMounted(activate);
    onActivated(activate);
    onBeforeRouteLeave(deactivate);
    onDeactivated(deactivate);
    onBeforeUnmount(deactivate);
    watch(
        [account, config],
        () => {
            clearSession();
            if (active) void prepare();
        },
        { flush: 'sync' }
    );

    function clearSession() {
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

    function errorMessage(error, controller) {
        const code = controller.signal.aborted ? 'stopped' : (error.code ?? error.message);
        const translationKey = key(`errors.${code}`);
        return te(translationKey) ? t(translationKey, { status: error.status ?? '' }) : t(key('errors.generic'));
    }

    async function prepare() {
        if (!active || !account.value || !config.value || session.value || operation.value) return;
        const controller = new AbortController();
        operation.value = controller;
        preparing.value = true;
        notice.value = t(key('preparing'));
        const currentAccount = account.value;
        const sameUser = userStore.currentUser.id === currentAccount.userId;
        try {
            const created = await openSocialAnalysisSession({
                account: currentAccount,
                config: config.value,
                friendIds: new Set(sameUser ? userStore.currentUser.friends : []),
                entityName: (kind, id) =>
                    kind === 'person'
                        ? userStore.cachedUsers.get(id)?.displayName
                        : worldStore.cachedWorlds.get(id)?.name,
                signal: controller.signal
            });
            if (operation.value !== controller || !isAnalysisAccountCurrent(currentAccount)) {
                if (created.close) await created.close();
                return;
            }
            coverage.value = created.coverage;
            if (created.empty) notice.value = t(key('empty'));
            else {
                session.value = created;
                notice.value = '';
            }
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
        const known = [current.account.userId, userStore.currentUser.displayName, config.value?.key];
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

    async function submitQuestion() {
        const question = draft.value.trim();
        if (!question || operation.value || !config.value || !account.value) return;
        if (!session.value) {
            if (coverage.value) return;
            await prepare();
        }
        const current = session.value;
        if (!current || draft.value.trim() !== question || operation.value) return;
        const outbound = sanitizeQuestion(current, question);
        const controller = new AbortController();
        operation.value = controller;
        draft.value = '';
        showPreview.value = false;
        const turn = reactive({ question, answer: '', records: [], pending: true, error: '' });
        turns.push(turn);
        void scrollToLatest(true);
        try {
            turn.answer = await current.ask(outbound, {
                signal: controller.signal,
                onEvent(event) {
                    if (event.type === 'usage')
                        turn.records.findLast((record) => record.type === 'request').tokens = event.tokens;
                    else turn.records.push(event);
                }
            });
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
        else showWorldDialog(entity.id);
    }
</script>
