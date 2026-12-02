import { toast } from 'vue-sonner';
import { i18n } from '../plugins/i18n';
import { request } from '../services/request';
import { useInstanceStore } from '../stores';
const instanceReq = {
    /**
     * @type {import('../types/api/instance').GetInstance}
     */
    getInstance(params) {
        const instanceStore = useInstanceStore();
        return request(`instances/${params.worldId}:${params.instanceId}`, {
            method: 'GET'
        }).then((json) => {
            const args = {
                json,
                params,
                ref: instanceStore.applyInstance(json)
            };
            return args;
        });
    },

    /**
     * @type {import('../types/api/instance').CreateInstance}
     */
    createInstance(params) {
        const instanceStore = useInstanceStore();
        return request('instances', {
            method: 'POST',
            params
        }).then((json) => {
            const args = {
                json,
                params,
                ref: instanceStore.applyInstance(json)
            };
            return args;
        });
    },

    /**
     * @type {import('../types/api/instance').GetInstanceShortName}
     */
    getInstanceShortName(instance) {
        const params = {};
        if (instance.shortName) {
            params.shortName = instance.shortName;
        }
        return request(
            `instances/${instance.worldId}:${instance.instanceId}/shortName`,
            {
                method: 'GET',
                params
            }
        ).then((json) => {
            const args = {
                json,
                instance,
                params
            };
            return args;
        });
    },

    /**
     * @param {{ shortName: string }} params
     * @returns {Promise<{json: any, params}>}
     */
    getInstanceFromShortName(params) {
        const instanceStore = useInstanceStore();
        return request(`instances/s/${params.shortName}`, {
            method: 'GET'
        }).then((json) => {
            const args = {
                json,
                params,
                ref: instanceStore.applyInstance(json)
            };
            return args;
        });
    },

    /**
     * Send invite to current user.
     * @param {{ worldId: string, instanceId: string, shortName?: string }} instance
     * @returns {Promise<{instance, json: any, params}>}
     */
    selfInvite(instance) {
        /**
         * @type {{ shortName?: string }}
         */
        const params = {};
        if (instance.shortName) {
            params.shortName = instance.shortName;
        }
        return request(
            `invite/myself/to/${instance.worldId}:${instance.instanceId}`,
            {
                method: 'POST',
                params
            }
        )
            .then((json) => {
                return {
                    json,
                    instance,
                    params
                };
            })
            .catch((err) => {
                if (err?.error?.message) {
                    toast.error(err.error.message);
                    throw err;
                }
                toast.error(i18n.global.t('message.instance.not_allowed'));
                throw err;
            });
    },

    /**
     * Send an announcement to all players in an instance.
     * @param {{ location: string, title?: string, message: string, imageId?: string, imageVersion?: number }} params
     * @returns {Promise<{json: any, params: any}>}
     */
    instanceAnnouncement(params) {
        return request(`instances/${params.location}/announce`, {
            method: 'POST',
            params
        }).then((json) => ({ json, params }));
    },
    getInstanceCount() {
        return request('instances/count', {
            method: 'GET'
        }).then((json) => {
            return {
                json
            };
        });
    },
    updateInstance(params) {
        const instanceStore = useInstanceStore();
        const { location, ...body } = params;
        return request(`instances/${location}`, {
            method: 'PUT',
            params: body
        }).then((json) => {
            return {
                json,
                params,
                ref: instanceStore.applyInstance(json)
            };
        });
    },
    getInstanceCategories() {
        return request('instanceCategories', {
            method: 'GET'
        }).then((json) => ({ json }));
    },
    getInstanceVibes() {
        return request('instanceVibes', {
            method: 'GET'
        }).then((json) => ({ json }));
    }
};

export default instanceReq;
