# Android 套壳版构建说明

目标：在 **GitHub 上做小规模侧载分发**，不上架任何应用商店。方案是 Capacitor 套壳，业务逻辑（`livesplit-core` 编译出的 WebAssembly）100% 复用，只补了分发场景下真正必要的移动端行为。

---

## 一、最快路径：推上去，等 CI 出 APK

整个构建链（Rust → WASM → vite → Gradle）已经写进 `.github/workflows/android.yml`，本地不需要装 Android SDK、Rust 或 JDK。

```bash
# 1. 在 GitHub 建一个空仓库，然后
cd LiveSplitOne
git remote add origin git@github.com:<你的用户名>/<仓库名>.git
git push -u origin master

# 2. 打开仓库 Settings → Actions → General → Workflow permissions
#    选 "Read and write permissions"，保存
#    （不勾这一步，最后一步无法把 APK 挂到 Release 上）
```

之后每次 push 到 `master` / `main` 都会自动构建，也可以在 Actions 页面手动触发。构建约 10–15 分钟（首次），成功后：

- **Releases 页**：`Android APK (latest)` → 下载 `LiveSplitOne-Android.apk`
- **Actions 页**：该次运行的 Artifacts 里也有同一个包（保留 30 天）

手机上下载安装即可。因为用的是仓库内自带的固定签名证书，**后续版本可以直接覆盖升级**，不会出现"签名不一致"。

> 关于签名：`android/app/livesplitone.keystore` 是自签名证书，密码就写在 `android/app/build.gradle` 里。这对"自己用 + 小圈子分发"完全够用，但密钥是公开的，任何人都能签出可覆盖安装的包。如果以后要做大范围分发，把密钥挪到 GitHub Secrets 再改 gradle 配置。

---

## 二、本地构建（可选）

需要：Node 22+、JDK 21、Android SDK（platform 36 / build-tools 36）、Rust nightly + `wasm32-unknown-unknown`、`wasm-bindgen-cli`。

```bash
npm ci

# 1. 编译 livesplit-core 到 WebAssembly（首次 10 分钟左右，产物在 src/livesplit-core）
npm run build:core:release

# 2. 构建前端产物（--mode capacitor 会关掉 Service Worker）
npm run build:android

# 3. 同步到 Android 工程
npx cap sync android

# 4. 出包
cd android && ./gradlew assembleRelease
# 产物：android/app/build/outputs/apk/release/app-release.apk
```

`wasm-bindgen-cli` 的版本必须和 `livesplit-core` 依赖里的 `wasm-bindgen` **完全一致**，否则加载 wasm 时会直接报版本不匹配。CI 里是用 `cargo tree -i wasm-bindgen` 自动取版本再下载预编译二进制的，本地照做即可：

```bash
cd livesplit-core
cargo tree -i wasm-bindgen --features wasm-web --target wasm32-unknown-unknown --depth 0
```

---

## 三、改了哪些地方

改动很小：9 个前端文件，加上一个新增的 Android 工程和一条 CI 流水线。

| 文件 | 改动 | 为什么 |
| --- | --- | --- |
| `capacitor.config.ts` | 新增 | `webDir: dist`；`androidScheme: https` 是关键——`file://` 下 wasm 的 `fetch` 和 Wake Lock 都不可用，会直接白屏 |
| `src/platform/Native.ts` | 新增 | 通过 `window.Capacitor` 全局对象调用原生能力，不 import 任何 Capacitor 包，纯 Web / Tauri 构建零影响 |
| `src/util/FileUtil.ts` | 导出改走 Filesystem + Share | Android WebView 对 `<a download>` 完全无反应，也不会报错 |
| `src/ui/LiveSplit.tsx` | 补 Android 返回键 | 关侧边栏 → 退出编辑器（等同「取消」）→ 退回计时页 → 都没有就 `minimizeApp()`，不会直接杀进程丢掉进行中的计时 |
| `src/ui/views/MainSettings.tsx` | 移动端不渲染热键设置 | 没有物理键盘，留着只会让人困惑 |
| `src/ui/views/TimerView.tsx` | 删掉「弹出窗口」按钮 | Android WebView 不支持 PiP 与 `window.open`，点了只会拉起系统浏览器并卡死 |
| `index.html` | `viewport-fit=cover` | 刘海屏兜底 |
| `src/css/LiveSplit.module.css` | 安全区 padding + 浮动按钮 inset | 兜底，常规窗口下 `env()` 为 0 |
| `package.json` | 加 `build:android` / `android:sync` / `android:open` | — |
| `android/` | 新增 Capacitor 工程 | `targetSdk = 34`、自签名、全套图标 |
| `.github/workflows/android.yml` | 新增 | 一条龙构建 + 发布到 Release |

### 关于热键：其实一行都不用删

Capacitor 环境里没有 `window.__TAURI__`，`createHotkeys()` 里那条全局热键分支根本不会进；WASM 侧的键盘热键在没有键盘的设备上也不会触发。所以**代码层面保留热键是零成本的**，只是把设置页那一段 UI 藏掉了。真要物理删除反而会牵连 `HotkeyConfig` 的状态流，不划算。

