import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
    appId: "org.livesplitone.app",
    appName: "LiveSplit One",
    webDir: "dist",
    android: {
        // 局域网遥控走 ws://，Android 9+ 默认拦截明文流量，这里放开。
        allowMixedContent: true,
        backgroundColor: "#000000",
    },
    server: {
        // 必须用 https://localhost 而不是 file://：
        // 1. WASM 的流式编译要求安全上下文；
        // 2. navigator.wakeLock 也只在安全上下文可用；
        // 3. file:// 下 fetch() 无法读取 wasm，会直接白屏。
        androidScheme: "https",
    },
};

export default config;
