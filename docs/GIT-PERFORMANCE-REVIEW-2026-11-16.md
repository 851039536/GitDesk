# GitDesk gitPush 性能 / 冗余 / 一致性审查

> 审查日期：2026-11-16
> 审查对象：`src/renderer/src/features/gitPush/`（桌面端）
> 审查方式：静态阅读 + 调用链盘点 + 与上游 `docs/completed/gitPush-memory-cpu-review.md` 对照
> 本轮只产出方案，未修改任何源码，也未改动插件侧文件。

## 0. 结论摘要

**可以继续优化，但不建议大改架构。**

这个模块已经做过一轮针对性治理，核心方向是对的：双池限流、查询单飞、分支名复用、
porcelain v2 单调用、`for-each-ref` 批量 ahead/behind、文件监听 + stat 预筛 + 指数退避、
索引增量扫描、昂贵数据懒加载。**剩余收益不在“换实现”，而在“少发进程、少写状态、少做无谓重载”**。

按收益/风险排序，最值得做的 6 项是：

| 优先级 | 问题 | 预期收益 |
| --- | --- | --- |
| P1 | `.git` 监听目标缺 `refs/heads`、`refs/remotes`，且事件不分类，任何事件都标脏 6 个域 | 补齐 fetch/push 实时性；避免“修好后 fetch 反而触发 3N 次无谓查询” |
| P1 | 一致性分析按“分支 × 远程”逐次 `rev-list` | `3 + B×R` 次/项目 → `2` 次/项目（10 分支 × 3 远程约降 94%） |
| P1 | 后台只读 `git status` 未禁用 optional locks | 避免 index 回写触发 watcher 连锁标脏，降低 `index.lock` 竞争 |
| P1 | 探测轮询对项目串行 `for...await` | 20 个项目一轮从约 12s 降到约 4s（并发 3） |
| P1 | `loadStatus` 每轮无条件替换 `pushStatuses/workingTrees` 对象 | 消除 N 张卡的无效重算与 diff 缓存失效 |
| P1 | `preflightPush` 对每个远程各跑一次本地 `rev-parse` | `1 + 2R` 次 → `2 + R` 次（4 远程约降 33%） |

不建议做的事：

- 不要为了“性能”引入 libgit2 / isomorphic-git。现有功能（rebase、fast-import、BFG、多个远程）
  依赖 git CLI 的完整语义，替换成本远大于收益。
- 不要做“没有失效判据的缓存”。本模块已经因为“缓存了旧 ahead/behind / 旧分支名”吃过亏，
  所有新增缓存都必须明确失效信号（HEAD、refs、index、项目配置变化）。
- 不要把所有只读查询都改成全局缓存。当前单飞 + 新鲜度调度已经够用，继续加缓存层会增加竞态面。

---

## 1. 基线：哪些已经是优化过的

审查时先确认“不是漏看”，以下能力已经存在，后续方案不应重复实现：

| 能力 | 位置 | 说明 |
| --- | --- | --- |
| 网络/本地双池限流 + abort + 超时 | `managers/GitExecutor.ts:202` | 本地与 push/fetch 通道分离，避免互相挤占 |
| 查询单飞、新鲜度、脏标记 | `composables/useProjectQueryScheduler.ts:45` | 同 `(项目, 域)` 在飞共享，手动 force 可穿透 |
| 分支名复用，避免重复 `rev-parse` | `useProjectQueryScheduler.ts:144` | `loadStatus` 刻意等 v2 结果，不预先解析 |
| porcelain v2 一次拿分支 + 工作区 | `managers/WorktreeOps.ts:89` | 冷路径从 2 次进程降到 1 次 |
| `for-each-ref` 批量 ahead/behind | `managers/RemoteOps.ts:775` | 取代逐远程 `rev-list` |
| 文件监听 + stat 预筛 + 退避 + 可见性门控 | `composables/useGitProbe.ts` | 空闲时尽量 0 进程 |
| 提交索引增量扫描 | `managers/CommitIndex.ts`、`IndexedCommitLogOps.ts` | 与 `git log` 逐字段等价的测试在守着 |
| 批量丢弃、批量 shortstat、fast-import 重写 | `WorktreeOps.ts`、`HistoryRewriter.ts` | 已按“进程数”而不是“文件数”优化 |
| 昂贵数据懒加载 | `composables/useCardData.ts:357` | `--shortstat`、`ls-remote` 延迟到对应面板 |

所以下面的清单只列**仍然存在的放大点**。

---

## 2. P1：建议下一阶段优先处理

### P1-1 `.git` 监听目标与事件语义不一致

**证据**

