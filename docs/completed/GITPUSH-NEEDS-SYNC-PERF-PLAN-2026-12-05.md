# 「需同步」性能与加载反馈优化计划

> 日期：2026-12-05
> 状态：**两侧已实施（2026-12-05）**；桌面端 P0 + P1 验证通过，插件侧已同步并提交（`cef1126e` / `40473e2e`）
> 插件侧仓库路径：`E:\demo\plugin\siyuanPluginVueSN`（此前记录的 `E:\programDevelopment\...` 在本机不存在）
> 范围：桌面端 `features/gitPush` 的「需同步」列表视图；插件侧同步已完成，见第 11 节
> 关联位置：`src/renderer/src/features/gitPush/index.vue`、`composables/useProjectQueryScheduler.ts`、`managers/RemoteOps.ts`、`components/ListView/*`

## 1. 结论

可以优化，而且问题不只是「缺一个转圈」：

- 进入「需同步」会对**全部项目**发起网络检查；离开视图时**不会取消**，检查仍在后台跑。
- 本地状态补载与远程检查可能**同时进行**，与代码注释宣称的「严格串行」不符。
- 用布尔值 `needsSyncCheckedThisSession` 记「本会话查过」：取消/部分完成后不会补查，项目集合变化也不可靠。
- `git fetch --prune <remote>` 拉全部 heads/tags/submodules，但判定 ahead/behind 只需要当前分支。
- 没有 TTL、轮次预算、失败记忆；不可达远程每个可挂 20s，4 并发下感知像卡死。
- UI 只有空列表时的文字；已有缓存卡片时**完全没有进度**，`EmptyState` 也没有旋转态。

参考实现思路：GitHub Desktop 的后台 fetch 只针对当前仓库、有最小间隔并会用远端 `pushed_at` 预判；lazygit 把 fetch 频率显式配置（默认 60s）；Git 本身提供 `--progress`、`--no-write-fetch-head`、`--no-auto-gc` 和单分支 refspec。

## 2. 审查发现（代码证据）

| # | 位置 | 问题 | 影响 |
| --- | --- | --- | --- |
| 1 | `index.vue` `startNeedsSyncRemoteCheck` | 队列是 `[...projects.value]`，仅 `gitOpsPaused`/`needsSyncAborted` 会停；`needsSyncAborted` 只在 `onUnmounted` 置位 | 切到别的视图后仍继续 fetch 全部项目 |
| 2 | `index.vue` `ensureNeedsSyncData` | `await ensureSmartViewData(...)` 只等 800ms 预算，预算到期即返回；本地池仍在跑时就开始远程检查 | 本地 git + 网络 fetch 并发抢 CPU/IO，和「严格串行」注释矛盾 |
| 3 | `index.vue` `needsSyncCheckedThisSession` | `attempted > 0` 就置 true；取消、部分失败、项目集合变化都不会可靠补查 | 用户看到「查过一次」但数据不完整，且无法重试 |
| 4 | `RemoteOps.fetchUntilMoved` | `git fetch --prune <remote>` 拉全部分支/tag/子模块；无 `--no-tags`、`--no-recurse-submodules`、`--no-write-fetch-head`、`--no-auto-gc` | 多分支/多 tag 仓库白拉大量对象，更新无关 ref，触发 watcher 噪音 |
| 5 | `index.vue` `listEmptyHint` / `ListView` | 无命中时只有静态文字；有卡片时无任何「正在检查」提示；`EmptyState` 没有 `spin` | 用户不知道是在加载、卡死还是没结果 |
| 6 | `startNeedsSyncRemoteCheck` | 无 TTL、无全局时间预算、无失败冷却；每项目 20s 超时 | 不可达远程会让整轮拖很久，且下次进入再来一遍 |
| 7 | `useGitProbe.networkRound` | 独立遍历全部项目 fetch，不读「刚查过」的新鲜度 | 开启网络轮询后可能与视图检查重复 |
| 8 | `ensureSmartViewData` | 本地状态按项目逐个查，首屏没有持久化缓存 | 首次进入仍要等 N 次本地 git；本次先用进度与并发优化，持久缓存列 P2 |

## 3. 目标与非目标

### 目标

