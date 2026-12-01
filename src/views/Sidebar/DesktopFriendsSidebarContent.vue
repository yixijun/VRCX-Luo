<template>
    <Sidebar desktop class="desktop-friends-content" />
</template>

<script setup>
    import { provide } from 'vue';
    import { portalDocumentKey } from '@/lib/portalDocument';
    import Sidebar from './Sidebar.vue';

    const props = defineProps({
        target: { type: HTMLElement, required: true }
    });

    provide(portalDocumentKey, props.target.ownerDocument);
</script>

<style scoped>
    @media (prefers-reduced-motion: no-preference) {
        .desktop-friends-content {
            animation: desktop-friends-appear 180ms cubic-bezier(0.22, 1, 0.36, 1);
        }
    }

    @keyframes desktop-friends-appear {
        from {
            opacity: 0;
            transform: translateY(4px);
        }
        to {
            opacity: 1;
            transform: translateY(0);
        }
    }
</style>
