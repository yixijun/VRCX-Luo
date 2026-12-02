<template>
    <Dialog :open="true" @update:open="(open) => !open && emit('close')">
        <DialogContent class="sm:max-w-sm">
            <DialogHeader>
                <div class="flex min-w-0 items-center gap-3 pr-6 text-left">
                    <Avatar class="size-12 shrink-0">
                        <AvatarImage v-if="friend.ref" :src="userImage(friend.ref, true)" class="object-cover" />
                        <AvatarFallback><User class="size-5 text-muted-foreground" /></AvatarFallback>
                    </Avatar>
                    <div class="min-w-0">
                        <DialogTitle class="break-words">{{ friend.ref?.displayName || friend.name || friend.id }}</DialogTitle>
                        <DialogDescription v-if="accountLabel">
                            {{ t('side_panel.account_profile_from', { name: accountLabel }) }}
                        </DialogDescription>
                    </div>
                </div>
            </DialogHeader>
            <div class="space-y-2 text-sm">
                <div>{{ t(presenceKey) }}</div>
                <AccountLocationText
                    v-if="friend.state === 'online' && location"
                    class="block break-words"
                    :account-id="friend.$accountId"
                    :location="location"
                    :world-name="friend.ref?.location === 'traveling' ? '' : friend.ref?.worldName" />
                <p v-if="friend.ref?.statusDescription" class="break-words text-muted-foreground">
                    {{ friend.ref.statusDescription }}
                </p>
                <p v-if="friend.ref?.bio" class="whitespace-pre-wrap break-words">{{ friend.ref.bio }}</p>
            </div>
        </DialogContent>
    </Dialog>
</template>

<script setup>
    import { computed } from 'vue';
    import { User } from 'lucide-vue-next';
    import { useI18n } from 'vue-i18n';
    import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
    import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
    import AccountLocationText from '@/components/AccountLocationText.vue';
    import { useUserDisplay } from '../../../composables/useUserDisplay';
    import { accountHub } from '../../../services/accountHub.js';

    const props = defineProps({ friend: { type: Object, required: true } });
    const emit = defineEmits(['close']);
    const { t } = useI18n();
    const { userImage } = useUserDisplay();
    const accountLabel = computed(() => accountHub.sessions.get(props.friend.$accountId)?.label);
    const presenceKey = computed(() => {
        switch (props.friend.state) {
            case 'online': return 'side_panel.online';
            case 'active': return 'side_panel.active';
            default: return 'side_panel.offline';
        }
    });
    const location = computed(() => {
        const profile = props.friend.ref;
        return profile?.location === 'traveling' && profile.travelingToLocation
            ? profile.travelingToLocation
            : profile?.location;
    });
</script>
