/* global module */
const { constants, mkdtempSync, promises: fs } = require('node:fs');
const { tmpdir } = require('node:os');
const { basename, dirname, extname, isAbsolute, join } = require('node:path');

// The 1024px square overlay reserves the top 80px for the controller toolbar.
const WIDTH = 1024;
const HEIGHT = 944;

function validateInput(input) {
    if (!input || typeof input !== 'object') return false;
    if (input.type === 'text')
        return (
            typeof input.text === 'string' &&
            input.text.length > 0 &&
            input.text.length <= 1024
        );
    if (input.type === 'key')
        return [
            'Escape',
            'Enter',
            'Backspace',
            'Tab',
            'ArrowUp',
            'ArrowDown',
            'ArrowLeft',
            'ArrowRight',
            'SelectAll'
        ].includes(input.key);
    if (input.button && !['left', 'right', 'middle'].includes(input.button))
        return false;
    if (input.type === 'cancel') return true;
    if (!['move', 'down', 'up', 'scroll'].includes(input.type)) return false;
    if (
        ![input.x, input.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 1)
    )
        return false;
    return (
        input.type !== 'scroll' ||
        [input.deltaX || 0, input.deltaY || 0].every(
            (n) => Number.isFinite(n) && Math.abs(n) <= 1200
        )
    );
}