- `managers/GitDirWatcher.ts:66` 的 `TARGETS` 只有：
  `HEAD / index / refs / packed-refs / ORIG_HEAD / MERGE_HEAD / rebase-merge / rebase-apply`。
- 同文件 `:58` 的注释却写着“`refs/remotes` 远程跟踪引用（fetch / push 的直接产物）”，
  但数组里并没有 `refs/remotes`；也没有 `refs/heads`。
- `fs.watch` 对目录是**非递归**的：监听 `refs` 只能收到 `refs/heads`、`refs/remotes` 这些
  **直接子目录的目录项变化**，收不到 `refs/heads/main`、`refs/remotes/origin/main` 的文件内容变化。
- `useGitProbe.ts:238` 的 `handleWatchChange` 对任何 `.git` 事件都标脏
  `pushStatus / workingTree / log / branches / stash` 六个域；而 `useCardData.ts:493` 的
  `applyDirty` 只消费 `log / branches / stash / tags / conflicts`，**`pushStatus` 没有消费者**。

**影响**

1. fetch / push 只更新 `refs/remotes/*`，当前监听很可能收不到事件；实时性实际依赖 15s~120s 的轮询。
2. 一旦按注释补上 `refs/remotes`，如果不做事件分类，一次 fetch 会让每张可见卡重载
   `log + branches + stash`（3 个进程/卡），反而制造新的进程风暴。
3. `pushStatus` 的脏标记目前是“死信号”：标了也没人重载，容易让后续维护者误以为已接通。

**建议**

- 监听目标补齐 `refs/heads`、`refs/remotes`；Windows 桌面端可评估
  `fs.watch(gitDir, { recursive: true })`，Linux 侧保留显式目标 + 轮询兜底。
- `GitDirWatcher` 的回调把 `filename`（相对于被监听目录）带到上层；防抖期间用一个 `Set`
  累积“变化类型”，再映射到域：
  - `refs/remotes/**`、`FETCH_HEAD` → 只标 `pushStatus`
  - `HEAD`、`refs/heads/**`、`index` → `log / branches / stash / workingTree`
  - `MERGE_HEAD`、`rebase-*`、`ORIG_HEAD` → `conflicts / pushStatus`
- 要么在父层消费 `pushStatus` 脏域（收到后只跑一次 `loadPushStatus({ force: true })`），
  要么从 `handleWatchChange` 里删掉这个标记，不要保留无声的死信号。

**验收**

- 真实仓库用例：`git fetch` 后 watcher 必须触发；事件分类为 `pushStatus`，不触发 `log/branches/stash`。
- `git commit` 仍只合并为一次通知，且 `log/branches/stash` 标脏。
- `git status` 不得因为自身回写 index 造成“status → watcher → 重载 → status”的循环。

---

### P1-2 后台只读 `git status` 未禁用 optional locks

**证据**

- `WorktreeOps.ts:132` 的注释已经明确：“`git status` 内部自带 index stat 刷新（无
  `--no-optional-locks` 时会回写 index）”。
- 全仓库检索 `GIT_OPTIONAL_LOCKS` / `--no-optional-locks`，只在这条注释里出现，**没有任何实际使用**。
- `WorktreeOps.ts:94`（v2）、`:134`（v1）、`SmartPullOps.ts:75` 的 status 都是后台/只读调用。

**影响**

- `git status` 会尝试刷新并回写 index。回写会：
  1. 改动 `.git/index` mtime，触发第 1 层 watcher，形成不必要的标脏/重载；
  2. 与 commit / stash / discard / push 争抢 `index.lock`，在网络盘、杀软、EDR 环境更容易放大。
- Git 官方文档明确建议：后台脚本使用 `git --no-optional-locks status`
  （等价环境变量 `GIT_OPTIONAL_LOCKS=0`）。

**建议**

- 在 `GitExecutor` 统一给只读命令注入 `GIT_OPTIONAL_LOCKS=0`（或全局 `--no-optional-locks`）。
  建议先用一个开关做 A/B：后台 status 关闭 optional locks，用户手动刷新/写操作后的 status 保持原行为。
- 同理适用于 `for-each-ref`、`rev-list`、`log`、`diff`、`show` 等只读查询；写命令的锁是必需的，
  不受该变量影响，可以安全地全局注入。

**验收**

- 连续 10 轮后台探测后，`.git/index` mtime 不因 status 而变化（可用 `fs.stat` 断言）。
- 并发执行“后台探测 + 手工 commit”不出现 `index.lock` 冲突。
- 对比注入前后单次 `git status` 耗时，确认没有明显回退（若某环境回退明显，保留手动刷新路径的旧行为）。

---

