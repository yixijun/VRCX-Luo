import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
const mocks = vi.hoisted(() => ({
    has: vi.fn(),
    get: vi.fn(),
    save: vi.fn(),
    remove: vi.fn(),
    getPermission: vi.fn(),
    setPermission: vi.fn(),
    generate: vi.fn(),
    copyToClipboard: vi.fn()
}));
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (key) => key }) }));
vi.mock('@/shared/utils/appActions', () => ({
    copyToClipboard: mocks.copyToClipboard
}));
vi.mock('../../services/totpSecrets', () => ({
    hasTotpSecret: mocks.has,
    getTotpSecret: mocks.get,
    saveTotpSecret: mocks.save,
    removeTotpSecret: mocks.remove,
    getTotpLoginFillAllowed: mocks.getPermission,
    setTotpLoginFillAllowed: mocks.setPermission
}));
vi.mock('../../services/totp', async (original) => ({
    ...(await original()),
    generateTotp: mocks.generate
}));
vi.mock('@/components/ui/button', () => ({
    Button: { template: '<button><slot /></button>' }
}));
vi.mock('@/components/ui/switch', () => ({
    Switch: {
        props: ['modelValue', 'disabled', 'id'],
        emits: ['update:modelValue'],
        template: `<input type="checkbox" role="switch" :id="id" :checked="modelValue" :disabled="disabled" @change="$emit('update:modelValue', $event.target.checked)" />`
    }
}));
vi.mock('@/components/ui/input-group', () => ({
    InputGroupField: {
        props: ['modelValue'],
        emits: ['update:modelValue'],
        template: `<input :value="modelValue" @input="$emit('update:modelValue', $event.target.value)" />`
    }
}));
import TotpSecretEditor from '../TotpSecretEditor.vue';
const identity = {
    username: 'alice',
    endpoint: 'https://api.vrchat.cloud/api/1'
};
const key = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

function preview(wrapper) {
    return wrapper.get('[data-testid=totp-code-preview]');
}

function dispatchClick(region, type, detail) {
    region.element.dispatchEvent(
        new MouseEvent(type, { detail, bubbles: true, cancelable: true })
    );
}

function button(wrapper, label) {
    return wrapper.findAll('button').find((item) => item.text() === label);
}

