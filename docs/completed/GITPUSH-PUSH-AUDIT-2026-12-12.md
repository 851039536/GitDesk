# 推送链路审查与修复（2026-12-12）

范围：推送（push）全链路 —— 推送状态判定（`RemoteOps.checkPushStatus`）、智能跳过、推送前预检、
全平台/单平台推送、账号环境注入（`GitPushManager.resolveGitEnv`）、推送后逐端校验、
进度/取消/输出（`useRemoteProgress`）、批量推送与卡片按钮。

---

## 一、审查结论

### P0-1 并发首次网络操作会丢账号环境（偶发 403 / 用错账号 / 提交身份丢失）

**证据**
- 每条 git 命令执行前都解析账号环境（`GitExecutor.ts` 的 `resolveEnv`，在排队前 await）。
- `resolveGitEnv` 旧实现第一行有 `this.gitVersionChecking` 短路；`ensureGitConfigEnvSupported`
  在探测 `git --version` 期间把该开关置 true。
- 预检并行 `ls-remote`、推送并行多远程 `git push` —— 都在同一探测窗口内启动。

**后果**：会话第一次带令牌的网络操作触发版本探测；窗口内其余并发命令直接拿到 `undefined`
环境（无令牌、无 `GIT_AUTHOR_*`、无 `GIT_TERMINAL_PROMPT=0`）。表现为多远程「第一次推送
个别平台 403，重试就好」、探测窗口内提交掉提交身份。

**修复**：`execGit` 增加 `skipEnvResolver`（仅版本探测自身使用）；删除 `gitVersionChecking`
短路，改为并发命令共享同一个 `gitVersionProbe`；探测命令跳過环境解析以避免递归。
**风险**：探测期间命令最多多等一次本地 `git --version`（百毫秒级）。

### P0-2「全部分支」模式只看当前分支：其它分支的提交看不到、也推不出去

**证据**
- 默认模式 `all`（`git push --all`）；`checkPushStatus` 只读当前分支跟踪 ref 的 ahead/behind，
  `needsPush` 只由当前分支聚合；主按钮、单平台菜单、批量目标筛选都据此禁用/筛选；
  智能跳过同样只看当前分支缓存。

**后果**：当前分支已同步、`feature` 分支有提交时，主按钮灰、单平台灰、徽章「已同步」，
UI 内无法推送其它分支；detached HEAD 下按钮也全灰（而 `push --all` 本来可用）。

**修复**（已用临时仓库验证 `rev-list` 语义）
- 新增 `countUnpushed(cwd, remote?)`：`git rev-list --count --branches --not --remotes[=<remote>]`，
  精确表达「本地分支可达、而该远程跟踪 ref 不可达」，只落后的旧分支不会误算。
- `checkPushStatus`：all 模式且当前分支无待推送时（含 detached 路径）计算 `needsPushAny`，
  `needsPush` 纳入；“无远程”“状态检查失败”不计算。
- 智能跳过：all 模式改为按远程实时计数（0 才跳过，失败不跳过）；head 模式保留缓存判定并要求
  缓存分支 == 当前分支。
- UI：主按钮/单平台按钮按 `needsPush` 启用（落后端仍禁用）；强弱推入口改用
  `currentBranchNeedsPush`（只看当前分支）；按钮 tooltip 说明「本次会一并推送其它分支」。
- `queryStateCompare` 纳入 `needsPushAny`，状态变化能触发卡片更新。

**风险**：`PushStatusInfo` 新增可选字段（兼容旧调用点）；all 模式稳态下每次状态检查多 1 次
本地进程（仅当前分支无待推送时）；判据保守（可能多推一次 Everything up-to-date，不会漏推）。
**未改默认模式**。

### P1-1 推送失败提示不可操作，摘要没有信息量

**证据**：旧实现只有 pull 有可操作化（`enhancePullError`），push 原始英文透传；`opSummary`
取首行，而首行是执行器合成的「git 命令执行失败（exit code: 1）」，真正的 `! [rejected]` /
`Authentication failed` 都在明细里。

