<script setup>
    import { AvatarImage, injectAvatarRootContext, Primitive } from 'reka-ui';
    import { computed, inject, ref, watch } from 'vue';
    import { portalDocumentKey } from '@/lib/portalDocument';
    import { loadCachedDesktopAvatar } from '@/services/desktopAvatarImage';

    const props = defineProps({
        src: { type: String, required: true },
        referrerPolicy: { type: null, required: false },
        crossOrigin: { type: null, required: false },
        asChild: { type: Boolean, required: false },
        as: { type: null, required: false }
    });

    const portalDocument = inject(portalDocumentKey, null);
    const cachedSource = ref('');
    const renderedSource = computed(() => cachedSource.value || props.src);
    const status = portalDocument ? injectAvatarRootContext().imageLoadingStatus : null;

    if (status) {
        watch(() => props.src, (source) => {
            cachedSource.value = '';
            status.value = source ? 'loading' : 'error';
        }, { immediate: true, flush: 'sync' });
    }

    async function handlePopupImageError(event) {
        const image = event.currentTarget;
        if (image.getAttribute('src') !== renderedSource.value) return;

        const source = props.src;
        status.value = 'error';
        if (cachedSource.value) return;

        const cached = await loadCachedDesktopAvatar(source);
        if (cached && image.isConnected && props.src === source) {
            cachedSource.value = cached;
        }
    }

    function handlePopupImageLoad(event) {
        if (event.currentTarget.getAttribute('src') === renderedSource.value) {
            status.value = 'loaded';
        }
    }
</script>

<template>
    <Primitive
        v-if="portalDocument"
        v-show="status === 'loaded'"
        :key="renderedSource"
        :as="as ?? 'img'"
        :as-child="asChild"
        :src="renderedSource || undefined"
        :referrerpolicy="referrerPolicy ?? 'no-referrer'"
        :crossorigin="crossOrigin"
        :data-state="status"
        :data-cached="cachedSource ? '' : undefined"
        data-slot="avatar-image"
        class="desktop-avatar-image aspect-square size-full"
        role="img"
        @load="handlePopupImageLoad"
        @error="handlePopupImageError">
        <slot />
    </Primitive>
    <AvatarImage v-else data-slot="avatar-image" v-bind="props" class="aspect-square size-full">
        <slot />
    </AvatarImage>
</template>

<style scoped>
    @media (prefers-reduced-motion: no-preference) {
        .desktop-avatar-image[data-state='loaded'][data-cached] {
            animation: desktop-avatar-appear 140ms ease-out;
        }
    }

    @keyframes desktop-avatar-appear {
        from { opacity: 0; }
        to { opacity: 1; }
    }
</style>
