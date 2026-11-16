# Git 操作组合式函数

<cite>
**本文引用的文件**   
- [useGitOps.ts](file://src/renderer/src/features/gitPush/composables/useGitOps.ts)
- [useGitHandlers.ts](file://src/renderer/src/features/gitPush/composables/useGitHandlers.ts)
- [useGitProbe.ts](file://src/renderer/src/features/gitPush/composables/useGitProbe.ts)
- [useGitPush.ts](file://src/renderer/src/features/gitPush/composables/useGitPush.ts)
- [useGitStats.ts](file://src/renderer/src/features/gitPush/composables/useGitStats.ts)
- [useRemoteProgress.ts](file://src/renderer/src/features/gitPush/composables/useRemoteProgress.ts)
- [gitRefs.ts](file://src/renderer/src/features/gitPush/types/gitRefs.ts)
- [GitExecutor.ts](file://src/renderer/src/features/gitPush/managers/GitExecutor.ts)
</cite>

## 目录
1. [引言](#引言)
2. [项目结构](#项目结构)
3. [核心组件](#核心组件)
4. [架构总览](#架构总览)
5. [详细组件分析](#详细组件分析)
6. [依赖关系分析](#依赖关系分析)
7. [性能与并发模型](#性能与并发模型)
8. [调试与排障指南](#调试与排障指南)
9. [结论](#结论)

## 引言
本文面向 GitDesk 前端渲染进程中的 Git 操作组合式函数，围绕以下目标展开：
- 解释 useGitOps、useGitHandlers、useGitProbe、useGitPush、useGitStats 的设计模式与职责边界。
- 说明 Git 子进程调用的封装策略、错误处理机制和状态同步方案。
- 解析 Git 命令的异步执行模型、并发控制、取消信号与超时策略。
- 给出仓库检测、推送流程、统计查询等常见使用场景。
- 说明与 GitExecutor 及 managers 层的集成方式，并提供调试技巧、性能优化建议与常见问题解决方案。

## 项目结构
GitDesk 的 Git 能力集中在 `src/renderer/src/features/gitPush` 下，采用“组合式函数 + 管理器”的分层组织方式：
- composables：按职责拆分的 Vue 组合式函数，负责 UI 状态、用户交互、调度协调与结果聚合。
- managers：与 Git 子进程、存储、工作区、远程仓库等底层能力直接对接。
- types：纯类型定义，避免把运行时模块拉进 Node 单测环境。
- utils：平台、路径、格式化等通用工具。

```mermaid
graph TB
  subgraph "组合式函数"
    UGP["useGitPush<br/>聚合入口"]
    UGO["useGitOps<br/>本地/远程操作封装"]
    UGH["useGitHandlers<br/>UI 交互与错误包装"]
    UGPb["useGitProbe<br/>探测与轮询"]
    UGS["useGitStats<br/>统计视图计算"]
    URP["useRemoteProgress<br/>远端进度聚合"]
  end

  subgraph "管理层"
    GE["GitExecutor<br/>子进程执行器"]
    OTH["其他 managers<br/>ProjectStore / RemoteOps / RepoOps ..."]
  end

  UGP --> UGO
  UGP --> UGH
  UGP --> UGS
  UGO --> URP
  UGO -->|"调度器/缓存"| UGPb
  UGO -->|"调用 manager | execGit"| GE
  UGH --> UGO
  UGS -->|"读取 pushStatuses / workingTrees"| UGO
```

**图示来源**
- [useGitPush.ts:10-124](file://src/renderer/src/features/gitPush/composables/useGitPush.ts#L10-L124)
- [useGitOps.ts:1-298](file://src/renderer/src/features/gitPush/composables/useGitOps.ts#L1-L298)
- [useGitHandlers.ts:1-330](file://src/renderer/src/features/gitPush/composables/useGitHandlers.ts#L1-L330)
- [useGitProbe.ts:1-861](file://src/renderer/src/features/gitPush/composables/useGitProbe.ts#L1-L861)
- [useGitStats.ts:1-200](file://src/renderer/src/features/gitPush/composables/useGitStats.ts#L1-L200)
- [useRemoteProgress.ts:1-200](file://src/renderer/src/features/gitPush/composables/useRemoteProgress.ts#L1-L200)
- [GitExecutor.ts:1-200](file://src/renderer/src/features/gitPush/managers/GitExecutor.ts#L1-L200)

**章节来源**
- [useGitPush.ts:10-124](file://src/renderer/src/features/gitPush/composables/useGitPush.ts#L10-L124)
- [useGitOps.ts:1-298](file://src/renderer/src/features/gitPush/composables/useGitOps.ts#L1-L298)

## 核心组件
| 组件 | 主要职责 | 关键设计点 |
|---|---|---|
| useGitPush | Git 功能主入口，聚合项目 CRUD、Git 操作、标签冲突、统计视图 | 解耦 4 个领域 composable；统一暴露方法；删除项目时清理关联缓存 |
| useGitOps | 本地与远程 Git 操作的组合式封装 | 委托查询调度器；复用分支名减少 rev-parse；集中管理提交/Stash 标志位；远端操作委托 useRemoteProgress |
| useGitHandlers | UI 侧 Git 操作处理器集合 | 统一 loading、失败反馈、确认弹窗；提交/AI 生成/Tag/冲突处理收敛到单一流程 |
| useGitProbe | 第 2/3 层探测：文件监听预筛 + 指数退避轮询 + 网络慢轮询 | 不直接发 git 命令；去重/单飞/新鲜度交给调度器；stat 预筛避免无谓 spawn |
| useGitStats | 统计视图数据与配置 | 单次遍历计算多指标；合并 pendingMap；与 manager 同步并发/超时设置 |
| useRemoteProgress | 远端推送/拉取进度与结构化输出 | 同项目同类操作互斥；push/pull 对写同一仓库互斥；按平台构建输出并合并 |
| GitExecutor | Git 子进程执行器 | 双池限流（网络/本地）、AbortSignal 取消、超时、可选锁抑制、统计诊断 |

**章节来源**
- [useGitPush.ts:10-124](file://src/renderer/src/features/gitPush/composables/useGitPush.ts#L10-L124)
- [useGitOps.ts:1-298](file://src/renderer/src/features/gitPush/composables/useGitOps.ts#L1-L298)
- [useGitHandlers.ts:1-330](file://src/renderer/src/features/gitPush/composables/useGitHandlers.ts#L1-L330)
- [useGitProbe.ts:1-861](file://src/renderer/src/features/gitPush/composables/useGitProbe.ts#L1-L861)
- [useGitStats.ts:1-200](file://src/renderer/src/features/gitPush/composables/useGitStats.ts#L1-L200)
- [useRemoteProgress.ts:1-200](file://src/renderer/src/features/gitPush/composables/useRemoteProgress.ts#L1-L200)
- [GitExecutor.ts:1-200](file://src/renderer/src/features/gitPush/managers/GitExecutor.ts#L1-L200)

## 架构总览
GitDesk 的 Git 操作链路可以抽象为四层：
1. 组合式函数层：面向 UI 与业务场景，封装状态、交互、校验与结果展示。
2. 调度与探测层：统一决定何时查、如何防抖/节流、是否跳过。
3. 管理器层：对 Git 子进程、远程仓库、项目存储等提供稳定接口。
4. 执行层：GitExecutor 负责子进程生命周期、并发、超时、取消与统计。

```mermaid
sequenceDiagram
  participant UI as "界面组件"
  participant Handlers as "useGitHandlers"
  participant Ops as "useGitOps"
  participant Probe as "useGitProbe"
  participant Remote as "useRemoteProgress"
  participant Manager as "GitPushManager / managers"
  participant Executor as "GitExecutor"

  UI->>Handlers: 触发暂存/提交/丢弃/Tag/冲突处理
  Handlers->>Ops: 调用 doCommit/discardFiles/createTagOp 等
  Ops->>Manager: 调用 manager.commit/stageFile/deleteBranch...
  Manager->>Executor: execGit(execFile/spawn)
  Executor-->>Manager: stdout/stderr 或错误
  Manager-->>Ops: 返回结果或抛错
  Ops->>Probe: invalidate/loadWorkingTree/loadPushStatus
  Probe->>Manager: 通过调度器发起只读查询
  UI->>Remote: pushToAll/pushSingle/pullSingle
  Remote->>Manager: 执行远端操作
  Manager->>Executor: 带 AbortSignal 的网络命令
  Executor-->>Remote: 逐平台 ok/canceled/fail
  Remote-->>UI: 进度状态 + 结构化输出
```

**图示来源**
- [useGitHandlers.ts:1-330](file://src/renderer/src/features/gitPush/composables/useGitHandlers.ts#L1-L330)
- [useGitOps.ts:1-298](file://src/renderer/src/features/gitPush/composables/useGitOps.ts#L1-L298)
- [useGitProbe.ts:1-861](file://src/renderer/src/features/gitPush/composables/useGitProbe.ts#L1-L861)
- [useRemoteProgress.ts:1-200](file://src/renderer/src/features/gitPush/composables/useRemoteProgress.ts#L1-L200)
- [GitExecutor.ts:200-659](file://src/renderer/src/features/gitPush/managers/GitExecutor.ts#L200-L659)

## 详细组件分析

### useGitPush：功能聚合入口
useGitPush 不是业务逻辑中心，而是组合式函数的装配器。它：
- 创建 projectCrud、gitOps、tagsConflicts、stats 四个领域实例。
- 将各领域的状态与方法扁平化后返回给上层。
- 在 removeProject 中同时清理项目 CRUD 缓存与 gitOps 内部缓存。

这种设计降低了单个组合式函数的复杂度，也便于单元测试针对每个领域独立验证。

```mermaid
classDiagram
  class UseGitPush {
    +projects
    +categories
    +allTags
    +loadProjects()
    +addProject()
    +removeProject(id)
    +switchBranch(id, branch)
    +doCommit(id, message)
    +pushToAll()
    +pullSingle(id)
    +statsView
  }
  class UseProjectCrud
  class UseGitOps
  class UseGitTagsConflicts
  class UseGitStats

  UseGitPush --> UseProjectCrud : "组合"
  UseGitPush --> UseGitOps : "组合"
  UseGitPush --> UseGitTagsConflicts : "组合"
  UseGitPush --> UseGitStats : "组合"
```

**图示来源**
- [useGitPush.ts:10-124](file://src/renderer/src/features/gitPush/composables/useGitPush.ts#L10-L124)

**章节来源**
- [useGitPush.ts:10-124](file://src/renderer/src/features/gitPush/composables/useGitPush.ts#L10-L124)

### useGitOps：本地与远程 Git 操作的组合式封装
useGitOps 的核心思想是“低层调用下沉、高层状态上移”。它负责：
- 加载工作区与推送状态，但真正调度由 useProjectQueryScheduler 承担。
- 维护 committing、stashLoading 等短期状态。
- 分支切换、删除分支、暂存/反暂存、丢弃、提交、Stash、远程推送/拉取。
- 通过 useRemoteProgress 管理远端操作进度、输出与超时清理。

关键点：
- 所有变更类操作先调用 manager，再刷新对应域的状态，保证 UI 与磁盘一致。
- switchBranch 会显式写入新分支名，避免后续查询重复执行 rev-parse。
- doCommit 提交后立即 invalidate 推送状态缓存，并强制重查 ahead/behind。
- Stash 相关操作使用 acquireFlag/releaseFlag 做引用计数，防止并发同类操作提前清除标志。
- clearProjectCache 清理 scheduler、committing、stashLoading、remote 进度。

```mermaid
flowchart TD
  Start(["调用 doCommit"]) --> Require["校验项目存在"]
  Require --> Mark["标记 committing[id] = true"]
  Mark --> CallMgr["manager.commit(path, message)"]
  CallMgr --> Invalidate["invalidatePushStatusCache(id)"]
  Invalidate --> ReloadWT["reloadWorkingTreeAfterWrite(id)"]
  ReloadWT --> ForcePushStatus["force 重查 loadPushStatus"]
  ForcePushStatus --> ClearMark["finally 清除 committing[id]"]
  ClearMark --> End(["返回提交结果"])
```

**图示来源**
- [useGitOps.ts:1-298](file://src/renderer/src/features/gitPush/composables/useGitOps.ts#L1-L298)

**章节来源**
- [useGitOps.ts:1-298](file://src/renderer/src/features/gitPush/composables/useGitOps.ts#L1-L298)

### useGitHandlers：UI 交互与错误包装
useGitHandlers 面向用户操作，不直接关心 Git 子进程细节，而是：
- 用 showConfirm 包裹危险操作（丢弃、删除 Tag、中止合并、解决冲突）。
- 用 safeGitOp 统一包装异步操作，配合 gitOpLoading 控制按钮加载态。
- 用 reportFailure 同时写入 commitOutputs 与 showMessage，确保失败可见且可排查。
- 统一处理 AI 提交信息生成：常规生成与深度生成共用 runGenerateMsg。
- 批量丢弃前剔除 unmerged 冲突文件，分别提示未跟踪/新增文件的磁盘删除风险。

```mermaid
sequenceDiagram
  participant UI as "按钮/表单"
  participant GH as "useGitHandlers"
  participant GO as "useGitOps"
  participant UIOut as "输出框/Toast"

  UI->>GH: handleDiscardMany(files)
  GH->>GH: 过滤 unmerged + 构建确认文案
  UI->>GH: 用户确认
  GH->>GO: discardFiles(id, files)
  GO-->>GH: 成功
  GH->>GO: loadWorkingTree(id)
  GO-->>GH: 成功
  Note over GH,UIOut: 成功后刷新工作区，保持 UI 一致

  UI->>GH: handleCommit(message)
  GH->>GO: doCommit(id, message)
  alt 成功
    GO-->>GH: 提交哈希
    GH->>UIOut: 显示成功信息
  else 失败
    GO-->>GH: 抛出错误
    GH->>UIOut: reportFailure(失败详情)
  end
```

**图示来源**
- [useGitHandlers.ts:1-330](file://src/renderer/src/features/gitPush/composables/useGitHandlers.ts#L1-L330)
- [useGitOps.ts:1-298](file://src/renderer/src/features/gitPush/composables/useGitOps.ts#L1-L298)

**章节来源**
- [useGitHandlers.ts:1-330](file://src/renderer/src/features/gitPush/composables/useGitHandlers.ts#L1-L330)

### useGitProbe：三层探测与零 spawn 预筛
useGitProbe 明确声明“不自己发 git 命令”，只决定何时调用既有入口。它实现三层成本结构：
1. 第 1 层：GitDirWatcher 监听 .git 文件变化，0 次 git spawn。
2. 第 2 层：stat 预筛 + HEAD 文本基准 + 指数退避轮询，尽量跳过 git status。
3. 第 3 层：网络慢轮询 fetch，默认关闭，不进入短定时器。

关键设计：
- 预筛命中“无变化”不能无限期跳过，最多连续跳过 MAX_SKIPPED_ROUNDS 轮后强制真查一次，兜住“编辑已跟踪文件但未 add”的场景。
- 窗口 focus 触发立即轮询有 FOCUS_MIN_INTERVAL_MS 合并窗口，避免高频 focus 导致一轮 N 个项目重复查询。
- 每轮轮询并发 PROBE_ROUND_CONCURRENCY，避免后台探测阻塞前台交互。
- 单项目探测超时 PROBE_PROJECT_TIMEOUT_MS，超时按“无变化”回退，被落下的查询仍会在后台完成。
- ensureWatch 并发合并，避免 start 与 syncProjects 同时触发导致双倍 rev-parse。

```mermaid
flowchart TD
  Entry(["轮询入口"]) --> Paused{"isPaused() ?"}
  Paused -->|是| Exit(["退出本轮"])
  Paused -->|否| Active{"isActive() ?"}
  Active -->|否| Exit
  Active --> PreFilter["stat 预筛 index mtime + HEAD 文本"]
  PreFilter --> NeedQuery{"需要真实查询？"}
  NeedQuery -->|否| SkipCount["skippedRounds++"]
  SkipCount --> CheckMax{"达到最大跳过轮数？"}
  CheckMax -->|是| ForceQuery["强制真实查询"]
  CheckMax -->|否| Noop(["本轮跳过"])
  NeedQuery -->|是| Query["scheduler.loadStatus(...)"]
  Query --> Backoff["根据配置更新 interval"]
  Backoff --> Exit
  ForceQuery --> Query
```

**图示来源**
- [useGitProbe.ts:1-861](file://src/renderer/src/features/gitPush/composables/useGitProbe.ts#L1-L861)

**章节来源**
- [useGitProbe.ts:1-861](file://src/renderer/src/features/gitPush/composables/useGitProbe.ts#L1-L861)

### useGitStats：单次遍历统计视图
useGitStats 将多个统计指标合并到一次 computed 遍历中，避免多个 computed 各自遍历 projects 数组带来的额外开销。它：
- 一次性计算分组、远程覆盖率、ahead/behind/synced/noRemote、待推送/待拉取/未提交项目、平台缺失、星标项目等。
- 使用 pendingMap 合并三种待处理来源，避免二次遍历。
- 通过 manager.get/set 同步 gitConcurrency、networkTimeout、localTimeout，并在设置后回读实际值。

```mermaid
classDiagram
  class UseGitStats {
    +gitConcurrency
    +networkTimeout
    +localTimeout
    +projectCount
    +needsPushProjects
    +needsPullProjects
    +uncommittedProjects
    +statsView
    +groupedProjects
    +starredProjects
    +loadGitConcurrency()
    +setGitConcurrency(n)
    +loadNetworkTimeout()
    +setNetworkTimeout(n)
    +loadLocalTimeout()
    +setLocalTimeout(n)
  }
  class GitPushManager
  UseGitStats --> GitPushManager : "读写并发与超时"
```

**图示来源**
- [useGitStats.ts:1-200](file://src/renderer/src/features/gitPush/composables/useGitStats.ts#L1-L200)

**章节来源**
- [useGitStats.ts:1-200](file://src/renderer/src/features/gitPush/composables/useGitStats.ts#L1-L200)

### useRemoteProgress：远端进度与结构化输出
useRemoteProgress 从 useGitOps 中提取出来，专门管理 push/pull 的进度状态、输出条目与超时清理。它：
- 对同一项目的同一类操作进行守卫，拒绝重复触发。
- 对 push 与 pull 对同一仓库的写操作进行互斥保护。
- 将远端执行结果转换为 PushOutputEntry，并按 PLATFORM_META 固定顺序排列。
- 操作完成后调用 loadPushStatus 刷新 ahead/behind 状态。
- 3 秒后清理进度显示，并用 opSeq 防止旧定时器覆盖新操作。

```mermaid
sequenceDiagram
  participant UI as "UI"
  participant RP as "useRemoteProgress"
  participant M as "GitPushManager"
  participant E as "GitExecutor"

  UI->>RP: pushSingle(id)
  RP->>RP: 守卫：同类/对立操作进行中则拒绝
  RP->>M: remoteOps.pushSingle(id)
  M->>E: execGit(..., AbortSignal, networkTimeout)
  E-->>M: stdout/stderr 或超时/取消错误
  M-->>RP: 按平台 ok/canceled/fail
  RP->>RP: 构建 PushOutputEntry[]
  RP->>RP: scheduleProgressCleanup(seq)
  RP-->>UI: 进度状态 + 输出
```

**图示来源**
- [useRemoteProgress.ts:1-200](file://src/renderer/src/features/gitPush/composables/useRemoteProgress.ts#L1-L200)
- [GitExecutor.ts:200-659](file://src/renderer/src/features/gitPush/managers/GitExecutor.ts#L200-L659)

**章节来源**
- [useRemoteProgress.ts:1-200](file://src/renderer/src/features/gitPush/composables/useRemoteProgress.ts#L1-L200)

### GitExecutor：Git 子进程执行器
GitExecutor 是整个 Git 操作链路的底层执行器，核心职责包括：
- 双池信号量限流：网络命令池与本地命令池独立，避免本地命令洪流挤占 push/fetch。
- AbortSignal 取消：每个 push/pull 操作绑定 AbortController，取消时 kill 子进程并拒绝队列中关联 Promise。
- 超时控制：网络命令与本地命令分别使用不同超时，支持显式传入。
- 可选锁抑制：默认注入 GIT_OPTIONAL_LOCKS=0，避免后台只读命令频繁修改 index 引发监听风暴与 lock 竞争。
- 白名单退出码：allowExitCodes 允许某些非 0 退出码视为成功，例如 diff --no-index。
- 诊断统计：记录按子命令分组的 calls、failures、totalMs，并通过 window.__gitdeskGitStats 暴露快照。
- destroy：销毁时取消进行中的操作、kill 活跃子进程、拒绝等待队列。

```mermaid
classDiagram
  class GitExecutor {
    -storage
    -gitRunning
    -gitMaxConcurrent
    -networkTimeoutMs
    -localTimeoutMs
    -gitWaitQueue
    -networkWaitQueue
    -activeProcesses
    -abortControllers
    -callStats
    +execGit(cwd, args, signal?, timeoutMs?, onOutput?, options?)
    +execGitStreaming(cwd, args, input, options?)
    +cancelOp(id, action?)
    +getGitStats()
    +resetGitStats()
    +setGitConcurrency(n)
    +setNetworkTimeout(n)
    +setLocalTimeout(n)
    +destroy()
  }
```

**图示来源**
- [GitExecutor.ts:1-659](file://src/renderer/src/features/gitPush/managers/GitExecutor.ts#L1-L659)

**章节来源**
- [GitExecutor.ts:1-659](file://src/renderer/src/features/gitPush/managers/GitExecutor.ts#L1-L659)

## 依赖关系分析
GitDesk 的 Git 操作组合式函数之间并非强耦合，而是通过清晰接口协作：
- useGitPush 作为装配器，不持有业务细节。
- useGitOps 依赖 GitPushManager 与 useRemoteProgress，但不直接管理子进程。
- useGitHandlers 依赖 useGitOps 暴露的方法，并向上层提供 UI 友好的回调。
- useGitProbe 不直接调用 GitExecutor，而是通过调度器触发 loadStatus。
- useGitStats 仅消费 pushStatuses 与 workingTrees，并同步 manager 的配置。
- GitExecutor 是被 managers 层使用的执行单元，对外暴露 execGit/execGitStreaming。

```mermaid
graph LR
  UGH["useGitHandlers"] --> UGO["useGitOps"]
  UGO --> URP["useRemoteProgress"]
  UGO -->|"调度器/状态"| UGPb["useGitProbe"]
  UGS["useGitStats"] -->|"消费状态"| UGO
  UGP["useGitPush"] --> UGO
  UGP --> UGH
  UGP --> UGS
  UGO -->|"manager.execGit"| GE["GitExecutor"]
```

**图示来源**
- [useGitPush.ts:10-124](file://src/renderer/src/features/gitPush/composables/useGitPush.ts#L10-L124)
- [useGitOps.ts:1-298](file://src/renderer/src/features/gitPush/composables/useGitOps.ts#L1-L298)
- [useGitHandlers.ts:1-330](file://src/renderer/src/features/gitPush/composables/useGitHandlers.ts#L1-L330)
- [useGitProbe.ts:1-861](file://src/renderer/src/features/gitPush/composables/useGitProbe.ts#L1-L861)
- [useGitStats.ts:1-200](file://src/renderer/src/features/gitPush/composables/useGitStats.ts#L1-L200)
- [GitExecutor.ts:1-200](file://src/renderer/src/features/gitPush/managers/GitExecutor.ts#L1-L200)

## 性能与并发模型
### 子进程启动成本与调用次数杠杆
useGitProbe 注释明确指出：git 进程启动固定耗时约 210ms，命令本身约 30ms，因此减少 spawn 次数是优化关键。实现上通过：
- GitDirWatcher 捕获 .git 下事件，避免无差别轮询。
- stat 预筛 .git/index mtime 与 HEAD 文本，干净仓库几乎不 spawn。
- 指数退避轮询，空闲项目间隔拉长。
- 单轮轮询并发限制，避免 N 个项目串行卡住整轮。

### 双池并发与隔离
GitExecutor 将网络命令与本地命令放入两个池：
- 网络命令走 networkWaitQueue/networkRunning。
- 本地命令走 gitWaitQueue/gitRunning。
- 两者共享 gitMaxConcurrent，但运行计数分离，避免本地大量只读命令挤占远程推送通道。

### 超时与取消
- execGit：使用 effectiveTimeout，区分网络/本地超时；支持 AbortSignal，取消时 kill 子进程并拒绝排队项。
- execGitStreaming：用于 fast-import/cat-file 等 stdin 流式长驻命令，自带超时与 stderr 尾部保留。
- useRemoteProgress：对 push/pull 设置 3 秒进度清理，并用 opSeq 防止旧定时器误删新操作。
- useGitProbe：单项目探测超时，超时按“无变化”回退，不阻塞整轮。

### 只读命令优化
GitExecutor 默认注入 GIT_OPTIONAL_LOCKS=0，避免后台 git status 顺手回写 index 引发的连锁反应。该开关可通过 setOptionalLocksDisabled 控制，便于 A/B 对照。

**章节来源**
- [useGitProbe.ts:1-861](file://src/renderer/src/features/gitPush/composables/useGitProbe.ts#L1-L861)
- [GitExecutor.ts:200-659](file://src/renderer/src/features/gitPush/managers/GitExecutor.ts#L200-L659)
- [useRemoteProgress.ts:1-200](file://src/renderer/src/features/gitPush/composables/useRemoteProgress.ts#L1-L200)

## 调试与排障指南

### 常见错误与定位思路
| 现象 | 可能原因 | 排查建议 |
|---|---|---|
| 提交或推送后 ahead/behind 不更新 | 提交后未强制刷新推送状态 | 检查 doCommit 是否调用 invalidatePushStatusCache 并 force 重查 |
| 工作区改动未实时显示 | 编辑器改文件但未 add，index mtime 不变 | 确认 needStatusQuery 的 skippedRounds 上限生效，强制真查一次 |
| 大仓库推送频繁超时 | 网络较慢或仓库体积大 | 调整 networkTimeout；查看 GitExecutor 超时提示与 stderr |
| 多次点击推送产生竞态 | 同一项目重复触发 | useRemoteProgress 已做同类/对立操作守卫，检查 UI disabled 与后端拒绝输出 |
| 插件卸载后仍有 git.exe | destroy 未正确清理 | 检查 GitExecutor.destroy 是否 kill activeProcesses 并拒绝等待队列 |
| 统计视图卡顿 | 多次遍历 projects | 确认 useGitStats 使用单次 computed 遍历与 pendingMap |

### 调试技巧
- 使用 window.__gitdeskGitStats.snapshot() 查看按子命令分类的调用次数、失败次数与累计耗时。
- 在 GitExecutor.resetGitStats() 后重新执行操作，对比前后快照判断优化效果。
- 观察 useRemoteProgress 输出的 PushOutputEntry，确认各平台 ok/canceled/fail 与 duration。
- 对 useGitProbe 的 probeResult 回调关注最近检测时间，判断轮询是否正常触发。
- 对于 index.lock 相关错误，注意 GitExecutor 的错误信息中已附加解锁指引。

**章节来源**
- [GitExecutor.ts:1-200](file://src/renderer/src/features/gitPush/managers/GitExecutor.ts#L1-L200)
- [GitExecutor.ts:450-659](file://src/renderer/src/features/gitPush/managers/GitExecutor.ts#L450-L659)
- [useRemoteProgress.ts:1-200](file://src/renderer/src/features/gitPush/composables/useRemoteProgress.ts#L1-L200)
- [useGitProbe.ts:1-861](file://src/renderer/src/features/gitPush/composables/useGitProbe.ts#L1-L861)

## 结论
GitDesk 的 Git 操作组合式函数以 useGitPush 为聚合入口，将项目 CRUD、Git 操作、标签冲突、统计视图解耦为独立领域；useGitOps 承担本地与远程操作封装，useGitHandlers 专注 UI 交互与错误包装，useGitProbe 负责高效探测，useGitStats 负责统计视图计算。底层 GitExecutor 提供双池并发、超时、取消、可选锁抑制与诊断统计，形成从 UI 到子进程的完整闭环。

推荐实践：
- 新增 Git 操作时优先通过 manager 暴露方法，再由 useGitOps 封装状态刷新。
- UI 交互统一经 useGitHandlers，避免分散的错误处理与 loading 状态。
- 对只读查询尽量走调度器与 useGitProbe，避免绕过预筛直接 spawn。
- 对远程操作使用 useRemoteProgress，避免重复触发与状态不一致。
- 性能优化优先减少 spawn 次数与重复遍历，而非单纯提升并发。