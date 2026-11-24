<template>
    <div class="x-container flex flex-col overflow-hidden">
        <Tabs
            v-model="activeSearchTab"
            :unmount-on-hide="false"
            :aria-label="t('view.search.tabs_label')"
            class="flex flex-col min-h-0 flex-1">
            <div class="mt-0 mx-0 mb-2 flex items-center gap-5">
                <TabsList>
                    <TabsTrigger value="user">{{ t('view.search.user.header') }}</TabsTrigger>
                    <TabsTrigger value="world">{{ t('view.search.world.header') }}</TabsTrigger>
                    <TabsTrigger value="avatar">{{ t('view.search.avatar.header') }}</TabsTrigger>
                    <TabsTrigger value="group">{{ t('view.search.group.header') }}</TabsTrigger>
                    <TabsTrigger value="marketplace">{{ t('view.search.marketplace.header') }}</TabsTrigger>
                    <TabsTrigger value="store">{{ t('view.search.store.header') }}</TabsTrigger>
                </TabsList>
                <div v-if="activeSearchTab !== 'world'" class="flex min-w-0 flex-1 items-center">
                    <InputGroupField
                        :model-value="searchText"
                        :placeholder="searchPlaceholder"
                        style="flex: 1"
                        clearable
                        @input="updateSearchText"
                        @keyup.enter="search" />
                    <TooltipWrapper side="bottom" :content="t('view.search.clear_results_tooltip')">
                        <Button class="rounded-full ml-2" size="icon" variant="ghost" @click="handleClearSearch">
                            <Trash2 />
                        </Button>
                    </TooltipWrapper>
                </div>
            </div>
            <TabsContent value="user" class="flex flex-col min-h-0 flex-1">
                <div class="flex flex-col min-h-0" style="flex: 9">
                    <div class="shrink-0 mb-3 flex justify-end">
                        <label class="inline-flex items-center gap-2 ml-2">
                            <Checkbox v-model="searchUserByBio" />
                            <span>{{ t('view.search.user.search_by_bio') }}</span>
                        </label>
                        <label class="inline-flex items-center gap-2 ml-2">
                            <Checkbox v-model="searchUserSortByLastLoggedIn" />
                            <span>{{ t('view.search.user.sort_by_last_logged_in') }}</span>
                        </label>
                    </div>
                    <div class="flex-1 overflow-y-auto min-h-0">
                        <div v-if="isSearchUserLoading" class="flex items-center justify-center h-full">
                            <Spinner class="text-2xl" />
                        </div>
                        <template v-else-if="searchUserResults.length > 0">
                            <Item
                                v-for="user in searchUserResults"
                                :key="user.id"
                                size="sm"
                                class="cursor-pointer gap-2 px-3 py-2 hover:bg-muted x-hover-list rounded-none"
                                @click="showUserDialog(user.id)">
                                <ItemMedia variant="image">
                                    <Avatar>
                                        <AvatarImage :src="userImage(user, true)" loading="lazy" />
                                        <AvatarFallback>
                                            <User class="size-5 text-muted-foreground" />
                                        </AvatarFallback>
                                    </Avatar>
                                </ItemMedia>
                                <ItemContent class="min-w-0">
                                    <ItemTitle class="flex items-center gap-1.5 max-w-full">
                                        <UserIdentityInline
                                            :user="user"
                                            :image-resolver="userImage"
                                            :name-style="randomUserColours ? null : { color: user.$userColour }"
                                            avatar-class="hidden" />
                                        <span
                                            v-if="randomUserColours"
                                            class="shrink-0 text-xs font-normal"
                                            :class="user.$trustClass">
                                            {{ user.$trustLevel }}
                                        </span>
                                        <span
                                            v-else
                                            class="shrink-0 text-xs font-normal"
                                            :style="{ color: user.$userColour }">
                                            {{ user.$trustLevel }}
                                        </span>
                                        <span
                                            v-for="item in user.$languages"
                                            :key="item.key"
                                            class="flags shrink-0"
                                            :class="languageClass(item.key)"
                                            :title="item.value" />
                                    </ItemTitle>
                                    <ItemDescription v-if="user.bio" class="line-clamp-1 text-xs!">
                                        {{ replaceBioSymbols(user.bio) }}
                                    </ItemDescription>
                                </ItemContent>
                            </Item>
                        </template>
                        <DataTableEmpty v-else type="nodata" />
                    </div>
                </div>
                <SearchPagination
                    :show="paginationConfig.show"
                    :prev-disabled="paginationConfig.prevDisabled"
                    :next-disabled="paginationConfig.nextDisabled"
                    @prev="paginationConfig.onPrev"
                    @next="paginationConfig.onNext" />
            </TabsContent>
            <TabsContent value="world" class="flex min-h-0 flex-1 flex-col">
                <div class="mb-3 shrink-0 rounded-xl border border-border/80 bg-card">
                    <div
                        role="search"
                        :aria-label="t('view.search.world.header')"
                        class="flex flex-wrap items-center gap-2 px-3 py-2.5">
                        <InputGroupField
                            :model-value="searchWorldText"
                            :placeholder="t('view.search.world.keyword_placeholder')"
                            :aria-label="t('view.search.world.keyword_placeholder')"
                            class="min-w-0 flex-[1_1_14rem] bg-background/60"
                            clearable
                            @input="searchWorldText = $event"
                            @keyup.enter="submitWorldSearch">
                            <template #leading><SearchIcon class="size-4 text-muted-foreground" /></template>
                        </InputGroupField>
                        <Button @click="submitWorldSearch">{{ t('view.search.world.find') }}</Button>
                        <Button variant="ghost" @click="clearWorldSearch">{{ t('view.search.world.reset') }}</Button>
                    </div>
                    <div class="flex flex-wrap items-center gap-2 border-t border-border/60 px-3 py-2">
                        <Select
                            :model-value="searchWorldCategoryIndex"
                            @update:model-value="handleSearchWorldCategorySelect">
                            <SelectTrigger size="sm" :aria-label="t('view.search.world.category')">
                                <SelectValue :placeholder="t('view.search.world.category')" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem v-for="row in worldCategories" :key="row.index" :value="row.index">
                                    {{ localizedWorldCategoryName(row) }}
                                </SelectItem>
                            </SelectContent>
                        </Select>
                        <Select
                            v-if="!selectedWorldCategory"
                            :model-value="searchWorldSort"
                            @update:model-value="
                                searchWorldSort = $event;
                                refreshWorldSearch();
                            ">
                            <SelectTrigger size="sm" :aria-label="t('view.search.world.sort_label')">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem v-for="sort in searchSorts" :key="sort" :value="sort">
                                    {{ t(`view.search.world.sorts.${sort}`) }}
                                </SelectItem>
                            </SelectContent>
                        </Select>
                        <Select
                            :model-value="searchWorldPlatform"
                            @update:model-value="
                                searchWorldPlatform = $event;
                                refreshWorldSearch();
                            ">
                            <SelectTrigger size="sm" :aria-label="t('view.search.world.platform_label')">
                                <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="all">{{
                                    t(
                                        selectedWorldCategory
                                            ? 'view.search.world.category_platform'
                                            : 'view.search.world.platforms.all'
                                    )
                                }}</SelectItem>
                                <SelectItem v-for="platform in platforms" :key="platform" :value="platform">
                                    {{ t(`view.search.world.platforms.${platform}`) }}
                                </SelectItem>
                            </SelectContent>
                        </Select>
                        <label class="inline-flex items-center gap-2 px-1.5 text-sm">
                            <Checkbox
                                :model-value="searchWorldLabs || worldCategoryIncludesLabs"
                                :disabled="worldCategoryIncludesLabs"
                                @update:model-value="
                                    searchWorldLabs = $event;
                                    refreshWorldSearch();
                                " />
                            {{ t('view.search.world.community_lab') }}
                        </label>
                        <WorldTagFilter v-model="searchWorldTags" @search="submitWorldSearch" />
                    </div>
                </div>
                <div
                    ref="worldResultsScrollContainer"
                    class="min-h-0 flex-1 overflow-y-auto px-0.5 pb-1"
                    :aria-busy="isSearchWorldLoading">
                    <div
                        v-if="hasWorldSearch"
                        class="mb-2.5 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 px-0.5">
                        <h2 class="min-w-0 truncate text-sm font-medium">{{ worldResultHeading }}</h2>
                        <span v-if="searchWorldResults.length" class="text-xs tabular-nums text-muted-foreground">
                            {{ t('view.search.world.loaded_count', { count: searchWorldResults.length }) }}
                        </span>
                    </div>
                    <template v-if="isSearchWorldLoading && !searchWorldResults.length">
                        <span class="sr-only" role="status">{{ t('view.search.world.loading_results') }}</span>
                        <div
                            class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] gap-3"
                            aria-hidden="true">
                            <div v-for="index in 6" :key="index" class="overflow-hidden rounded-xl border bg-card">
                                <Skeleton class="aspect-video w-full rounded-none" />
                                <div class="space-y-2 p-3">
                                    <Skeleton class="h-4 w-3/4" />
                                    <Skeleton class="h-3 w-1/2" />
                                </div>
                            </div>
                        </div>
                    </template>
                    <div
                        v-else-if="searchWorldError && !searchWorldResults.length"
                        class="flex min-h-40 flex-col items-center justify-center gap-3 rounded-xl border border-dashed px-3 text-sm text-muted-foreground"
                        role="status">
                        <span>{{ t('view.search.world.load_failed') }}</span>
                        <Button size="sm" variant="outline" @click="retryWorldSearch">{{
                            t('view.search.world.retry')
                        }}</Button>
                    </div>
                    <template v-else-if="searchWorldResults.length">
                        <div class="grid grid-cols-[repeat(auto-fill,minmax(min(100%,11rem),1fr))] gap-3">
                            <WorldSearchCard
                                v-for="world in searchWorldResults"
                                :key="world.id"
                                :world="world"
                                @open="showWorldDialog" />
                        </div>
                        <div class="flex min-h-14 items-center justify-center gap-2 py-2 text-sm text-muted-foreground">
                            <template v-if="isSearchWorldLoading">
                                <Spinner class="size-4" />
                                <span role="status">{{ t('view.search.world.loading_more') }}</span>
                            </template>
                            <template v-else-if="searchWorldError">
                                <span role="status">{{ t('view.search.world.load_failed') }}</span>
                                <Button size="sm" variant="outline" @click="retryWorldSearch">{{
                                    t('view.search.world.retry')
                                }}</Button>
                            </template>
                            <Button
                                v-else-if="hasMoreWorldResults"
                                size="sm"
                                variant="outline"
                                @click="moreSearchWorld">
                                {{ t('view.search.world.load_more') }}
                            </Button>
                            <span v-else-if="!searchWorldParams.worldId" class="text-xs">{{
                                t('view.search.world.end_of_results')
                            }}</span>
                        </div>
                    </template>
                    <div
                        v-else
                        class="grid min-h-40 place-items-center rounded-xl border border-dashed px-4 text-center text-sm text-muted-foreground"
                        role="status">
                        {{ t(hasWorldSearch ? 'view.search.world.no_results' : 'view.search.world.start_hint') }}
                    </div>
                </div>
            </TabsContent>
            <TabsContent value="avatar" class="flex flex-col min-h-0 flex-1">
                <div class="flex flex-col min-h-0" style="flex: 9">
                    <div class="shrink-0 mb-3 flex items-center justify-end gap-2">
                        <Select
                            v-if="avatarRemoteDatabaseProviderList.length > 0"
                            :model-value="avatarRemoteDatabaseProvider"
                            @update:modelValue="setAvatarProvider">
                            <SelectTrigger size="sm">
                                <SelectValue :placeholder="t('view.search.avatar.search_provider')" />
                            </SelectTrigger>
                            <SelectContent>
                                <SelectGroup>
                                    <SelectItem
                                        v-for="provider in avatarRemoteDatabaseProviderList.filter(Boolean)"
                                        :key="provider"
                                        :value="provider">
                                        {{ provider }}
                                    </SelectItem>
                                </SelectGroup>
                            </SelectContent>
                        </Select>
                        <span v-else class="text-sm text-muted-foreground">
                            {{ t('view.search.avatar.no_provider') }}
                        </span>
                        <Button size="sm" variant="outline" @click="isAvatarProviderDialogVisible = true">
                            <Settings class="size-4" />
                        </Button>
                    </div>
                    <div class="flex-1 overflow-y-auto min-h-0 mt-2">
                        <div v-if="isSearchAvatarLoading" class="flex items-center justify-center h-full">
                            <Spinner class="text-2xl" />
                        </div>
                        <template v-else-if="searchAvatarPage.length > 0">
                            <ItemGroup
                                class="grid gap-3"
                                style="grid-template-columns: repeat(auto-fill, minmax(180px, 1fr))">
                                <Item
                                    v-for="avatar in searchAvatarPage"
                                    :key="avatar.id"
                                    variant="outline"
                                    size="sm"
                                    class="cursor-pointer p-3"
                                    as-child>
                                    <div class="overflow-hidden" @click="showAvatarDialog(avatar.id)">
                                        <ItemHeader>
                                            <img
                                                v-if="avatar.thumbnailImageUrl"
                                                :src="avatar.thumbnailImageUrl"
                                                :alt="avatar.name"
                                                loading="lazy"
                                                class="aspect-[16/10] w-full rounded-lg object-cover" />
                                            <img
                                                v-else-if="avatar.imageUrl"
                                                :src="avatar.imageUrl"
                                                :alt="avatar.name"
                                                loading="lazy"
                                                class="aspect-[16/10] w-full rounded-sm object-cover" />
                                        </ItemHeader>
                                        <ItemContent class="min-w-0">
                                            <TooltipWrapper side="top" :content="avatar.name">
                                                <ItemTitle class="truncate w-auto">{{ avatar.name }}</ItemTitle>
                                            </TooltipWrapper>
                                            <ItemDescription class="line-clamp-1 text-xs">
                                                {{ avatar.authorName }}
                                            </ItemDescription>
                                        </ItemContent>
                                    </div>
                                </Item>
                            </ItemGroup>
                        </template>
                        <DataTableEmpty v-else type="nodata" />
                    </div>
                </div>
                <SearchPagination
                    :show="paginationConfig.show"
                    :prev-disabled="paginationConfig.prevDisabled"
                    :next-disabled="paginationConfig.nextDisabled"
                    @prev="paginationConfig.onPrev"
                    @next="paginationConfig.onNext" />
            </TabsContent>
            <TabsContent value="marketplace" class="flex flex-col min-h-0 flex-1">
                <div class="flex-1 overflow-y-auto min-h-0" style="flex: 9">
                    <div v-if="isSearchMarketplaceLoading" class="flex items-center justify-center h-full">
                        <Spinner class="text-2xl" />
                    </div>
                    <template v-else-if="searchMarketplaceResults.length > 0">
                        <ItemGroup
                            class="grid gap-3"
                            style="grid-template-columns: repeat(auto-fill, minmax(180px, 1fr))">
                            <Item
                                v-for="avatar in searchMarketplaceResults"
                                :key="avatar.id"
                                variant="outline"
                                size="sm"
                                class="cursor-pointer p-3"
                                as-child>
                                <div class="overflow-hidden" @click="showAvatarDialog(avatar.id)">
                                    <ItemHeader>
                                        <img
                                            :src="avatar.thumbnailImageUrl || avatar.imageUrl"
                                            :alt="avatar.name"
                                            loading="lazy"
                                            class="aspect-[16/10] w-full rounded-lg object-cover" />
                                    </ItemHeader>
                                    <ItemContent class="min-w-0">
                                        <TooltipWrapper side="top" :content="avatar.name">
                                            <ItemTitle class="truncate w-auto">{{ avatar.name }}</ItemTitle>
                                        </TooltipWrapper>
                                        <ItemDescription class="line-clamp-1 text-xs">
                                            {{ avatar.authorName }}
                                        </ItemDescription>
                                        <ItemDescription class="line-clamp-1 text-xs">
                                            {{ formatMarketplacePrice(avatar) }}
                                        </ItemDescription>
                                    </ItemContent>
                                </div>
                            </Item>
                        </ItemGroup>
                    </template>
                    <DataTableEmpty v-else type="nodata" />
                </div>
                <SearchPagination
                    :show="paginationConfig.show"
                    :prev-disabled="paginationConfig.prevDisabled"
                    :next-disabled="paginationConfig.nextDisabled"
                    @prev="paginationConfig.onPrev"
                    @next="paginationConfig.onNext" />
            </TabsContent>
            <TabsContent value="store" class="flex flex-col min-h-0 flex-1">
                <p v-if="!isPrimaryAccount" class="mb-3 text-sm text-muted-foreground">
                    {{ t('message.marketplace.primary_account_only') }}
                </p>
                <div class="shrink-0 mb-3 flex items-center justify-end gap-2">
                    <Button
                        size="sm"
                        variant="outline"
                        :disabled="isFreeStoreItemsLoading || !isPrimaryAccount"
                        :aria-busy="isFreeStoreItemsLoading"
                        @click="checkFreeStoreItems({ manual: true })">
                        <Spinner v-if="isFreeStoreItemsLoading" />
                        {{ t('view.search.store.claim_free_items') }}
                    </Button>
                    <div
                        class="inline-flex items-center gap-2 rounded-lg border border-border bg-[var(--surface-panel)] py-1 pl-3 pr-1">
                        <span v-if="currentUserCredits !== null" class="text-sm font-medium tabular-nums">
                            {{ t('view.search.store.credits', { credits: commaNumber(currentUserCredits) }) }}
                        </span>
                        <TooltipWrapper side="bottom" :content="t('view.search.store.refresh_tooltip')">
                            <Button
                                class="rounded-md"
                                size="icon-sm"
                                variant="ghost"
                                :disabled="isStoreShelvesLoading"
                                @click="getStoreShelves">
                                <Spinner v-if="isStoreShelvesLoading" />
                                <RefreshCw v-else />
                            </Button>
                        </TooltipWrapper>
                    </div>
                </div>
                <div class="flex-1 overflow-y-auto min-h-0 pb-4 pr-2">
                    <div
                        v-if="isStoreShelvesLoading && !filteredStoreShelves.length"
                        class="flex items-center justify-center h-full">
                        <Spinner class="text-2xl" />
                    </div>
                    <div v-else-if="filteredStoreShelves.length > 0" class="space-y-5">
                        <section
                            v-for="shelf in filteredStoreShelves"
                            :key="shelf.id"
                            class="store-shelf min-w-0 overflow-hidden rounded-xl border border-border bg-[var(--surface-panel)]">
                            <header
                                v-if="shelf.shelfTitle || shelf.shelfClientBannerImageId"
                                class="bg-muted/50"
                                :class="{ 'border-b border-border': shelf.listings.length > 0 }">
                                <img
                                    v-if="shelf.shelfClientBannerImageId"
                                    :src="getFileImageUrl(shelf.shelfClientBannerImageId)"
                                    alt=""
                                    loading="lazy"
                                    class="w-full object-cover" />
                                <div v-if="shelf.shelfTitle" class="flex items-center gap-3 px-4 py-3.5">
                                    <span class="h-5 w-1 shrink-0 rounded-full bg-primary" aria-hidden="true" />
                                    <h2 class="min-w-0 text-base font-semibold break-words" v-text="shelf.shelfTitle" />
                                </div>
                            </header>
                            <ItemGroup
                                v-if="shelf.listings.length > 0"
                                class="grid gap-3 p-3 sm:p-4"
                                style="grid-template-columns: repeat(auto-fill, minmax(min(180px, 100%), 1fr))">
                                <Item
                                    v-for="listing in shelf.listings"
                                    :key="listing.id"
                                    variant="outline"
                                    size="sm"
                                    class="rounded-lg bg-background/80 p-3 hover:border-ring/50 focus-within:border-ring/50"
                                    as-child>
                                    <div class="overflow-hidden">
                                        <ItemHeader>
                                            <img
                                                v-if="listing.imageUrl || listing.imageId"
                                                :src="listing.imageUrl || getFileImageUrl(listing.imageId)"
                                                :alt="listing.displayName"
                                                loading="lazy"
                                                class="aspect-square w-full cursor-pointer rounded-lg object-cover"
                                                @click="
                                                    showFullscreenImageDialog(
                                                        listing.imageUrl || getFileImageUrl(listing.imageId)
                                                    )
                                                " />
                                        </ItemHeader>
                                        <ItemContent class="min-w-0">
                                            <TooltipWrapper side="top" :content="listing.description">
                                                <ItemTitle class="truncate w-auto">{{ listing.displayName }}</ItemTitle>
                                            </TooltipWrapper>
                                            <ItemDescription class="line-clamp-1 text-xs">
                                                {{ listing.subtitle }}
                                            </ItemDescription>
                                            <ItemDescription class="line-clamp-1 text-xs">
                                                {{ formatListingPrice(listing) }}
                                            </ItemDescription>
                                            <Button
                                                size="sm"
                                                variant="outline"
                                                class="mt-1 w-full"
                                                :disabled="isListingOwned(listing) || !canPurchaseListing(listing)"
                                                @click="purchaseListing(listing)">
                                                <Spinner v-if="purchasingListingId === listing.id" />
                                                {{
                                                    isListingOwned(listing)
                                                        ? t('view.search.store.owned')
                                                        : t('view.search.store.buy')
                                                }}
                                            </Button>
                                        </ItemContent>
                                    </div>
                                </Item>
                            </ItemGroup>
                        </section>
                    </div>
                    <DataTableEmpty v-else type="nodata" />
                </div>
            </TabsContent>
            <TabsContent value="group" class="flex flex-col min-h-0 flex-1">
                <div class="flex-1 overflow-y-auto min-h-0" style="flex: 9">
                    <div v-if="isSearchGroupLoading" class="flex items-center justify-center h-full">
                        <Spinner class="text-2xl" />
                    </div>
                    <template v-else-if="searchGroupResults.length > 0">
                        <Item
                            v-for="group in searchGroupResults"
                            :key="group.id"
                            size="sm"
                            class="cursor-pointer gap-2 px-3 py-2 hover:bg-muted x-hover-list rounded-none"
                            @click="showGroupDialog(group.id)">
                            <ItemMedia variant="image">
                                <Avatar class="rounded-sm">
                                    <AvatarImage :src="getSmallThumbnailUrl(group.iconUrl)" loading="lazy" />
                                    <AvatarFallback>
                                        <Users class="size-5 text-muted-foreground" />
                                    </AvatarFallback>
                                </Avatar>
                            </ItemMedia>
                            <ItemContent class="min-w-0">
                                <ItemTitle class="truncate max-w-full">
                                    {{ group.name }}
                                    <span class="font-normal">({{ group.memberCount }})</span>
                                    <span class="text-muted-foreground font-mono text-xs font-normal">
                                        {{ group.shortCode }}.{{ group.discriminator }}
                                    </span>
                                </ItemTitle>
                                <ItemDescription class="truncate text-xs!">
                                    {{ group.description }}
                                </ItemDescription>
                            </ItemContent>
                        </Item>
                    </template>
                    <DataTableEmpty v-else type="nodata" />
                </div>
                <SearchPagination
                    :show="paginationConfig.show"
                    :prev-disabled="paginationConfig.prevDisabled"
                    :next-disabled="paginationConfig.nextDisabled"
                    @prev="paginationConfig.onPrev"
                    @next="paginationConfig.onNext" />
            </TabsContent>
        </Tabs>
        <AvatarProviderDialog v-model:isAvatarProviderDialogVisible="isAvatarProviderDialogVisible" />
    </div>
