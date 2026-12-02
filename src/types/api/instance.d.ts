import { BaseWorld } from '../common';

// Exported API functions
export type GetInstance = (params: {
    worldId: string;
    instanceId: string;
}) => Promise<{
    json: GetInstanceResponse;
    ref: GetInstanceResponse;
    params: { worldId: string; instanceId: string };
}>;

export type CreateInstance = (params: {
    worldId: string;
    type: string;
    region: string;
    ownerId: string;
    roleIds?: string[];
    groupAccessType?: string;
    canRequestInvite?: boolean;
    queueEnabled?: boolean;
    minimumAvatarPerformance?: 'None' | 'Poor' | 'Medium' | 'Good';
    description?: string;
    languages?: string[];
    categoryId?: string;
    vibeIds?: string[];
}) => Promise<{
    json: any;
    params: any;
    ref: GetInstanceResponse;
}>;

export type GetInstanceShortName = (instance: {
    worldId: string;
    instanceId: string;
    shortName?: string;
}) => Promise<{
    json: GetInstanceShortNameResponse;
    instance: { worldId: string; instanceId: string };
    params?: { shortName: string };
}>;

export type InstanceAnnouncement = {
    location: string;
    title?: string;
    message: string;
    imageId?: string;
    imageVersion?: number;
};

// Internal response types
interface GetInstanceResponse {
    active: boolean;
    ageGate: boolean;
    canRequestInvite: boolean;
    capacity: number;
    clientNumber: string;
    closedAt: string | null;
    contentSettings: Record<string, any>;
    displayName: string | null;
    full: boolean;
    gameServerVersion: number;
    hardClose: string | null;
    hasCapacityForYou: boolean;
    hidden: string;
    id: string;
    instanceId: string;
    instancePersistenceEnabled: boolean | null;
    location: string;
    minimumAvatarPerformance: string | null;
    n_users: number;
    name: string;
    ownerId: string;
    permanent: boolean;
    photonRegion: string;
    platforms: {
        android: number;
        ios: number;
        standalonewindows: number;
    };
    playerPersistenceEnabled: boolean;
    queueEnabled: boolean;
    queueSize: number;
    recommendedCapacity: number;
    region: string;
    secureName: string;
    shortName: string | null;
    strict: boolean;
    tags: string[];
    type: string;
    userCount: number;
    world: BaseWorld & {
        defaultContentSettings: Record<string, any>;
        urlList: any[];
        version: number;
        visits: number;
    };
    worldId: string;
}

interface GetInstanceShortNameResponse {
    secureName: string;
    shortName: string;
}
