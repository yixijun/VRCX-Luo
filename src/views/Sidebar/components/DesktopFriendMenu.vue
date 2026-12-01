<template>
    <DropdownMenu :modal="false">
        <DropdownMenuTrigger as-child>
            <Button
                variant="ghost"
                size="icon-sm"
                class="absolute end-1 top-1/2 -translate-y-1/2 text-muted-foreground"
                :aria-label="t('side_panel.desktop_mode.friend_actions', { name })"
                @click.stop
                @contextmenu.stop>
                <MoreHorizontal aria-hidden="true" />
            </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" class="desktop-friend-menu">
            <DropdownMenuItem v-if="online" @select="emit('action', 'request')">
                <Mail />
                {{ t('dialog.user.actions.request_invite') }}
            </DropdownMenuItem>
            <DropdownMenuItem v-if="gameRunning" :disabled="!canInvite" @select="emit('action', 'invite')">
                <MessageSquare />
                {{ t('dialog.user.actions.invite') }}
            </DropdownMenuItem>
            <DropdownMenuItem :disabled="!canBoop" @select="emit('action', 'boop')">
                <Hand />
                {{ t('dialog.user.actions.send_boop') }}
            </DropdownMenuItem>
            <DropdownMenuSeparator v-if="online && hasLocation" />
            <template v-if="online && hasLocation">
                <DropdownMenuItem :disabled="!canJoin" @select="emit('action', 'join')">
                    <LogIn />
                    {{ t('dialog.user.info.launch_invite_tooltip') }}
                </DropdownMenuItem>
                <DropdownMenuItem :disabled="!canJoin" @select="emit('action', 'inviteSelf')">
                    <Mail />
                    {{ t('dialog.user.info.self_invite_tooltip') }}
                </DropdownMenuItem>
            </template>
        </DropdownMenuContent>
    </DropdownMenu>
</template>

<script setup>
    import { Hand, LogIn, Mail, MessageSquare, MoreHorizontal } from 'lucide-vue-next';
    import { useI18n } from 'vue-i18n';
    import { Button } from '@/components/ui/button';
    import {
        DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger
    } from '@/components/ui/dropdown-menu';

    defineProps({
        name: { type: String, default: '' },
        online: Boolean,
        gameRunning: Boolean,
        canInvite: Boolean,
        canBoop: Boolean,
        hasLocation: Boolean,
        canJoin: Boolean
    });
    const emit = defineEmits(['action']);
    const { t } = useI18n();
</script>

<style>
    .desktop-friend-menu[data-state='open'] {
        animation: desktop-friend-menu-open 155ms cubic-bezier(0.22, 1, 0.36, 1);
    }

    .desktop-friend-menu[data-state='closed'] {
        animation: desktop-friend-menu-close 95ms ease-out;
    }

    @media (prefers-reduced-motion: reduce) {
        .desktop-friend-menu[data-state] { animation: none; }
    }

    @keyframes desktop-friend-menu-open {
        from { opacity: 0; transform: scale(0.97); }
        to { opacity: 1; transform: scale(1); }
    }

    @keyframes desktop-friend-menu-close {
        from { opacity: 1; }
        to { opacity: 0; }
    }
</style>
