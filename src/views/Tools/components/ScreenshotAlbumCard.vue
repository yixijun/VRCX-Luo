<template>
    <article
        class="relative min-w-0 overflow-hidden rounded-lg border bg-card transition-colors hover:border-primary/60"
        :class="{ 'border-primary ring-1 ring-primary': selected }">
        <button
            type="button"
            class="block w-full cursor-pointer text-left focus-visible:outline-2 focus-visible:outline-primary disabled:cursor-default"
            :aria-pressed="selecting ? selected : undefined"
            :disabled="disabled"
            @click="$emit('activate')">
            <div class="relative grid aspect-video w-full place-items-center overflow-hidden bg-muted">
                <img
                    v-if="thumbnail"
                    :src="thumbnail.url"
                    alt=""
                    decoding="async"
                    class="absolute inset-0 size-full"
                    :class="thumbnail.portrait ? 'object-contain' : 'object-cover'" />
                <Image v-else class="size-6 text-muted-foreground/55" />
            </div>
            <span
                v-if="selecting"
                aria-hidden="true"
                class="absolute top-2 left-2 grid size-6 place-items-center rounded-md border shadow-sm"
                :class="selected ? 'border-primary bg-primary text-primary-foreground' : 'bg-background'">
                <Check v-if="selected" class="size-4" />
            </span>
            <div class="min-w-0 space-y-1 p-2.5">
                <p class="truncate text-sm font-medium" :title="fileName">{{ fileName }}</p>
                <p class="text-xs text-muted-foreground">{{ date }}</p>
            </div>
        </button>
        <Button
            type="button"
            variant="secondary"
            size="icon-sm"
            class="absolute top-2 right-2 shadow-sm"
            :aria-label="starLabel"
            :title="starLabel"
            :aria-pressed="starred"
            :disabled="starDisabled"
            @click="$emit('toggle-star')">
            <Star :class="starred ? 'fill-current text-amber-600 dark:text-amber-400' : ''" />
        </Button>
    </article>
</template>

<script setup>
    import { Check, Image, Star } from 'lucide-vue-next';
    import { Button } from '@/components/ui/button';

    defineProps({
        fileName: { type: String, required: true },
        date: { type: String, default: '' },
        thumbnail: { type: Object, default: null },
        selecting: Boolean,
        selected: Boolean,
        disabled: Boolean,
        starred: Boolean,
        starDisabled: Boolean,
        starLabel: { type: String, required: true }
    });
    defineEmits(['activate', 'toggle-star']);
</script>
