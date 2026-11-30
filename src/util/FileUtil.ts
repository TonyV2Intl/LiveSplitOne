import { isNativeApp, saveFileNative } from "../platform/Native";
import { type Option } from "./OptionUtil";

// Workaround for Chrome sometimes garbage collecting the input element while it
// is being used, preventing the onchange event from triggering.
// @ts-expect-error Unused variable due to above issue
let fileInputElement = null; // eslint-disable-line

export const FILE_EXT_SPLITS = ".lss";
export const FILE_EXT_LAYOUTS = ".ls1l,.lsl";
export const FILE_EXT_IMAGES = "image/*";

/**
 * Android 的文件选择器严格按 MIME 类型过滤，而 MIME 只能由系统根据扩展名
 * 推导。`.lss` / `.lsl` / `.ls1l` 没有系统级映射，Capacitor 把它们解析成空
 * 的类型列表交给 Intent，结果是一个文件都不可选。原生壳里遇到纯扩展名就
 * 退化为不限类型，真正的校验交给后面的解析器。
 */
function resolveAccept(accept: string): string {
    if (!isNativeApp()) {
        return accept;
    }
    const hasExtension = accept
        .split(",")
        .some((token) => token.trim().startsWith("."));
    return hasExtension ? "*/*" : accept;
}

function openFile(accept: string): Promise<File | undefined> {
    return new Promise((resolve) => {
        const input = document.createElement("input");
        input.setAttribute("type", "file");
        input.setAttribute("accept", resolveAccept(accept));
        input.onchange = () => {
            const file: Option<File> = input.files?.[0];
            if (file === undefined) {
                resolve(undefined);
                return;
            }
            resolve(file);
        };
        input.click();
        fileInputElement = input;
    });
}

export async function convertFileToArrayBuffer(
    file: File,
): Promise<[ArrayBuffer, File] | Error> {
    return new Promise((resolve: (_: [ArrayBuffer, File] | Error) => void) => {
        try {
            const reader = new FileReader();
            reader.onload = () => {
                const contents = reader.result as Option<ArrayBuffer>;
                if (contents != null) {
                    resolve([contents, file]);
                } else {
                    resolve(new Error("Failed to read the file."));
                }
            };
            reader.onerror = () => {
                resolve(new Error("Failed to read the file."));
            };
            reader.readAsArrayBuffer(file);
        } catch (e) {
            if (e instanceof Error) {
                resolve(e);
            } else {
                resolve(new Error("Unknown error while reading the file."));
            }
        }
    });
}

export async function openFileAsArrayBuffer(
    accept: string,
): Promise<[ArrayBuffer, File] | Error | undefined> {
    const file = await openFile(accept);
    if (file === undefined) {
        return undefined;
    }
    return convertFileToArrayBuffer(file);
}

export async function convertFileToString(
    file: File,
): Promise<[string, File] | Error> {
    return new Promise((resolve: (_: [string, File] | Error) => void) => {
        try {
            const reader = new FileReader();
            reader.onload = () => {
                const contents = reader.result as Option<string>;
                if (contents != null) {
                    resolve([contents, file]);
                } else {
                    resolve(new Error("Failed to read the file."));
                }
            };
            reader.onerror = () => {
                resolve(new Error("Failed to read the file."));
            };
            reader.readAsText(file);
        } catch (e) {
            if (e instanceof Error) {
                resolve(e);
            } else {
                resolve(new Error("Unknown error while reading the file."));
            }
        }
    });
}

export async function openFileAsString(
    accept: string,
): Promise<[string, File] | Error | undefined> {
    const file = await openFile(accept);
    if (file === undefined) {
        return undefined;
    }
    return convertFileToString(file);
}

function downloadFile(filename: string, data: BlobPart) {
    const url = URL.createObjectURL(
        new Blob([data], { type: "application/octet-stream" }),
    );
    try {
        const element = document.createElement("a");
        element.setAttribute("href", url);
        element.setAttribute("download", filename);

        element.style.display = "none";
        document.body.appendChild(element);
        try {
            element.click();
        } finally {
            document.body.removeChild(element);
        }
    } finally {
        URL.revokeObjectURL(url);
    }
}

export function exportFile(filename: string, data: BlobPart) {
    // Android WebView 既不实现 DownloadListener，也不会对 <a download> 做任何事，
    // 点击后毫无反应。原生壳里改成「写入缓存目录 + 拉起系统分享面板」。
    void saveFileNative(filename, data)
        .then((handled) => {
            if (!handled) {
                downloadFile(filename, data);
            }
        })
        .catch((e: unknown) => {
            const detail = e instanceof Error ? e.message : String(e);
            alert(`Couldn't save the file.\n\n${detail}`);
        });
}
