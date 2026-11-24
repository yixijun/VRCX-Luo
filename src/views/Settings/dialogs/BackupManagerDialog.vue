<template>
    <Dialog :open="open" @update:open="emit('update:open', $event)">
        <DialogContent>
            <DialogHeader>
                <DialogTitle>{{ title }}</DialogTitle>
            </DialogHeader>
            <div class="mt-2">
                <slot name="settings" />
                <DataTableLayout
                    class="mt-2 w-full min-w-0"
                    :table="table"
                    :loading="loading"
                    :table-style="tableStyle"
                    :show-pagination="false" />
                <div class="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <slot name="secondary-actions" />
                    <div class="ms-auto flex flex-wrap gap-2">
                        <slot name="actions" />
                    </div>
                </div>
            </div>
        </DialogContent>
    </Dialog>
</template>

<script setup>
    import { DataTableLayout } from '@/components/ui/data-table';
    import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';

    defineProps({
        open: { type: Boolean, default: false },
        title: { type: String, required: true },
        table: { type: Object, required: true },
        loading: { type: Boolean, default: false }
    });
    const emit = defineEmits(['update:open']);
    const tableStyle = { maxHeight: '320px' };
</script>