### P1-3 一致性分析按“分支 × 远程”逐次 `rev-list`

**证据**

- `composables/useConsistencyAudit.ts:114` 每个项目先跑一次 `detectRemotes`（`git remote -v`）。
- `:139` 再并行跑 `getBranches` + `getRemoteTrackingRefs`（2 次）。
- `:169-188` 对每个本地分支 × 每个有效远程调用 `manager.countAheadBehind`，
  内部是 `git rev-list --left-right --count remote/branch...branch`（`WorktreeOps.ts:509`）。

**影响**

- 单项目进程数 ≈ `3 + B × R`。B=10、R=3 时是 33 次；20 个项目就是 660 次。
- `runAudit` 用 `Promise.allSettled(limited.map(auditProject))` 并发全部项目，
  这些查询会全部压进 `GitExecutor` 的**本地 FIFO 池**，和用户点卡片、暂存、提交抢同一个池；
  审查期间界面会明显变慢。注释说“双池限流自动排队，无需额外节流”，但排队不等于不抢占。

**建议**

- 新增/复用一个批量方法：
  `for-each-ref --format=%(refname:short)%00%(ahead-behind:HEAD) refs/remotes`
  一次拿全部远程跟踪 ref 的 ahead/behind。
- `useConsistencyAudit` 改为：
  1. 直接用项目记录里已有的远程名（`getProjectRemoteNames`），不再逐项目 `detectRemotes`；
  2. 一次 `getRemoteTrackingStatus`（分支存在性 + ahead/behind 一并返回）；
  3. 本地分支列表仍用一次 `git branch --format`。
  单项目降到 2 次本地进程（若“先 fetch”开启，另加 R 次网络 fetch，这是不可避免的）。
- 给分析项目数加独立并发上限（例如 2~3），不要与用户交互共享满额本地池。
- `RemoteOps` 里的 `readRemoteAheadBehind`、`remoteBehind` 与这里合并成同一个
  `managers/aheadBehind.ts` 纯辅助，避免三处各写一份解析/过滤。

**验收**

- 固定 1 个项目、10 分支、3 远程的临时仓库：分析期间本地 git 进程数从 33 降到 2（不含 fetch）。
- 分析进行时，用户点卡片/暂存仍能在 1 个进程周期内得到响应。

---

### P1-4 探测轮询对项目串行，存在队头阻塞

**证据**

- `useGitProbe.ts:725` `runPollRoundNow()` 用 `for (const project of projects.value)` 逐个
  `await pollOnce(project)`。
- 每个需要真查的项目会走 `loadStatus`（`status` + `for-each-ref` 两次进程）。
- `roundInFlight` 只保证“不并发两条轮询链”，不缩短单轮耗时。

**影响**

- 单项目一轮约 2 次进程，按注释的 210~300ms/次估算，20 个项目串行约 8~12s。
  基准间隔是 15s，稍大一点的项目集合就会让轮询“一轮接一轮”，界面看起来持续有 git.exe。
- 一个慢项目（网络盘、失效路径、杀软拦截）会阻塞后面所有项目的刷新。

**建议**

- 用既有 `poolProcess(projects, N, pollOnce)` 替代串行 `for...await`，N 取 2~3（后台探测不要用满
  `gitConcurrency`，给交互留余量）。
- 保持 `roundInFlight/roundPending` 语义不变；单项目失败仍只影响自己。
- 给单项目查询加一个较短的探测超时（例如 10s），避免慢路径卡住整轮。

**验收**

- 20 个项目、全部需要真查时，单轮墙钟时间下降 2~3 倍。
- 任意一个项目路径不可达时，其余项目仍能在同一轮完成。

---

### P1-5 `loadStatus` 每轮无条件替换状态对象

**证据**

- `useProjectQueryScheduler.ts:174`：`pushStatuses.value[id] = status`，每次都是新对象。
- `:196`：`workingTrees.value[id] = tree`，同样每次都是新对象。
- `useCardData.ts:519`：`watch(() => scheduler.workingTrees.value[state.projectId], () => { state.diffTreeVersion++ })`。
- `useGitStats.ts:79` 的 `projectStats` 依赖 `pushStatuses/workingTrees`，任一对象替换都会让整张统计 computed 失效。

**影响**

- 后台探测即使“什么都没变”，也会让每张卡触发 watcher、递增 `diffTreeVersion`、
  让单文件 diff / changeset 缓存整体过期；下次打开或切换 diff 会重新跑 git。
- 批量刷新 N 个项目时，`projectStats` 可能被反复求值，放大渲染与派生计算成本。
- 这不是进程数问题，但会直接表现为“刷新时界面抖/卡”。

**建议**