**修复**：新增纯函数 `utils/pushError.ts`（pull 逻辑原样迁入，push 增加非快进/分支保护/
认证/仓库不存在/detached 五类提示，第一行即结论，原始错误保留末尾）；`RemoteOps` 统一调用；
`opSummary` 跳过合成首行取真实报错。

**风险**：文案变化（无既有断言）；AI 分析收到的错误略长。

### P1-2 批量刷新的 `updated` 判定跨远程竞态

**证据**：`fetchAllForProject` 用**一个共享的 `stderrTail`** 检测 `->`，而各远程 fetch 并行；
chunk 交错会把 `->` 切断/串味，`updated` 漏报后调用方跳过状态重算 → 徽章停在旧值。

**修复**：抽 `utils/refUpdateDetector.ts`（按远程分桶的尾部缓冲），`RemoteOps` 每个远程一个
tracker；补纯函数单测（跨块切开、交错、空 chunk）。

### P1-3 `success` 聚合语义与名称不符

**证据**：`success: executed.some(r => r.ok)` —— 多远程「一端成功一端失败」时为 true，
批量推送不得不自己按 every 重判。

**修复**：改为 `executed.length > 0 && executed.every(r => r.ok)`，注释与 `AllPlatformResult`
文档同步；现有调用点（grep 全量）无「任一端成功」依赖，取消仍计失败。

### P2 记录（本轮不改）

1. 单平台推送无预检：远程被推进时只能吃 non-fast-forward，本轮由 P1-1 的提示给出动作指引。
2. 未配置推送账号时 `GIT_TERMINAL_PROMPT=0` 不注入：系统凭据助手交互不受本应用控制；
   改全局会破坏首次认证弹窗，本轮只补认证类错误提示。
3. `--all` 会把本地临时分支创建到每个远程：属模式设计风险，本轮未改语义（tooltip 已提示按全部分支推送）。
4. 推送期间持项目写锁：慢网络会挡住同项目 commit/stash 直到超时。属写锁红线区
   （改动需全量 + `gate:it`），本轮未动，记录取舍。

### 已确认无需改

写锁外注册取消控制器、预检「先网络后本地 ref」顺序、状态检查失败不参与跳过、
推送后逐端校验 + 只重推未追平、批量串行与 push/pull 互斥、凭据只进 env 不进 argv、输出脱敏。

---

## 二、改动清单

新增
- `utils/pushError.ts`（+ spec）
- `utils/refUpdateDetector.ts`（+ spec）
- `utils/queryStateCompare.spec.ts`
- `managers/GitPushManager.env.spec.ts`
- `managers/pushAnyBranch.git.spec.ts`

修改
- `managers/GitExecutor.ts`：`skipEnvResolver` 选项
- `managers/GitPushManager.ts`：环境解析并发修复（去掉版本探测短路）
- `managers/RemoteOps.ts`：`countUnpushed` / `shouldSkipPushRemote` / `needsPushAny` /
  `enhanceRemoteError` / `createRefUpdateTracker` / `success` 语义
- `types/storage.ts`：`PushStatusInfo.needsPushAny`
- `utils/queryStateCompare.ts`、`utils/format.ts`
- `composables/usePushStatusView.ts`、`types/cardServices.ts`、`index.vue`
- `components/ListView/CardActionBar.vue`、`CardPushAllButton.vue`
- `i18n/zh_CN.json`：`pushAllAnyBranchHint`、`batchPushDoneSkipped`

---

## 三、验证（实际执行）

