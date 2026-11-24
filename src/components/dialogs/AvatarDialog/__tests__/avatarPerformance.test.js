import { describe, expect, it, vi } from 'vitest';
import { mount } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import en from '@/localization/en.json';
import AvatarPerformanceTab from '../AvatarPerformanceTab.vue';

vi.mock('@/shared/utils', () => ({ openExternalLink: vi.fn() }));
import {
    avatarPerformanceGroups,
    megabytes,
    performanceRankName
} from '../avatarPerformance';

function metrics(stats, platform, target = 'Good') {
    return Object.fromEntries(
        avatarPerformanceGroups(stats, platform, target)
            .flatMap(({ rows }) => rows)
            .map((row) => [row.key, row])
    );
}

describe('avatar performance details', () => {
    it('shows the analysis for the selected build and an empty state for an unanalysed build', async () => {
        const i18n = createI18n({
            legacy: false,
            locale: 'en',
            messages: { en }
        });
        const wrapper = mount(AvatarPerformanceTab, {
            props: {
                analysis: {
                    standalonewindows: {
                        avatarStats: { totalPolygons: 24500 },
                        performanceRating: 'Good'
                    }
                },
                platformInfo: {
                    ios: { platform: 'ios', performanceRating: 'Poor' },
                    android: {}
                }
            },
            global: { plugins: [i18n] }
        });
        expect(wrapper.get('table').text()).toContain('24,500');
        expect(
            wrapper.findAll('button').some((item) => item.text() === 'Android')
        ).toBe(false);
        await wrapper
            .findAll('button')
            .find((item) => item.text() === 'iOS')
            .trigger('click');
        expect(wrapper.find('table').exists()).toBe(false);
        expect(wrapper.get('[role="status"]').text()).toContain(
            'no detailed analysis'
        );
        expect(wrapper.get('dd').text()).toBe('Poor');
        wrapper.unmount();
    });

    it('compares each field with the selected build’s platform thresholds', () => {
        const stats = {
            totalPolygons: 20000,
            particleTrailsEnabled: true,
            lightCount: 1
        };
        expect(metrics(stats, 'pc').totalPolygons).toMatchObject({
            value: 20000,
            limit: 70000,
            rank: 'Excellent'
        });
        expect(metrics(stats, 'android').totalPolygons).toMatchObject({
            value: 20000,
            limit: 10000,
            rank: 'Poor'
        });
        expect(metrics(stats, 'ios').particleTrailsEnabled).toMatchObject({
            value: true,
            limit: false,
            rank: 'Poor'
        });
        expect(metrics(stats, 'ios').lightCount.rank).toBe('');
    });

    it('keeps measured zeroes, checks all bounds axes, and excludes missing metrics', () => {
        const data = metrics(
            {
                totalTextureUsage: 40 * 1024 ** 2,
                totalPolygons: -1,
                meshCount: 0,
                bounds: [5, 6.1, 5]
            },
            'android',
            'Poor'
        );
        expect(data.totalTextureUsage).toMatchObject({
            value: 40,
            limit: 40,
            rank: 'Poor'
        });
        expect(data.meshCount).toMatchObject({ value: 0, rank: 'Excellent' });
        expect(data.bounds).toMatchObject({
            limit: [5, 6, 5],
            rank: 'VeryPoor'
        });
        expect(data).not.toHaveProperty('totalPolygons');
        expect(data).not.toHaveProperty('materialSlotsUsed');
        expect(megabytes(undefined)).toBeNull();
        expect(performanceRankName('Very Poor')).toBe('VeryPoor');
    });
});