</template>

<script setup>
    import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
    import { RefreshCw, Search as SearchIcon, Settings, Trash2, User, Users } from 'lucide-vue-next';
    import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
    import { DataTableEmpty } from '@/components/ui/data-table';
    import { Spinner } from '@/components/ui/spinner';
    import { Skeleton } from '@/components/ui/skeleton';
    import AvatarProviderDialog from '../Settings/dialogs/AvatarProviderDialog.vue';
    import SearchPagination from './components/SearchPagination.vue';
    import WorldSearchCard from './components/WorldSearchCard.vue';
    import WorldTagFilter from './components/WorldTagFilter.vue';
    import {
        Item,
        ItemContent,
        ItemDescription,
        ItemGroup,
        ItemHeader,
        ItemMedia,
        ItemTitle
    } from '@/components/ui/item';
    import { computed, onUnmounted, ref, onActivated, watch } from 'vue';
    import { useInfiniteScroll, useMagicKeys, whenever } from '@vueuse/core';
    import { toast } from 'vue-sonner';
    import { Button } from '@/components/ui/button';
    import { Checkbox } from '@/components/ui/checkbox';
    import { InputGroupField } from '@/components/ui/input-group';
    import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
    import { storeToRefs } from 'pinia';
    import { useI18n } from 'vue-i18n';
    import {
        useAppearanceSettingsStore,
        useAvatarProviderStore,
        useGalleryStore,
        useNotificationStore,
        useSearchStore,
        useUserStore
    } from '../../stores';
    import { AppDebug } from '@/services/appConfig';
    import { commaNumber, convertFileUrlToImageUrl, languageClass, replaceBioSymbols } from '../../shared/utils';
    import { useUserDisplay } from '../../composables/useUserDisplay';
    import UserIdentityInline from '../../components/UserIdentityInline.vue';
    import { showAvatarDialog } from '../../coordinators/avatarCoordinator';
    import { showGroupDialog } from '../../coordinators/groupCoordinator';
    import { showUserDialog } from '../../coordinators/userCoordinator';
    import { showWorldDialog } from '../../coordinators/worldCoordinator';
    import { useSearchAvatar } from './composables/useSearchAvatar';
    import { useSearchWorld } from './composables/useSearchWorld';
    import { useSearchUser } from './composables/useSearchUser';
    import { useSearchGroup } from './composables/useSearchGroup';
    import { useSearchMarketplace } from './composables/useSearchMarketplace';
    import { useSearchStoreShelves } from './composables/useSearchStoreShelves';
    const { randomUserColours } = storeToRefs(useAppearanceSettingsStore());
    const { avatarRemoteDatabaseProviderList, avatarRemoteDatabaseProvider, isAvatarProviderDialogVisible } =
        storeToRefs(useAvatarProviderStore());
    const { setAvatarProvider } = useAvatarProviderStore();
    const { showFullscreenImageDialog } = useGalleryStore();

    const { searchText, searchUserResults } = storeToRefs(useSearchStore());
    const { clearSearch } = useSearchStore();
    const { currentUserCredits } = storeToRefs(useUserStore());
    const notificationStore = useNotificationStore();
    const { isFreeStoreItemsLoading } = storeToRefs(notificationStore);
    const { checkFreeStoreItems } = notificationStore;

    const { t } = useI18n();
    const { userImage } = useUserDisplay();

    const activeSearchTab = ref('user');

    // Keyboard shortcuts: Alt+Left (prev page) / Alt+Right (next page)
    const keys = useMagicKeys();
    const stopPrevWatch = whenever(keys['Alt+ArrowLeft'], () => {
        if (!paginationConfig.value.prevDisabled) {
            paginationConfig.value.onPrev();
        }
    });
    const stopNextWatch = whenever(keys['Alt+ArrowRight'], () => {
        if (!paginationConfig.value.nextDisabled) {
            paginationConfig.value.onNext();
        }
    });
    onUnmounted(() => {
        stopPrevWatch();
        stopNextWatch();
    });

    const searchPlaceholder = computed(() => {
        if (activeSearchTab.value === 'avatar') {
            return t('view.search.avatar.search_placeholder_avatar');
        }
        return t('view.search.search_placeholder');
    });

    const worldCategoryTranslationKeys = {
        hot: 'hot',
        'spotlight - pc': 'spotlight_pc',
        'spotlight - cross platform': 'spotlight_cross_platform',
        'community labs': 'community_labs',
        'active - cross platform': 'active_cross_platform',
        'active - my platform': 'active_my_platform',
        random: 'random',
        'avatar worlds': 'avatar_worlds',
        games: 'games',
        'updated recently': 'updated_recently',
        new: 'new',
        recent: 'recent',
        mine: 'mine',
        classics: 'classics'
    };

    function localizedWorldCategoryName(row) {
        const normalizedName = row.name
            ?.trim()
            .toLocaleLowerCase()
            .replace(/[–—]/g, '-')
            .replace(/\s+/g, ' ');
        const translationKey = worldCategoryTranslationKeys[normalizedName];
        return translationKey ? t(`view.search.world.categories.${translationKey}`) : row.name;
    }

    const {
        searchUserParams,
        searchUserByBio,
        searchUserSortByLastLoggedIn,
        isSearchUserLoading,
        searchUser,
        handleMoreSearchUser,
        clearUserSearch
    } = useSearchUser();

    const {
        searchAvatarPageNum,
        searchAvatarResults,
        searchAvatarPage,
        isSearchAvatarLoading,
        searchAvatar,
        moreSearchAvatar,
        clearAvatarSearch
    } = useSearchAvatar();

    const {
        searchWorldText,
        searchWorldLabs,
        searchWorldTags,
        searchWorldSort,
        searchWorldPlatform,
        searchWorldParams,
        searchWorldCategoryIndex,
        searchWorldResults,
        isSearchWorldLoading,
        hasMoreWorldResults,
        searchWorldError,
        worldSearchVersion,
        worldCategories,
        selectedWorldCategory,
        worldCategoryIncludesLabs,
        searchSorts,
        platforms,
        submitWorldSearch,
        refreshWorldSearch,
        moreSearchWorld,
        retryWorldSearch,
        handleSearchWorldCategorySelect,
        clearWorldSearch
    } = useSearchWorld();

    const hasWorldSearch = computed(() => Boolean(searchWorldParams.value.n || searchWorldParams.value.worldId));
    const worldResultHeading = computed(() => {
        if (selectedWorldCategory.value) return localizedWorldCategoryName(selectedWorldCategory.value);
        if (searchWorldParams.value.worldId) return t('view.search.world.exact_lookup');
        return searchWorldParams.value.search || t('view.search.world.results');
    });
    const worldResultsScrollContainer = ref(null);
    const { reset: resetWorldScroll } = useInfiniteScroll(worldResultsScrollContainer, moreSearchWorld, {
        distance: 320,
        canLoadMore: () =>
            activeSearchTab.value === 'world' &&
            hasMoreWorldResults.value &&
            !isSearchWorldLoading.value &&
            !searchWorldError.value
    });
    watch(
        worldSearchVersion,
        () => {
            if (worldResultsScrollContainer.value) worldResultsScrollContainer.value.scrollTop = 0;
            resetWorldScroll();
        },
        { flush: 'post' }
    );

    const {
        searchGroupParams,
        searchGroupResults,
        isSearchGroupLoading,
        searchGroup,
        moreSearchGroup,
        clearGroupSearch
    } = useSearchGroup();

    const {
        searchMarketplaceParams,
        searchMarketplaceResults,
        searchMarketplaceHasNext,
        isSearchMarketplaceLoading,
        searchMarketplace,
        moreSearchMarketplace,
        clearMarketplaceSearch
    } = useSearchMarketplace();

    const {
        filteredStoreShelves,
        isStoreShelvesLoading,
        purchasingListingId,
        isPrimaryAccount,
        getStoreShelves,
        isListingOwned,
        canPurchaseListing,
        purchaseListing
    } = useSearchStoreShelves();

    watch(activeSearchTab, (tab) => {
        if (tab === 'store') {
            getStoreShelves();
        }
    });

    onActivated(() => {
        if (activeSearchTab.value === 'store') {
            getStoreShelves();
        }
    });

    const pageSize = 60;
    const paginationConfig = computed(() => {
        switch (activeSearchTab.value) {
            case 'user':
                return {
                    show: searchUserResults.value.length > 0 && !isSearchUserLoading.value,
                    prevDisabled: !searchUserParams.value.offset,
                    nextDisabled: searchUserResults.value.length < pageSize,
                    onPrev: () => handleMoreSearchUser(-1),
                    onNext: () => handleMoreSearchUser(1)
                };
            case 'world':
                return {
                    show: false,
                    prevDisabled: true,
                    nextDisabled: !hasMoreWorldResults.value || isSearchWorldLoading.value,
                    onPrev: () => {},
                    onNext: moreSearchWorld
                };
            case 'avatar':
                return {
                    show: searchAvatarPage.value.length > 0 && !isSearchAvatarLoading.value,
                    prevDisabled: !searchAvatarPageNum.value,
                    nextDisabled:
                        searchAvatarResults.value.length < 10 ||
                        (searchAvatarPageNum.value + 1) * 10 >= searchAvatarResults.value.length,
                    onPrev: () => moreSearchAvatar(-1),
                    onNext: () => moreSearchAvatar(1)
                };
            case 'marketplace':
                return {
                    show: searchMarketplaceResults.value.length > 0 && !isSearchMarketplaceLoading.value,
                    prevDisabled: !searchMarketplaceParams.value.offset,
                    nextDisabled: !searchMarketplaceHasNext.value,
                    onPrev: () => moreSearchMarketplace(-1),
                    onNext: () => moreSearchMarketplace(1)
                };
            case 'group':
                return {
                    show: searchGroupResults.value.length > 0 && !isSearchGroupLoading.value,
                    prevDisabled: !searchGroupParams.value.offset,
                    nextDisabled: searchGroupResults.value.length < pageSize,
                    onPrev: () => moreSearchGroup(-1),
                    onNext: () => moreSearchGroup(1)
                };
            default:
                return { show: false, prevDisabled: true, nextDisabled: true, onPrev: () => {}, onNext: () => {} };
        }
    });

    function getSmallThumbnailUrl(url) {
        return convertFileUrlToImageUrl(url);
    }

    /**
     *
     */
    function formatMarketplacePrice(avatar) {
        const prices = (avatar.publishedListings ?? [])
            .map((listing) => listing.priceTokens)
            .filter((price) => typeof price === 'number');
        const lowestPrice = prices.length ? Math.min(...prices) : avatar.lowestPrice;
        const highestPrice = prices.length ? Math.max(...prices) : avatar.highestPrice;
        if (lowestPrice == null) {
            return '';
        }
        if (highestPrice == null || highestPrice === lowestPrice) {
            return `${commaNumber(lowestPrice)}V`;
        }
        return `${commaNumber(lowestPrice)}V – ${commaNumber(highestPrice)}V`;
    }

    function getFileImageUrl(fileId) {
        return `${AppDebug.endpointDomain}/file/${fileId}/1/`;
    }

    function formatListingPrice(listing) {
        if (!listing.priceTokens) {
            return t('view.search.store.free');
        }
        const price = `${commaNumber(listing.priceTokens)}V`;
        if (listing.vrcPlusDiscountPrice == null || listing.vrcPlusDiscountPrice === listing.priceTokens) {
            return price;
        }
        const vrcPlusPrice = t('view.search.store.vrc_plus_price', {
            price: `${commaNumber(listing.vrcPlusDiscountPrice)}V`
        });
        return `${price} · ${vrcPlusPrice}`;
    }

    function handleClearSearch() {
        clearUserSearch();
        clearWorldSearch();
        clearAvatarSearch();
        clearGroupSearch();
        clearMarketplaceSearch();
        clearSearch();
    }

    /**
     *
     * @param text
     */
    function updateSearchText(text) {
        searchText.value = text;
    }

    /**
     *
     */
    function search() {
        if (activeSearchTab.value === 'avatar' && (!searchText.value || searchText.value.length < 3)) {
            toast.warning(t('view.search.avatar.min_chars_warning'));
            return;
        }
        switch (activeSearchTab.value) {
            case 'user':
                searchUser();
                break;
            case 'world':
                submitWorldSearch();
                break;
            case 'avatar':
                searchAvatar();
                break;
            case 'marketplace':
                searchMarketplace();
                break;
            case 'group':
                searchGroup();
                break;
        }
    }
</script>
