<template>
    <Dialog v-model:open="newInstanceDialog.visible">
        <DialogContent
            class="new-instance-dialog grid-rows-[auto_minmax(0,1fr)_auto] gap-3 overflow-hidden p-4"
            :class="verticalLayout ? 'sm:max-w-2xl sm:p-5' : 'sm:max-w-[62rem]'">
            <DialogHeader class="flex-row flex-wrap items-center justify-between gap-3 pr-10 text-left">
                <DialogTitle class="text-xl tracking-tight">{{ t('dialog.new_instance.header') }}</DialogTitle>
                <DialogDescription class="sr-only">{{ t('dialog.new_instance.header') }}</DialogDescription>
                <div class="flex items-center gap-2">
                    <Label class="cursor-pointer text-muted-foreground" :for="optionId + '-vertical-layout'">{{
                        t('dialog.new_instance.vertical_layout')
                    }}</Label>
                    <Switch
                        :id="optionId + '-vertical-layout'"
                        :model-value="verticalLayout"
                        @update:modelValue="setVerticalLayout" />
                </div>
            </DialogHeader>
            <TabsUnderline
                v-model="newInstanceDialog.selectedTab"
                :items="newInstanceTabs"
                :unmount-on-hide="false"
                class="new-instance-tabs"
                fill
                @update:modelValue="newInstanceTabClick">
                <template #Normal>
                    <FieldGroup class="new-instance-fields" :class="{ 'new-instance-fields-vertical': verticalLayout }">
                        <div class="new-instance-row new-instance-access">
                            <Field>
                                <FieldLabel>{{ t('dialog.new_instance.access_type') }}</FieldLabel>
                                <FieldContent>
                                    <ToggleGroup
                                        type="single"
                                        :spacing="1"
                                        :aria-label="t('dialog.new_instance.access_type')"
                                        required
                                        variant="outline"
                                        size="sm"
                                        :model-value="newInstanceDialog.accessType"
                                        @update:model-value="
                                            (value) => {
                                                newInstanceDialog.accessType = value;
                                                buildInstance();
                                            }
                                        ">
                                        <ToggleGroupItem
                                            v-for="option in accessOptions"
                                            :key="option.value"
                                            :value="option.value"
                                            class="gap-1">
                                            <component :is="option.icon" class="size-3.5" aria-hidden="true" />
                                            {{ t(option.label) }}
                                        </ToggleGroupItem>
                                    </ToggleGroup>
                                </FieldContent>
                            </Field>
                            <Field>
                                <FieldLabel>{{ t('dialog.new_instance.region') }}</FieldLabel>
                                <FieldContent>
                                    <ToggleGroup
                                        type="single"
                                        :spacing="1"
                                        :aria-label="t('dialog.new_instance.region')"
                                        required
                                        variant="outline"
                                        size="sm"
                                        :model-value="newInstanceDialog.region"
                                        @update:model-value="
                                            (value) => {
                                                newInstanceDialog.region = value;
                                                buildInstance();
                                            }
                                        ">
                                        <ToggleGroupItem
                                            v-for="option in regionOptions"
                                            :key="option.value"
                                            :value="option.value"
                                            class="gap-1">
                                            <span class="flags" :class="option.flag" aria-hidden="true" />
                                            {{ t(option.label) }}
                                        </ToggleGroupItem>
                                    </ToggleGroup>
                                </FieldContent>
                            </Field>
                            <Field v-if="newInstanceDialog.accessType === 'group'">
                                <FieldLabel>{{ t('dialog.new_instance.group_id') }}</FieldLabel>
                                <FieldContent>
                                    <VirtualCombobox
                                        v-model="newInstanceDialog.groupId"
                                        :groups="normalGroupPickerGroups"
                                        :placeholder="t('dialog.new_instance.group_placeholder')"
                                        :search-placeholder="t('dialog.new_instance.group_placeholder')"
                                        :clearable="true"
                                        :close-on-select="true"
                                        :deselect-on-reselect="true"
                                        @change="buildInstance">
                                        <template #item="{ item, selected }">
                                            <div class="flex w-full items-center p-1.5 text-[13px]">
                                                <div class="relative inline-block flex-none size-9 mr-2.5">
                                                    <img
                                                        class="size-full rounded-full object-cover"
                                                        :src="item.iconUrl"
                                                        loading="lazy" />
                                                </div>
                                                <div class="flex-1 overflow-hidden">
                                                    <span
                                                        class="block truncate font-medium leading-[18px]"
                                                        v-text="item.label"></span>
                                                </div>
                                                <CheckIcon
                                                    :class="[
                                                        'ml-auto size-4',
                                                        selected ? 'opacity-100' : 'opacity-0'
                                                    ]" />
                                            </div>
                                        </template>
                                    </VirtualCombobox>
                                </FieldContent>
                            </Field>
                            <Field v-if="newInstanceDialog.accessType === 'group'">
                                <FieldLabel>{{ t('dialog.new_instance.group_access_type') }}</FieldLabel>
                                <FieldContent>
                                    <ToggleGroup
                                        type="single"
                                        :spacing="1"
                                        :aria-label="t('dialog.new_instance.group_access_type')"
                                        required
                                        variant="outline"
                                        size="sm"
                                        :model-value="newInstanceDialog.groupAccessType"
                                        @update:model-value="
                                            (value) => {
                                                newInstanceDialog.groupAccessType = value;
                                                buildInstance();
                                            }
                                        ">
                                        <ToggleGroupItem
                                            value="members"
                                            :disabled="
                                                !hasGroupPermission(
                                                    newInstanceDialog.groupRef,
                                                    'group-instance-open-create'
                                                )
                                            "
                                            >{{ t('dialog.new_instance.group_access_type_members') }}</ToggleGroupItem
                                        >
                                        <ToggleGroupItem
                                            value="plus"
                                            :disabled="
                                                !hasGroupPermission(
                                                    newInstanceDialog.groupRef,
                                                    'group-instance-plus-create'
                                                )
                                            "
                                            >{{ t('dialog.new_instance.group_access_type_plus') }}</ToggleGroupItem
                                        >
                                        <ToggleGroupItem
                                            value="public"
                                            :disabled="
                                                !hasGroupPermission(
                                                    newInstanceDialog.groupRef,
                                                    'group-instance-public-create'
                                                ) || newInstanceDialog.groupRef.privacy === 'private'
                                            "
                                            >{{ t('dialog.new_instance.group_access_type_public') }}</ToggleGroupItem
                                        >
                                    </ToggleGroup>
                                </FieldContent>
                            </Field>
                            <Field
                                v-if="
                                    newInstanceDialog.accessType === 'group' &&
                                    newInstanceDialog.groupAccessType === 'members'
                                "
                                class="items-start">
                                <FieldLabel>{{ t('dialog.new_instance.roles') }}</FieldLabel>
                                <FieldContent>
                                    <Select
                                        multiple
                                        :model-value="
                                            Array.isArray(newInstanceDialog.roleIds) ? newInstanceDialog.roleIds : []
                                        "
                                        @update:modelValue="handleRoleIdsChange">
                                        <SelectTrigger size="sm" class="w-full">
                                            <SelectValue>
                                                <span class="truncate">
                                                    {{
                                                        selectedRoleSummary || t('dialog.new_instance.role_placeholder')
                                                    }}
                                                </span>
                                            </SelectValue>
                                        </SelectTrigger>
                                        <SelectContent>
                                            <SelectGroup>
                                                <SelectItem
                                                    v-for="role in newInstanceDialog.selectedGroupRoles"
                                                    :key="role.id"
                                                    :value="role.id">
                                                    {{ role.name }}
                                                </SelectItem>
                                            </SelectGroup>
                                        </SelectContent>
                                    </Select>
                                </FieldContent>
                            </Field>
                            <div
                                class="new-instance-options"
                                v-if="newInstanceDialog.accessType === 'group' || canAgeGate">
                                <Field
                                    v-if="newInstanceDialog.accessType === 'group'"
                                    orientation="horizontal"
                                    class="new-instance-option">
                                    <Checkbox
                                        :id="optionId + '-normal-queueEnabled'"
                                        v-model="newInstanceDialog.queueEnabled"
                                        @update:modelValue="buildInstance" />
                                    <FieldLabel :for="optionId + '-normal-queueEnabled'">{{
                                        t('dialog.new_instance.queueEnabled')
                                    }}</FieldLabel>
                                </Field>
                                <Field v-if="canAgeGate" orientation="horizontal" class="new-instance-option">
                                    <Checkbox
                                        :id="optionId + '-normal-ageGate'"
                                        v-model="newInstanceDialog.ageGate"
                                        @update:modelValue="buildInstance" />
                                    <FieldLabel :for="optionId + '-normal-ageGate'">{{
                                        t('dialog.new_instance.ageGate')
                                    }}</FieldLabel>
                                </Field>
                            </div>
                        </div>
                        <div class="new-instance-row new-instance-details">
                            <div class="new-instance-text-fields">
                                <Field>
                                    <FieldLabel>{{ t('dialog.new_instance.display_name') }}</FieldLabel>
                                    <FieldContent>
                                        <InputGroupField
                                            v-model="newInstanceDialog.displayName"
                                            size="sm"
                                            :maxlength="128"
                                            show-count
                                            @click="$event.target.tagName === 'INPUT' && $event.target.select()"
                                            @change="buildInstance" />
                                    </FieldContent>
                                </Field>
                                <Field class="new-instance-description-field">
                                    <FieldLabel>{{ t('dialog.new_instance.description') }}</FieldLabel>
                                    <FieldContent>
                                        <InputGroupTextareaField
                                            v-model="newInstanceDialog.description"
                                            :rows="3"
                                            :maxlength="256"
                                            show-count
                                            @change="buildInstance" />
                                    </FieldContent>
                                </Field>
                            </div>
                            <div class="new-instance-meta-grid">
                                <Field>
                                    <FieldLabel>{{ t('dialog.new_instance.category') }}</FieldLabel>
                                    <FieldContent>
                                        <Select
                                            :model-value="newInstanceDialog.categoryId || 'none'"
                                            @update:modelValue="handleCategoryIdChange">
                                            <SelectTrigger size="sm" class="w-full">
                                                <SelectValue>
                                                    <span class="truncate">{{
                                                        selectedCategoryName || t('dialog.new_instance.none')
                                                    }}</span>
                                                </SelectValue>
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectGroup>
                                                    <SelectItem value="none">{{
                                                        t('dialog.new_instance.none')
                                                    }}</SelectItem>
                                                    <SelectItem
                                                        v-for="category in instanceCategories"
                                                        :key="category.id"
                                                        :value="category.id">
                                                        <i
                                                            v-if="instanceCategoryIcons[category.iconUrl]"
                                                            :class="instanceCategoryIcons[category.iconUrl]" />
                                                        {{ category.name }}
                                                    </SelectItem>
                                                </SelectGroup>
                                            </SelectContent>
                                        </Select>
                                    </FieldContent>
                                </Field>
                                <Field>
                                    <FieldLabel>{{ t('dialog.new_instance.vibes') }}</FieldLabel>
                                    <FieldContent>
                                        <Select
                                            multiple
                                            :model-value="newInstanceDialog.vibeIds"
                                            @update:modelValue="handleVibeIdsChange">
                                            <SelectTrigger size="sm" class="w-full">
                                                <SelectValue>
                                                    <span class="truncate">{{
                                                        selectedVibeSummary || t('dialog.new_instance.none')
                                                    }}</span>
                                                </SelectValue>
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectGroup>
                                                    <SelectItem
                                                        v-for="vibe in instanceVibes"
                                                        :key="vibe.id"
                                                        :value="vibe.id">
                                                        {{ vibe.title }}
                                                    </SelectItem>
                                                </SelectGroup>
                                            </SelectContent>
                                        </Select>
                                    </FieldContent>
                                </Field>
                                <Field>
                                    <FieldLabel>{{ t('dialog.new_instance.languages') }}</FieldLabel>
                                    <FieldContent>
                                        <Select
                                            multiple
                                            :model-value="newInstanceDialog.languages"
                                            @update:modelValue="handleLanguagesChange">
                                            <SelectTrigger size="sm" class="w-full">
                                                <SelectValue>
                                                    <span class="truncate">{{
                                                        selectedLanguageSummary || t('dialog.group_edit.no_language')
                                                    }}</span>
                                                </SelectValue>
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectGroup>
                                                    <SelectItem
                                                        v-for="language in languageOptions"
                                                        :key="language.value"
                                                        :value="language.value">
                                                        {{ language.label }}
                                                    </SelectItem>
                                                </SelectGroup>
                                            </SelectContent>
                                        </Select>
                                    </FieldContent>
                                </Field>
                                <Field>
                                    <FieldLabel>{{ t('dialog.new_instance.minimum_avatar_performance') }}</FieldLabel>
                                    <FieldContent>
                                        <Select
                                            v-model="newInstanceDialog.minimumAvatarPerformance"
                                            @change="buildInstance">
                                            <SelectTrigger size="sm" class="w-full">
                                                <SelectValue>
                                                    <span>
                                                        {{
                                                            newInstanceDialog.minimumAvatarPerformance ||
                                                            t('dialog.avatar.tags.performanceRating.None')
                                                        }}
                                                    </span>
                                                </SelectValue>
                                            </SelectTrigger>
                                            <SelectContent>
                                                <SelectGroup>
                                                    <SelectItem value="None">{{
                                                        t('dialog.avatar.tags.performanceRating.None')
                                                    }}</SelectItem>
                                                    <SelectItem value="Poor">{{
                                                        t('dialog.avatar.tags.performanceRating.Poor')
                                                    }}</SelectItem>
                                                    <SelectItem value="Medium">{{
                                                        t('dialog.avatar.tags.performanceRating.Medium')
                                                    }}</SelectItem>
                                                    <SelectItem value="Good">{{
                                                        t('dialog.avatar.tags.performanceRating.Good')
                                                    }}</SelectItem>
                                                </SelectGroup>
                                            </SelectContent>
                                        </Select>
                                    </FieldContent>
                                </Field>
                            </div>
                            <div class="new-instance-results" v-if="newInstanceDialog.instanceCreated">
                                <Field>
                                    <FieldLabel>{{ t('dialog.new_instance.location') }}</FieldLabel>
                                    <FieldContent>
                                        <InputGroupField
                                            v-model="newInstanceDialog.location"
                                            size="sm"
                                            readonly
                                            @click="$event.target.tagName === 'INPUT' && $event.target.select()" />
                                    </FieldContent>
                                </Field>
                                <Field>
                                    <FieldLabel>{{ t('dialog.new_instance.url') }}</FieldLabel>
                                    <FieldContent>
                                        <InputGroupField v-model="newInstanceDialog.url" size="sm" readonly />
                                    </FieldContent>
                                </Field>
                            </div>
                        </div>
                    </FieldGroup>
                </template>
                <template #Legacy>
                    <FieldGroup class="new-instance-fields" :class="{ 'new-instance-fields-vertical': verticalLayout }">
                        <div class="new-instance-row new-instance-access">
                            <Field>
                                <FieldLabel>{{ t('dialog.new_instance.access_type') }}</FieldLabel>
                                <FieldContent>
                                    <ToggleGroup
                                        type="single"
                                        :spacing="1"
                                        :aria-label="t('dialog.new_instance.access_type')"
                                        required
                                        variant="outline"
                                        size="sm"
                                        :model-value="newInstanceDialog.accessType"
                                        @update:model-value="
                                            (value) => {
                                                newInstanceDialog.accessType = value;
                                                buildLegacyInstance();
                                            }
                                        ">
                                        <ToggleGroupItem
                                            v-for="option in accessOptions"
                                            :key="option.value"
                                            :value="option.value"
                                            class="gap-1">
                                            <component :is="option.icon" class="size-3.5" aria-hidden="true" />
                                            {{ t(option.label) }}
                                        </ToggleGroupItem>
                                    </ToggleGroup>
                                </FieldContent>
                            </Field>
                            <Field>
                                <FieldLabel>{{ t('dialog.new_instance.region') }}</FieldLabel>
                                <FieldContent>
                                    <ToggleGroup
                                        type="single"
                                        :spacing="1"
                                        :aria-label="t('dialog.new_instance.region')"
                                        required
                                        variant="outline"
                                        size="sm"
                                        :model-value="newInstanceDialog.region"
                                        @update:model-value="
                                            (value) => {
                                                newInstanceDialog.region = value;
                                                buildLegacyInstance();
                                            }
                                        ">
                                        <ToggleGroupItem
                                            v-for="option in regionOptions"
                                            :key="option.value"
                                            :value="option.value"
                                            class="gap-1">
                                            <span class="flags" :class="option.flag" aria-hidden="true" />
                                            {{ t(option.label) }}
                                        </ToggleGroupItem>
                                    </ToggleGroup>
                                </FieldContent>
                            </Field>
                            <Field v-if="newInstanceDialog.accessType === 'group'">
                                <FieldLabel>{{ t('dialog.new_instance.group_id') }}</FieldLabel>
                                <FieldContent>
                                    <VirtualCombobox
                                        v-model="newInstanceDialog.groupId"
                                        :groups="legacyGroupPickerGroups"
                                        :placeholder="t('dialog.new_instance.group_placeholder')"
                                        :search-placeholder="t('dialog.new_instance.group_placeholder')"
                                        :clearable="true"
                                        :close-on-select="true"
                                        :deselect-on-reselect="true"
                                        @change="buildLegacyInstance">
                                        <template #item="{ item, selected }">
                                            <div class="flex w-full items-center p-1.5 text-[13px]">
                                                <div class="relative inline-block flex-none size-9 mr-2.5">
                                                    <img
                                                        class="size-full rounded-full object-cover"
                                                        :src="item.iconUrl"
                                                        loading="lazy" />
                                                </div>
                                                <div class="flex-1 overflow-hidden">
                                                    <span
                                                        class="block truncate font-medium leading-[18px]"
                                                        v-text="item.label"></span>
                                                </div>
                                                <CheckIcon
                                                    :class="[
                                                        'ml-auto size-4',
                                                        selected ? 'opacity-100' : 'opacity-0'
                                                    ]" />
                                            </div>
                                        </template>
                                    </VirtualCombobox>
                                </FieldContent>
                            </Field>
                            <Field v-if="newInstanceDialog.accessType === 'group'">
                                <FieldLabel>{{ t('dialog.new_instance.group_access_type') }}</FieldLabel>
                                <FieldContent>
                                    <ToggleGroup
                                        type="single"
                                        :spacing="1"
                                        :aria-label="t('dialog.new_instance.group_access_type')"
                                        required
                                        variant="outline"
                                        size="sm"
                                        :model-value="newInstanceDialog.groupAccessType"
                                        @update:model-value="
                                            (value) => {
                                                newInstanceDialog.groupAccessType = value;
                                                buildLegacyInstance();
                                            }
                                        ">
                                        <ToggleGroupItem value="members">{{
                                            t('dialog.new_instance.group_access_type_members')
                                        }}</ToggleGroupItem>
                                        <ToggleGroupItem value="plus">{{
                                            t('dialog.new_instance.group_access_type_plus')
                                        }}</ToggleGroupItem>
                                        <ToggleGroupItem value="public">{{
                                            t('dialog.new_instance.group_access_type_public')
                                        }}</ToggleGroupItem>
                                    </ToggleGroup>
                                </FieldContent>
                            </Field>
                            <Field
                                v-if="
                                    newInstanceDialog.selectedTab === 'Legacy' &&
                                    newInstanceDialog.accessType !== 'public' &&
                                    newInstanceDialog.accessType !== 'group'
                                "
                                class="items-start">
                                <FieldLabel>{{ t('dialog.new_instance.instance_creator') }}</FieldLabel>
                                <FieldContent>
                                    <VirtualCombobox
                                        v-model="newInstanceDialog.legacyUserId"
                                        :groups="creatorPickerGroups"
                                        :placeholder="t('dialog.new_instance.instance_creator_placeholder')"
                                        :search-placeholder="t('dialog.new_instance.instance_creator_placeholder')"
                                        :clearable="true"
                                        :close-on-select="true"
                                        :deselect-on-reselect="true"
                                        @change="buildLegacyInstance">
                                        <template #item="{ item, selected }">
                                            <div class="flex w-full items-center p-1.5 text-[13px]">
                                                <template v-if="item.user">
                                                    <div
                                                        class="relative inline-block flex-none size-9 mr-2.5"
                                                        :class="userStatusClass(item.user)">
                                                        <img
                                                            class="size-full rounded-full object-cover"
                                                            :src="userImage(item.user)"
                                                            loading="lazy" />
                                                    </div>
                                                    <div class="flex-1 overflow-hidden">
                                                        <span
                                                            class="block truncate font-medium leading-[18px]"
                                                            :style="{ color: item.user.$userColour }"
                                                            v-text="item.user.displayName"></span>
                                                    </div>
                                                </template>
                                                <template v-else>
                                                    <span v-text="item.label"></span>
                                                </template>

                                                <CheckIcon
                                                    :class="[
                                                        'ml-auto size-4',
                                                        selected ? 'opacity-100' : 'opacity-0'
                                                    ]" />
                                            </div>
                                        </template>
                                    </VirtualCombobox>
                                </FieldContent>
                            </Field>
                            <div class="new-instance-options" v-if="newInstanceDialog.accessType === 'group'">
                                <Field
                                    v-if="newInstanceDialog.accessType === 'group'"
                                    orientation="horizontal"
                                    class="new-instance-option">
                                    <Checkbox
                                        :id="optionId + '-legacy-ageGate'"
                                        v-model="newInstanceDialog.ageGate"
                                        @update:modelValue="buildInstance" />
                                    <FieldLabel :for="optionId + '-legacy-ageGate'">{{
                                        t('dialog.new_instance.ageGate')
                                    }}</FieldLabel>
                                </Field>
                            </div>
                        </div>
                        <div class="new-instance-row new-instance-details">
                            <Field>
                                <FieldLabel>{{ t('dialog.new_instance.world_id') }}</FieldLabel>
                                <FieldContent>
                                    <InputGroupField
                                        v-model="newInstanceDialog.worldId"
                                        size="sm"
                                        @click="$event.target.tagName === 'INPUT' && $event.target.select()"
                                        @change="buildLegacyInstance" />
                                </FieldContent>
                            </Field>
                            <Field>
                                <FieldLabel>{{ t('dialog.new_instance.instance_id') }}</FieldLabel>
                                <FieldContent>
                                    <InputGroupField
                                        v-model="newInstanceDialog.instanceName"
                                        :placeholder="t('dialog.new_instance.instance_id_placeholder')"
                                        size="sm"
                                        @change="buildLegacyInstance" />
                                </FieldContent>
                            </Field>
                            <Field>
                                <FieldLabel>{{ t('dialog.new_instance.location') }}</FieldLabel>
                                <FieldContent>
                                    <InputGroupField
                                        v-model="newInstanceDialog.location"
                                        size="sm"
                                        readonly
                                        @click="$event.target.tagName === 'INPUT' && $event.target.select()" />
                                </FieldContent>
                            </Field>
                            <Field>
                                <FieldLabel>{{ t('dialog.new_instance.url') }}</FieldLabel>
                                <FieldContent>
                                    <InputGroupField v-model="newInstanceDialog.url" size="sm" readonly />
                                </FieldContent>
                            </Field>
                        </div>
                    </FieldGroup>
                </template>
            </TabsUnderline>
            <DialogFooter class="new-instance-footer" v-if="newInstanceDialog.selectedTab === 'Normal'">
                <template v-if="newInstanceDialog.instanceCreated">
                    <Button variant="outline" @click="copyInstanceUrl(newInstanceDialog.location)">{{
                        t('dialog.new_instance.copy_url')
                    }}</Button>
                    <Button variant="outline" @click="selfInvite(newInstanceDialog.location)">{{
                        t('dialog.new_instance.self_invite')
                    }}</Button>
                    <Button
                        variant="outline"
                        :disabled="
                            (newInstanceDialog.accessType === 'friends' || newInstanceDialog.accessType === 'invite') &&
                            newInstanceDialog.userId !== currentUser.id
                        "
                        @click="showInviteDialog(newInstanceDialog.location)"
                        >{{ t('dialog.new_instance.invite') }}</Button
                    >
                    <Button @click="showLaunchDialog(newInstanceDialog.location, newInstanceDialog.shortName)">{{
                        t('dialog.new_instance.launch')
                    }}</Button>
                </template>
                <template v-else>
                    <Button @click="handleCreateNewInstance">{{ t('dialog.new_instance.create_instance') }}</Button>
                </template>
            </DialogFooter>
            <DialogFooter class="new-instance-footer" v-else-if="newInstanceDialog.selectedTab === 'Legacy'">
                <Button variant="outline" @click="copyInstanceUrl(newInstanceDialog.location)">{{
                    t('dialog.new_instance.copy_url')
                }}</Button>
                <Button variant="outline" @click="selfInvite(newInstanceDialog.location)">{{
                    t('dialog.new_instance.self_invite')
                }}</Button>
                <Button
                    variant="outline"
                    :disabled="
                        (newInstanceDialog.accessType === 'friends' || newInstanceDialog.accessType === 'invite') &&
                        newInstanceDialog.legacyUserId !== currentUser.id
                    "
                    @click="showInviteDialog(newInstanceDialog.location)"
                    >{{ t('dialog.new_instance.invite') }}</Button
                >
                <Button @click="showLaunchDialog(newInstanceDialog.location, newInstanceDialog.shortName)">{{
                    t('dialog.new_instance.launch')
                }}</Button>
            </DialogFooter>
        </DialogContent>

        <InviteDialog :invite-dialog="inviteDialog" @closeInviteDialog="closeInviteDialog" />
    </Dialog>