- 进入「需同步」后 **100ms 内**出现可见反馈：阶段 + 已完成/总数 + 失败数 + 已用时 + 停止按钮。
- 本地状态补载与远程检查**串行**：本地池结束后再启动网络检查，不阻塞视图切换。
- 离开视图/暂停/卸载时**取消**本地与远程检查；重新进入只补未完成/过期项目。
- 后台检查只 fetch **当前分支**，并跳过 tag/子模块/FETCH_HEAD/auto-gc。
- 同一项目 5 分钟内不重复检查；不可达远程不会无限拖住整轮。
- 不改变手动「刷新远程」、push/pull、探测层的既有语义。

### 非目标（本次不做）

- 不新增持久化 pushStatus 缓存（P2）。
- 不引入 `ls-remote` 预检（P2）。
- 不解析 `git fetch --progress` 的逐对象百分比（P2；先用项目计数 + 阶段 + 耗时）。
- 不改 push/pull 写路径、不改存储 schema、不新增依赖。

## 4. P0：让加载过程可见

### 4.1 新增 `composables/useNeedsSyncCheck.ts`

把「需同步」的编排从 2200 行的 `index.vue` 抽出来，状态机包含：

- `local`: `{ active, done, total }`
- `remote`: `{ active, done, total, failed, skipped }`
- `phase`: `"preparing" | "local" | "remote" | "done" | "canceled"`
- `startedAt` / `elapsedMs` / `currentProjectName`
- `lastCheckedAt`（仅内存，用于展示）

核心行为：

1. `start()` 立即置 `preparing`，让 UI 当帧出现反馈。
2. 调用注入的 `loadLocal(list, { onProgress, onSettled })`；`onSettled` 后**才**启动远程检查。
3. 远程队列 = 未归档且 `!scheduler.isFresh(id, "remoteRefresh", 5min)` 的项目；`force` 时不过滤。
4. 用 `poolProcess` 并发 4；每项目结束 `done++`，失败 `failed++`，超预算/取消 `skipped++`。
5. `cancel({ silent })`：递增 run token → `AbortController.abort()` → 通知 `loadLocal` 停手；静默用于切视图，非静默用于按钮。
6. 1s tick 更新 `elapsedMs`，用现有 `TimerRegistry` 清理。
7. `onScopeDispose`/`onUnmounted` 兜底取消。

### 4.2 `ensureSmartViewData` 增加可选回调

- `onProgress(done, total)`：每个项目 `finally` 调用，缓存命中时立即 `onSettled`。
- `onSettled()`：本地池真正结束（不是 800ms 预算到期）时调用。
- 其他视图不传回调，行为不变。
- 这样 P0 可以把「本地→远程」的启动时机从「预算到期」改为「本地池结束」。

### 4.3 新增 `components/ListView/NeedsSyncProgress.vue` + `styles/NeedsSyncProgress.scss`

- 位置：`ListViewToolbar` 下方、搜索提示/列表上方。
- 内容：
  - 旋转图标 + 阶段文案（读取本地状态 x/y / 检查远程 x/y）
  - `ProgressBar`（复用 `@/components/ProgressBar.vue`，xsmall，determinate；total=0 时 indeterminate）
  - 失败数、已用时；当前项目名可选
  - 「停止检查」按钮（仅 active）
  - 完成后短暂显示汇总，再自动收起
- `role="status"` + `aria-live="polite"`；计数文本不逐条播报，只播报阶段/完成，避免读屏刷屏。
- 颜色全部走 `--b3-*`，不硬编码；样式独立文件，组件 style 块只 `@use`。

### 4.4 空态与 `listEmptyHint`

- 空列表时显示实时文案：
  - `正在读取本地状态 {0}/{1}…`
  - `正在检查远程 {0}/{1}…`
  - `正在准备检查…`（初始 indeterminate）
- `EmptyState` 增加 `:spin="syncProgress.active"`，图标用已注册的 `mdi:loading`。
- 有卡片时由进度条承载反馈；空态文字与进度条共用同一数据源。

### 4.5 切走/暂停/编辑/导入的取消与重查

