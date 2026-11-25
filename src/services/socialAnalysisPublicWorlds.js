import worldRequest from '../api/world';

const resultLimit = 4;
const worldId = /^wrld_[a-z0-9-]+$/i;
const coverHosts = new Set([
    'api.vrchat.cloud',
    'files.vrchat.cloud',
    'd348imysud55la.cloudfront.net',
    'assets.vrchat.com'
]);
const platforms = ['standalonewindows', 'android', 'ios'];
const count = (value) =>
    Number.isSafeInteger(value) && value >= 0 ? value : null;
const text = (value, limit) =>
    typeof value === 'string' ? value.slice(0, limit) : '';
const date = (value) =>
    typeof value === 'string' && Number.isFinite(Date.parse(value))
        ? value
        : null;

export function publicAnalysisCoverUrl(value) {
    if (typeof value !== 'string' || value.length > 1024) return null;
    try {
        const url = new URL(value);
        if (
            url.protocol !== 'https:' ||
            !coverHosts.has(url.hostname) ||
            url.username ||
            url.password ||
            url.port
        )
            return null;
        return url.origin + url.pathname;
    } catch {
        return null;
    }
}

function projectWorld(world, register) {
    const name = text(world.name, 200);
    const packages = Array.isArray(world.unityPackages)
        ? world.unityPackages
        : [];
    return {
        worldKey: register(world.id, name),
        worldId: world.id,
        name,
        description: text(world.description, 4096),
        ...(typeof world.description === 'string' &&
            world.description.length > 4096 && { descriptionTruncated: true }),
        authorName: text(world.authorName, 120),
        imageUrl: publicAnalysisCoverUrl(world.imageUrl),
        thumbnailImageUrl: publicAnalysisCoverUrl(world.thumbnailImageUrl),
        occupants: count(world.occupants),
        capacity: count(world.capacity),
        recommendedCapacity: count(world.recommendedCapacity),
        visits: count(world.visits),
        favorites: count(world.favorites),
        popularity: count(world.popularity),
        heat: count(world.heat),
        tags: Array.isArray(world.tags)
            ? world.tags
                  .filter((tag) => typeof tag === 'string')
                  .slice(0, 40)
                  .map((tag) => tag.slice(0, 128))
            : [],
        supportedPlatforms: platforms.filter(
            (platform) =>
                packages.some((entry) => entry?.platform === platform) ||
                (Array.isArray(world.supportedPlatforms) &&
                    world.supportedPlatforms.includes(platform))
        ),
        featured: world.featured === true,
        releaseStatus: 'public',
        createdAt: date(world.created_at),
        updatedAt: date(world.updated_at),
        publicationDate: date(world.publicationDate),
        labsPublicationDate: date(world.labsPublicationDate),
        version: count(world.version),
        previewYoutubeId:
            typeof world.previewYoutubeId === 'string' &&
            /^[a-z0-9_-]{11}$/i.test(world.previewYoutubeId)
                ? world.previewYoutubeId
                : null
    };
}

export async function readPublicWorldDetails(
    { search, id },
    { assertActive, register }
) {
    assertActive();
    let ids = [id];
    let limited = false;
    if (search) {
        const { json } = await worldRequest.getWorlds({
            n: resultLimit + 1,
            offset: 0,
            search,
            sort: 'relevance',
            releaseStatus: 'public'
        });
        assertActive();
        if (!Array.isArray(json)) throw new Error('world_source_unavailable');
        ids = [
            ...new Set(
                json
                    .filter(
                        (world) =>
                            world?.releaseStatus === 'public' &&
                            worldId.test(world.id)
                    )
                    .map((world) => world.id)
            )
        ];
        limited = json.length > resultLimit;
    }
    const responses = await Promise.allSettled(
        ids
            .slice(0, resultLimit)
            .map((worldId) => worldRequest.getWorld({ worldId }))
    );
    assertActive();
    const worlds = responses.flatMap((result, index) => {
        const world = result.status === 'fulfilled' && result.value.json;
        return world?.releaseStatus === 'public' && world.id === ids[index]
            ? [projectWorld(world, register)]
            : [];
    });
    return {
        worlds,
        coverage: {
            status: responses.some((result) => result.status === 'rejected')
                ? 'partial'
                : 'available',
            limited,
            sampledAt: new Date().toISOString()
        }
    };
}