- 写入前做**浅比较 + 文件签名比较**：
  - `pushStatuses`：比较 `branch`、`needsPush`、各远程 `ahead/behind/noUpstream/error`；
  - `workingTrees`：比较 `branch`、三类计数、`hasChanges`，再比较文件列表签名
    （`path + status + staged + unstaged`）。文件数通常很小，O(F) 字符串比较远低于一次 git 进程。
- 完全相同时直接返回，不替换对象、不触发 watcher。
- 如果希望更彻底，`diffTreeVersion` 可以改为只由“文件列表签名变化”驱动，而不是由对象引用驱动。

**验收**

- 连续两轮探测、仓库无变化时，`workingTrees[id]` 引用保持不变，`diffTreeVersion` 不递增。
- 断言：无变化轮次不触发卡片日志/分支/stash 重载。

---

### P1-6 `preflightPush` 对每个远程各跑一次本地 ref 解析

**证据**

- `managers/RemoteOps.ts:590` 解析当前分支（1 次）。
- `:598-631` 对每个远程：
  - `ls-remote --heads`（网络，1 次/远程，必须保留）；
  - `readRemoteTrackingSha`（本地 `rev-parse --verify`，1 次/远程，`:637`）。

**影响**

- 4 个远程时：`1 + 4 + 4 = 9` 次进程；其中 4 次本地 `rev-parse` 完全可以合并成 1 次
  `for-each-ref`。预检是用户点“推送全部”前的必经路径，直接决定点击后的反馈延迟。

**建议**

- 在远程循环前一次读取全部 `refs/remotes` 的 sha：
  `for-each-ref --format=%(refname)%00%(objectname) refs/remotes`
  转成 `Map<string, string>`，循环内直接查 `refs/remotes/<remote>/<branch>`。
- 这样总进程数降为 `2 + R`（1 次分支解析 + 1 次批量本地 refs + R 次网络 ls-remote）。

**验收**

- 4 远程项目：预检本地进程数从 5 降到 2；总进程从 9 降到 6。
- 远程无该分支、本地无跟踪 ref、sha 不一致三种判定结果保持不变。

---

## 3. P2：减少冗余与统一口径

### P2-1 项目 JSON 写放大：`recordLastActivity` / `refreshRemotes` / `applyRemotes`

**证据**

- `managers/ProjectStore.ts:373` `recordLastActivity` 无论 `lastActivity` 是否变化，
  都走 `mutateProject(..., () => true)` + `saveProjects`（全量写项目 JSON + 失效缓存）。
- `:400` `refreshRemotes` 在写锁内跑 `git remote -v`，并且无条件 `saveProjects`。
- `:411` `applyRemotes` 同样无条件保存。
- `composables/useCardData.ts:226` 每次 `loadLog` 后 `await services.recordCommitActivity(...)`，
  卡片详情加载会等待这次磁盘写。

**影响**

- 一次“刷新全部远程”N 个项目 = N 次项目 JSON 全量写 + N 次缓存失效，且都串行在同一条项目写锁上。
- 日志刷新时即使最近提交时间没变，也会写一次盘；磁盘慢时表现为“详情加载慢半拍”。

**建议**

- `mutateProject` 的 `changed` 标志真正用起来：
  - `recordLastActivity`：`project.lastActivity === isoTime` 时返回 `false`，不保存；
  - `refreshRemotes` / `applyRemotes`：比较四个平台 remote 字段，无变化则不保存。
- `refreshRemotes` 的 `detectRemotes`（`git remote -v`）移到写锁外执行，锁内只做“比较 + 赋值 + 必要时保存”，
  避免一个本地 git 进程阻塞其他项目的写操作。
- `loadLog` 里的 `recordCommitActivity` 改为不阻塞 UI 的后台副作用（内部已 catch），或由 store 做去重。

**验收**

- 最近活动时间未变时，`projects` 存储文件 mtime 不变。
- 远程配置未变时，“刷新全部远程”不产生任何项目 JSON 写。
- 刷新全部远程期间，另一个项目的提交/编辑不被 `remote -v` 阻塞。

---

### P2-2 读取失败被静默成“空”，UI 的错误冷却实际不会触发

**证据**

- `WorktreeOps.ts:420` `getCommitLog`、`:474` `getBranches`、`:392` `stashList`、
  `RepoOps.ts:19` `getTags`、`:71` `getConflictFiles` 都是 `catch { return [] }`。
- `useCardData.ts:322` 的 `ensureDetailsLoaded` 依赖 `Promise.all` 抛错来累计
  `detailsFailures` 并进入 30s 冷却；但这些方法永远不会 reject，所以 catch 分支实际不会走到。