| 命令 | 范围 | 结果 |
| --- | --- | --- |
| `pnpm typecheck` | tsc(node) + vue-tsc(web) | 通过（多轮） |
| `npx vitest run .../GitPushManager.env.spec.ts` | 3 例（并发探测不丢身份 + skipEnvResolver） | 通过 |
| `npx vitest run .../pushAnyBranch.git.spec.ts` | 5 例（all/head/detached + 真推 feature） | 通过 |
| `npx vitest run .../pushError.spec.ts` | 10 例 | 通过 |
| `npx vitest run .../refUpdateDetector.spec.ts` | 5 例 | 通过 |
| `npx vitest run .../format.spec.ts` | 11 例 | 通过 |
| `npx vitest run .../queryStateCompare.spec.ts` | 4 例 | 通过 |
| `npx vitest run .../usePushStatusView.spec.ts` | 6 例 | 通过 |
| `npx vitest run .../useBatchPush.spec.ts` / `useRemoteProgress.spec.ts` / `utils/platform.spec.ts` | 全部 | 通过 |
| `npx vitest run .../aheadBehind.git.spec.ts` | 7 例 | 通过 |
| `npx vitest run .../pushPreflight.git.spec.ts` / `pushPreflight.classify.git.spec.ts` | 13 例 | 通过 |
| `npx vitest run .../verifyRemoteHeads.git.spec.ts` | 5 例 | 通过 |
| `npx vitest run .../cancelWhileQueued.git.spec.ts` / `forcePushBranches.git.spec.ts` | 全部 | 通过 |
| `npx vitest run .../fetchBehind.git.spec.ts` | 13 例 | 通过 |

未跑：全量 `pnpm test`、feature 整目录、`pnpm build` / `smoke:app` / `gate:it`
（不涉及 main/preload/打包；写锁未改动）。

---

## 四、未做 / 后续

- 单平台推送不新增预检（避免一次额外网络往返），用错误提示引导。
- 未改推送默认模式（仍为「全部分支」），未改 `--all` 语义。
- 未改推送期间的写锁范围（红线区，需全量 + `gate:it`）。
- 跨仓库：改动集中在 `managers/`、`composables/`、`components/ListView/`、`utils/`，
  与上游 `siyuanPluginVueSN` 同源。**已于 2026-12-12 按用户同意同步**（见下节），插件侧
  `pnpm typecheck` + 目标 spec 通过，`pnpm build` 交人工。

---

## 五、跨仓库同步（2026-12-12）

**整份复制（两侧逐字节一致，忽略换行）**：`RemoteOps.ts`、`GitExecutor.ts`、
`utils/format.ts`(+spec)、`utils/queryStateCompare.ts`(+spec)、`utils/pushError.ts`(+spec)、
`utils/refUpdateDetector.ts`(+spec)、`composables/usePushStatusView.ts`(+spec)、
`types/cardServices.ts`、`CardActionBar.vue`、`CardPushAllButton.vue`、`pushAnyBranch.git.spec.ts`。

**按宿主结构手工改**：
- `GitPushManager.ts`：只改账号环境（去 `gitVersionChecking`、探测走 `skipEnvResolver`），
  保留插件侧 Dock/独立页签等宿主逻辑。
- `index.vue`：只加 `currentBranchNeedsPush` 下发与 `batchPushDoneSkipped` 汇总分支。
- `types/storage.ts`：只加 `needsPushAny`（该文件与桌面端另有注释级分叉，未整份覆盖）。
- `GitPushManager.env.spec.ts`：插件构造会注册 `addTab` 页签模型、`init()` 会挂 Dock，
  单测改为「只加载账号 + 注册 resolver」并给 fake plugin 补 `addTab/removeTab` 空实现；
  断言与桌面端一致。
- i18n：插件是双语 + 分片真源，`pushAllAnyBranchHint` / `batchPushDoneSkipped` 写入
  `src/i18n/{zh_CN,en_US}/gitPush.json` 后用 `node scripts/merge-i18n.mjs` 重新生成合并产物
  （`src/i18n/*.json` 各 +2 行，无整文件重写）。

**插件侧验证**：`pnpm typecheck` 通过；目标 spec 全绿 —— `pushError`(10)、`format`(11)、
`usePushStatusView`(6)、`refUpdateDetector`(5)、`queryStateCompare`(4)、
`GitPushManager.env`(3)、`pushAnyBranch.git`(5)、`src/i18n/i18nCoverage`(6)。
按上游 `AGENTS_BUILD.md` **未执行** `pnpm build` / `pnpm lint`，需人工构建验证。

**仍不一致（宿主适配/既有分叉）**：`GitPushManager.ts`、`index.vue`、`types/storage.ts`、
`GitPushManager.env.spec.ts`。`styles/` 未改动（0 个文件变化）。
