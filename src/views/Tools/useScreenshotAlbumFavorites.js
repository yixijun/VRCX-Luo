import { ref } from 'vue';

export function useScreenshotAlbumFavorites(onError) {
    const starred = ref(new Set());
    const missing = ref([]);
    const favoritesBusy = ref(false);

    async function readFavorites() {
        const snapshot = JSON.parse(await AppApi.GetScreenshotAlbumFavorites());
        starred.value = new Set(snapshot.starredIds);
        missing.value = snapshot.missing;
    }

    async function run(operation) {
        if (favoritesBusy.value) return;
        favoritesBusy.value = true;
        try {
            await operation();
        } catch {
            onError();
        } finally {
            favoritesBusy.value = false;
        }
    }

    const refreshFavorites = () => run(readFavorites);

    function setFavorite(id, value) {
        return run(async () => {
            await AppApi.SetScreenshotAlbumFavorite(id, value);
            if (value) starred.value.add(id);
            else starred.value.delete(id);
        });
    }

    function relinkFavorite(oldId, candidateId) {
        return run(async () => {
            await AppApi.RelinkScreenshotAlbumFavorite(oldId, candidateId);
            await readFavorites();
        });
    }

    return {
        starred,
        missing,
        favoritesBusy,
        refreshFavorites,
        setFavorite,
        relinkFavorite
    };
}
