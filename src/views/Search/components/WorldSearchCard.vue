<template>
    <button
        type="button"
        class="group flex min-w-0 flex-col overflow-hidden rounded-xl border bg-card text-start transition-colors hover:border-primary/45 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        :title="world.name"
        @click="$emit('open', world.id)">
        <div class="relative grid aspect-video w-full place-items-center overflow-hidden bg-muted/60">
            <Globe class="size-7 text-muted-foreground/55" aria-hidden="true" />
            <img
                v-if="imageUrl && failedImage !== imageUrl"
                :src="imageUrl"
                alt=""
                loading="lazy"
                decoding="async"
                class="absolute inset-0 size-full object-cover"
                @error="failedImage = imageUrl" />
        </div>
        <div class="flex w-full min-w-0 flex-1 flex-col gap-1.5 p-3">
            <span class="truncate text-sm font-semibold group-hover:text-primary">{{ world.name }}</span>
            <span v-if="world.authorName" class="truncate text-xs text-muted-foreground">{{ world.authorName }}</span>
            <div
                class="mt-auto flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1 pt-0.5 text-xs text-muted-foreground">
                <span v-for="platform in platforms" :key="platform" class="rounded bg-muted px-1.5 py-0.5 leading-none">
                    {{ t(`view.search.world.platforms.${platform}`) }}
                </span>
                <span v-if="isLabs" class="rounded bg-primary/10 px-1.5 py-0.5 leading-none text-primary">
                    {{ t('view.search.world.labs_badge') }}
                </span>
                <span
                    v-if="Number.isFinite(world.occupants)"
                    class="ms-auto flex items-center gap-1 tabular-nums"
                    :title="t('view.search.world.occupants', { count: occupantCount })">
                    <Users class="size-3.5" aria-hidden="true" />
                    <span :aria-label="t('view.search.world.occupants', { count: occupantCount })">{{
                        occupantCount
                    }}</span>
                </span>
            </div>
        </div>
    </button>
</template>

<script setup>
    import { Globe, Users } from 'lucide-vue-next';
    import { computed, ref } from 'vue';
    import { useI18n } from 'vue-i18n';

    const props = defineProps({ world: { type: Object, required: true } });
    defineEmits(['open']);
    const { t, locale } = useI18n();

    const imageUrl = computed(() => props.world.thumbnailImageUrl || props.world.imageUrl);
    const failedImage = ref('');
    const numberFormatter = computed(() => new Intl.NumberFormat(locale?.value));
    const occupantCount = computed(() => numberFormatter.value.format(props.world.occupants));
    const isLabs = computed(() => props.world.tags?.includes('system_labs') || props.world.$isLabs);
    const platforms = computed(() => {
        const supported = props.world.supportedPlatforms?.length
            ? props.world.supportedPlatforms
            : (props.world.unityPackages?.map((item) => item?.platform) ?? []);
        return ['standalonewindows', 'android', 'ios'].filter((platform) => supported.includes(platform));
    });
</script>
