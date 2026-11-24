<template>
    <Dialog :open="Boolean(proposal || roomResult)" @update:open="close">
        <DialogContent
            v-if="proposal || roomResult"
            class="max-h-[85vh] overflow-y-auto sm:max-w-lg"
            :show-close-button="!proposal?.running">
            <template v-if="proposal">
                <DialogHeader>
                    <DialogTitle>{{ t(key(proposal.name)) }}</DialogTitle>
                    <DialogDescription>{{
                        t(key('review'), { source: proposal.source === 'mcp' ? 'MCP' : 'AI' })
                    }}</DialogDescription>
                </DialogHeader>
                <div class="space-y-3 text-sm">
                    <dl
                        v-if="proposal.plan.label"
                        class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 rounded-lg border p-3">
                        <dt class="text-muted-foreground">{{ t(key('target')) }}</dt>
                        <dd class="break-words font-medium">{{ proposal.plan.label }}</dd>
                        <template v-if="proposal.plan.access">
                            <dt class="text-muted-foreground">{{ t(key('access')) }}</dt>
                            <dd>{{ accessName(proposal.plan.access) }}</dd>
                        </template>
                        <template v-if="proposal.plan.region">
                            <dt class="text-muted-foreground">{{ t(key('region')) }}</dt>
                            <dd>
                                {{
                                    t(
                                        `dialog.new_instance.region_${proposal.plan.region === 'us' ? 'usw' : proposal.plan.region}`
                                    )
                                }}
                            </dd>
                        </template>
                        <template v-if="proposal.plan.visibility">
                            <dt class="text-muted-foreground">{{ t(key('access')) }}</dt>
                            <dd>{{ t(key(proposal.plan.visibility)) }}</dd>
                            <dt class="text-muted-foreground">{{ t(key('notification')) }}</dt>
                            <dd>{{ t(key(proposal.plan.notify ? 'send' : 'skip')) }}</dd>
                        </template>
                        <template v-if="proposal.plan.noteScope">
                            <dt class="text-muted-foreground">{{ t(key('note_destination')) }}</dt>
                            <dd>
                                {{
                                    t(
                                        proposal.plan.noteScope === 'local'
                                            ? 'dialog.user.info.memo'
                                            : 'dialog.user.info.note'
                                    )
                                }}
                            </dd>
                        </template>
                        <template v-if="proposal.plan.boopEmoji !== undefined">
                            <dt class="text-muted-foreground">{{ t(key('boop_emoji')) }}</dt>
                            <dd>
                                <span
                                    v-if="proposal.plan.boopEmoji"
                                    role="img"
                                    :aria-label="proposal.plan.boopEmoji.label">
                                    {{ proposal.plan.boopEmoji.glyph }}
                                </span>
                                <span v-else>{{ t(key('default_boop')) }}</span>
                            </dd>
                        </template>
                        <template v-if="proposal.plan.socialStatus">
                            <dt class="text-muted-foreground">{{ t('dialog.social_status.header') }}</dt>
                            <dd>{{ t(`dialog.user.status.${statusLabel[proposal.plan.socialStatus]}`) }}</dd>
                        </template>
                        <template v-if="proposal.plan.following !== undefined">
                            <dt class="text-muted-foreground">{{ t(key('event_action')) }}</dt>
                            <dd>{{ t(key(proposal.plan.following ? 'follow_event' : 'unfollow_event')) }}</dd>
                            <template v-if="Number.isFinite(proposal.plan.startsAt)">
                                <dt class="text-muted-foreground">{{ t(key('event_start')) }}</dt>
                                <dd>{{ eventTime.format(proposal.plan.startsAt) }}</dd>
                            </template>
                        </template>
                    </dl>
                    <div v-if="proposal.plan.body !== undefined" class="rounded-lg border p-3">
                        <p class="mb-2 break-words font-semibold">{{ proposal.plan.title || t(key('new_text')) }}</p>
                        <p class="whitespace-pre-wrap break-words">
                            {{ proposal.plan.body || t(key('clear_text')) }}
                        </p>
                    </div>
                    <p v-if="proposal.plan.inactiveDays" class="text-muted-foreground">
                        {{ t(key('inactivity'), { days: proposal.plan.inactiveDays }) }}
                    </p>
                    <div v-if="proposal.plan.targets" class="max-h-56 space-y-1 overflow-y-auto rounded-lg border p-2">
                        <label
                            v-for="target in proposal.plan.targets"
                            :key="target.id"
                            class="flex items-center gap-2 rounded-md px-2 py-1.5 hover:bg-muted">
                            <Checkbox
                                :model-value="selected.has(target.id)"
                                :disabled="proposal.running"
                                @update:model-value="(checked) => toggle(target.id, checked)" />
                            <span class="break-words">{{ target.name }}</span>
                        </label>
                    </div>
                </div>
                <DialogFooter>
                    <Button variant="outline" :disabled="proposal.running" @click="close(false)">{{
                        t(key('cancel'))
                    }}</Button>
                    <Button
                        :variant="proposal.name === 'propose_friend_cleanup' ? 'destructive' : 'default'"
                        :disabled="proposal.running || (proposal.plan.targets && !selected.size)"
                        @click="approve">
                        {{ t(key(proposal.running ? 'applying' : 'apply')) }}
                    </Button>
                </DialogFooter>
            </template>
            <template v-else>
                <DialogHeader>
                    <DialogTitle>{{ t(key('room_result')) }}</DialogTitle>
                </DialogHeader>
                <SocialAnalysisActionResult :action-id="reviewedRoomId" @join="close(false)" />
            </template>
        </DialogContent>
    </Dialog>