- `WorktreeOps.ts:126` 的 v1 status 在双路径都失败时返回 `{ ...empty, branch }`，
  仓库损坏/路径失效会呈现为“工作区干净”。

**影响**

- 仓库被删/权限失效时，卡片会把“查询失败”显示成“无提交/无分支/干净”，并把
  `detailsLoaded = true`，之后不再重试；用户只能通过其他现象猜。
- 注释承诺的失败退避/冷却没有生效，属于“代码意图与实现不一致”。

**建议**

- 给只读查询建立统一错误语义：
  - 方案 A（推荐）：读方法区分“成功但为空”与“命令失败”，失败时 reject（或返回
    `{ ok: false, error }`），由 `ensureDetailsLoaded` / `applyDirty` 统一处理；
  - 方案 B：`WorkingTreeInfo` / 列表结果增加可选 `error` 字段，UI 显示错误态而不是空态。
- 保留现有“后台探测失败静默”的策略即可，但用户主动打开卡片/刷新时不应再伪装成空。
- 补一条真实仓库用例：删除/重命名仓库目录后，卡片进入错误态并在冷却后允许重试。

**验收**

- 删除仓库目录后，卡片不再显示“暂无提交记录”，而是错误提示；30s 内不重复扫描，超时后可重试。
- 成功但为空的项目（空仓库、无分支）仍显示正常空态。

---

### P2-3 porcelain 解析两套实现，且都没有使用 `-z`

**证据**

- `utils/gitOutput.ts:39` `parseWorktreeStatus`（v1）与 `:158` `parseWorktreeStatusV2`（v2）
  各维护一份状态码映射、计数规则、重命名路径拆分。
- 两者都按 `\n` 切行、按 `\t` / `" -> "` 拆路径，没有使用 `git status -z`。
- `SmartPullOps.ts:75` 仍走 v1 解析。

**影响**

- 文件名包含换行、制表符、引号时，两条路径都可能错位；`core.quotepath=false` 只解决非 ASCII 引号问题，
  解决不了控制字符。
- 两套解析器需要同步维护；v1 的 `unquote` 只剥外层引号，不处理 C 风格转义，语义不完整。

**建议**

- 统一到 `git status --porcelain=v2 --branch -z`：
  - v2 的 `-z` 下 rename 是 `path\0origPath\0`，解析比 `" -> "` 更可靠；
  - 路径不再受 `core.quotepath` 影响；
  - 只保留一套状态码映射与计数逻辑。
- 极旧 git 的兼容回退可以保留 v1，但应作为“兼容分支”，不再让新功能走 v1；
  `SmartPullOps` 改用 v2 后可顺手删掉它的分支解析。

**验收**

- 文件名含空格、制表符、换行、中文、引号的真实仓库用例，v2 `-z` 解析结果与 `git status` 展示一致。
- `SmartPullOps` 的“工作区有已跟踪改动”判定在特殊文件名下不误判。

---

### P2-4 `-c core.quotepath=false` 分散在 30 处，建议执行器统一注入

**证据**

- `managers/` 内共 30 处 `-c core.quotepath=false`：
  `WorktreeOps.ts` 14、`ReportOps.ts` 10、`CommitMsgGenerator.ts` 3、`SmartPullOps.ts` 2、`RepoCleanOps.ts` 1。
- 新加命令时很容易漏（例如 `RepoOps.getTags` 不需要路径，但 `getRemoteTrackingRefs` 输出 ref 名，
  将来若输出路径就会踩坑）。

**影响**

- 选项口径不统一，属于“内容统一”问题；单个遗漏不会立刻报错，但会在特殊文件名/非 ASCII 路径上表现为
  解析错位，排查成本高。

**建议**

- 在 `GitExecutor` 增加统一的“命令前缀”层：所有命令默认注入
  `-c core.quotepath=false`（需要 `-z` 的路径输出仍建议加 `-z`）。
- 同步移除各调用点的重复 `-c core.quotepath=false`，保留业务参数本身。
- 如果担心 `git config` / `git clone` 等特殊命令，可在执行器里按子命令做白名单/黑名单。

**验收**

- 全局检索 `core.quotepath` 只剩执行器一处。
- 所有既有解析用例保持全绿。

---

### P2-5 设置面板的“索引状态”会把全部项目段读进内存

**证据**

- `GitPushManager.ts:374` `getIndexStatus()` 对 `metas` 逐项 `index.ensureLoaded(projectId)`，
  只为了读取 `getCommitCount`。
- `CommitIndex` 的 `segments` 没有 LRU 卸载；`dispose()` 只在卸载时清空。上限
  `INDEX_MAX_PROJECT_SEGMENTS = 40` 只控制“保留多少个项目的段”，不控制“是否已加载”。

