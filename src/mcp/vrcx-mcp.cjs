/* VRCX-Luo MCP stdio adapter. No third-party dependencies. */
/* global require, Buffer */
'use strict';

const net = require('node:net');
const readline = require('node:readline');
const path = require('node:path');
const { tmpdir } = require('node:os');

const pipe = process.env.VRCX_MCP_PIPE ?? process.argv[2];
const token = process.env.VRCX_MCP_TOKEN;
if (
    !/^vrcx-ai-[a-f0-9]{32}$/.test(pipe ?? '') ||
    !/^[A-F0-9]{64}$/.test(token ?? '')
) {
    process.stderr.write(
        'Set the pipe and VRCX_MCP_TOKEN from the VRCX-Luo MCP dialog.\n'
    );
    process.exitCode = 1;
} else {
    const endpoint =
        process.platform === 'win32'
            ? '\\\\.\\pipe\\' + pipe
            : path.join(tmpdir(), 'CoreFxPipe_' + pipe);
    let running = 0;
    const input = readline.createInterface({
        input: process.stdin,
        terminal: false,
        crlfDelay: Infinity
    });
    input.on('line', async (line) => {
        let message;
        try {
            if (Buffer.byteLength(line, 'utf8') > 31_000) throw new Error();
            message = JSON.parse(line);
        } catch {
            return write({
                jsonrpc: '2.0',
                id: null,
                error: { code: -32700, message: 'Invalid MCP message' }
            });
        }
        if (!message || typeof message.method !== 'string') return;
        if (running >= 4)
            return error(message, 'Too many concurrent VRCX-Luo requests');
        running++;
        try {
            const reply = await exchange(
                endpoint,
                JSON.stringify({ token, message })
            );
            if (reply !== null) write(reply);
            else error(message, 'VRCX-Luo did not return a response');
        } catch {
            error(
                message,
                'VRCX-Luo MCP is stopped, busy, or the connection credentials have expired'
            );
        } finally {
            running--;
        }
    });
}

function write(message) {
    process.stdout.write(JSON.stringify(message) + '\n');
}

function error(message, detail) {
    if (Object.hasOwn(message, 'id'))
        write({
            jsonrpc: '2.0',
            id: message.id,
            error: { code: -32000, message: detail }
        });
}

function exchange(endpoint, payload) {
    return new Promise((resolve, reject) => {
        const socket = net.createConnection(endpoint);
        let data = '';
        socket.setEncoding('utf8');
        socket.setTimeout(36_000, () => socket.destroy(new Error('Timeout')));
        socket.once('connect', () => socket.write(payload + '\n'));
        socket.once('error', reject);
        socket.once('close', () => reject(new Error('Disconnected')));
        socket.on('data', (chunk) => {
            data += chunk;
            if (data.length > 65_537) {
                socket.destroy(new Error('Response too large'));
                return;
            }
            const delimiter = data.indexOf('\n');
            if (delimiter < 0) return;
            try {
                resolve(JSON.parse(data.slice(0, delimiter)));
                socket.destroy();
            } catch (error) {
                socket.destroy(error);
            }
        });
    });
}
