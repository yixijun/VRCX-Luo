<template>
    <Sidebar desktop />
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
