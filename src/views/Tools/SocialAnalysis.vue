<template>
    <div class="x-container flex min-w-0 flex-col gap-4">
        <header class="flex flex-wrap items-center gap-3">
            <Button variant="ghost" size="sm" @click="router.push({ name: 'tools' })">
                <ArrowLeft />{{ t('nav_tooltip.tools') }}
            </Button>
            <h1 class="header">{{ t(key('title')) }}</h1>
        </header>

        <section class="rounded-xl border bg-card p-4 sm:p-5">
            <form class="space-y-4" @submit.prevent="prepare">
                <div class="flex flex-wrap items-start justify-between gap-3">
                    <div>
                        <h2 class="flex items-center gap-2 text-sm font-semibold">
                            <ShieldCheck class="size-4 text-primary" aria-hidden="true" />{{ t(key('session')) }}
                        </h2>
                        <p class="mt-1 text-sm text-muted-foreground">{{ t(key('privacy')) }}</p>
                    </div>
                    <Button
                        v-if="session || operation || coverage"
                        size="sm"
                        variant="outline"
                        type="button"
                        @click="clearSession">
                        <RotateCcw />{{ t(key('clear')) }}
                    </Button>
                </div>
                <fieldset v-if="!session" :disabled="Boolean(operation)" class="space-y-4">
                    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                        <label class="grid gap-1.5 text-sm font-medium">
                            {{ t(key('mode')) }}
                            <select
                                v-model="mode"
                                class="h-9 w-full rounded-md border bg-background px-3 text-sm font-normal">
                                <option value="local">{{ t(key('local')) }}</option>
                                <option value="cloud">{{ t(key('cloud')) }}</option>
                            </select>
                        </label>
                        <label class="grid gap-1.5 text-sm font-medium">
                            {{ t(key('provider')) }}
                            <select
                                v-model="provider"
                                class="h-9 w-full rounded-md border bg-background px-3 text-sm font-normal">
                                <option value="openai">OpenAI</option>
                                <option value="claude">Claude</option>
                            </select>
                        </label>
                        <label class="grid gap-1.5 text-sm font-medium">
                            {{ t(key('from')) }} (UTC)
                            <Input v-model="from" type="date" required />
                        </label>
                        <label class="grid gap-1.5 text-sm font-medium">
                            {{ t(key('through')) }} (UTC)
                            <Input v-model="through" type="date" required />
                        </label>
                    </div>
                    <div class="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                        <label class="grid gap-1.5 text-sm font-medium">
                            {{ t(key('endpoint')) }}
                            <Input v-model.trim="endpoint" type="url" required maxlength="512" spellcheck="false" />
                        </label>
                        <label class="grid gap-1.5 text-sm font-medium">
                            {{ t(key('model')) }}
                            <Input v-model.trim="model" required maxlength="200" spellcheck="false" />
                        </label>
                        <label class="grid gap-1.5 text-sm font-medium">
                            {{ t(key('api_key')) }}
                            <Input v-model.trim="apiKey" type="password" maxlength="4096" autocomplete="off" />
                        </label>
                    </div>
                    <div class="flex flex-wrap items-center gap-x-5 gap-y-2">
                        <span class="text-sm font-medium">{{ t(key('sources')) }}</span>
                        <label v-for="category in categories" :key="category" class="flex items-center gap-2 text-sm">
                            <input v-model="enabled[category]" type="checkbox" class="accent-primary" />
                            {{ t(key(category)) }}
                        </label>
                    </div>
                    <p
                        v-if="mode === 'cloud'"
                        class="rounded-lg border bg-muted/50 px-3 py-2 text-sm text-muted-foreground">
                        {{ t(key('cloud_notice')) }}
                    </p>
                    <Button size="sm" type="submit" :disabled="!canPrepare">
                        <LoaderCircle v-if="operation" class="animate-spin" />
                        <Database v-else />{{ t(key('prepare')) }}
                    </Button>
                </fieldset>
                <div
                    v-if="coverage"
                    class="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-muted-foreground"
                    aria-live="polite">
                    <span v-if="session" class="font-medium text-foreground">{{ t(key(session.mode)) }}</span>
                    <span>{{ t(key('coverage'), { from: coverage.from.slice(0, 10), through }) }}</span>
                    <span>{{ t(key('rows'), { count: rowCount }) }}</span>
                    <span v-if="suppressedRows">{{ t(key('suppressed'), { count: suppressedRows }) }}</span>
                    <span v-if="coverage.truncatedSources.length" class="font-medium text-foreground">{{
                        t(key('source_limit'))
                    }}</span>
                    <span v-if="coverage.skippedEvents">{{
                        t(key('unpaired'), { count: coverage.skippedEvents })
                    }}</span>
                </div>
                <p v-if="setupNotice" role="status" class="text-sm text-muted-foreground">{{ setupNotice }}</p>
            </form>
        </section>

        <section v-if="session" class="min-w-0 space-y-4 rounded-xl border bg-card p-4 sm:p-5">
            <h2 class="flex items-center gap-2 text-sm font-semibold">
                <MessageSquareText class="size-4 text-primary" aria-hidden="true" />{{ t(key('conversation')) }}
            </h2>
            <Button
                v-if="!turns.length"
                type="button"
                variant="outline"
                class="h-auto whitespace-normal text-start"
                @click="draft = t(key('example'))">
                {{ t(key('example')) }}
            </Button>
            <SocialAnalysisTurn
                v-for="(turn, index) in turns"
                :key="index"
                :turn="turn"
                :entity="session.entity"
                @open-entity="openEntity" />

            <form class="space-y-3" @submit.prevent="submitQuestion">
                <label class="grid gap-1.5 text-sm font-medium">
                    {{ t(key('question')) }}
                    <Textarea v-model="draft" :disabled="Boolean(operation)" rows="3" maxlength="2000" />
                </label>
                <div
                    v-if="cloudPreview !== null"
                    class="space-y-2 rounded-lg border bg-muted/50 p-3"
                    aria-live="polite">
                    <p class="text-sm font-medium">{{ t(key('preview')) }}</p>
                    <p class="break-all text-xs text-muted-foreground">{{ session.endpoint }}</p>
                    <p class="whitespace-pre-wrap break-words text-sm">{{ cloudPreview }}</p>
                    <p class="text-xs text-muted-foreground">{{ t(key('confirm_notice')) }}</p>
                </div>
                <div class="flex flex-wrap items-center justify-end gap-2">
                    <Button v-if="operation" type="button" size="sm" variant="outline" @click="operation.abort()">
                        <Square />{{ t(key('stop')) }}
                    </Button>
                    <Button v-else type="submit" size="sm" :disabled="!draft.trim()">
                        <Send />{{
                            t(
                                key(
                                    session.mode === 'local'
                                        ? 'send'
                                        : cloudPreview === null
                                          ? 'preview'
                                          : 'confirm_send'
                                )
                            )
                        }}
                    </Button>
                </div>
            </form>
        </section>
    </div>