- `watch(viewMode)`：mode 不是 `needsSync` 时 `cancel({ silent: true })`；进入时 `start()`。
- `watch(currentView)`：离开 list 时取消。
- `watch(gitOpsPaused)`：暂停时取消；恢复时按当前 view 重新 start。
- `handleEditSaved` / `handleTransferApplied`：`scheduler.clearProject` 已清新鲜度；若当前在 `needsSync`，重新 start，确保新远程/新项目被查。
- `onUnmounted`：取消并清理计时器。

### 4.6 i18n

新增键（桌面 `zh_CN.json`）：

- `needsSyncLocalProgress`：`正在读取本地状态 {0}/{1}…`
- `needsSyncRemoteProgress`：`正在检查远程 {0}/{1}…`
- `needsSyncProgressFailed`：`{0} 个检查失败`
- `needsSyncProgressDone`：`检查完成：{0}/{1} 个项目，用时 {2} 秒`
- `needsSyncProgressCanceled`：`已停止检查，剩余 {0} 个项目未检查`
- `needsSyncProgressStop`：`停止检查`
- `needsSyncProgressPreparing`：`正在准备检查…`

## 5. P1：降低实际网络与进程成本

### 5.1 用调度器新鲜度替代布尔标记

- `scheduler.isFresh(id, "remoteRefresh", REMOTE_CHECK_FRESH_MS)` 已有语义：`refreshRemote` 完成即写 `lastLoadedAt`；`clearProject` 会清。
- 常量 `REMOTE_CHECK_FRESH_MS = 5 * 60_000`，放 `types/queryScheduler.ts`，视图与探测层共用。
- 删除 `needsSyncCheckedThisSession`；取消/中止的轮次不得把项目标记为新鲜：
  - `refreshRemote` 在返回前若 `signal.aborted` 则抛错，让 `run` 不写 `lastLoadedAt`。
- 项目编辑/导入走 `scheduler.clearProject`，自然重新检查；新项目没有时间戳，自动入队。
- 手动「刷新远程」不读 TTL，仍全量刷新。

### 5.2 后台检查只 fetch 当前分支

`fetchUntilMoved` 增加 `branchOnly?: boolean`（默认 false）：

- 已解析出当前分支时，参数改为：

  ```text
  git fetch --no-tags --no-recurse-submodules --no-write-fetch-head [--no-auto-gc]
    <remote> +refs/heads/<branch>:refs/remotes/<remote>/<branch>
  ```

- **不传 `--prune`**：单分支 refspec + prune 的交互容易误删其他跟踪 ref；手动「刷新远程」仍走 `fetch --prune <remote>`，负责清理。
- 分支为空（detached / unborn）时直接返回 `unknown`，不发网络请求。
- 其他远程分支的跟踪 ref 保持旧值：这是刻意取舍，手动刷新/探测层仍全量更新。
- `--no-auto-gc` 在 Git 2.23+ 可用；`--no-write-fetch-head` 在 2.29+ 可用。实现用「能力探测 + 失败回退」：
  - 首次带可选 flag；若报 `unknown option`，缓存「不支持」，后续用基础参数重试。
  - 纯参数构造抽到 `utils/fetchArgs.ts`，便于单测。

### 5.3 轮次预算与失败收敛

- `NEEDS_SYNC_ROUND_BUDGET_MS = 60_000`：到点 `AbortController.abort()`，停止排队与在飞 fetch；剩余计入 `skipped`，空态显示「达到本轮时间上限，剩余 N 个未检查」。
- 单项目超时保持 20s（不缩短，避免慢网误报）；靠 60s 总预算封顶。
- 失败项目由 `scheduler.isFresh` 的 5 分钟窗口自然冷却；本轮 `failed` 只用于展示。
- 跳过归档项目（`showArchived` 为 false 时）；无远程项目仍保留，交给 `refreshRemote` 的本地探测，避免漏掉外部新增远程。

### 5.4 探测层去重

- `useGitProbe.networkRound` 在遍历前跳过 `scheduler.isFresh(id, "remoteRefresh", REMOTE_CHECK_FRESH_MS)` 的项目。
- 探测层仍保持自己的 5 分钟最小间隔与全量 fetch 语义；视图刚查过的项目不再重复 fetch。

### 5.5 取消链路