**影响**

- 打开一次设置 → 索引状态，可能把最多 40 个项目的完整提交/文件历史读进内存。
  每个项目 2 万提交 × 多文件时，单个段可达数 MB~数十 MB，合计可能是数百 MB；关闭设置后也不释放。
- 这会与“看报告”时的索引使用叠加，长会话内存持续偏高。

**建议**

- 在 `ProjectIndexMeta` 增加可选 `commitCount`，`append` 时随 meta 一起落盘；
  `getIndexStatus` 直接读 meta，不 `ensureLoaded`。
- 旧 meta 没有该字段时，可显示“—”或惰性回填一次，不要为了展示全部项目的条数而全量加载。
- 如需进一步控制内存，给 `CommitIndex` 增加按最近访问时间的 LRU 卸载（保留磁盘文件，只释放内存段）。

**验收**

- 打开设置 → 索引状态，不触发任何 `ensureLoaded`（可通过 mock IO 断言）。
- 40 个索引项目的元数据展示仍正确；旧数据兼容。

---

### P2-6 `SmartPullOps` 为拿分支名多付一次进程

**证据**

- `managers/SmartPullOps.ts:66` 先 `getCurrentBranch`，`:72` fetch，`:75` 再 `status --porcelain`。
- 实际上第 3 步的 v2 status 可以同时给出分支名，且 dirty 判定不需要提前知道分支。

**建议**

- 改成 `status --porcelain=v2 --branch` 一次拿“分支 + 工作区”，再做 fetch / 判定；
  分支名为空时直接提示 detached。可省 1 次进程/次操作。
- 与 P2-3 的解析统一一起做，避免再用 v1 解析。

---

### P2-7 `getCurrentBranch` 在 detached / 空仓库下最多两次进程

**证据**

- `GitExecutor.ts:353`：先 `rev-parse --abbrev-ref HEAD`；返回 `HEAD` 时再 `symbolic-ref --short HEAD`；
  失败返回空串。

**建议**

- 优先使用 `git branch --show-current`：正常分支、空仓库都返回分支名，detached 返回空串，一次进程即可。
  命令不存在（旧 git）时再回退现有两步逻辑。
- 注意 `HistoryRewriter.ts:131` 仍直接跑 `rev-parse --abbrev-ref HEAD` 并自行处理 `"HEAD"`，
  可与执行器统一成一个“返回 branch 或 detached 状态”的方法，避免两处语义各写一遍。

**验收**

- detached HEAD / 空仓库场景下分支解析从 2 次进程降到 1 次（旧 git 回退路径除外）。
- 历史重写对 detached HEAD 的拒绝/处理语义不变。

---

### P2-8 `getTags` / `getRemoteTags` 先全量输出再截断

**证据**

- `RepoOps.ts:19` 的 `getTags` 用 `git tag -l --sort=-creatordate --format=...` 输出**全部** Tag，
  再在 JS 里 `.slice(0, limit)`；调用方传 500（`useCardData.ts:253`）。
- `RepoOps.ts:53` 的 `getRemoteTags` 用 `ls-remote --tags`，包含 `^{}` peel 行，再在 JS 里过滤。

**影响**

- Tag 很多的仓库（数千个）每次详情加载/刷新都要传输和解析全量输出；虽然卡片态有缓存，
  但 TAG 面板刷新仍是全量。

**建议**

- 本地 Tag 改为 `for-each-ref --count=<limit> --sort=-creatordate refs/tags`，
  让 git 在输出侧截断。
- 远程 Tag 加 `--refs`，直接跳过 peeled 行，减少输出与过滤。

---

### P2-9 `findProjectByPath` 是 O(N)，且在每条 git 命令前都会走

**证据**

- `GitPushManager.ts:530` `resolveGitEnv` 在 `execGit` 前调用 `store.findProjectByPath(cwd)`。
- `ProjectStore.ts:111` `findProjectByPath` 每次遍历全部项目，并对每个主路径/localPaths 做
  `normalizePathKey`；只有配置了推送账号时才会走到这里，但一旦配置了，就是每条命令一次 O(N)。

**影响**

- 60 个项目、批量查询时是“命令数 × 60”次路径归一化；相对进程启动成本不算大，但属于纯浪费，
  且容易在性能剖析里被误认为热点。

**建议**

- 在 `ProjectStore.getProjects()` 建立缓存索引：`Map<normalizedPath, projectId>`，
  主路径与 localPaths 都注册；写操作/缓存失效时重建。
- `findProjectByPath` 改为 O(1) 查表，再做一次项目存在性校验。

