/**
 * 原生壳（Capacitor）能力的最小封装。
 *
 * 这里刻意不 `import` 任何 Capacitor 包，全部走 `window.Capacitor` 全局对象：
 * 纯 Web 构建不会多打一个字节，桌面 Tauri 构建也不会受影响。
 */

interface CapacitorPlugin {
    addListener?: (event: string, cb: (...args: any[]) => void) => any;
    writeFile?: (options: {
        path: string;
        data: string;
        directory?: string;
        recursive?: boolean;
    }) => Promise<{ uri: string }>;
    share?: (options: {
        title?: string;
        url?: string;
        dialogTitle?: string;
    }) => Promise<void>;
    minimizeApp?: () => Promise<void>;
}

interface CapacitorGlobal {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: Record<string, CapacitorPlugin | undefined>;
}

function capacitor(): CapacitorGlobal | undefined {
    return (window as unknown as { Capacitor?: CapacitorGlobal }).Capacitor;
}

/** 是否运行在 Capacitor 原生壳里（Android App）。 */
export function isNativeApp(): boolean {
    return capacitor()?.isNativePlatform?.() === true;
}

export function isAndroidApp(): boolean {
    return isNativeApp() && capacitor()?.getPlatform?.() === "android";
}

function plugin(name: string): CapacitorPlugin | undefined {
    return capacitor()?.Plugins?.[name];
}

/**
 * 把 BlobPart 统一转成 base64。
 * 分块处理，避免大文件（几十 MB 的 .lss 不会，但图片布局可能会）爆调用栈。
 */
async function toBase64(data: BlobPart): Promise<string> {
    let buffer: ArrayBuffer;
    if (typeof data === "string") {
        buffer = new TextEncoder().encode(data).buffer as ArrayBuffer;
    } else if (data instanceof Blob) {
        buffer = await data.arrayBuffer();
    } else if (data instanceof ArrayBuffer) {
        buffer = data;
    } else {
        const view = data as ArrayBufferView;
        buffer = view.buffer.slice(
            view.byteOffset,
            view.byteOffset + view.byteLength,
        ) as ArrayBuffer;
    }

    const bytes = new Uint8Array(buffer);
    const chunkSize = 0x8000;
    let binary = "";
    for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
}

/**
 * 在原生壳里保存文件。
 *
 * WebView 里的 `<a download>` 不会触发任何下载（Android WebView 默认没有
 * DownloadListener），所以必须走 Filesystem 写缓存目录，再交给系统分享面板，
 * 让用户存到「下载」或直接发送出去。
 *
 * @returns true 表示已交给原生处理；false 表示当前不是原生环境，调用方应回退。
 */
export async function saveFileNative(
    filename: string,
    data: BlobPart,
): Promise<boolean> {
    if (!isNativeApp()) {
        return false;
    }

    const filesystem = plugin("Filesystem");
    const share = plugin("Share");

    if (filesystem?.writeFile == null) {
        return false;
    }

    const base64 = await toBase64(data);
    const { uri } = await filesystem.writeFile({
        path: filename,
        data: base64,
        directory: "CACHE",
        recursive: true,
    });

    // 没有 Share 插件时至少文件已经落在应用缓存目录里，返回成功避免误报。
    if (share?.share != null) {
        await share.share({
            title: filename,
            url: uri,
            dialogTitle: filename,
        });
    }

    return true;
}

/**
 * 安装 Android 返回键处理。
 *
 * @param onBack 返回 true 表示已消费该事件（例如关闭了某个菜单）。
 */
export function installBackButtonHandler(
    onBack: () => boolean,
): (() => void) | undefined {
    const app = plugin("App");
    if (app?.addListener == null) {
        return undefined;
    }

    const handle = app.addListener("backButton", () => {
        if (onBack()) {
            return;
        }
        // 退到后台而不是直接杀掉进程：计时中途误触返回不应该丢成绩。
        app.minimizeApp?.();
    });

    return () => {
        handle?.then?.((h: { remove?: () => void }) => h?.remove?.());
    };
}
