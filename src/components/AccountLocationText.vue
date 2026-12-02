<template>
    <span :title="text">{{ text }}</span>
</template>

<script setup>
    import { computed, ref, watch } from 'vue';
    import { useI18n } from 'vue-i18n';
    import { accountHub } from '../services/accountHub.js';
    import { getLocationText, parseLocation, translateAccessType } from '../shared/utils/location';
    import { getWorldName } from '../shared/utils/world';
    import { accessTypeLocaleKeyMap } from '../shared/constants';

    const props = defineProps({
        accountId: String,
        location: String,
        worldName: String,
        groupName: String
    });
    const { t } = useI18n();
    const locationRef = computed(() => parseLocation(props.location));
    const resolvedName = ref('');
    const text = computed(() => {
        const location = locationRef.value;
        const label = getLocationText(location, {
            hint: resolvedName.value || (location.worldId ? t('side_panel.unknown_world') : ''),
            accessTypeLabel: translateAccessType(location.accessTypeName, t, accessTypeLocaleKeyMap),
            t
        });
        return props.groupName && location.groupId ? `${label} (${props.groupName})` : label;
    });

    watch(
        [() => props.accountId, () => locationRef.value.worldId, () => props.worldName],
        async ([accountId, worldId, hint], _, onCleanup) => {
            resolvedName.value = '';
            if (!worldId.startsWith('wrld_')) return;
            if (hint && !hint.startsWith('wrld_')) {
                resolvedName.value = hint;
                return;
            }
            const session = accountHub.sessions.get(accountId);
            if (!session) return;
            let current = true;
            onCleanup(() => { current = false; });
            const name = accountId === accountHub.primaryId
                ? await getWorldName(worldId)
                : await session.getWorldName?.(worldId);
            if (current) resolvedName.value = name || '';
        },
        { immediate: true }
    );
</script>
