<template>
    <Popover v-model:open="open">
        <PopoverTrigger as-child>
            <Button variant="ghost" size="sm" :aria-label="t(key('history'))" :title="t(key('history'))">
                <History aria-hidden="true" /><span class="hidden sm:inline">{{ t(key('history')) }}</span>
            </Button>
        </PopoverTrigger>
        <PopoverContent
            align="end"
            :side-offset="8"
            :aria-label="t(key('history'))"
            class="w-80 max-w-[min(calc(100vw-1rem),var(--reka-popover-content-available-width))] rounded-xl p-1.5">
            <h2 class="px-2.5 py-2 text-sm font-semibold">{{ t(key('history')) }}</h2>
            <p v-if="loading || !items.length" class="px-2.5 py-3 text-sm text-muted-foreground" role="status">
                {{ t(key(loading ? 'history_loading' : 'history_empty')) }}
            </p>
            <ul
                v-else
                class="max-h-[min(23rem,var(--reka-popover-content-available-height)-3rem)] overflow-y-auto overscroll-contain">
                <li
                    v-for="chat in items"
                    :key="chat.id"
                    class="group flex items-center gap-1 rounded-lg pr-1 hover:bg-muted"
                    :class="{ 'bg-muted': chat.id === selected }">
                    <button
                        type="button"
                        class="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 py-2 text-start focus-visible:outline-ring"
                        :aria-current="chat.id === selected ? 'true' : undefined"
                        @click="select(chat.id)">
                        <MessageSquare class="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <span class="min-w-0 flex-1">
                            <span class="block truncate text-sm" :title="chat.title">{{ chat.title }}</span>
                            <time
                                :datetime="new Date(chat.updatedAt).toISOString()"
                                class="block text-xs text-muted-foreground">
                                {{ dateFormat.format(chat.updatedAt) }}
                            </time>
                        </span>
                    </button>
                    <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        class="text-muted-foreground hover:text-destructive"
                        :aria-label="t(key('history_delete'))"
                        :title="t(key('history_delete'))"
                        @click="remove(chat)">
                        <Trash2 aria-hidden="true" />
                    </Button>
                </li>
            </ul>
        </PopoverContent>
    </Popover>
</template>

<script setup>
    import { History, MessageSquare, Trash2 } from 'lucide-vue-next';
    import { computed, ref } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { Button } from '@/components/ui/button';
    import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';

    defineProps({ items: { type: Array, required: true }, selected: String, loading: Boolean });
    const emit = defineEmits(['select', 'remove']);
    const { locale, t } = useI18n();
    const key = (name) => `view.tools.social_analysis.${name}`;
    const open = ref(false);
    const dateFormat = computed(() => new Intl.DateTimeFormat(locale.value, { dateStyle: 'short' }));

    function select(id) {
        open.value = false;
        emit('select', id);
    }

    function remove(chat) {
        open.value = false;
        emit('remove', chat);
    }
</script>
