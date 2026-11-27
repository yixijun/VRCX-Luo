import { database } from '../services/database';
import { createFriendLocationTimeTracker } from '../services/friendLocationTime';
import { useFriendStore } from '../stores/friend';
import { useInstanceStore } from '../stores/instance';
import { useUserStore } from '../stores/user';

let tracker;

export function trackFriendLocationTime(ref, restore = false) {
    if (!tracker) {
        tracker = createFriendLocationTimeTracker({
            load: (...args) => database.getFriendLocationTime(...args),
            save: (...args) => database.saveFriendLocationTime(...args),
            isCurrent: (user) =>
                useUserStore().cachedUsers.get(user.id) === user,
            onRestore: (user) => {
                const userStore = useUserStore();
                const instanceStore = useInstanceStore();
                const friendStore = useFriendStore();
                const friend = friendStore.friends.get(user.id);
                if (friend) friendStore.reindexSortedFriend(friend);
                instanceStore.getCurrentInstanceUserList();
                userStore.applyUserDialogLocation();
                instanceStore.applyWorldDialogInstances();
                instanceStore.applyGroupDialogInstances();
            },
            onError: (error) => console.error('[Friend location time]', error)
        });
    }
    return tracker(ref, restore);
}
