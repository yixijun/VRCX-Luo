export const performanceRanks = [
    'Excellent',
    'Good',
    'Medium',
    'Poor',
    'VeryPoor'
];

export const avatarPerformancePlatforms = [
    { key: 'pc', bundle: 'standalonewindows', label: 'PC' },
    { key: 'android', bundle: 'android', label: 'Android' },
    { key: 'ios', bundle: 'ios', label: 'iOS' }
];

const mib = 1024 ** 2;

// VRChat Creator Docs, Performance Ranks. Each limit runs from Excellent through Poor.
// https://creators.vrchat.com/avatars/avatar-performance-ranking-system/
const metrics = {
    rendering: [
        [
            'totalPolygons',
            [32000, 70000, 70000, 70000],
            [7500, 10000, 15000, 20000]
        ],
        ['totalTextureUsage', [40, 75, 110, 150], [10, 18, 25, 40], 'memory'],
        ['skinnedMeshCount', [1, 2, 8, 16], [1, 1, 2, 2]],
        ['meshCount', [4, 8, 16, 24], [1, 1, 2, 2]],
        ['materialSlotsUsed', [4, 8, 16, 32], [1, 1, 2, 4]],
        [
            'bounds',
            [
                [2.5, 2.5, 2.5],
                [4, 4, 4],
                [5, 6, 5],
                [5, 6, 5]
            ],
            undefined,
            'bounds'
        ],
        ['totalVertices'],
        ['blendShapeCount']
    ],
    dynamics: [
        ['animatorCount', [1, 4, 16, 32], [1, 1, 1, 2]],
        ['boneCount', [75, 150, 256, 400], [75, 90, 150, 150]],
        ['physBoneComponentCount', [4, 8, 16, 32], [0, 4, 6, 8]],
        ['physBoneTransformCount', [16, 64, 128, 256], [0, 16, 32, 64]],
        ['physBoneColliderCount', [4, 8, 16, 32], [0, 4, 8, 16]],
        ['physBoneCollisionCheckCount', [32, 128, 256, 512], [0, 16, 32, 64]],
        ['contactCount', [8, 16, 24, 32], [2, 4, 8, 16]],
        ['constraintCount', [100, 250, 300, 350], [30, 60, 120, 150]],
        ['constraintDepth', [20, 50, 80, 100], [5, 15, 35, 50]],
        ['clothCount', [0, 1, 1, 1], null],
        ['totalClothVertices', [0, 50, 100, 200], null],
        ['physicsColliders', [0, 1, 8, 8], null],
        ['physicsRigidbodies', [0, 1, 8, 8], null],
        ['faceTrackingOperations', [2000, 4000, 8000, 16000]],
        ['forwardedParameters', [10, 20, 30, 40]]
    ],
    effects: [
        ['particleSystemCount', [0, 4, 8, 16], [0, 0, 0, 2]],
        ['totalMaxParticles', [0, 300, 1000, 2500], [0, 0, 0, 200]],
        ['meshParticleMaxPolygons', [0, 1000, 2000, 5000], [0, 0, 0, 400]],
        [
            'particleTrailsEnabled',
            [false, false, true, true],
            [false, false, false, true],
            'boolean'
        ],
        [
            'particleCollisionEnabled',
            [false, false, true, true],
            [false, false, false, true],
            'boolean'
        ],
        ['trailRendererCount', [1, 2, 4, 8], [0, 0, 0, 1]],
        ['lineRendererCount', [1, 2, 4, 8], [0, 0, 0, 1]],
        ['raycastCount', [1, 4, 8, 15], [1, 2, 4, 8]],
        ['lightCount', [0, 0, 0, 1], null],
        ['audioSourceCount', [1, 4, 8, 8], null],
        ['cameraCount']
    ]
};

export function performanceRankName(value) {
    const normalized =
        typeof value === 'string' ? value.replace(/\s/g, '').toLowerCase() : '';
    return (
        performanceRanks.find((rank) => rank.toLowerCase() === normalized) || ''
    );
}

export function megabytes(bytes) {
    return Number.isFinite(bytes) && bytes >= 0 ? bytes / mib : null;
}

function normalizeMetric(value, type) {
    if (type === 'boolean') return typeof value === 'boolean' ? value : null;
    if (type === 'memory') return megabytes(value);
    if (type === 'bounds') {
        return Array.isArray(value) &&
            value.length === 3 &&
            value.every((size) => Number.isFinite(size) && size >= 0)
            ? value
            : null;
    }
    return Number.isFinite(value) && value >= 0 ? value : null;
}

function withinLimit(value, limit) {
    return Array.isArray(value)
        ? value.every((size, axis) => size <= limit[axis])
        : Number(value) <= Number(limit);
}

export function avatarPerformanceGroups(stats, platform, referenceRank) {
    const referenceIndex = performanceRanks.indexOf(referenceRank);
    return Object.entries(metrics)
        .map(([category, definitions]) => ({
            category,
            rows: definitions.flatMap(
                ([key, pc, mobile = pc, type = 'count']) => {
                    const value = normalizeMetric(stats?.[key], type);
                    if (value === null) return [];
                    const limits = platform === 'pc' ? pc : mobile;
                    const rankIndex = limits?.findIndex((limit) =>
                        withinLimit(value, limit)
                    );
                    return [
                        {
                            key,
                            type,
                            value,
                            limit: limits?.[referenceIndex],
                            rank: limits
                                ? performanceRanks[
                                      rankIndex === -1 ? 4 : rankIndex
                                  ]
                                : ''
                        }
                    ];
                }
            )
        }))
        .filter(({ rows }) => rows.length);
}
