import { beforeEach, expect, it, vi } from 'vitest';
import { readPublicWorldDetails } from '../socialAnalysisPublicWorlds';

const mock = vi.hoisted(() => ({ search: vi.fn(), get: vi.fn() }));
vi.mock('../../api/world', () => ({
    default: { getWorlds: mock.search, getWorld: mock.get }
}));

const fixture = {
    id: 'wrld_public',
    name: 'Public map',
    releaseStatus: 'public',
    description: 'Public introduction\nSecond line.',
    authorName: 'Public creator',
    authorId: 'usr_internal',
    occupants: 0,
    privateOccupants: 18,
    instances: [['private-room-id', 18]],
    capacity: 80,
    recommendedCapacity: 40,
    visits: 12345,
    favorites: 20,
    imageUrl: 'https://files.vrchat.cloud/cover.png?token=sensitive-token',
    thumbnailImageUrl: 'https://evil.example/thumbnail.png',
    tags: ['author_tag_music'],
    unityPackages: [
        { platform: 'android', assetUrl: 'https://internal.invalid/package' }
    ]
};
beforeEach(() => vi.resetAllMocks());

it('returns public description, covers and exact statistics using an allowlisted projection', async () => {
    mock.get.mockResolvedValue({ json: fixture });
    const result = await readPublicWorldDetails(
        { id: fixture.id },
        {
            assertActive() {},
            register: () => 'world_abcdefabcdef'
        }
    );
    const [world] = result.worlds;
    expect(world).toMatchObject({
        name: 'Public map',
        worldKey: 'world_abcdefabcdef',
        description: 'Public introduction\nSecond line.',
        imageUrl: 'https://files.vrchat.cloud/cover.png',
        thumbnailImageUrl: null,
        occupants: 0,
        capacity: 80,
        recommendedCapacity: 40,
        visits: 12345,
        favorites: 20,
        tags: ['author_tag_music'],
        supportedPlatforms: ['android']
    });
    expect(JSON.stringify(result)).not.toMatch(
        /usr_internal|privateOccupants|private-room-id|sensitive-token|evil\.example|internal\.invalid/
    );

    mock.get.mockResolvedValue({
        json: { ...fixture, releaseStatus: 'private' }
    });
    const hidden = await readPublicWorldDetails(
        { id: fixture.id },
        { assertActive() {}, register: vi.fn() }
    );
    expect(hidden.worlds).toEqual([]);
});

it('bounds search detail requests, filters hidden results and reports an incomplete fetch', async () => {
    mock.search.mockResolvedValue({
        json: [
            { id: 'wrld_hidden', releaseStatus: 'hidden' },
            ...[1, 2, 3, 4, 5, 6].map((n) => ({
                id: `wrld_world-${n}`,
                releaseStatus: 'public'
            }))
        ]
    });
    mock.get
        .mockRejectedValueOnce(new Error('Fixture network failure'))
        .mockImplementation(async ({ worldId }) => ({
            json: { ...fixture, id: worldId, occupants: undefined }
        }));
    const result = await readPublicWorldDetails(
        { search: 'music' },
        { assertActive() {}, register: (id) => id }
    );
    expect(mock.search).toHaveBeenCalledExactlyOnceWith({
        n: 5,
        offset: 0,
        search: 'music',
        sort: 'relevance',
        releaseStatus: 'public'
    });
    expect(mock.get).toHaveBeenCalledTimes(4);
    expect(result.coverage).toMatchObject({ status: 'partial', limited: true });
    expect(result.worlds).toHaveLength(3);
    expect(result.worlds.every((world) => world.occupants === null)).toBe(true);
});