</template>

<script setup>
    import {
        ArrowLeft,
        Database,
        LoaderCircle,
        MessageSquareText,
        RotateCcw,
        Send,
        ShieldCheck,
        Square
    } from 'lucide-vue-next';
    import { computed, onBeforeUnmount, onDeactivated, reactive, ref, shallowRef, watch } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { onBeforeRouteLeave, useRouter } from 'vue-router';
    import { Button } from '@/components/ui/button';
    import { Input } from '@/components/ui/input';
    import { Textarea } from '@/components/ui/textarea';
    import { showUserDialog } from '@/coordinators/userCoordinator';
    import { showWorldDialog } from '@/coordinators/worldCoordinator';
    import {
        activeAnalysisAccount,
        analysisDateRange,
        defaultAnalysisDays,
        isAnalysisAccountCurrent,
        openSocialAnalysisSession
    } from '@/services/socialAnalysisSession';
    import { useUserStore } from '@/stores/user';
    import { useWorldStore } from '@/stores/world';
    import SocialAnalysisTurn from './components/SocialAnalysisTurn.vue';

    const router = useRouter();
    const { t, te } = useI18n();
    const key = (name) => `view.tools.social_analysis.${name}`;
    const userStore = useUserStore();
    const worldStore = useWorldStore();
    const mode = ref('local');
    const provider = ref('openai');
    const endpoint = ref('http://127.0.0.1:11434/v1');
    const model = ref('');
    const apiKey = ref('');
    const defaultDays = defaultAnalysisDays();
    const from = ref(defaultDays.from);
    const through = ref(defaultDays.through);
    const enabled = reactive({ visits: true, encounters: true, friends: false, favorites: false });
    const categories = computed(() => [
        'visits',
        'encounters',
        'friends',
        ...(mode.value === 'local' ? ['favorites'] : [])
    ]);
    const account = computed(activeAnalysisAccount);
    const range = computed(() => analysisDateRange(from.value, through.value));
    const operation = shallowRef(null);
    const session = shallowRef(null);
    const setupNotice = ref('');
    const catalog = shallowRef({});
    const coverage = shallowRef(null);
    const draft = ref('');
    const cloudPreview = ref(null);
    const turns = reactive([]);
    const rowCount = computed(() => Object.values(catalog.value).reduce((sum, entry) => sum + entry.rows, 0));
    const suppressedRows = computed(() =>
        Object.values(coverage.value?.suppressedRows ?? {}).reduce((sum, count) => sum + count, 0)
    );
    const canPrepare = computed(
        () =>
            !operation.value &&
            account.value &&
            model.value &&
            endpoint.value &&
            categories.value.some((category) => enabled[category])
    );

    watch([mode, provider], () => {
        endpoint.value =
            mode.value === 'local'
                ? 'http://127.0.0.1:11434/v1'
                : provider.value === 'claude'
                  ? 'https://api.anthropic.com/v1'
                  : 'https://api.openai.com/v1';
        model.value = '';
        apiKey.value = '';
    });
    watch([mode, from, through, () => categories.value.map((category) => enabled[category])], () => {
        if (!session.value) {
            setupNotice.value = '';
            catalog.value = {};
            coverage.value = null;
        }
    });
    watch(
        draft,
        () => {
            cloudPreview.value = null;
        },
        { flush: 'sync' }
    );
    watch(
        account,
        (current, previous) => {
            if (current?.scope !== previous?.scope || current?.userId !== previous?.userId) clearSession();
        },
        { flush: 'sync' }
    );
    onBeforeRouteLeave(clearSession);
    onDeactivated(clearSession);
    onBeforeUnmount(clearSession);

    function clearSession() {
        operation.value?.abort();
        operation.value = null;
        const current = session.value;
        session.value = null;
        if (current)
            void Promise.resolve()
                .then(current.close)
                .catch(() => {});
        turns.splice(0);
        draft.value = '';
        cloudPreview.value = null;
        setupNotice.value = '';
        catalog.value = {};
        coverage.value = null;
        apiKey.value = '';
    }

    function errorMessage(error, controller) {
        const code = controller.signal.aborted ? 'stopped' : (error.code ?? error.message);
        const translationKey = key(`errors.${code}`);
        return te(translationKey) ? t(translationKey, { status: error.status ?? '' }) : t(key('errors.generic'));
    }

    async function prepare() {
        if (!canPrepare.value || session.value) return;
        if (!range.value) {
            setupNotice.value = t(key('range_invalid'));
            return;
        }
        const controller = new AbortController();
        operation.value = controller;
        setupNotice.value = '';
        catalog.value = {};
        coverage.value = null;
        const active = account.value;
        const sameUser = userStore.currentUser.id === active.userId;
        try {
            const created = await openSocialAnalysisSession({
                account: active,
                config: {
                    mode: mode.value,
                    provider: provider.value,
                    endpoint: endpoint.value,
                    model: model.value,
                    key: apiKey.value
                },
                range: range.value,
                enabled: Object.fromEntries(categories.value.map((category) => [category, enabled[category]])),
                friendIds: new Set(sameUser ? userStore.currentUser.friends : []),
                entityName: (kind, id) =>
                    kind === 'person'
                        ? userStore.cachedUsers.get(id)?.displayName
                        : worldStore.cachedWorlds.get(id)?.name,
                signal: controller.signal
            });
            if (operation.value !== controller || !isAnalysisAccountCurrent(active)) {
                if (created.close) await created.close();
                return;
            }
            catalog.value = created.catalog;
            coverage.value = created.coverage;
            if (created.empty) setupNotice.value = t(key('empty'));
            else {
                session.value = created;
                apiKey.value = '';
            }
        } catch (error) {
            if (operation.value === controller) setupNotice.value = errorMessage(error, controller);
        } finally {
            if (operation.value === controller) operation.value = null;
        }
    }

    function previewQuestion(current) {
        const known = [current.account.userId, userStore.currentUser.displayName];
        for (const [id, player] of userStore.cachedUsers) known.push(id, player.displayName);
        for (const [id, world] of worldStore.cachedWorlds) known.push(id, world.name);
        return current.preview(draft.value.trim(), known);
    }

    async function submitQuestion() {
        if (!session.value || operation.value || !draft.value.trim()) return;
        const current = session.value;
        if (current.mode === 'cloud' && cloudPreview.value === null) {
            cloudPreview.value = previewQuestion(current);
            return;
        }
        const text = cloudPreview.value ?? previewQuestion(current);
        const controller = new AbortController();
        operation.value = controller;
        draft.value = '';
        const turn = reactive({ question: text, answer: '', records: [], pending: true, error: '' });
        turns.push(turn);
        try {
            turn.answer = await current.ask(text, {
                signal: controller.signal,
                onEvent(event) {
                    if (event.type === 'usage') {
                        turn.records.findLast((record) => record.type === 'request').tokens = event.tokens;
                    } else turn.records.push(event);
                }
            });
        } catch (error) {
            turn.error = errorMessage(error, controller);
        } finally {
            turn.pending = false;
            if (operation.value === controller) operation.value = null;
        }
    }

    function openEntity(entity) {
        if (!session.value || !isAnalysisAccountCurrent(session.value.account)) return;
        if (entity.kind === 'person') showUserDialog(entity.id);
        else showWorldDialog(entity.id);
    }
</script>