- `refreshRemote` opts 增加 `signal`、`branchOnly`，透传到 `fetchUntilMoved`（以及 `fetchAllForProject` 的 signal）。
- `GitPushManager` 门面同步转发。
- `fetchUntilMoved` 每次 fetch 前检查 `signal.aborted`；中止时不再尝试后续远程。
- 组件取消 → controller.abort → 子进程被杀 → `refreshRemote` 抛「操作已取消」→ 不写新鲜度 → 下次重试。

## 6. P2：后续可选（本次不做）

- **`ls-remote` 预检**：先比较远端当前分支 SHA 与本地 `refs/remotes/<remote>/<branch>`，相同则跳过 fetch；远端不同才单分支 fetch。GitHub Desktop 用 `pushed_at` API 做类似预判。需要额外网络往返与失败回退，先不引入。
- **持久化状态缓存**：把 `PushStatusInfo` + `lastCheckedAt` 落盘，启动时先渲染陈旧结果，再后台刷新；需要 `stale` 标记，避免陈旧状态驱动写操作。
- **逐对象进度**：`execGit` 的 `onOutput` + `createGitProgressParser` + `--progress`，在 4 并发下聚合展示「当前项目 Receiving objects 42%」。
- **可配置**：TTL、轮次预算、后台并发数进设置面板。

## 7. 参考实现

