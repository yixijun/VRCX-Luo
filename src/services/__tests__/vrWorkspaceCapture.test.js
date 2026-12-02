import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    createVrWorkspaceCapture,
    validateInput
} from '../../../src-electron/vrWorkspaceCapture.cjs';

describe('Electron VR workspace transport', () => {
    let client, contents, capture, publish;
    beforeEach(() => {
        vi.useFakeTimers();
        client = {
            on: vi.fn(),
            removeListener: vi.fn(),
            isAttached: vi.fn(() => true),
            attach: vi.fn(),
            detach: vi.fn(),
            sendCommand: vi.fn(async (method) =>
                method === 'Page.getLayoutMetrics'
                    ? {
                          cssVisualViewport: {
                              clientWidth: 1000,
                              clientHeight: 800
                          }
                      }
                    : { data: 'frame' }
            )
        };
        contents = {
            debugger: client,
            session: new EventEmitter(),
            isDestroyed: () => false,
            executeJavaScript: vi.fn()
        };
        publish = vi.fn();
        capture = createVrWorkspaceCapture({
            getWindow: () => ({
                webContents: contents,
                isDestroyed: () => false
            }),
            publish
        });
    });
    afterEach(async () => {
        await capture.setEnabled(false);
        vi.useRealTimers();
    });
    it('uses CSS viewport dimensions so zoom cannot truncate the click area', async () => {
        await capture.setEnabled(true);
        expect(client.sendCommand).toHaveBeenCalledWith(
            'Emulation.setDeviceMetricsOverride',
            expect.objectContaining({ width: 1024, height: 944 })
        );
        await vi.advanceTimersByTimeAsync(1);
        await capture.input({ type: 'up', x: 1, y: 1 });
        expect(client.sendCommand).toHaveBeenCalledWith(
            'Input.dispatchMouseEvent',
            expect.objectContaining({ x: 999.5, y: 799.5 })
        );
        expect(publish).toHaveBeenCalledWith(
            expect.stringContaining('data:image/jpeg;base64,frame')
        );
    });
    it('forwards a double click and releases a canceled press outside the content', async () => {
        await capture.setEnabled(true);
        const point = { x: 0.5, y: 0.5, button: 'left' };
        await capture.input({ type: 'down', ...point, pressed: true });
        await capture.input({ type: 'up', ...point });
        await capture.input({ type: 'down', ...point, pressed: true });
        expect(client.sendCommand).toHaveBeenLastCalledWith(
            'Input.dispatchMouseEvent',
            expect.objectContaining({ type: 'mousePressed', clickCount: 2 })
        );
        await capture.input({ type: 'cancel', button: 'left' });
        expect(client.sendCommand).toHaveBeenLastCalledWith(
            'Input.dispatchMouseEvent',
            expect.objectContaining({
                type: 'mouseReleased',
                x: -1,
                y: -1,
                clickCount: 0
            })
        );
    });
    it('rejects input after close and restores the viewport without detaching existing developer tools', async () => {
        await capture.setEnabled(true);
        await capture.setEnabled(false);
        expect(await capture.input({ type: 'key', key: 'Enter' })).toBe(false);
        expect(client.sendCommand).toHaveBeenCalledWith(
            'Emulation.clearDeviceMetricsOverride'
        );
        expect(client.detach).not.toHaveBeenCalled();
    });
    it('expires capture when the dashboard stops renewing its lease', async () => {
        await capture.setEnabled(true);
        await vi.advanceTimersByTimeAsync(16000);
        expect(contents.executeJavaScript).toHaveBeenCalledWith(
            'window.closeVrWorkspace?.()'
        );
        expect(await capture.input({ type: 'key', key: 'Enter' })).toBe(false);
    });
    it('uses the VR picker for Electron downloads and preserves existing files', async () => {
        const folder = await mkdtemp(join(tmpdir(), 'vrcx-test-save-'));
        try {
            const existing = join(folder, 'report.json');
            await writeFile(existing, 'existing');
            contents.executeJavaScript.mockResolvedValue([existing]);
            await capture.setEnabled(true);
            const done = vi.fn();
            const item = {
                getFilename: () => 'report.json',
                setSavePath: vi.fn(),
                once: done
            };
            contents.session.emit('will-download', {}, item, contents);
            const staged = item.setSavePath.mock.lastCall[0];
            await writeFile(staged, 'new report');
            await done.mock.lastCall[1]({}, 'completed');
            expect(contents.executeJavaScript).toHaveBeenCalledWith(
                'window.chooseVrUploadFiles(\'save\', {"filename":"report.json"})'
            );
            expect(await readFile(existing, 'utf8')).toBe('existing');
            expect(
                await readFile(join(folder, 'report (1).json'), 'utf8')
            ).toBe('new report');
            await expect(readFile(staged)).rejects.toMatchObject({
                code: 'ENOENT'
            });
        } finally {
            await rm(folder, { recursive: true, force: true });
        }
    });
    it('validates native input before passing it to Chromium', () => {
        expect(validateInput({ type: 'down', x: -0.1, y: 0 })).toBe(false);
        expect(validateInput({ type: 'text', text: '<中文>' })).toBe(true);
        expect(
            validateInput({ type: 'scroll', x: 0.5, y: 0.5, deltaY: Infinity })
        ).toBe(false);
        expect(validateInput({ type: 'key', key: 'F12' })).toBe(false);
    });
});
