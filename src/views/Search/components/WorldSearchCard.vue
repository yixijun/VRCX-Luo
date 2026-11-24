<template>
    <Item
        as="button"
        type="button"
        variant="outline"
        size="sm"
        class="min-w-0 cursor-pointer overflow-hidden p-3 text-start"
        :title="world.name"
        @click="$emit('open', world.id)">
        <ItemHeader>
            <img
                v-if="imageUrl && failedImage !== imageUrl"
                :src="imageUrl"
                alt=""
                loading="lazy"
                decoding="async"
                class="aspect-[16/10] w-full rounded-lg object-cover"
                @error="failedImage = imageUrl" />
            <span v-else class="grid aspect-[16/10] w-full place-items-center rounded-lg bg-muted" aria-hidden="true">
                <Globe class="size-7 text-muted-foreground" />
            </span>
        </ItemHeader>
        <ItemContent class="min-w-0">
            <ItemTitle class="block w-auto truncate">{{ world.name }}</ItemTitle>
            <ItemDescription v-if="world.authorName" class="line-clamp-1 text-xs">
                {{ world.authorName }}
            </ItemDescription>
            <div
                v-if="platforms.length || isLabs || Number.isFinite(world.occupants)"
                class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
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
        </ItemContent>
    </Item>
</template>

<script setup>
    import { Globe, Users } from 'lucide-vue-next';
    import { computed, ref } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { Item, ItemContent, ItemDescription, ItemHeader, ItemTitle } from '@/components/ui/item';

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