| 项目 | 做法 | 取舍 |
| --- | --- | --- |
| [GitHub Desktop #22217](https://github.com/desktop/desktop/issues/22217) | 后台 fetch 有最小间隔，并用远端 `pushed_at` 判断是否值得 fetch | 我们不接平台 API；用 5min TTL + `scheduler.isFresh` 做本地等价物 |
| [GitHub Desktop #10687](https://github.com/desktop/desktop/issues/10687) | 后台只 fetch 当前选中的仓库 | 「需同步」是全项目视图，不能只查当前；改为只查 stale 项目 + 预算 |
| [GitHub Desktop #22045](https://github.com/desktop/desktop/issues/22045) | 讨论 `--no-write-fetch-head`、`--no-auto-gc`、`--write-commit-graph` | 采用前两个的负向开关；`--write-commit-graph` 会增加 fetch 写成本，本次不用 |
| [lazygit Config](https://raw.githubusercontent.com/jesseduffield/lazygit/44f7fc6f7c03a8eeb18e22f3605a384516b31baa/docs/Config.md) | `fetchInterval: 60`，频率显式可配 | 先固定 5min TTL，后续再进设置 |
| [git-fetch 文档](https://git-scm.com/docs/git-fetch) | `--progress`、`--no-tags`、`--no-recurse-submodules`、`--no-write-fetch-head`、单分支 refspec | 采用安全子集 |
| [git-for-each-ref 文档](https://git-scm.com/docs/git-for-each-ref) | `%(ahead-behind:HEAD)` 一次读取 | 现有 ahead/behind 路径保持不动 |

## 8. 改动清单

### 新增

- `src/renderer/src/features/gitPush/composables/useNeedsSyncCheck.ts`
- `src/renderer/src/features/gitPush/composables/useNeedsSyncCheck.spec.ts`
- `src/renderer/src/features/gitPush/types/syncProgress.ts`
- `src/renderer/src/features/gitPush/components/ListView/NeedsSyncProgress.vue`
- `src/renderer/src/features/gitPush/styles/NeedsSyncProgress.scss`
- `src/renderer/src/features/gitPush/utils/fetchArgs.ts`
- `src/renderer/src/features/gitPush/utils/fetchArgs.spec.ts`

### 修改

- `src/renderer/src/features/gitPush/index.vue`（删除 needsSync 会话状态与约 150 行编排，改为调用 composable；增加列表 progress prop / cancel 事件）
- `src/renderer/src/features/gitPush/components/ListView/index.vue`（新增 `syncProgress` prop、`cancelSyncCheck` 事件、空态 spin）
- `src/renderer/src/features/gitPush/managers/RemoteOps.ts`（`fetchUntilMoved` 的 `branchOnly`/`signal`、单分支参数、flag 回退、detached 短路）
- `src/renderer/src/features/gitPush/composables/useProjectQueryScheduler.ts`（`refreshRemote` 的 `signal`/`branchOnly`；中止不写新鲜度）
- `src/renderer/src/features/gitPush/GitPushManager.ts`（门面转发新 opts）
- `src/renderer/src/features/gitPush/composables/useGitProbe.ts`（networkRound 跳过 fresh 项目）
- `src/renderer/src/features/gitPush/types/queryScheduler.ts`（`REMOTE_CHECK_FRESH_MS`、opts 类型）
- `src/renderer/src/i18n/zh_CN.json`（新增进度文案）
- `src/renderer/src/features/gitPush/managers/fetchBehind.git.spec.ts`（单分支/ref 不变/flags 用例）
- `src/renderer/src/features/gitPush/composables/useProjectQueryScheduler.spec.ts`（新鲜度/取消）
- `src/renderer/src/features/gitPush/composables/useGitProbe.spec.ts`（fresh 跳过）

### 接口/数据流变化

- 新增 `useNeedsSyncCheck` composable 与 `NeedsSyncProgressView` 类型。
- `ensureSmartViewData` 增加可选 `onProgress` / `onSettled`（不影响其他调用方）。
- `RemoteOps.fetchUntilMoved` / `scheduler.refreshRemote` 增加 `branchOnly`、`signal`。
- 无 IPC、preload、存储键、SQLite/NDJSON schema 变化。
- `viewMode` 未持久化，无迁移。

## 9. 测试与验收

### 单元/集成

1. `useNeedsSyncCheck.spec.ts`（fake scheduler + fake timers）：
   - 阶段顺序：preparing → local → remote → done。
   - 本地 `onSettled` 之前不调用远程。
   - 5min fresh 项目不入队；强制模式入队。
   - 取消后不再派发新项目，未完成项目下次仍入队。
   - 项目集合变化时新项目入队、旧 fresh 项目跳过。
   - 60s 预算触发后 `skipped` 正确、controller.abort 被调用。
2. `fetchArgs.spec.ts`：
   - 单分支 refspec 正确、无 `--prune`。
   - 基础 flags 齐全；`--no-auto-gc` 回退逻辑。
   - detached/空分支返回不 fetch。
3. `fetchBehind.git.spec.ts`（真实 git）：
   - 远端有 main + feature 两分支；`branchOnly` fetch 后只更新 `refs/remotes/origin/main`，`feature` 保持旧值，behind 正确。
   - 后台 fetch 不写 FETCH_HEAD、不拉 tag。
   - 手动 `fetchAllForProject` 仍更新全部分支。
4. `useProjectQueryScheduler.spec.ts`：
   - `isFresh` 在 refresh 完成后为 true；`clearProject` 后为 false；abort 后不写 fresh。
5. `useGitProbe.spec.ts`：
   - networkRound 跳过 fresh 项目，只调度 stale 项目。
6. `i18nCoverage.spec.ts`：新增键均被源码引用，旧 needsSync 键不残留。

### 命令

- `pnpm typecheck`
- `npx vitest run src/renderer/src/features/gitPush src/renderer/src/i18n/i18nCoverage.spec.ts`
- `pnpm test`（全量）
- `pnpm build` + `pnpm smoke:app`（本机需先清 `ELECTRON_RUN_AS_NODE=1`）
- `pnpm gate:it`（fetch 参数改动，跑一次核心 Git 流程门禁）

### 手工验收

1. 进入「需同步」：100ms 内出现「正在准备检查…」；随后本地 x/y、远程 x/y 持续更新。
2. 64 个项目全部在 5 分钟内查过：进入不发起网络，列表立即出现，无进度条。
3. 只有 3 个 stale：只检查这 3 个，进度总数是 3，不是 64。
4. 一个不可达远程：失败数 +1；整轮不超过约 60s + 一个在飞超时；5 分钟内重进不重试。
5. 检查中切到「全部」：在飞 fetch 被终止，不再 spawn 新进程；切回只补未完成项目。
6. 后台检查只更新当前分支的远程跟踪 ref；手动「刷新远程」仍更新全部分支。
7. 空列表时 `EmptyState` 图标旋转、文案带计数；有卡片时进度条仍在。

### 完成标准

- [x] 进入视图不再出现「空白等待」；任何时刻都有阶段、计数或完成提示。
- [x] 切走/暂停/卸载能取消本地与远程检查；重新进入只补未完成/过期项目。
- [x] 后台 fetch 只拉当前分支，且不写 FETCH_HEAD、不拉 tag、不递归子模块、不触发 auto-gc。
- [x] 5min TTL、60s 轮次预算、失败计数生效；手动刷新行为不变。
- [x] typecheck、定向/全量测试、build、smoke、gate 全绿。
- [x] 插件侧已按 AGENTS 对账并同步（2026-12-05），剩余差异均为既有分叉（见第 11 节）。

## 10. 假设与风险

- **TTL 5 分钟**：比 GitHub Desktop 的 30 分钟积极、比 lazygit 的 60s 保守；用户可点「刷新远程」立即重查。
- **后台只 fetch 当前分支**：其他远程分支的跟踪 ref 可能短暂陈旧；手动刷新/探测层仍全量更新。这是本次主要取舍。
- **不持久化状态**：应用重启后首次进入仍需本地状态查询；进度可见，但不等于「秒开」。若需要秒开，另领 P2 持久化缓存。
- **取消是尽力而为**：`AbortController` 杀掉在飞 git 子进程；已完成的 ref 更新保留。Git 自身对 fetch 中止的处理与现有超时 kill 一致。

## 11. 跨仓同步（已完成）

插件侧仓库：`E:\demo\plugin\siyuanPluginVueSN`。对账口径按 `AGENTS.md`：先比 `styles/` 与组件 style 块，再逐文件比本次改动面。

### 11.1 字节一致（16 个共享面文件）

- 新增：`composables/useNeedsSyncCheck.ts` / `.spec.ts`、`types/syncProgress.ts`、`utils/fetchArgs.ts` / `.spec.ts`、
  `components/ListView/NeedsSyncProgress.vue`、`styles/NeedsSyncProgress.scss`
- 修改：`managers/RemoteOps.ts`、`composables/useProjectQueryScheduler.ts` / `.spec.ts`、
  `composables/useGitProbe.ts`、`composables/useRefreshOps.ts`、`managers/fetchBehind.git.spec.ts`、
  `types/queryScheduler.ts`、`components/ListView/index.vue`
- i18n：7 个新键在插件侧 `zh_CN.json` / `en_US.json` 与分片 `i18n/{zh_CN,en_US}/gitPush.json` 均存在
- 进度条样式不依赖宿主宽度或字号基线，`NeedsSyncProgress.scss` 属「与宿主无关可直接搬」一类

### 11.2 剩余差异（既有分叉，非本次漏同步）

| 文件 | 差异量 | 结论 |
| --- | --- | --- |
| `index.vue` | 96/59 | 桌面独占：浮动窗口、项目导入导出弹窗、`GitPushToaster`；needsSync 编排两侧齐全（插件侧 `handleEditSaved` 同样重排检查） |
| `GitPushManager.ts` | 208/136 | 桌面端领域逻辑已下沉 `managers/*Ops`，插件保留原形态 |
| `types/index.ts` | 1 行 | 桌面端多导出 `RepoBatchScanCache/Row/Status/Summary`（批量敏感信息扫描），插件 `meta.ts` 无对应类型 → 桌面独占能力 |

### 11.3 插件侧提交

- `cef1126e feat(gitPush): 新增需同步视图后台检查编排与进度展示`
- `40473e2e fix(i18n): 补齐需同步进度与批量清理相关 en_US 文案`

插件侧 `pnpm build` 按上游 `AGENTS_BUILD.md` 交人工验证；本次未再改动插件侧文件。

## 12. 实施记录

| 日期 | 项 | 结果 | 验证 |
| --- | --- | --- | --- |
| 2026-12-05 | 计划落盘 | 仅新增本文档，未改代码 | 待实施 |
| 2026-12-05 | P0 + P1 | 抽出 `useNeedsSyncCheck`；新增进度条组件与空态计数；本地池结束才启动远程；5min TTL 取代会话布尔；60s 预算；单分支 fetch（flag 回退）；探测层跳过 fresh；取消链路贯通 signal | typecheck / 全量 136 文件 1425 例 / build / smoke / gate 全绿 |
| 2026-12-05 | 跨仓对账 | 上游仓库定位到 `E:\demo\plugin\siyuanPluginVueSN`；16 个共享面文件字节一致，3 个差异文件均为既有分叉，插件侧工作区干净 | 插件侧已有提交 `cef1126e` / `40473e2e`；本次未改动插件侧文件 |
