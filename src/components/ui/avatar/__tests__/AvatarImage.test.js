import { flushPromises, mount } from '@vue/test-utils';
import { afterEach, expect, it, vi } from 'vitest';
import { portalDocumentKey } from '@/lib/portalDocument';
import { Avatar, AvatarFallback, AvatarImage } from '../index';

const avatarUrl = 'https://api.vrchat.cloud/api/1/image/file_1234-abcd/2/128';
const cachedImage = 'data:image/png;base64,iVBORw0KGgo=';

afterEach(() => vi.unstubAllGlobals());

it('shows a cached VRChat avatar when the desktop window cannot load its URL', async () => {
    const getImage = vi.fn().mockResolvedValue('cached-avatar.png');
    vi.stubGlobal('AppApi', {
        GetImage: getImage,
        GetFileBase64: vi.fn().mockResolvedValue('iVBORw0KGgo=')
    });
    const popupDocument = document.implementation.createHTMLDocument();
    const wrapper = mount({
        components: { Avatar, AvatarFallback, AvatarImage },
        data: () => ({ avatarUrl }),
        template: '<Avatar><AvatarImage :src="avatarUrl" /><AvatarFallback>Placeholder</AvatarFallback></Avatar>'
    }, {
        attachTo: popupDocument.body,
        global: { provide: { [portalDocumentKey]: popupDocument } }
    });

    try {
        expect(wrapper.get('[data-slot="avatar-fallback"]').exists()).toBe(true);
        await wrapper.get('img').trigger('error');
        await flushPromises();
        expect(getImage).toHaveBeenCalledExactlyOnceWith(avatarUrl, 'desktop-avatar-file_1234-abcd', '2-128');
        expect(wrapper.get('img').attributes('src')).toBe(cachedImage);

        await wrapper.get('img').trigger('load');
        expect(wrapper.find('[data-slot="avatar-fallback"]').exists()).toBe(false);
        expect(wrapper.get('img').isVisible()).toBe(true);
    } finally {
        wrapper.unmount();
    }
});