describe('TOTP settings editor', () => {
    beforeEach(() => {
        vi.resetAllMocks();
        mocks.has.mockResolvedValue(false);
        mocks.get.mockResolvedValue(null);
        mocks.getPermission.mockResolvedValue(false);
        mocks.generate.mockResolvedValue('123456');
    });
    afterEach(() => {
        vi.useRealTimers();
    });
    test('defaults login fill to off and persists explicit opt-in for this identity', async () => {
        const wrapper = mount(TotpSecretEditor, { props: { identity } });
        await flushPromises();
        expect(wrapper.get('[role=switch]').element.checked).toBe(false);
        await wrapper.get('[role=switch]').setValue(true);
        await flushPromises();
        expect(mocks.setPermission).toHaveBeenCalledWith(identity, true);
        expect(wrapper.get('[role=switch]').element.checked).toBe(true);
        wrapper.unmount();
    });
    test('keeps login fill off if the opt-in cannot be saved', async () => {
        mocks.setPermission.mockRejectedValue(new Error('storage unavailable'));
        const wrapper = mount(TotpSecretEditor, { props: { identity } });
        await flushPromises();
        await wrapper.get('[role=switch]').setValue(true);
        await flushPromises();
        expect(wrapper.get('[role=switch]').element.checked).toBe(false);
        expect(wrapper.get('[role=alert]').text()).toBe(
            'totp.preference_failed'
        );
        wrapper.unmount();
    });
    test('hides the code on entry and only generates it when explicitly revealed', async () => {
        vi.useFakeTimers();
        mocks.has.mockResolvedValue(true);
        mocks.get.mockResolvedValue(key);
        const wrapper = mount(TotpSecretEditor, { props: { identity } });
        await flushPromises();
        expect(wrapper.find('[data-testid=totp-code]').exists()).toBe(false);
        const hintId = preview(wrapper).attributes('aria-describedby');
        expect(wrapper.get(`[id="${hintId}"]`).text()).toBe('totp.code_gestures');
        expect(mocks.get).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);

        dispatchClick(preview(wrapper), 'click', 1);
        await vi.advanceTimersByTimeAsync(400);
        await flushPromises();
        expect(wrapper.get('[data-testid=totp-code]').text()).toBe('123456');
        expect(preview(wrapper).attributes('aria-expanded')).toBe('true');

        dispatchClick(preview(wrapper), 'click', 1);
        await vi.advanceTimersByTimeAsync(400);
        expect(wrapper.find('[data-testid=totp-code]').exists()).toBe(false);
        expect(vi.getTimerCount()).toBe(0);
        wrapper.unmount();
    });

    test.each([false, true])(
        'double-click copies the code with visibility unchanged from %s',
        async (revealed) => {
            vi.useFakeTimers();
            mocks.has.mockResolvedValue(true);
            mocks.get.mockResolvedValue(key);
            const wrapper = mount(TotpSecretEditor, { props: { identity } });
            await flushPromises();
            const region = preview(wrapper);
            if (revealed) {
                await region.trigger('click');
                await flushPromises();
            }

            dispatchClick(region, 'click', 1);
            dispatchClick(region, 'click', 2);
            dispatchClick(region, 'dblclick', 2);
            await flushPromises();
            await vi.advanceTimersByTimeAsync(400);

            expect(mocks.copyToClipboard).toHaveBeenCalledExactlyOnceWith(
                '123456'
            );
            expect(wrapper.find('[data-testid=totp-code]').exists()).toBe(
                revealed
            );
            wrapper.unmount();
        }
    );

    test('keeps a delayed copy from reaching the clipboard after leaving the tab', async () => {
        const result = Promise.withResolvers();
        mocks.has.mockResolvedValue(true);
        mocks.get.mockResolvedValue(key);
        mocks.generate.mockReturnValueOnce(result.promise);
        const wrapper = mount(TotpSecretEditor, { props: { identity } });
        await flushPromises();
        dispatchClick(preview(wrapper), 'dblclick', 2);
        await flushPromises();

        await wrapper.setProps({ previewActive: false });
        result.resolve('123456');
        await flushPromises();

        expect(mocks.copyToClipboard).not.toHaveBeenCalled();
        wrapper.unmount();
    });

    test('saves a key with its current code hidden', async () => {
        const wrapper = mount(TotpSecretEditor, { props: { identity } });
        await flushPromises();
        await wrapper.find('input[type=password]').setValue(key);
        mocks.get.mockResolvedValue(key);
        await button(wrapper, 'totp.save').trigger('click');
        await flushPromises();
        expect(mocks.save).toHaveBeenCalledWith(identity, key);
        expect(wrapper.find('[data-testid=totp-code]').exists()).toBe(false);
        expect(preview(wrapper)).toBeDefined();
        expect(wrapper.find('input[type=password]').element.value).toBe('');
        wrapper.unmount();
    });
    test('updates the code at the next 30-second boundary and stops on unmount', async () => {
        vi.useFakeTimers();
        vi.setSystemTime(59000);
        mocks.has.mockResolvedValue(true);
        mocks.get.mockResolvedValue(key);
        const wrapper = mount(TotpSecretEditor, { props: { identity } });
        await flushPromises();
        await preview(wrapper).trigger('click');
        await flushPromises();
        expect(mocks.generate).toHaveBeenCalledTimes(1);
        mocks.generate.mockResolvedValue('654321');
        await vi.advanceTimersByTimeAsync(1000);
        expect(wrapper.get('[data-testid=totp-code]').text()).toBe('654321');
        expect(mocks.generate).toHaveBeenLastCalledWith(key, { now: 60000 });
        wrapper.unmount();
        expect(vi.getTimerCount()).toBe(0);
    });
    test('does not save invalid keys or display codes after encryption fails', async () => {
        const wrapper = mount(TotpSecretEditor, { props: { identity } });
        await flushPromises();
        await wrapper.find('input[type=password]').setValue('invalid!');
        await wrapper.find('button').trigger('click');
        expect(mocks.save).not.toHaveBeenCalled();
        await wrapper.find('input[type=password]').setValue(key);
        mocks.save.mockRejectedValue(new Error('locked'));
        await wrapper.find('button').trigger('click');
        await flushPromises();
        expect(wrapper.get('[role=alert]').text()).toBe(
            'totp.storage_unavailable'
        );
        expect(wrapper.find('[data-testid=totp-code]').exists()).toBe(false);
        wrapper.unmount();
    });
    test('clears the current code and removes the saved key', async () => {
        mocks.has.mockResolvedValue(true);
        mocks.get.mockResolvedValue(key);
        const wrapper = mount(TotpSecretEditor, { props: { identity } });
        await flushPromises();
        await preview(wrapper).trigger('click');
        await flushPromises();
        expect(wrapper.get('[data-testid=totp-code]').text()).toBe('123456');
        await button(wrapper, 'totp.remove').trigger('click');
        await flushPromises();
        expect(mocks.remove).toHaveBeenCalledWith(identity);
        expect(wrapper.find('[data-testid=totp-code]').exists()).toBe(false);
        wrapper.unmount();
    });
    test('discards a late code after switching accounts', async () => {
        let complete;
        mocks.has.mockResolvedValue(true);
        mocks.get.mockResolvedValue(key);
        mocks.generate.mockImplementationOnce(
            () =>
                new Promise((r) => {
                    complete = r;
                })
        );
        const wrapper = mount(TotpSecretEditor, { props: { identity } });
        await flushPromises();
        await preview(wrapper).trigger('click');
        await flushPromises();
        mocks.get.mockResolvedValue(null);
        await wrapper.setProps({ identity: { ...identity, username: 'bob' } });
        await flushPromises();
        complete('123456');
        await flushPromises();
        expect(wrapper.find('[data-testid=totp-code]').exists()).toBe(false);
        expect(preview(wrapper).attributes('aria-expanded')).toBe('false');
        wrapper.unmount();
    });

    test('hides the code after leaving the System tab and keeps it hidden on return', async () => {
        vi.useFakeTimers();
        mocks.has.mockResolvedValue(true);
        mocks.get.mockResolvedValue(key);
        const wrapper = mount(TotpSecretEditor, { props: { identity } });
        await flushPromises();
        await preview(wrapper).trigger('click');
        await flushPromises();
        expect(wrapper.get('[data-testid=totp-code]').text()).toBe('123456');

        await wrapper.setProps({ previewActive: false });
        await wrapper.setProps({ previewActive: true });
        expect(wrapper.find('[data-testid=totp-code]').exists()).toBe(false);
        expect(preview(wrapper).attributes('aria-expanded')).toBe('false');
        expect(vi.getTimerCount()).toBe(0);
        wrapper.unmount();
    });
});
