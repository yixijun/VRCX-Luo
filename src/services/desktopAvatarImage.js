const pendingAvatars = new Map();

export async function loadCachedDesktopAvatar(source) {
    if (!source?.startsWith('https://api.vrchat.cloud/')) return '';

    const url = new URL(source);
    const file = url.pathname.match(/^\/api\/1\/file\/(file_[a-f0-9-]+)\/(\d+)(?:\/file)?\/?$/i);
    const image = url.pathname.match(/^\/api\/1\/image\/(file_[a-f0-9-]+)\/(\d+)\/(\d+)\/?$/i);
    if (!image && !file) return '';

    const [, id, version, resolution = '128'] = image || file;
    const thumbnail = `${url.origin}/api/1/image/${id}/${version}/${resolution}`;
    const api = window.AppApi;
    if (!api?.GetImage || !api.GetFileBase64) return '';

    let request = pendingAvatars.get(thumbnail);
    if (!request) {
        request = Promise.resolve()
            .then(() => api.GetImage(thumbnail, `desktop-avatar-${id}`, `${version}-${resolution}`))
            .then((path) => path && api.GetFileBase64(path))
            .then((imageBytes) => imageBytes ? `data:image/png;base64,${imageBytes}` : '')
            .catch(() => '')
            .finally(() => pendingAvatars.delete(thumbnail));
        pendingAvatars.set(thumbnail, request);
    }

    return request;
}
