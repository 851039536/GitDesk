## 1. 采用的系统与模式

仓库没有引入第三方错误库，错误处理以 **TypeScript 原生 `Error` 子类**、Promise `.catch()` 与 `try/catch` 为主，配合 Electron 主/渲染进程各自的顶层兜底。核心约定集中在 `src/renderer/src/features/gitPush/utils/errors.ts` 和 `src/renderer/src/features/gitPush/managers/GitExecutor.ts`。

## 2. 关键文件

- `src/renderer/src/features/gitPush/utils/errors.ts` — 定义 `ProjectFetchError extends Error`（带 `kind: FetchFailureKind`）与 `fetchFailureReason` / `classifyFetchFailure` 纯函数；
- `src/renderer/src/features/gitPush/managers/GitExecutor.ts` — git 子进程执行器，集中处理超时、并发、abort、队列拒绝、可选锁禁用与进程调用统计等异常路径；
- `src/renderer/src/features/gitPush/types/storage.ts` — 暴露 `DEFAULT_GIT_CONCURRENCY = 10`、`GIT_CONCURRENCY_MAX = 16`、`DEFAULT_LOCAL_TIMEOUT`、`DEFAULT_NETWORK_TIMEOUT = 240s` 及 `clampGitConcurrency` / `clampLocalTimeout` / `clampNetworkTimeout` 钳位函数；
- `src/renderer/src/main.ts` — 渲染进程入口，`bootstrap().catch((error) => { ... 显示「启动失败」... })`；
- `src/main/index.ts` — 主进程入口，在 smoke / IT / UI probe 自检中用 `.catch(() => null)` 与 `console.error` + `app.exit(1)` 收尾；
- 多个 composables（`useRemoteProgress`、`useGenericConfirm`、`useProjectCrud`、`useConsistencyAudit`、`useRefreshOps` 等）—— 统一把 git 调用抛出的错误转为可展示状态。

## 3. 架构与约定

### 3.1 专用错误类型与分类

`errors.ts` 定义了 `ProjectFetchError extends Error`，构造时附带 `kind: FetchFailureKind`，用于把“本地路径不存在”这类预检失败从通用 message 中剥离出来，避免下游根据文案反推原因（注释明确说明“文案可能被后续改动/本地化影响”）。`classifyFetchFailure` 基于正则对 git stderr/message 做关键字判定，将未知情况归入 `"other"`，保证返回值域有限且稳定。

### 3.2 Git 命令执行的异常模型

`GitExecutor` 是仓库里最完整的错误处理点：

- 通过 `gitWaitQueue` / `networkWaitQueue` 两个等待队列，每个条目携带 `(run, reject, signal?)`，在 destroy 或 abort 时主动 `reject(e)`，避免 Promise 悬挂；
- 网络命令与本地命令使用**独立信号量池**，由 `clampGitConcurrency` 限制最大并发（默认 10，上限 16），避免 EDR 拦截场景下进程创建排队成为瓶颈；
- 网络命令默认超时 240s，本地命令默认 60s，均通过 `clampNetworkTimeout` / `clampLocalTimeout` 钳位到 `[NETWORK_TIMEOUT_MIN..MAX]`、`[LOCAL_TIMEOUT_MIN..MAX]`；
- 所有 git 子进程通过 `GIT_OPTIONAL_LOCKS=0` 注入抑制可选锁（默认开启，可通过 `setOptionalLocksDisabled` 切换），减少后台 `status` 与写操作抢 `index.lock` 导致的竞争异常；
- 已销毁后新命令直接拒绝（注释说明这是修复 Dock 面板泄漏期间反复 spawn git 导致 CPU 无法归零的关键防护）；
- 新增 `callStats` 进程调用统计：按子命令名分组记录 `calls`、`failures`、`totalMs`，并通过 `window.__gitdeskGitStats.snapshot()/reset()` 暴露给开发排查，注释强调“永不参与业务判定”。

### 3.3 渲染进程与主进程的顶层兜底

- 渲染进程 `main.ts`：`bootstrap().catch((error) => { console.error("[bootstrap] 启动失败:", error); root.textContent = \`启动失败：${error instanceof Error ? error.message : String(error)}\`; })`，保证启动期未捕获异常至少能在 DOM 上呈现给用户；
- 主进程 `index.ts`：在 smoke 测试与 UI probe 中大量使用 `executeJavaScript(...).catch(() => null)` 的宽容式 catch，并最终以 `console.error` + `app.exit(1)` 结束流程。

### 3.4 上层组件的错误传播

Composables（如 `useGitProbe`、`useCardData`、`useProjectCrud`、`useConsistencyAudit`、`useRefreshOps` 等）普遍以 `try/catch` 捕获底层 `GitExecutor` 或网络 API 异常，再将其转换为组件可读的状态字段（例如 push 状态、进度、确认对话框），而不是直接向用户抛出裸 `Error`。

## 4. 观察到的约定与约束

- **约定：自定义业务错误继承 `Error` 并通过 `kind` 等字段区分语义**——参见 `ProjectFetchError` 与其 `FetchFailureKind` 联合类型，分类逻辑放在纯函数 `classifyFetchFailure` 而非业务分支中；
- **约定：git 命令异常统一经 `GitExecutor` 包装，调用方不直接 `child_process.spawn`**——所有 git 调用通过 `execGit` 通道进入，从而获得超时、并发、abort、kill 的统一处理；
- **约定：默认值与上限成对出现**——storage.ts 为并发与两类超时分别提供 `DEFAULT_*` 常量与 `clamp*` 钳位函数，供设置面板与持久化存储对齐；
- **约定：未捕获异常在渲染进程启动链末尾兜底显示**——`main.ts` 的 `bootstrap().catch` 是唯一的全局捕获点，用于向用户展示“启动失败”；
- **约定：Electron 主进程侧对 `executeJavaScript` 的失败采用宽容 catch + `null` 回退**——smoke/UI probe 流程不因前端不可用而中断整个检测流程；
- **约束：`GitExecutor.destroyed` 后禁止接受新命令**——代码注释明确要求“destroy() 之后必须拒绝新命令”，并在内部通过 `destroyed` 标志拒绝入队，这是防止 Dock 面板泄漏导致无限 spawn 的实际强制点；
- **约束：`classifyFetchFailure` 必须返回有限集合中的值**——正则匹配不到时回落到 `"other"`，保证下游 switch/case 不需要处理 `undefined`；
- **约束：`GitExecutor.callStats` 仅用于诊断，不参与业务判定**——`recordCall` 与 `getGitStats` 的设计注释明确该统计永不参与业务流程决策，只暴露给开发排查使用。