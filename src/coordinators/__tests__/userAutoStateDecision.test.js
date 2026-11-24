import { describe, expect, it } from 'vitest';

import {
    createAutoStatusRule,
    migrateLegacyAutoStateWorkflow,
    normalizeAutoStatusWorkflow
} from '../../shared/utils/autoStatusWorkflow';
import { parseLocation } from '../../shared/utils/locationParser';
import { deriveAutoStateChangeParams } from '../userAutoStateDecision';

function legacyWorkflow(overrides = {}) {
    return migrateLegacyAutoStateWorkflow({
        enabled: true,
        allowedInstanceTypes: [],
        noFriends: false,
        selectedGroups: [],
        companyStatus: 'busy',
        aloneStatus: 'active',
        companyDescEnabled: false,
        companyDesc: 'With friends',
        aloneDescEnabled: false,
        aloneDesc: 'Alone',
        ...overrides
    });
}

function createDependencies(overrides = {}) {
    return {
        workflow: legacyWorkflow(),
        isGameRunning: true,
        playerCount: 1,
        location: 'wrld_world:instance~region(us)',
        parseLocation,
        cachedFavorites: new Map(),
        localFriendFavorites: Object.create(null),
        friendList: new Map(),
        currentStatus: 'join me',
        ...overrides
    };
}

function enabledRule(overrides = {}) {
    return { ...createAutoStatusRule(), enabled: true, ...overrides };
}

function deriveWithRules(rules, room = {}) {
    return deriveAutoStateChangeParams(
        createDependencies({ workflow: { enabled: true, rules }, ...room })
    );
}

describe('automatic status workflow configuration', () => {
    it('migrates the master switch, room scope and both actions', () => {
        const workflow = legacyWorkflow({
            enabled: false,
            allowedInstanceTypes: ['invite', 'friends+'],
            aloneDescEnabled: true,
            companyDescEnabled: false
        });

        expect(workflow).toEqual({
            enabled: false,
            rules: [
                {
                    id: 'legacy-alone',
                    enabled: true,
                    presence: 'alone',
                    instanceTypes: ['invite', 'friends+'],
                    favoriteGroups: [],
                    status: 'active',
                    overrideDescription: true,
                    description: 'Alone'
                },
                {
                    id: 'legacy-company',
                    enabled: true,
                    presence: 'withOthers',
                    instanceTypes: ['invite', 'friends+'],
                    favoriteGroups: [],
                    status: 'busy',
                    overrideDescription: false,
                    description: 'With friends'
                }
            ]
        });
        expect(workflow.rules[0].instanceTypes).not.toBe(
            workflow.rules[1].instanceTypes
        );
    });

    it('preserves an empty workflow and excludes malformed or duplicate rules', () => {
        const validRule = enabledRule();
        const invalidInstance = enabledRule({ instanceTypes: ['unknown'] });
        const invalidGroups = enabledRule({ favoriteGroups: [null] });
        const invalidAction = enabledRule({ status: 'offline' });
        expect(normalizeAutoStatusWorkflow(null)).toBeNull();
        expect(normalizeAutoStatusWorkflow({ rules: [] })).toBeNull();
        expect(
            normalizeAutoStatusWorkflow({ enabled: true, rules: [] })
        ).toEqual({ enabled: true, rules: [] });
        expect(
            normalizeAutoStatusWorkflow({
                enabled: true,
                rules: [
                    invalidInstance,
                    invalidGroups,
                    invalidAction,
                    validRule,
                    validRule
                ]
            })
        ).toEqual({ enabled: true, rules: [validRule] });
    });

    it('does not turn an invalid legacy room scope into all rooms', () => {
        const workflow = legacyWorkflow({ allowedInstanceTypes: ['unknown'] });

        expect(
            deriveAutoStateChangeParams(createDependencies({ workflow }))
        ).toBeUndefined();
    });
});