---

## 4. P3：清理项（低风险，建议随相关改动顺手做）

| 项 | 证据 | 建议 |
| --- | --- | --- |
| `fastWhenClean` 已是 no-op | `WorktreeOps.ts:58`、`useGitOps.ts:40`，全仓库 17 处引用 | 删除参数与调用点，避免读者误以为还有快速路径 |
| `RepoOps.hasConflict` 无生产调用 | `RepoOps.ts:66`、`GitPushManager.ts:1054` | 删除或改为 `getConflictFiles().length > 0` 的调用方内联 |
| `pushStatus` 脏域无消费者 | `useGitProbe.ts:240` | 与 P1-1 一起：要么接父层消费，要么不再标脏 |
| `getProjectGitConfigFilePath` 只拼 `.git/config` | `RepoOps.ts:209` | worktree/submodule 下会指向错误文件；改用已缓存的 gitdir 或 `rev-parse --git-path config` |
| `ProjectWriteLock` 用原始路径做 key | `ProjectWriteLock.ts:16` | Windows 下大小写/斜杠不同可能绕过互斥；用 `normalizePathKey` 统一 key |
| `ProjectWriteLock.chains` 不回收 | `ProjectWriteLock.ts:18` | 链 settle 后删除条目，避免长会话无界增长 |
| `execGit` / `execGitStreaming` 同步抛错可能漏减计数 | `GitExecutor.ts:246`、`:403` | 用 try/catch 包住 `execFile/spawn`，异常时递减并调度下一个；属低概率健壮性 |
| “全部”提交列表无分页/虚拟滚动 | `BranchCommitList.vue:70`，上限 5000 条（`WorktreeOps.ts:428`） | 默认 200 条不受影响；选“全部”时建议分页或虚拟滚动 |
| `recordLastActivity` 的 UI 侧无早退 | `useCardData.ts:226`、`index.vue:452` | 时间未变时直接 return，连 store 调用都省掉（与 P2-1 配套） |

---

## 5. 参考实现（同类客户端的共同做法）

这部分只作为设计对照，不要求照搬：

1. **后台 status 禁用 optional locks**
   Git 官方 `git-status` 文档明确建议：后台脚本使用 `git --no-optional-locks status`。
   这与本仓库注释里已经识别到的“status 回写 index”问题完全对应。
   - <https://git-scm.com/docs/git-status>

2. **porcelain v2 + `-z` 作为脚本接口**
   VS Code 内置 Git、SourceGit、lazygit 这类客户端普遍使用 porcelain v2 作为机器接口
   （多数场景配合 `-z`），而不是解析人类可读输出。
   好处是路径无歧义、字段稳定、rename 不需要猜 `" -> "`。
   - <https://sourcegit-scm.github.io/>
   - <https://lazygit.dev/>

3. **刷新请求合并 / 串行队列**
   lazygit 的 issue 里能看到“聚焦窗口触发 status 刷新与 index.lock 冲突”的典型讨论；
   同类客户端通常把刷新做成“单飞 + 队列 + 防抖”，而不是每个 UI 事件直接发 git。
   本仓库的 `useProjectQueryScheduler` 已经是这个方向，剩余问题主要是“事件分类”和“串行轮询”。
   - <https://github.com/jesseduffield/lazygit/issues/5906>

4. **仓库快照 + 派生视图**
   SourceGit 用“Repository 快照 + 后台刷新”驱动 UI，避免每个视图各自发命令。
   本仓库的 `pushStatuses/workingTrees` 已经是快照思路，但写入时缺少“值未变则不替换”的判断，
   可以借鉴“快照不可变、变化才换引用”的做法。

---

## 6. 分阶段落地建议

### 阶段 A（低风险、先拿收益）

1. P1-6 `preflightPush` 批量本地 refs（纯局部改动，测试容易）。
2. P2-1 项目写放大：`recordLastActivity` / `refreshRemotes` / `applyRemotes` 的 `changed` 守卫，
   以及 `detectRemotes` 移出写锁。
3. P2-5 `getIndexStatus` 用 meta `commitCount`，不再全量 `ensureLoaded`。
4. P3 清理：`fastWhenClean`、`hasConflict`、`getProjectGitConfigFilePath`。

这一阶段不需要改 watcher/解析器，适合先合入并跑 `pnpm test` / `pnpm typecheck`。

### 阶段 B（需要真实仓库用例与性能对照）

1. P1-1 watcher 目标补齐 + 事件分类 + `pushStatus` 消费（必须一起做）。
2. P1-2 `GIT_OPTIONAL_LOCKS=0`（先 A/B 测量 status 耗时）。
3. P2-3 porcelain v2 + `-z` 统一解析，P2-6 `SmartPullOps` 改 v2，P2-4 执行器统一注入 `core.quotepath`。
4. P1-4 探测并发。
5. P1-5 状态写入去重。