</template>

<script setup>
    import { computed, onBeforeUnmount, ref, watch } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { toast } from 'vue-sonner';
    import { Button } from '@/components/ui/button';
    import { Checkbox } from '@/components/ui/checkbox';
    import {
        Dialog,
        DialogContent,
        DialogDescription,
        DialogFooter,
        DialogHeader,
        DialogTitle
    } from '@/components/ui/dialog';
    import {
        approveAnalysisAction,
        declineAnalysisAction,
        getAnalysisActionView,
        pendingAnalysisAction as proposal
    } from '@/services/socialAnalysisActions';
    import { stopAnalysisMcp } from '@/services/socialAnalysisMcp';
    import SocialAnalysisActionResult from './SocialAnalysisActionResult.vue';

    const { t, te, locale } = useI18n();
    const key = (name) => `view.tools.social_analysis.actions.${name}`;
    const statusLabel = { 'join me': 'join_me', active: 'online', 'ask me': 'ask_me', busy: 'busy' };
    const eventTime = computed(
        () => new Intl.DateTimeFormat(locale.value, { dateStyle: 'medium', timeStyle: 'short' })
    );
    const selected = ref(new Set());
    const reviewedRoomId = ref('');
    const roomResult = computed(() => reviewedRoomId.value && getAnalysisActionView(reviewedRoomId.value));
    watch(
        () => proposal.value?.id,
        () => {
            selected.value = new Set();
        }
    );
    onBeforeUnmount(() => {
        close(false);
        void stopAnalysisMcp().catch(() => {});
    });

    function accessName(access) {
        const translation = key(access);
        return te(translation) ? t(translation) : access;
    }

    function toggle(id, checked) {
        if (checked === true) selected.value.add(id);
        else selected.value.delete(id);
    }

    function close(open) {
        if (open) return;
        if (proposal.value) declineAnalysisAction(proposal.value);
        reviewedRoomId.value = '';
    }

    async function approve() {
        const current = proposal.value;
        if (!current || current.running) return;
        const isRoom = current.name === 'propose_create_room';
        if (isRoom) reviewedRoomId.value = current.id;
        const result = await approveAnalysisAction(current, new Set(selected.value));
        if (!result || isRoom) return;
        if (result.status === 'completed') toast.success(t(key('completed')));
        else if (result.status === 'partial') toast.warning(t(key('partial'), result));
        else toast.error(t(key('unsuccessful')));
    }
</script>
