<template>
    <Dialog v-model:open="open">
        <DialogTrigger as-child>
            <Button size="sm" variant="outline" :class="analysisMcpState === 'running' && 'text-primary'">
                <Plug aria-hidden="true" /> MCP
            </Button>
        </DialogTrigger>
        <DialogContent class="sm:max-w-lg">
            <DialogHeader>
                <DialogTitle>{{ t(key('title')) }}</DialogTitle>
                <DialogDescription>{{ t(key('description')) }}</DialogDescription>
            </DialogHeader>
            <div class="space-y-3">
                <label class="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm">
                    {{ t(key('writes')) }}
                    <Switch v-model="writes" :disabled="locked" />
                </label>
                <label class="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-sm">
                    {{ t(key('album')) }}
                    <Switch v-model="album" :disabled="locked" />
                </label>
                <p v-if="analysisMcpState === 'error'" role="alert" class="text-sm text-destructive">
                    {{ t(key('start_failed')) }}
                </p>
                <p v-if="analysisMcpState === 'running'" role="status" class="text-sm text-muted-foreground">
                    {{ t(key('connection_ready')) }}
                </p>
            </div>
            <DialogFooter>
                <template v-if="analysisMcpState === 'running'">
                    <Button variant="ghost" @click="stop">{{ t(key('stop')) }}</Button>
                    <Button variant="outline" @click="copy('codex')">Codex TOML</Button>
                    <Button variant="outline" @click="copy('vscode')">VS Code JSON</Button>
                    <Button @click="copy('json')">{{ t(key('copy_json')) }}</Button>
                </template>
                <Button v-else :disabled="locked" @click="startAnalysisMcp({ writes, album })">
                    {{ t(key('start')) }}
                </Button>
            </DialogFooter>
        </DialogContent>
    </Dialog>
</template>

<script setup>
    import { Plug } from 'lucide-vue-next';
    import { computed, ref, watch } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { toast } from 'vue-sonner';
    import { Button } from '@/components/ui/button';
    import {
        Dialog,
        DialogContent,
        DialogDescription,
        DialogFooter,
        DialogHeader,
        DialogTitle,
        DialogTrigger
    } from '@/components/ui/dialog';
    import { Switch } from '@/components/ui/switch';
    import {
        analysisMcpConfiguration,
        analysisMcpOptions,
        analysisMcpState,
        startAnalysisMcp,
        stopAnalysisMcp
    } from '@/services/socialAnalysisMcp';

    const { t } = useI18n();
    const key = (name) => `view.tools.social_analysis.mcp.${name}`;
    const open = ref(false);
    const writes = ref(false);
    const album = ref(false);
    const locked = computed(() => ['starting', 'running'].includes(analysisMcpState.value));
    watch(open, (shown) => {
        const options = shown && analysisMcpOptions();
        if (!options) return;
        writes.value = options.writes;
        album.value = options.album;
    });

    function stop() {
        void stopAnalysisMcp().catch(() => toast.error(t(key('stop_failed'))));
    }

    async function copy(client) {
        const config = analysisMcpConfiguration(client);
        if (!config) return;
        try {
            await navigator.clipboard.writeText(config);
            toast.success(t('message.copied_successfully'));
        } catch {
            toast.error(t('message.copy_failed'));
        }
    }
</script>