这一阶段会触碰共享文件，按 `AGENTS.md` 必须逐项与插件侧确认同步。

### 阶段 C（结构性优化，按需）

1. P1-3 一致性分析批量 ahead/behind + 独立并发。
2. P2-2 读失败语义统一（需要评估 UI 调用面）。
3. P2-7 / P2-8 / P2-9 的小优化。
4. 大仓库可选项：评估 `core.untrackedCache` / fsmonitor（需单独讨论风险，不建议默认开启）。

---

## 7. 验收标准

### 7.1 可量化的进程数

建议在开发构建中加一个**只读诊断**（例如 `window.__gitdeskGitStats`，按子命令计数），
用于前后对照；不要把它做成生产 UI。

| 场景 | 当前 | 目标 |
| --- | --- | --- |
| 一致性分析（1 项目 10 分支 3 远程，不含 fetch） | 33 | 2 |
| 推送预检（4 远程） | 9 | 6 |
| 探测一轮（20 个已展示项目，全部需真查） | 约 40 进程 / 串行 8~12s | 约 40 进程 / 并发 3 约 3~5s |
| 后台 status 连续 10 轮 | 10 次可能的 index 回写 | 0 次 index 回写 |
| 刷新全部远程（60 项目、配置未变） | 60 次项目 JSON 全量写 | 0 次写 |
| 打开设置→索引状态（40 个索引项目） | 40 个项目段全部载入内存 | 0 个项目段载入 |

### 7.2 测试

- 新增 `GitDirWatcher` 真实仓库用例：fetch / push / 新建分支必须触发；commit 合并为一次通知。
- 新增一致性分析用例：mock manager 统计 `countAheadBehind` 调用次数为 0，批量 refs 调用为 1。
- 新增预检用例：无论多少远程，本地 `rev-parse` 只调用 0 次（批量 refs 1 次）。
- 新增调度器用例：连续两次相同 `WorkingTreeInfo` 不替换引用。
- 新增 `ProjectStore` 用例：`lastActivity` / 远程配置未变时不调用 `save`。
- 新增特殊文件名解析用例（空格、制表符、换行、中文、引号）。
- 继续跑：`pnpm test`、`pnpm typecheck`；涉及启动链路时跑 `pnpm build` + `pnpm smoke:app` / `pnpm gate:it`。

### 7.3 行为不变量

- `CommitIndex` 的增量结果仍必须与直接跑 `git log` 逐字段等价（`managers/*.git.spec.ts`）。
- 所有写操作仍必须经过 `ProjectWriteLock`；新增的只读批量查询不得绕过写锁保护。
- `pushStatus` 的 `noUpstream` / `error` / `unknown` 三态语义不得被“优化”成空结果。
- 任何“后台刷新”都不得 `await` 在视图切换链上，不得占用跨批次串行锁（沿用上游审查的经验）。

---

## 8. 跨仓同步与风险提示

本次审查涉及的文件在插件侧均有同名实现（已逐一确认）：

`managers/GitDirWatcher.ts`、`composables/useGitProbe.ts`、
`composables/useProjectQueryScheduler.ts`、`managers/WorktreeOps.ts`、
`managers/RemoteOps.ts`、`utils/gitOutput.ts`、`managers/GitExecutor.ts`、
`managers/ProjectStore.ts`、`composables/useConsistencyAudit.ts`。

按 `AGENTS.md`：

1. 本轮**没有修改任何源码**，只新增本文档。
2. 实施任何一项前，先 `diff -rq` 两侧对应文件，确认桌面端/插件侧是否已分叉。
3. 每项改动都要单独询问是否同步插件侧，尤其是：
   - `GitDirWatcher` / `useGitProbe`（宿主生命周期不同）；
   - `GitExecutor` 的全局注入（会影响插件侧所有 git 调用）；
   - `gitOutput` 的 `-z` 解析（两侧共享解析契约）。
4. 插件侧只跑 `pnpm typecheck` / `pnpm test`，`pnpm build` 交人工；不反向搬运桌面端的字号/缩放适配。

---

## 9. 一句话总结

**当前实现已经没有明显的大头性能问题，下一轮优化的关键词是：**
**“补齐事件、合并进程、去重写入、统一解析”。**
优先做 P1-6、P2-1、P2-5（低风险），再做 P1-1、P1-2、P2-3、P1-4、P1-5（需要真实仓库验证），
最后处理 P1-3 与错误语义统一。
