<script setup>
    import { inject } from 'vue';
    import { portalDocumentKey } from '@/lib/portalDocument';
    import { reactiveOmit } from '@vueuse/core';
    import { ContextMenuContent, ContextMenuPortal, useForwardPropsEmits } from 'reka-ui';
    import { cn } from '@/lib/utils';

    defineOptions({
        inheritAttrs: false
    });

    const props = defineProps({
        forceMount: { type: Boolean, required: false },
        loop: { type: Boolean, required: false },
        sideFlip: { type: Boolean, required: false },
        alignOffset: { type: Number, required: false },
        alignFlip: { type: Boolean, required: false },
        avoidCollisions: { type: Boolean, required: false },
        collisionBoundary: { type: null, required: false },
        collisionPadding: { type: [Number, Object], required: false },
        hideShiftedArrow: { type: Boolean, required: false },
        sticky: { type: String, required: false },
        hideWhenDetached: { type: Boolean, required: false },
        positionStrategy: { type: String, required: false },
        disableUpdateOnLayoutShift: { type: Boolean, required: false },
        prioritizePosition: { type: Boolean, required: false },
        reference: { type: null, required: false },
        asChild: { type: Boolean, required: false },
        as: { type: null, required: false },
        class: { type: null, required: false }
    });
    const emits = defineEmits([
        'escapeKeyDown',
        'pointerDownOutside',
        'focusOutside',
        'interactOutside',
        'closeAutoFocus'
    ]);

    const delegatedProps = reactiveOmit(props, 'class');

    const forwarded = useForwardPropsEmits(delegatedProps, emits);
    const portalDocument = inject(portalDocumentKey, null);
</script>

<template>
    <ContextMenuPortal :to="portalDocument?.body">
        <ContextMenuContent
            data-slot="context-menu-content"
            v-bind="{ ...$attrs, ...forwarded }"
            :class="
                cn(
                    'bg-popover text-popover-foreground data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 z-12000 max-h-(--reka-context-menu-content-available-height) min-w-[8rem] overflow-x-hidden overflow-y-auto rounded-lg p-1 shadow-lg duration-150',
                    portalDocument && 'origin-(--reka-context-menu-content-transform-origin)',
                    props.class
                )
            ">
            <slot />
        </ContextMenuContent>
    </ContextMenuPortal>
</template>
