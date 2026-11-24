<template>
    <section v-if="result" class="space-y-2 rounded-lg border bg-card px-3 py-2.5 text-sm">
        <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
            <p class="font-medium">{{ result.label || t(key(result.name)) }}</p>
            <span
                role="status"
                :class="[
                    'inline-flex items-center gap-1.5 text-xs font-medium',
                    result.status === 'completed' ? 'text-primary' : 'text-muted-foreground'
                ]">
                <Check v-if="result.status === 'completed'" class="size-3.5" aria-hidden="true" />
                <LoaderCircle
                    v-else-if="result.status === 'applying'"
                    class="size-3.5 animate-spin"
                    aria-hidden="true" />
                {{ statusText }}
            </span>
        </div>
        <p v-if="result.access || result.region" class="text-xs text-muted-foreground">
            {{ [access, region].filter(Boolean).join(' · ') }}
            <template v-if="roomNumber"> · {{ t('dialog.new_instance.instance_id') }} {{ roomNumber }}</template>
        </p>
        <p v-if="roomMissing" class="text-xs text-muted-foreground">{{ t(key('room_missing')) }}</p>
        <div v-if="result.room" class="flex flex-wrap gap-2">
            <Button type="button" size="sm" @click="joinRoom">
                <LogIn aria-hidden="true" />{{ t(key('join_room')) }}
            </Button>
            <Button type="button" size="sm" variant="outline" :disabled="copying" @click="copyRoom">
                <Link2 aria-hidden="true" />{{ t('dialog.new_instance.copy_url') }}
            </Button>
        </div>
    </section>
</template>

<script setup>
    import { Check, Link2, LoaderCircle, LogIn } from 'lucide-vue-next';
    import { computed, ref } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { toast } from 'vue-sonner';
    import instanceRequest from '@/api/instance';
    import { Button } from '@/components/ui/button';
    import { getAnalysisActionView } from '@/services/socialAnalysisActions';
    import { getLaunchURL } from '@/shared/utils/instance';
    import { parseLocation } from '@/shared/utils/locationParser';
    import { useLaunchStore } from '@/stores/launch';

    const props = defineProps({ actionId: { type: String, required: true } });
    const emit = defineEmits(['join']);
    const { t, te } = useI18n();
    const key = (name) => `view.tools.social_analysis.actions.${name}`;
    const result = computed(() => getAnalysisActionView(props.actionId));
    const isRoom = computed(() => result.value?.name === 'propose_create_room');
    const roomMissing = computed(() => isRoom.value && result.value.status === 'completed' && !result.value.room);
    const copying = ref(false);
    const access = computed(() => {
        const value = result.value?.access;
        return value && te(key(value)) ? t(key(value)) : value;
    });
    const region = computed(() => {
        const value = result.value?.region;
        return value && t(`dialog.new_instance.region_${value === 'us' ? 'usw' : value}`);
    });
    const roomNumber = computed(() => parseLocation(result.value?.room?.location).instanceName);
    const statusText = computed(() => {
        const { status } = result.value;
        if (status === 'completed' && isRoom.value) return t(key('room_created'));
        if (status === 'partial') return t(key('partial'), result.value);
        return t(key(status === 'failed' ? 'unsuccessful' : status));
    });

    async function joinRoom() {
        const room = result.value?.room;
        if (!room) return;
        emit('join');
        await useLaunchStore().showLaunchDialog(room.location, room.shortName || null);
    }

    async function copyRoom() {
        const room = result.value?.room;
        if (!room || copying.value) return;
        copying.value = true;
        try {
            const location = parseLocation(room.location);
            location.shortName = room.shortName;
            if (!location.shortName) {
                const { json } = await instanceRequest.getInstanceShortName({
                    worldId: location.worldId,
                    instanceId: location.instanceId
                });
                location.shortName = json?.shortName;
            }
            if (result.value?.room !== room) return;
            await navigator.clipboard.writeText(getLaunchURL(location));
            toast.success(t('message.copied_successfully'));
        } catch {
            toast.error(t('message.copy_failed'));
        } finally {
            copying.value = false;
        }
    }
</script>
