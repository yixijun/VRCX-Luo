import { beforeEach, describe, expect, test, vi } from 'vitest';

const mockRequest = vi.fn();
const mockApplyInstance = vi.fn((json) => json);

vi.mock('../../services/request', () => ({
    request: (...args) => mockRequest(...args)
}));

vi.mock('../../stores', () => ({
    useInstanceStore: () => ({
        applyInstance: (...args) => mockApplyInstance(...args)
    })
}));

vi.mock('vue-sonner', () => ({ toast: { error: vi.fn() } }));
vi.mock('../../plugins/i18n', () => ({
    i18n: { global: { t: (key) => key } }
}));

import instanceRequest from '../instance';

describe('instance creation API', () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mockRequest.mockResolvedValue([]);
    });

    test('loads the official category and vibe catalogs', async () => {
        await instanceRequest.getInstanceCategories();
        await instanceRequest.getInstanceVibes();

        expect(mockRequest).toHaveBeenNthCalledWith(1, 'instanceCategories', {
            method: 'GET'
        });
        expect(mockRequest).toHaveBeenNthCalledWith(2, 'instanceVibes', {
            method: 'GET'
        });
    });

    test('posts the new room metadata through the instances endpoint', async () => {
        const json = { location: 'wrld_demo:1234', instanceId: '1234' };
        mockRequest.mockResolvedValue(json);

        await instanceRequest.createInstance({
            worldId: 'wrld_demo',
            type: 'public',
            region: 'us',
            ownerId: 'usr_demo',
            description: 'A room',
            categoryId: 'cat_hangout',
            vibeIds: ['vibe_social'],
            languages: ['zh-CN'],
            minimumAvatarPerformance: 'Good'
        });

        expect(mockRequest).toHaveBeenCalledWith('instances', {
            method: 'POST',
            params: expect.objectContaining({
                description: 'A room',
                categoryId: 'cat_hangout',
                vibeIds: ['vibe_social'],
                languages: ['zh-CN'],
                minimumAvatarPerformance: 'Good'
            })
        });
    });
});
