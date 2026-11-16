## 1. 使用的系统/方案

本仓库**没有引入任何第三方日志框架**，`src/**` 下未发现 import winston、pino、log4js、bunyan、debug、morgan、loglevel、signale 等日志库的代码。主进程与渲染进程均直接使用 Node/Electron 原生的 `console.log` / `console.warn` / `console.error` 进行输出。

经 grep 扫描共发现约 114 处 `console.*` 调用，分布在 42 个 TypeScript/Vue 文件中，覆盖主进程入口、渲染 bootstrap、gitPush 业务模块、SQLite、设置存储、AI API、Electron 对话框等基础设施路径。

## 2. 关键文件

- `src/main/index.ts`：Electron 主进程入口，在 smoke / IT / UI probe 等门禁模式下通过 `console.log` / `console.error` 输出自检结果，并监听渲染进程错误通道转发 `[renderer]` 前缀日志。
- `src/renderer/src/main.ts`：渲染进程 bootstrap，启动失败时 `console.error("[bootstrap] 启动失败:", error)` 并在 DOM 上回显错误文本。
- `src/renderer/src/features/gitPush/managers/GitExecutor.ts`：业务代码中唯一的 `console.warn`，用于降级 Git 账号环境解析失败的场景。
- `src/renderer/src/host/sqlite.ts`：SQLite 操作路径中的诊断输出。
- `src/renderer/src/utils/aiApi.ts`、`pluginStorage.ts`、`typedStorage.ts`、`settingsCrypto.ts`：各宿主桥接层的异常/调试输出。
- `src/renderer/src/features/gitPush/composables/useCommitAnalysis.ts`、`useConsistencyAudit.ts`、`useGitHandlers.ts`、`useRemoteProgress.ts`：gitPush 功能域内新增的若干诊断输出点。

## 3. 架构与约定

- **无统一 logger 模块**：不存在 `logger.ts`、`logging/` 目录或可注入的 logger 实例；每个需要输出的位置直接调用 `console`。
- **前缀约定**：日志消息普遍以 `[标签]` 形式开头，例如 `[renderer]`、`[smoke]`、`[it]`、`[uiprobe]`、`[bootstrap]`、`[gitPush]`，便于在控制台按来源过滤。
- **结构化字段缺失**：日志不是 JSON 结构体，也没有统一的 level 枚举或 sink 路由；字段是消息字符串的一部分（如 `"[bootstrap] 启动失败:" + error`）。
- **生产/开发区分仅靠环境变量**：主进程通过 `GITDESK_SMOKE` / `GITDESK_IT` / `GITDESK_UI_PROBE` 切换 headless 模式，但这些变量控制的是行为分支而非日志级别；所有分支最终仍落到同一套 `console` 输出。
- **渲染进程错误兜底**：`main.ts` 的 `bootstrap().catch(...)` 将异常同时写入控制台与页面 DOM（`document.getElementById('app').textContent`），这是当前唯一一处“控制台 + UI”双写场景。

## 4. 约定与约束

- **描述性观察**：仓库内日志全部为 `console.*` 直出，没有封装层；业务组件仅在异常或降级路径打印警告，正常流程不产生日志。
- **非强制规则**：未发现 lint 规则、tsconfig 或文档对 `console` 的使用方式做硬性约束；`[标签]` 前缀是跨文件的经验约定而非编译期检查项。
- **实际限制**：由于没有日志级别抽象与 sink，无法实现“生产环境关闭 debug 输出”“将不同级别路由到不同文件/远程服务”等能力；日志质量完全依赖开发者自觉添加前缀。
- **证据边界**：以上结论基于对 `src/**` 下源码的 grep 扫描结果，未发现任何 import 了日志库的代码。