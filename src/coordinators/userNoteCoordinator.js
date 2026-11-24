import { miscRequest, userRequest } from '../api';
import { useUserStore } from '../stores';
import { replaceBioSymbols } from '../shared/utils/base/string';

export function normalizeUserNote(text) {
    return text.replace(/[\r\n]/g, '');
}

export async function saveUserNote(userId, text, stillCurrent = () => true) {
    const userStore = useUserStore();
    const note = normalizeUserNote(text);
    const { json } = await miscRequest.saveNote({ targetUserId: userId, note });
    if (!stillCurrent()) return;
    const saved = replaceBioSymbols(
        typeof json?.note === 'string' ? json.note : note
    );
    const cached = userStore.cachedUsers.get(userId);
    if (cached) cached.note = saved;
    if (userStore.userDialog.id === userId) {
        if (saved === note) userStore.userDialog.note = saved;
        else void userRequest.getUser({ userId }).catch(() => {});
    }
}
