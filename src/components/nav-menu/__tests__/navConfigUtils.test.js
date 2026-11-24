import { describe, expect, it, vi } from 'vitest';

import { loadStoredNavConfig } from '../navConfigUtils';

describe('saved navigation layout', () => {
    it('maps screenshot management shortcuts to the album while preserving gallery shortcuts', async () => {
        const repository = {
            getString: vi.fn().mockResolvedValue(
                JSON.stringify({
                    layout: [
                        { type: 'item', key: 'tool-screenshot-metadata' },
                        {
                            type: 'folder',
                            id: 'pictures',
                            items: ['tool-gallery', 'tool-screenshot-metadata']
                        }
                    ],
                    hiddenKeys: ['tool-screenshot-metadata']
                })
            )
        };

        const config = await loadStoredNavConfig(repository, []);

        expect(config.layout).toEqual([
            { type: 'item', key: 'tool-screenshot-album' },
            {
                type: 'folder',
                id: 'pictures',
                items: ['tool-gallery', 'tool-screenshot-album']
            }
        ]);
        expect(config.hiddenKeys).toEqual(['tool-screenshot-album']);
    });
});
