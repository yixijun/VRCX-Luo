<template>
    <main class="vr-workspace-home">
        <template v-if="!selectedSection">
            <section class="vr-home-hero">
                <div class="vr-hero-copy">
                    <h1>功能大厅</h1>
                    <div class="vr-room-summary">
                        <i class="ri-map-pin-2-line" aria-hidden="true" />
                        <span>{{
                            displayName ? `${displayName} · ${locationName || '暂无房间'}` : locationName || '暂无房间'
                        }}</span>
                    </div>
                </div>
                <div class="vr-hero-actions">
                    <button
                        v-if="notificationEntry"
                        class="vr-primary-action"
                        @click="$emit('navigate', notificationEntry)">
                        <i class="ri-notification-3-line" aria-hidden="true" /> 查看通知
                    </button>
                </div>
            </section>
            <div class="vr-feature-search">
                <i class="ri-search-line" aria-hidden="true" />
                <input
                    v-model="query"
                    type="search"
                    aria-label="查找工作区功能"
                    placeholder="查找工作区功能"
                    autocomplete="off"
                    @keydown.esc="query = ''" />
                <button v-if="query" type="button" @click="query = ''">清除</button>
            </div>
            <section v-if="searching" class="vr-home-section" aria-label="搜索结果">
                <p v-if="!matches.length" class="vr-feature-empty" role="status">没有匹配的功能</p>
                <div v-else class="vr-module-grid">
                    <button
                        v-for="entry in matches"
                        :key="entry.id"
                        class="vr-module-card"
                        @click="$emit('navigate', entry)">
                        <i :class="entry.icon" class="vr-tile-icon" aria-hidden="true" />
                        <span
                            >{{ entry.label }}<small>{{ entry.section }}</small></span
                        >
                    </button>
                </div>
            </section>
            <section v-if="!searching && quickEntries.length" class="vr-home-section">
                <div class="vr-section-heading">
                    <h2>常用入口</h2>
                </div>
                <div class="vr-quick-grid">
                    <button
                        v-for="entry in quickEntries"
                        :key="entry.id"
                        class="vr-quick-card"
                        @click="$emit('navigate', entry)">
                        <i :class="entry.icon" class="vr-tile-icon" aria-hidden="true" /><span>{{ entry.label }}</span>
                    </button>
                </div>
            </section>
            <section v-if="!searching" class="vr-home-section">
                <div class="vr-section-heading">
                    <h2>全部功能</h2>
                </div>
                <div class="vr-category-grid">
                    <button
                        v-for="section in sections"
                        :key="section"
                        class="vr-category-card"
                        @click="$emit('selectSection', section)">
                        <i :class="sectionMeta(section).icon" class="vr-category-icon" aria-hidden="true" />
                        <strong>{{ section }}</strong>
                        <i class="ri-arrow-right-line vr-card-arrow" aria-hidden="true" />
                    </button>
                </div>
            </section>
        </template>
        <template v-else>
            <div class="vr-page-intro">
                <h1>{{ selectedSection }}</h1>
            </div>
            <div class="vr-module-grid">
                <button
                    v-for="entry in visibleEntries"
                    :key="entry.id"
                    class="vr-module-card"
                    @click="$emit('navigate', entry)">
                    <i :class="entry.icon" class="vr-tile-icon" aria-hidden="true" /><span>{{ entry.label }}</span>
                </button>
            </div>
        </template>
    </main>
</template>

<script setup>
    import { computed } from 'vue';
    import { workspaceSectionMeta as sectionMeta } from './catalog';
    const props = defineProps({
        entries: { type: Array, default: () => [] },
        sections: { type: Array, default: () => [] },
        selectedSection: { type: String, default: '' },
        displayName: { type: String, default: '' },
        locationName: { type: String, default: '' }
    });
    defineEmits(['navigate', 'selectSection']);
    const query = defineModel('query', { type: String, default: '' });
    const normalizedQuery = computed(() => query.value.trim().toLocaleLowerCase());
    const searching = computed(() => !!normalizedQuery.value);
    const matches = computed(() =>
        props.entries.filter((entry) =>
            [entry.label, entry.section, entry.id].some((value) =>
                value.toLocaleLowerCase().includes(normalizedQuery.value)
            )
        )
    );
    const quickIds = ['friends-locations', 'search', 'favorite-worlds', 'player-list', 'feed', 'settings'];
    const quickEntries = computed(() =>
        quickIds.map((id) => props.entries.find((entry) => entry.id === id)).filter(Boolean)
    );
    const notificationEntry = computed(() => props.entries.find((entry) => entry.id === 'notification'));
    const visibleEntries = computed(() => props.entries.filter((entry) => entry.section === props.selectedSection));
</script>
