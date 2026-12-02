<template>
    <section ref="root" class="workspace-panel">
        <header class="workspace-toolbar">
            <strong><i class="ri-layout-grid-line" aria-hidden="true" /> VR 工作区</strong>
            <div class="workspace-tools" aria-label="手柄输入工具">
                <template v-if="inputTools">
                    <button data-workspace-button :disabled="!connected" @click="command('paste')">粘贴</button>
                    <button data-workspace-button :disabled="!connected" @click="key('SelectAll')">全选</button>
                    <button data-workspace-button :disabled="!connected" @click="key('Backspace')">退格</button>
                    <button data-workspace-button :disabled="!connected" @click="key('Enter')">回车</button>
                </template>
                <template v-else>
                    <button data-workspace-button :disabled="!connected" @click="command('keyboard')">
                        <i class="ri-keyboard-line" aria-hidden="true" /> 键盘
                    </button>
                    <button data-workspace-button :disabled="!connected" @click="rightClick">右键</button>
                    <button data-workspace-button :disabled="!connected" @click="key('Escape')">关闭弹窗</button>
                </template>
                <button data-workspace-button :aria-pressed="inputTools" @click="inputTools = !inputTools">
                    输入工具
                </button>
            </div>
            <button class="workspace-exit" data-workspace-button @click="$emit('close')">
                <i class="ri-arrow-left-line" aria-hidden="true" /> 快捷控制
            </button>
        </header>
        <div ref="imageArea" class="workspace-image">
            <img v-if="connected" :src="image" alt="VRCX-Luo VR 工作区" draggable="false" />
            <div v-else class="workspace-loading" role="status">
                <i :class="error ? 'ri-link-unlink-m' : 'ri-layout-grid-line'" aria-hidden="true" />
                <h2>{{ error ? '连接中断' : '正在打开工作区' }}</h2>
                <p v-if="error">{{ error }}</p>
                <button v-if="error" data-workspace-button @click="open">重试</button>
            </div>
        </div>
        <span
            v-if="pointer.visible"
            class="workspace-pointer"
            :style="{ left: `${pointer.x * 100}%`, top: `${pointer.y * 100}%` }" />
    </section>
</template>

<script setup>
    import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
    import { createVrButtonPointer, isVrPointerPoint, mapWorkspacePoint } from '../workspace/input';
    defineEmits(['close']);
    const root = ref(null);
    const imageArea = ref(null);
    const image = ref('');
    const error = ref('');
    const inputTools = ref(false);
    const connected = computed(() => !!image.value && !error.value);
    const pointer = ref({ x: 0.5, y: 0.5, visible: false });
    const toolbarPointer = createVrButtonPointer('[data-workspace-button]');
    let heartbeat, timeout;
    let last = { x: 0.5, y: 0.5 };
    let lastMove = 0;
    let pressedButton = '';
    let viewport = { width: 1024, height: 944 };
    async function command(type, input) {
        try {
            const ok = await AppApiVr.SubmitDashboardAction(
                JSON.stringify({
                    id: `workspace-${Date.now()}-${Math.random().toString(36).slice(2)}`,
                    action: 'workspace',
                    type,
                    input
                })
            );
            if (!ok) error.value = '连接已断开，请重试';
        } catch {
            error.value = '连接已断开，请重试';
        }
    }
    function key(key) {
        command('input', { type: 'key', key });
    }
    function rightClick() {
        if (!connected.value || pressedButton) return;
        command('input', { type: 'down', ...last, button: 'right', pressed: true });
        command('input', { type: 'up', ...last, button: 'right' });
    }
    function cancelPress() {
        if (!pressedButton) return;
        command('input', { type: 'cancel', button: pressedButton });
        pressedButton = '';
    }
    function frame(json) {
        const data = JSON.parse(json);
        if (!data.image?.startsWith('data:image/jpeg;base64,')) return;
        image.value = data.image;
        if (data.width > 0 && data.height > 0) viewport = { width: data.width, height: data.height };
        error.value = '';
        waitForFrame();
    }
    function status(json) {
        const result = JSON.parse(json);
        error.value = result.error || '';
        if (result.closed || result.error) {
            clearTimeout(timeout);
            cancelPress();
            image.value = '';
        }
    }
    function input(json) {
        const event = JSON.parse(json);
        if (!root.value) return;
        if (Number.isFinite(event.scroll)) {
            if (!connected.value) return;
            command('input', {
                type: 'scroll',
                ...last,
                deltaY: Math.max(-1200, Math.min(1200, event.scroll)),
                deltaX: Math.max(-1200, Math.min(1200, event.scrollX || 0))
            });
            return;
        }
        toolbarPointer.update(root.value, event);
        if (event.phase === 'leave' || !isVrPointerPoint(event)) {
            pointer.value.visible = false;
            cancelPress();
            return;
        }
        pointer.value = { ...event, visible: true };
        const rect = root.value.getBoundingClientRect();
        const mapped = mapWorkspacePoint(
            rect,
            imageArea.value.getBoundingClientRect(),
            event.x,
            event.y,
            viewport.width,
            viewport.height
        );
        const button = event.button || 'left';
        if (!mapped || !connected.value) {
            if (event.phase === 'up' && pressedButton === button) cancelPress();
            return;
        }
        last = mapped;
        if (event.phase === 'down') {
            if (pressedButton) return;
            pressedButton = button;
            command('input', { type: 'down', ...mapped, button, pressed: true });
        } else if (event.phase === 'up') {
            if (pressedButton !== button) return;
            command('input', { type: 'up', ...mapped, button });
            pressedButton = '';
        } else if (Date.now() - lastMove >= 30) {
            lastMove = Date.now();
            command('input', { type: 'move', ...mapped, pressed: !!pressedButton, button: pressedButton || button });
        }
    }
    function waitForFrame() {
        clearTimeout(timeout);
        timeout = setTimeout(() => {
            cancelPress();
            image.value = '';
            error.value = '工作区未响应，请重试';
        }, 12000);
    }
    function open() {
        error.value = '';
        image.value = '';
        waitForFrame();
        command('open');
    }
    onMounted(() => {
        open();
        heartbeat = setInterval(() => {
            if (!error.value) command('ping');
        }, 3000);
    });
    onBeforeUnmount(() => {
        clearInterval(heartbeat);
        clearTimeout(timeout);
        toolbarPointer.clear();
        cancelPress();
        command('close');
    });
    defineExpose({ frame, status, input });