</template>

<script setup>
    import {
        Dialog,
        DialogContent,
        DialogDescription,
        DialogFooter,
        DialogHeader,
        DialogTitle
    } from '@/components/ui/dialog';
    import { Field, FieldContent, FieldGroup, FieldLabel } from '@/components/ui/field';
    import { computed, ref, toRef, useId } from 'vue';
    import { Button } from '@/components/ui/button';
    import { Check as CheckIcon, Globe, Mail, MailPlus, UserRound, UserRoundPlus, UsersRound } from 'lucide-vue-next';
    import { Checkbox } from '@/components/ui/checkbox';
    import { InputGroupField, InputGroupTextareaField } from '@/components/ui/input-group';
    import { Label } from '@/components/ui/label';
    import { Switch } from '@/components/ui/switch';
    import { TabsUnderline } from '@/components/ui/tabs';
    import { storeToRefs } from 'pinia';
    import { toast } from 'vue-sonner';
    import { useI18n } from 'vue-i18n';
    import {
        copyToClipboard,
        getLaunchURL,
        hasGroupPermission,
        isRealInstance,
        parseLocation
    } from '../../../shared/utils';
    import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from '../../ui/select';
    import { useFriendStore, useGroupStore, useLaunchStore, useUserStore } from '../../../stores';
    import { ToggleGroup, ToggleGroupItem } from '../../ui/toggle-group';
    import { instanceRequest, queryRequest } from '../../../api';
    import { VirtualCombobox } from '../../ui/virtual-combobox';
    import { useNewInstanceBuilder } from './useNewInstanceBuilder';
    import { instanceCategoryIcons } from '../../../shared/constants';
    import InviteDialog from '../InviteDialog/InviteDialog.vue';
    import { useUserDisplay } from '../../../composables/useUserDisplay';
    const { userImage, userStatusClass } = useUserDisplay();

    const props = defineProps({
        newInstanceDialogLocationTag: {
            type: String,
            required: true
        }
    });
    const newInstanceTabs = computed(() => [
        { value: 'Normal', label: t('dialog.new_instance.normal') },
        { value: 'Legacy', label: t('dialog.new_instance.legacy') }
    ]);

    const { t } = useI18n();
    const optionId = useId();
    const accessOptions = [
        { value: 'public', label: 'dialog.new_instance.access_type_public', icon: Globe },
        { value: 'group', label: 'dialog.new_instance.access_type_group', icon: UsersRound },
        { value: 'friends+', label: 'dialog.new_instance.access_type_friend_plus', icon: UserRoundPlus },
        { value: 'friends', label: 'dialog.new_instance.access_type_friend', icon: UserRound },
        { value: 'invite+', label: 'dialog.new_instance.access_type_invite_plus', icon: MailPlus },
        { value: 'invite', label: 'dialog.new_instance.access_type_invite', icon: Mail }
    ];
    const regionOptions = [
        { value: 'US West', label: 'dialog.new_instance.region_usw', flag: 'usw' },
        { value: 'US East', label: 'dialog.new_instance.region_use', flag: 'use' },
        { value: 'Europe', label: 'dialog.new_instance.region_eu', flag: 'eu' },
        { value: 'Japan', label: 'dialog.new_instance.region_jp', flag: 'jp' }
    ];

    const { vipFriends, onlineFriends, activeFriends, offlineFriends } = storeToRefs(useFriendStore());
    const { currentUserGroups } = storeToRefs(useGroupStore());
    const { showLaunchDialog } = useLaunchStore();
    const { currentUser, subsetOfLanguages } = storeToRefs(useUserStore());

    const {
        newInstanceDialog,
        buildInstance,
        buildLegacyInstance,
        updateNewInstanceDialog,
        handleCreateNewInstance,
        newInstanceTabClick,
        verticalLayout,
        setVerticalLayout,
        handleRoleIdsChange,
        handleLanguagesChange,
        handleVibeIdsChange,
        handleCategoryIdChange,
        instanceCategories,
        instanceVibes
    } = useNewInstanceBuilder(toRef(props, 'newInstanceDialogLocationTag'));

    const canAgeGate = computed(() => {
        if (newInstanceDialog.value.accessType === 'group') {
            return hasGroupPermission(newInstanceDialog.value.groupRef, 'group-instance-age-gated-create');
        }
        return currentUser.value?.ageVerificationStatus === '18+';
    });

    const languageOptions = computed(() =>
        Object.entries(subsetOfLanguages.value ?? {}).map(([value, label]) => ({ value, label }))
    );

    const selectedLanguageSummary = computed(() =>
        (newInstanceDialog.value.languages ?? [])
            .map((language) => subsetOfLanguages.value?.[language] ?? language)
            .join(', ')
    );

    const selectedCategoryName = computed(
        () => instanceCategories.value.find((category) => category.id === newInstanceDialog.value.categoryId)?.name
    );

    const selectedVibeSummary = computed(() => {
        const vibeById = new Map(instanceVibes.value.map((vibe) => [vibe.id, vibe.title]));
        return (newInstanceDialog.value.vibeIds ?? []).map((id) => vibeById.get(id) ?? id).join(', ');
    });

    const inviteDialog = ref({
        visible: false,
        loading: false,
        worldId: '',
        worldName: '',
        userIds: []
    });

    const instanceCreatableGroups = computed(() => {
        return Array.from(currentUserGroups.value.values()).filter((group) => {
            if (!group) {
                return false;
            }
            return (
                hasGroupPermission(group, 'group-instance-public-create') ||
                hasGroupPermission(group, 'group-instance-plus-create') ||
                hasGroupPermission(group, 'group-instance-open-create')
            );
        });
    });

    const normalGroupPickerGroups = computed(() => [
        {
            key: 'instanceCreatableGroups',
            label: t('dialog.new_instance.group_placeholder'),
            items: instanceCreatableGroups.value.map((group) => ({
                value: String(group.id),
                label: group.name,
                search: group.name,
                iconUrl: group.iconUrl
            }))
        }
    ]);

    const legacyGroupPickerGroups = computed(() => [
        {
            key: 'currentUserGroups',
            label: t('dialog.new_instance.group_placeholder'),
            items: Array.from(currentUserGroups.value.values())
                .filter(Boolean)
                .map((group) => ({
                    value: String(group.id),
                    label: group.name,
                    search: group.name,
                    iconUrl: group.iconUrl
                }))
        }
    ]);

    const selectedRoleSummary = computed(() => {
        const roleIds = newInstanceDialog.value.roleIds ?? [];
        if (!Array.isArray(roleIds) || roleIds.length === 0) {
            return '';
        }
        const roleById = new Map((newInstanceDialog.value.selectedGroupRoles ?? []).map((r) => [r.id, r.name]));
        const names = roleIds.map((id) => roleById.get(id) ?? String(id));
        return names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3}` : '');
    });

    const friendSections = computed(() => [
        {
            key: 'vip',
            label: t('side_panel.favorite'),
            friends: vipFriends.value
        },
        {
            key: 'online',
            label: t('side_panel.online'),
            friends: onlineFriends.value
        },
        {
            key: 'active',
            label: t('side_panel.active'),
            friends: activeFriends.value
        },
        {
            key: 'offline',
            label: t('side_panel.offline'),
            friends: offlineFriends.value
        }
    ]);

    const friendById = computed(() => {
        const map = new Map();
        for (const section of friendSections.value) {
            for (const friend of section.friends ?? []) {
                map.set(friend.id, friend);
            }
        }
        return map;
    });

    /**
     *
     * @param userId
     */
    function resolveUserDisplayName(userId) {
        if (currentUser.value?.id && currentUser.value.id === userId) {
            return currentUser.value.displayName;
        }
        const friend = friendById.value.get(userId);
        return friend?.ref?.displayName ?? friend?.name ?? String(userId);
    }

    const creatorPickerGroups = computed(() => {
        const groups = [];

        if (currentUser.value) {
            groups.push({
                key: 'me',
                label: t('side_panel.me'),
                items: [
                    {
                        value: String(currentUser.value.id),
                        label: currentUser.value.displayName,
                        search: currentUser.value.displayName,
                        user: currentUser.value
                    }
                ]
            });
        }

        const addFriendGroup = ({ key, label, friends }) => {
            if (!friends?.length) return;
            groups.push({
                key,
                label,
                items: friends.map((friend) => {
                    const user = friend?.ref ?? null;
                    const displayName = resolveUserDisplayName(friend.id);
                    return {
                        value: String(friend.id),
                        label: displayName,
                        search: displayName,
                        user
                    };
                })
            });
        };

        friendSections.value.forEach(addFriendGroup);

        return groups;
    });

    /**
     *
     */
    function closeInviteDialog() {
        inviteDialog.value.visible = false;
    }

    /**
     *
     * @param tag
     */
    function showInviteDialog(tag) {
        if (!isRealInstance(tag)) {
            return;
        }
        const L = parseLocation(tag);
        queryRequest
            .fetch('world', {
                worldId: L.worldId
            })
            .then((args) => {
                const D = inviteDialog.value;
                D.userIds = [];
                D.worldId = L.tag;
                D.worldName = args.ref.name;
                D.visible = true;
            });
    }

    /**
     *
     * @param location
     */
    function selfInvite(location) {
        const L = parseLocation(location);
        if (!L.isRealInstance) {
            return;
        }
        instanceRequest
            .selfInvite({
                instanceId: L.instanceId,
                worldId: L.worldId
            })
            .then((args) => {
                toast.success(t('message.invite.self_sent'));
                return args;
            });
    }

    /**
     *
     * @param location
     */
    async function copyInstanceUrl(location) {
        const L = parseLocation(location);
        const args = await instanceRequest.getInstanceShortName({
            worldId: L.worldId,
            instanceId: L.instanceId
        });
        if (args.json) {
            if (args.json.shortName) {
                L.shortName = args.json.shortName;
            }
            const resLocation = `${args.instance.worldId}:${args.instance.instanceId}`;
            if (resLocation === newInstanceDialog.value.location) {
                const shortName = args.json.shortName;
                const secureOrShortName = args.json.shortName || args.json.secureName;
                newInstanceDialog.value.shortName = shortName;
                newInstanceDialog.value.secureOrShortName = secureOrShortName;
                updateNewInstanceDialog(true);
            }
        }
        const newUrl = getLaunchURL(L);
        copyToClipboard(newUrl);
    }
</script>

<style scoped>
    .new-instance-tabs :deep([role='tabpanel']) {
        padding: 0.875rem 0.125rem 0.125rem;
        scrollbar-width: thin;
    }

    .new-instance-fields {
        gap: 0.875rem;
    }

    .new-instance-row {
        display: grid;
        min-width: 0;
        align-items: start;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.875rem 1.25rem;
    }

    .new-instance-access {
        grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
    }

    .new-instance-details {
        border-top: 1px solid var(--border);
        padding-top: 0.875rem;
    }

    .new-instance-text-fields {
        display: grid;
        min-width: 0;
        gap: 0.75rem;
    }

    .new-instance-options,
    .new-instance-results {
        grid-column: 1 / -1;
    }

    .new-instance-options {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 0.625rem 1.125rem;
    }

    .new-instance-results {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.875rem 1.25rem;
    }

    .new-instance-dialog :deep([data-slot='field']) {
        min-width: 0;
        gap: 0.35rem;
    }

    .new-instance-options :deep(.new-instance-option) {
        width: auto;
        gap: 0.5rem;
    }

    .new-instance-options :deep(label) {
        cursor: pointer;
    }

    .new-instance-dialog :deep([data-slot='field-label']) {
        color: var(--muted-foreground);
        font-size: 0.75rem;
        font-weight: 600;
        letter-spacing: 0.01em;
    }

    .new-instance-dialog :deep([data-slot='input-group']),
    .new-instance-dialog :deep([data-slot='select-trigger']) {
        min-height: 2.25rem;
        border-radius: 0.65rem;
        font-size: 0.875rem;
    }

    .new-instance-dialog :deep([data-slot='input-group-control']) {
        font-size: 0.875rem;
    }

    .new-instance-dialog :deep(textarea[data-slot='input-group-control']) {
        min-height: 5.25rem;
    }

    .new-instance-dialog :deep([data-slot='toggle-group']) {
        max-width: 100%;
        flex-wrap: wrap;
        gap: 0.375rem;
    }

    .new-instance-dialog :deep([data-slot='toggle-group-item']) {
        min-height: 2.25rem;
        padding-inline: 0.7rem;
        font-size: 0.8125rem;
    }

    .new-instance-meta-grid {
        display: grid;
        min-width: 0;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 0.75rem;
    }

    .new-instance-footer {
        flex-flow: row wrap;
        justify-content: flex-end;
        border-top: 1px solid var(--border);
        padding-top: 0.75rem;
    }

    .new-instance-fields-vertical,
    .new-instance-fields-vertical .new-instance-row {
        gap: 1rem;
    }

    .new-instance-fields-vertical .new-instance-row,
    .new-instance-fields-vertical .new-instance-results {
        grid-template-columns: minmax(0, 1fr);
    }

    .new-instance-fields-vertical .new-instance-details {
        border-top: 0;
        padding-top: 0;
    }

    .new-instance-fields-vertical :deep([data-slot='field-label']) {
        color: var(--foreground);
        font-size: 0.875rem;
    }

    @media (max-width: 760px) {
        .new-instance-row,
        .new-instance-results {
            grid-template-columns: minmax(0, 1fr);
        }
    }

    @media (max-width: 420px) {
        .new-instance-meta-grid {
            grid-template-columns: minmax(0, 1fr);
        }
    }
</style>