### 为什么 `targetSdk` 是 34 而不是模板默认的 36

`targetSdk ≥ 35` 会在 Android 15+ 上强制 edge-to-edge，WebView 直接铺到状态栏和手势条底下，需要给每个视图单独做 inset 适配。侧载分发没有 Play 的 API 等级要求，锁在 34 可以用系统默认的窗口装饰，省掉整套适配。`compileSdk` 仍然是 36，不影响用新工具链编译。

如果以后要上架，把 `android/variables.gradle` 里的 `targetSdkVersion` 改回 35+，再补一遍边缘适配即可。

---

## 四、当前状态与已知限制

**构建已实际跑通（2026-11-28）：**

- Actions 全流程绿灯：Rust → WASM → vite → `cap sync` → Gradle → Release，耗时 3 分 48 秒
- `wasm-bindgen` 版本自动解析成功（0.2.130），无需手工对齐
- WASM 产物 4.18 MB（gzip 1.28 MB），已打进 APK
- APK 9.24 MB，下载后逐项校验：
    - `AndroidManifest.xml` / `classes.dex` / `resources.arsc` 齐全
    - `assets/public/assets/livesplit_core_bg-*.wasm` 3.99 MB 在位
    - `assets/capacitor.config.json` 内容正确（`androidScheme: https`）
    - APK Signing Block 存在。没有 `META-INF/*.RSA` 属正常：只签 v2/v3 时不会生成 v1 签名的清单文件
    - 启动图标尺寸 192 / 324 / 432 px，与生成的密度规格一致

**首次构建实际踩到的坑（均已修复）：**

1. `android-actions/setup-android@v3` 默认装 `tools platform-tools`，但 `tools` 包已从 SDK 仓库移除，直接报 `Failed to find package 'tools'` 并退出。已显式指定 `packages: "platform-tools"`。
2. 封装层两处 eslint 报错：`TextEncoder` 结果上多余的 `ArrayBuffer` 断言、`catch` 里把 `unknown` 直接插值进模板字符串。

**真机反馈（2026-11-30，第一轮）：**

1. 侧边栏的「弹出窗口」在 WebView 里会拉起系统浏览器，App 随后卡死。该入口已删除：`PopOut` 依赖 `documentPictureInPicture` 或 `window.open`，Android WebView 两者都不支持，没有可用的替代实现。
2. 在分段编辑器、布局编辑器里按返回会直接退到后台。返回键现在先走编辑器的「取消」：丢弃克隆对象、退回上一层（分段编辑器 → 分段列表，布局编辑器 → 计时页），与屏幕上的取消按钮一致。
3. 其余功能未发现问题。

**真机反馈（2026-11-30，第二轮）：**

1. `.lsl` 布局导入失败，提示「The layout could not be loaded」。原因有两层，都跟文件本身无关：
    - `livesplit-core` 的 `.lsl` 解析器漏了毫秒精度。原版 LiveSplit 把精度写成 `Milliseconds`（`SplitTimesAccuracy` / `DeltasAccuracy`），把计时器格式写成 `TimerFormat=1.234`，解析器的映射表里没有这两个值，直接抛 `Error::ParseAccuracy`，整份布局被判为无效。现已补上到 `Accuracy::Milliseconds` 的映射（`livesplit-core/src/layout/parser/mod.rs`），计时器仍按三位小数显示。
    - Android 的文件选择器按 MIME 过滤，而 MIME 只能由系统根据扩展名推导。`.ls1l` / `.lsl`（以及 `.lss`）没有系统级映射，Capacitor 交给 Intent 的类型列表为空，结果一个文件都不可选。原生壳里遇到纯扩展名的 `accept` 改为不限类型，文件内容仍由解析器校验（`src/util/FileUtil.ts`）。

**仍未验证：**

- 息屏 / 后台被回收时的计时连续性（真机只做了短时间切换）
- 文件读写在各厂商 ROM 上的实际路径与权限

**功能上的明确缺口：**

- 局域网遥控（`ws://`）需要在设置里手填 PC 的局域网 IP + 端口，默认的 `localhost:16834` 在手机上没意义
- 没有后台保活，切后台久了系统可能回收 WebView，进行中的 run 会丢（只在保存时落盘）
- 没有 edge-to-edge，Android 15+ 上状态栏会有一条底色

---

## 五、装到手机上之后先试这几件事

| 操作 | 预期 |
| --- | --- |
| 冷启动 | 1–2 秒内出计时器（wasm 约 2–4 MB） |
| 点开始 / 分段 | 计时正常滚动，帧率稳定 |
| 设置里改主题 | 立即生效 |
| 计时页 → 导出 | 弹出系统分享面板，能存到"下载" |
| 从文件导入 `.lss` | 弹出系统文件选择器，能读到 splits |
| 布局 → Import 选 `.lsl` | 布局被替换，计时器按文件里的精度显示 |
| 计时中按返回键 | 退到后台，计时继续；再回来界面还在 |
| 在子页面按返回键 | 回到计时页，而不是退出 App |
| 息屏 1 分钟再点亮 | 计时连续（core 用单调时钟 + `Date.now` 做了休眠补偿） |