function createVrWorkspaceCapture({ getWindow, publish }) {
    let active = false,
        session = 0,
        lease = 0,
        ownsDebugger = false,
        timer;
    let viewportWidth = WIDTH,
        viewportHeight = HEIGHT;
    let pressedButton = null;
    let lastClick = null;
    let downloadSession = null;
    let pendingSaves = Promise.resolve();
    const debuggerClient = () => getWindow()?.webContents?.debugger;

    async function saveWithoutOverwrite(staged, target) {
        const extension = extname(target);
        const filename = basename(target, extension);
        for (let suffix = 0; ; suffix++) {
            const destination = suffix
                ? join(dirname(target), `${filename} (${suffix})${extension}`)
                : target;
            try {
                await fs.copyFile(staged, destination, constants.COPYFILE_EXCL);
                return;
            } catch (error) {
                if (error.code !== 'EEXIST') throw error;
            }
        }
    }

    function onDownload(_event, item, contents) {
        if (!active || contents !== getWindow()?.webContents) return;
        const generation = session;
        let folder;
        try {
            folder = mkdtempSync(join(tmpdir(), 'vrcx-workspace-download-'));
            const staged = join(folder, 'download');
            const filename = basename(item.getFilename()) || 'download';
            item.setSavePath(staged);
            item.once('done', (_event, state) => {
                pendingSaves = pendingSaves.then(async () => {
                    try {
                        if (
                            state !== 'completed' ||
                            !active ||
                            session !== generation
                        )
                            return;
                        const paths = await contents.executeJavaScript(
                            `window.chooseVrUploadFiles('save', ${JSON.stringify({ filename })})`
                        );
                        if (
                            typeof paths?.[0] === 'string' &&
                            isAbsolute(paths[0])
                        ) {
                            await saveWithoutOverwrite(staged, paths[0]);
                        }
                    } catch {
                        if (!contents.isDestroyed()) {
                            await contents
                                .executeJavaScript(
                                    'window.reportVrDownloadFailure?.()'
                                )
                                .catch(() => {});
                        }
                    } finally {
                        await fs
                            .rm(folder, { recursive: true, force: true })
                            .catch(() => {});
                    }
                });
                return pendingSaves;
            });
        } catch {
            if (folder)
                void fs
                    .rm(folder, { recursive: true, force: true })
                    .catch(() => {});
            item.cancel();
            void contents
                .executeJavaScript('window.reportVrDownloadFailure?.()')
                .catch(() => {});
        }
    }

    async function cancelPress(client, button) {
        if (pressedButton !== button || !button) return;
        pressedButton = null;
        lastClick = null;
        await client.sendCommand('Input.dispatchMouseEvent', {
            type: 'mouseReleased',
            x: -1,
            y: -1,
            button,
            buttons: 0,
            clickCount: 0
        });
    }
    async function onProtocolMessage(_event, method, data) {
        if (!active || method !== 'Page.fileChooserOpened') return;
        try {
            const files = await getWindow().webContents.executeJavaScript(
                `window.chooseVrUploadFiles(${JSON.stringify(data.mode)})`
            );
            if (active && Array.isArray(files) && files.length)
                await debuggerClient().sendCommand('DOM.setFileInputFiles', {
                    files,
                    backendNodeId: data.backendNodeId
                });
        } catch {
            /* Closing the workspace cancels pending file inputs. */
        }
    }
    async function stop() {
        active = false;
        session++;
        clearTimeout(timer);
        downloadSession?.removeListener('will-download', onDownload);
        downloadSession = null;
        const client = debuggerClient();
        if (client?.isAttached()) {
            client.removeListener('message', onProtocolMessage);
            try {
                await cancelPress(client, pressedButton).catch(() => {});
                await client.sendCommand('Page.setInterceptFileChooserDialog', {
                    enabled: false
                });
            } catch {
                /* Window may be closing. */
            }
            try {
                await client.sendCommand(
                    'Emulation.clearDeviceMetricsOverride'
                );
            } catch {
                /* Window may be closing. */
            }
            if (ownsDebugger) client.detach();
        }
        pressedButton = null;
        lastClick = null;
        ownsDebugger = false;
        const contents = getWindow()?.webContents;
        if (contents && !contents.isDestroyed())
            await contents.executeJavaScript('window.closeVrWorkspace?.()');
        return true;
    }
    async function frame(generation) {
        if (!active || generation !== session) return;
        if (Date.now() > lease || !getWindow() || getWindow().isDestroyed()) {
            await stop();
            return;
        }
        try {
            const metrics = await debuggerClient().sendCommand(
                'Page.getLayoutMetrics'
            );
            viewportWidth = metrics.cssVisualViewport.clientWidth;
            viewportHeight = metrics.cssVisualViewport.clientHeight;
            const result = await debuggerClient().sendCommand(
                'Page.captureScreenshot',
                {
                    format: 'jpeg',
                    quality: 82,
                    fromSurface: true,
                    captureBeyondViewport: false,
                    clip: {
                        x: 0,
                        y: 0,
                        width: viewportWidth,
                        height: viewportHeight,
                        scale: 1
                    }
                }
            );
            if (!active || generation !== session) return;
            publish(
                JSON.stringify({
                    image: `data:image/jpeg;base64,${result.data}`,
                    width: viewportWidth,
                    height: viewportHeight
                })
            );
            timer = setTimeout(() => frame(generation), 100);
        } catch {
            await stop();
        }
    }
    async function setEnabled(enabled) {
        if (typeof enabled !== 'boolean')
            throw new TypeError('enabled must be boolean');
        if (!enabled) return stop();
        lease = Date.now() + 15000;
        if (active) return true;
        const client = debuggerClient();
        if (!client) return false;
        try {
            ownsDebugger = !client.isAttached();
            if (ownsDebugger) client.attach('1.3');
            client.on('message', onProtocolMessage);
            await client.sendCommand('Page.enable');
            await client.sendCommand('Page.setInterceptFileChooserDialog', {
                enabled: true
            });
            await client.sendCommand('Emulation.setDeviceMetricsOverride', {
                width: WIDTH,
                height: HEIGHT,
                deviceScaleFactor: 1,
                mobile: false
            });
            active = true;
            downloadSession = getWindow()?.webContents?.session;
            downloadSession?.on('will-download', onDownload);
            frame(++session);
            return true;
        } catch {
            await stop();
            return false;
        }
    }
    async function input(event) {
        if (!active || !validateInput(event)) return false;
        lease = Date.now() + 15000;
        const client = debuggerClient();
        if (event.type === 'text')
            await client.sendCommand('Input.insertText', { text: event.text });
        else if (event.type === 'key') {
            const code = {
                Escape: 27,
                Enter: 13,
                Backspace: 8,
                Tab: 9,
                ArrowLeft: 37,
                ArrowUp: 38,
                ArrowRight: 39,
                ArrowDown: 40,
                SelectAll: 65
            }[event.key];
            const key = event.key === 'SelectAll' ? 'a' : event.key;
            await client.sendCommand('Input.dispatchKeyEvent', {
                type: 'keyDown',
                key,
                modifiers: event.key === 'SelectAll' ? 2 : 0,
                windowsVirtualKeyCode: code,
                ...(event.key === 'Enter' ? { text: '\r' } : {})
            });
            await client.sendCommand('Input.dispatchKeyEvent', {
                type: 'keyUp',
                key,
                windowsVirtualKeyCode: code
            });
        } else if (event.type === 'cancel') {
            await cancelPress(client, event.button || 'left');
        } else {
            const button = event.button || 'left';
            if (event.type === 'down') {
                const now = Date.now();
                const isDoubleClick =
                    lastClick?.count === 1 &&
                    lastClick.button === button &&
                    now - lastClick.time < 500 &&
                    Math.abs(event.x - lastClick.x) < 0.01 &&
                    Math.abs(event.y - lastClick.y) < 0.01;
                lastClick = {
                    button,
                    time: now,
                    x: event.x,
                    y: event.y,
                    count: isDoubleClick ? 2 : 1
                };
                pressedButton = button;
            }
            if (event.type === 'up' && pressedButton === button)
                pressedButton = null;
            const params = {
                type: {
                    move: 'mouseMoved',
                    down: 'mousePressed',
                    up: 'mouseReleased',
                    scroll: 'mouseWheel'
                }[event.type],
                x: Math.min(event.x * viewportWidth, viewportWidth - 0.5),
                y: Math.min(event.y * viewportHeight, viewportHeight - 0.5),
                button:
                    event.type === 'scroll' ||
                    (event.type === 'move' && !event.pressed)
                        ? 'none'
                        : button,
                buttons: event.pressed
                    ? { left: 1, right: 2, middle: 4 }[button]
                    : 0,
                clickCount: ['down', 'up'].includes(event.type)
                    ? lastClick?.count || 1
                    : 0
            };
            if (event.type === 'scroll') {
                params.deltaX = event.deltaX || 0;
                params.deltaY = event.deltaY || 0;
            }
            await client.sendCommand('Input.dispatchMouseEvent', params);
        }
        return true;
    }
    return { setEnabled, input };
}
module.exports = { createVrWorkspaceCapture, validateInput };