describe('deriveAutoStateChangeParams', () => {
    it('skips disabled automation or a room that is not yet available', () => {
        const guardCases = [
            { workflow: legacyWorkflow({ enabled: false }) },
            { isGameRunning: false },
            { playerCount: 0 },
            { location: '' },
            { location: 'traveling' },
            { location: 'traveling:traveling' },
            { location: 'private' },
            { location: 'offline' },
            { location: 'local:room' },
            { location: 'wrld_world' }
        ];

        for (const overrides of guardCases) {
            expect(
                deriveAutoStateChangeParams(createDependencies(overrides))
            ).toBeUndefined();
        }
    });

    it('preserves selected remote and local friend groups in migrated rules', () => {
        const workflow = legacyWorkflow({
            allowedInstanceTypes: ['groupOnly'],
            noFriends: true,
            selectedGroups: ['friend:close', 'local:trusted'],
            companyDescEnabled: true,
            companyDesc: 'In company',
            aloneDescEnabled: true,
            aloneDesc: 'Solo'
        });
        const room = {
            workflow,
            playerCount: 2,
            location:
                'wrld_world:instance~group(group)~groupAccessType(members)',
            cachedFavorites: new Map([
                [
                    'remote',
                    {
                        type: 'friend',
                        $groupKey: 'friend:close',
                        favoriteId: 'remote-friend'
                    }
                ]
            ]),
            localFriendFavorites: { trusted: ['local-friend'] }
        };

        expect(
            workflow.rules.map(({ presence, favoriteGroups }) => ({
                presence,
                favoriteGroups
            }))
        ).toEqual([
            {
                presence: 'noFriends',
                favoriteGroups: ['friend:close', 'local:trusted']
            },
            {
                presence: 'withFriends',
                favoriteGroups: ['friend:close', 'local:trusted']
            }
        ]);
        for (const friend of ['local-friend', 'remote-friend']) {
            expect(
                deriveAutoStateChangeParams(
                    createDependencies({
                        ...room,
                        friendList: new Map([[friend, {}]])
                    })
                )
            ).toEqual({ status: 'busy', statusDescription: 'In company' });
        }
        expect(
            deriveAutoStateChangeParams(
                createDependencies({
                    ...room,
                    friendList: new Map([['other-friend', {}]])
                })
            )
        ).toEqual({ status: 'active', statusDescription: 'Solo' });
    });

    it('requires both room and presence conditions and skips disabled rules', () => {
        const rules = [
            enabledRule({ enabled: false, presence: 'any', status: 'ask me' }),
            enabledRule({
                instanceTypes: ['groupPlus'],
                presence: 'withOthers',
                status: 'busy'
            }),
            enabledRule({
                instanceTypes: ['public'],
                presence: 'withFriends',
                status: 'active'
            })
        ];
        expect(
            deriveWithRules(rules, {
                playerCount: 2,
                location:
                    'wrld_world:instance~group(group)~groupAccessType(plus)'
            })
        ).toEqual({ status: 'busy' });
        expect(
            deriveWithRules(rules, {
                playerCount: 2,
                friendList: new Map([['friend', {}]])
            })
        ).toEqual({ status: 'active' });
        expect(
            deriveWithRules(rules, {
                playerCount: 2,
                location:
                    'wrld_world:instance~group(group)~groupAccessType(public)'
            })
        ).toBeUndefined();
        expect(deriveWithRules(rules)).toBeUndefined();
        expect(deriveWithRules([])).toBeUndefined();
    });

    it('ignores a deleted favorite group even if its name matches a prototype key', () => {
        const rule = enabledRule({
            presence: 'withFriends',
            favoriteGroups: ['local:constructor']
        });

        expect(
            deriveWithRules([rule], {
                friendList: new Map([['friend', {}]]),
                localFriendFavorites: {}
            })
        ).toBeUndefined();
    });

    it('executes only the first match, including when that rule is already satisfied', () => {
        const firstRule = enabledRule({
            presence: 'any',
            status: 'active',
            overrideDescription: true,
            description: ''
        });
        const secondRule = enabledRule({ presence: 'any', status: 'busy' });

        expect(deriveWithRules([firstRule, secondRule])).toEqual({
            status: 'active',
            statusDescription: ''
        });
        expect(deriveWithRules([secondRule, firstRule])).toEqual({
            status: 'busy'
        });
        expect(
            deriveWithRules([firstRule, secondRule], {
                currentStatus: 'active'
            })
        ).toBeUndefined();
    });
});
