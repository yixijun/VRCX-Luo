import { describe, expect, it, vi } from 'vitest';

import { loadStoredNavConfig, serializeNavConfig } from '../navConfigUtils';
import { AI_NAV_KEY, createBaseDefaultNavLayout } from '../navLayoutDefaults';

describe('saved navigation layout', () => {
    const defaultLayout = createBaseDefaultNavLayout((key) => key);

    it('shows AI as a top-level shortcut in the default sidebar', async () => {
        const repository = { getString: vi.fn().mockResolvedValue(null) };
        const { layout } = await loadStoredNavConfig(repository, defaultLayout);
        const aiIndex = layout.findIndex((entry) => entry.key === AI_NAV_KEY);
        expect(aiIndex).toBeGreaterThan(0);
        expect(layout[aiIndex + 1].key).toBe('tools');
    });

    it('adds AI to existing custom layouts once while preserving later unpinning', async () => {
        const layout = [
            { type: 'item', key: 'search' },
            { type: 'item', key: 'tools' }
        ];
        const hiddenKeys = ['game-log'];
        const repository = {
            getString: vi
                .fn()
                .mockResolvedValue(JSON.stringify({ layout, hiddenKeys }))
        };
        const migrated = await loadStoredNavConfig(repository, defaultLayout);
        expect(migrated.needsSave).toBe(true);
        expect(migrated.layout.map((entry) => entry.key)).toEqual([
            'search',
            AI_NAV_KEY,
            'tools'
        ]);
        expect(migrated.hiddenKeys).toEqual(hiddenKeys);

        repository.getString.mockResolvedValue(
            serializeNavConfig(layout, hiddenKeys)
        );
        expect(await loadStoredNavConfig(repository, defaultLayout)).toEqual({
            layout,
            hiddenKeys,
            needsSave: false
        });
    });

    it('preserves AI shortcuts already pinned inside a custom folder', async () => {
        const layout = [
            {
                type: 'folder',
                id: 'shortcuts',
                items: [AI_NAV_KEY, 'tool-chatbox']
            }
        ];
        const repository = {
            getString: vi.fn().mockResolvedValue(JSON.stringify(layout))
        };
        const migrated = await loadStoredNavConfig(repository, defaultLayout);
        expect(migrated.layout).toEqual(layout);
        expect(migrated.needsSave).toBe(true);
    });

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