</script>

<style scoped>
    .workspace-panel {
        position: absolute;
        left: 0;
        top: 512px;
        width: 1024px;
        height: 1024px;
        background: var(--vr-bg);
        color: var(--vr-text);
        overflow: hidden;
        border-radius: 18px;
        display: flex;
        flex-direction: column;
        box-sizing: border-box;
    }
    .workspace-toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex: 0 0 80px;
        gap: 16px;
        padding: 0 20px;
        box-sizing: border-box;
        background: var(--vr-bg-surface);
        box-shadow: inset 0 -1px var(--vr-border-strong);
    }
    .workspace-toolbar strong {
        display: flex;
        align-items: center;
        gap: 10px;
        flex: 1;
        font-size: 22px;
        white-space: nowrap;
    }
    .workspace-toolbar strong i {
        color: var(--status-joinme);
        font-size: 26px;
    }
    .workspace-tools {
        display: flex;
        gap: 8px;
    }
    button {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 8px;
        min-height: 52px;
        border: 1px solid var(--vr-border-strong);
        border-radius: 12px;
        background: var(--vr-bg);
        color: var(--vr-text);
        font-size: 18px;
        white-space: nowrap;
        padding: 10px 14px;
        cursor: pointer;
    }
    button:not(:disabled):is(:hover, [data-vr-pointed], [aria-pressed='true']) {
        border-color: var(--status-joinme);
        background: color-mix(in oklab, var(--status-joinme) 12%, var(--vr-bg));
    }
    button:not(:disabled)[data-vr-pressed][data-vr-pointed] {
        box-shadow: inset 0 0 0 2px var(--status-joinme);
    }
    button:disabled {
        opacity: 0.45;
        cursor: default;
    }
    .workspace-image {
        flex: 1;
        min-height: 0;
        position: relative;
        overflow: hidden;
    }
    img {
        display: block;
        width: 100%;
        height: 100%;
        object-fit: contain;
        user-select: none;
        pointer-events: none;
    }
    .workspace-loading {
        height: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 18px;
    }
    .workspace-loading > i {
        font-size: 56px;
        color: var(--status-joinme);
    }
    h2 {
        font-size: 30px;
    }
    p {
        font-size: 20px;
        color: var(--vr-text-secondary);
    }
    .workspace-pointer {
        position: absolute;
        width: 10px;
        height: 10px;
        background: var(--status-joinme);
        border: 2px solid white;
        border-radius: 50%;
        transform: translate(-50%, -50%);
        pointer-events: none;
        z-index: 100;
    }
</style>
