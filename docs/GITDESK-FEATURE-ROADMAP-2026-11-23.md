# GitDesk 功能补齐路线图（对照 GitHub Desktop / Fork / Sourcetree / GitKraken）

> 梳理日期：2026-11-23
> 梳理对象：`src/renderer/src/features/gitPush/**`、`src/main/**`、`src/preload/**`、`src/shared/**`
> 梳理方式：对照同类 Git 客户端的能力清单，静态阅读现有 manager / composable / 组件 / 宿主桥接，核对可复用的命令通道与存储能力
> 状态：**F0.1–F0.3 已同步插件；F0.4 / F0.5 / F6 已实施（2026-11-24，Toast 等共享件已同步插件）；F5 冲突逐块解决已实施（e5b92d0）；F1 hunk/行级暂存已实施（2026-12-05，两侧同步）；F2 分支生命周期、F3 Amend 并入暂存已实施（2026-12-06，两侧同步）；F4 本地合并已实施（2026-12-06，两侧同步）；F8 分支/提交对比已实施（2026-12-06，两侧同步）；F7 提交图已实施（2026-12-06，两侧同步）；F9 文件历史与 blame 已实施（2026-12-06，两侧同步）；F10 图片/二进制 diff 已实施（2026-12-06，仅桌面）；F15 cherry-pick / revert / 提交搜索已实施（2026-12-06，两侧同步）；其余待按需领取。** 本文档只做能力盘点、依赖排序与验收口径，不代表开发承诺；后续由用户按 ID 领取。

## 0. 结论摘要

GitDesk 目前的定位是「多仓库推送看板 + 变更审阅 + 代码治理」，不是完整的 Git 客户端。对照 GitHub Desktop / Fork / Sourcetree / GitKraken，缺口集中在三处：

1. **日常提交闭环**：按 hunk/行暂存、分支创建/重命名/upstream、本地合并与冲突解决、撤销/reset/reflog、amend。
2. **历史可视化**：提交图（DAG/分支 lane）、本地分支对比、文件历史/blame、图片与二进制 diff。
3. **平台协作**：PR/CI/Issue/Release 的 API 集成、自动 fetch 与桌面通知。

推荐优先级：**先闭环，再可视化，最后平台 API。** 原因是前两者不依赖外部账号与网络权限，且决定「能否不打开终端完成一次完整协作」；平台 API 的收益取决于是否把 GitDesk 当作 GitHub 工作流入口。

统计报告、BFG 清理、多平台推送、提交规则检查、AI 提交信息是 GitDesk 已有的差异化能力，不建议为了「全功能对齐」而稀释。

两个已核实的关键事实降低了首项成本：

- 单文件 diff 的结果已经保留**原始 patch 文本**（`FileDiffResult.text`），hunk 暂存不需要改取数链路。
- `GitExecutor.execGitStreaming` 已支持把 patch/消息写入 stdin，`git apply --cached` 与 `commit --amend -F -` 都有现成通道。

## 1. 现状与证据

### 1.1 已有能力

- 项目看板：项目/分类/标签、多设备路径、远端识别、平台链接、导入导出、一致性审计。
- 变更审阅：工作区状态、暂存/未暂存 diff、整文件暂存/取消/丢弃、提交、提交文件列表与逐文件 patch。
- 提交辅助：AI 提交信息（简单/深度）、提交模板、提交规则检查、提交信息修正、删除历史提交（带备份）。
- 分支与引用：分支列表、切换、删除；Tag 增删推；Stash 保存/列表/应用/弹出/删除。
- 远程操作：多平台 push/pull/fetch、推送预检、智能 pull（仅 ff-only）、force-with-lease、推送账号（Token 加密存储）。
- 分析与治理：提交热力图/排行/趋势、行数排行、代码报告与 HTML 导出、技术债务/热点、仓库体检与 BFG 清理。
- 宿主集成：工作区文件浏览与预览、外部 IDE/终端、克隆、脚本运行、系统通知 Toast。

### 1.2 关键代码事实

| 事实 | 位置 |
| --- | --- |
| 暂存/取消/丢弃均为整文件 | `managers/WorktreeOps.ts:294-326`；门面 `GitPushManager.ts:877-903` |
| diff 结果保留原始 patch 文本 | `types/diff.ts:13-16`；`WorktreeOps.ts:183-230` |
| git 命令支持 stdin 流式输入 | `managers/GitExecutor.ts:591-709`（`execGitStreaming`） |
| 分支仅切换/删除，无创建/重命名/upstream | `WorktreeOps.ts:396-416, 513`；UI `components/ListView/CardHeader.vue:138-183` |
| 合并只有 ff-only pull 与 `merge --abort` | `managers/SmartPullOps.ts:107`；`managers/RepoOps.ts:100-112` |
| 冲突解决只有整文件 ours/theirs | `RepoOps.ts:110-113`；`components/ListView/ConflictSection.vue` |
| 提交日志只解析 `isMerge`，无 parents/refs | `utils/gitOutput.ts:361-384`；`types/storage.ts:350-363` |
| 历史改写有 rebase 残留/merge/祖先校验 | `WorktreeOps.ts:794-877`；`managers/HistoryRewriter.ts:116-154` |
| 删除提交前可创建 bundle 备份 | `components/common/DropCommitDialog.vue:444-477`；`managers/RepoCleanOps.ts:150-168` |
| PR/Compare 仅打开网页深链 | `utils/platform.ts:51-55` |
| 渲染进程已有直接 fetch 先例 | `utils/aiApi.ts`、`utils/webSearch.ts` |
| 打包态 CSP 允许 https 外连与 blob 图片 | `src/main/index.ts:17-28` |
| Token 加密存储可复用 | `managers/PushProfileStore.ts`；`utils/settingsCrypto.ts` |
| 后台网络 fetch 默认关闭，最小间隔 5 分钟 | `types/probeConfig.ts:81, 89-105` |
| 通知目前只有应用内 Toast | `host/notify.ts`、`host/HostToaster.vue` |

## 2. 差距分层

| 层级 | 内容 | 对标工具 | 判断 |
| --- | --- | --- | --- |
| 第一层：日常提交闭环 | hunk/行暂存、分支创建/重命名/from-commit/upstream、本地 merge + 冲突解决、undo/reset/reflog、amend | 四者都有（深度不同） | 最高优先级，决定能否脱离终端 |
| 第二层：历史可视化 | 提交图、分支/提交对比、文件历史 + blame、图片/二进制 diff | Fork / GitKraken / Sourcetree | 中优先级，强化「审阅」定位 |
| 第三层：平台协作 | PR/CI/Issue/Release API、账号、自动 fetch 与通知 | GitHub Desktop 的强项 | 视是否要做 GitHub 工作流入口 |
| 第四层：专业能力 | rebase、cherry-pick、revert、submodule、LFS、hooks、worktree、签名、提交搜索 | Fork / GitKraken / Sourcetree | 按需，逐项独立 |

## 3. 候选能力清单

每项给出目标、技术落点、git 命令/数据、风险、验收与跨仓归属。编号供后续直接领取（例如「先做 F1」）。

### 3.0 公共基础

#### F0.1 补丁模型

- **状态**：已实施并同步插件（2026-11-23）。桌面 `pnpm test` 80 文件 / 930 例、插件 100 文件 / 1356 例全绿；插件 `pnpm build` 按约定交人工。
- **目标**：把原始 patch 文本切成 `Hunk[]`，并支持按行选择后重建可应用的 patch。
- **落点**：新增 `utils/patchModel.ts`、`utils/hunkPatch.ts` 及同名 spec，纯函数。
- **数据**：保留每个 hunk 的 raw text；选择后重算 `@@ -a,b +c,d @@` 计数；未选中的 `+` 行丢弃，未选中的 `-` 行降为上下文。
- **注意**：不要从 `DiffLine.segments` 重建 patch —— 渲染模型已剥离 hunk 范围并加入词级分段，原始文本只在 `FileDiffResult.text` 中。
- **风险**：CRLF、`\ No newline at end of file`、rename/copy header 必须原样保留。
- **验收**：`patchModel.spec.ts` 覆盖单 hunk、多 hunk、纯删除、无换行、CRLF。
- **跨仓**：纯逻辑，可同步（需同意）。工作量 S。

#### F0.2 提交日志读模型

- **状态**：已实施并同步插件（2026-11-23）——`CommitLogEntry` 增加可选 `parents/refs`，日志末行改为 `%P%x1f%D` 且兼容旧格式。桌面 81 文件 / 937 例全绿；插件 typecheck 通过、定向 111 例全绿，全量 1362 / 1363（唯一失败为 `runtime.spec` 既有并发时序用例，单跑 8/8 通过，与本次改动无关）。插件 `pnpm build` 交人工。
- **目标**：为提交图与文件历史提供 `parents` 与引用装饰。
- **落点**：`utils/gitOutput.ts` 的 `parseCommitLog`；`types/storage.ts` 的 `CommitLogEntry` 增加可选 `parents?: string[]`、`refs?: string[]`。
- **数据**：日志格式增加 `%P`（完整父 hash 列表）与 `%D`（引用装饰）；保留现有 `isMerge` 以兼容规则检查与修正弹窗。
- **风险**：固定行数切分对根提交（父行为空）已有特判，新增字段时不能破坏该逻辑。
- **验收**：`gitOutput.spec.ts` 增加多父合并、根提交、带 Tag/远程分支装饰的用例。
- **跨仓**：可同步（需同意）。工作量 S。

#### F0.3 查询类型与失效映射

- **目标**：让提交图、reflog、分支对比能复用现有的查询调度与 `.git` 变更监听。
- **落点**：`types/queryScheduler.ts` 新增 `graph` / `reflog` / `branchCompare`；`managers/gitDirDomains.ts` 映射 `logs/HEAD`、`refs/heads`、`packed-refs`。
- **风险**：映射过宽会导致频繁重载；需按现有 `LOCAL_REF_KINDS` 口径收敛。
- **验收**：`gitDirDomains.spec.ts` 增加新 kind 的断言。
- **跨仓**：可同步（需同意）。工作量 S。
- **状态**：已实施并同步插件（2026-11-24）。桌面 typecheck 通过、全量 84 文件 / 958 例全绿；插件 typecheck 通过、定向 12 例全绿，插件 `pnpm build` 按约定交人工。实现口径：新 kind 加入 `ALL_KINDS` 与 `LOCAL_REF_KINDS`；`logs/HEAD` 在 `logs/` 噪音前缀之前单独映射 `reflog`；`refs/remotes` 与 `refs/tags` 不触发 graph/branchCompare（避免 fetch/打 Tag 重载图，待 F7/F8 定型再议）。

#### F0.4 写操作日志

- **目标**：为撤销/reset 提供「操作前 HEAD/分支/reflog」记录。
- **落点**：新增 `managers/WriteJournal.ts`，每项目 JSONL，放索引目录（`managers/indexDir.ts`），参照 `RepoCleanOps.ts:150-168` 的轮转策略。
- **数据**：`{op, at, headBefore, branchBefore, reflogBefore, label}`。
- **注意**：在写锁外记录，写日志失败不得让主操作失败。
- **跨仓**：仅桌面。工作量 S。
- **状态**：已实施（仅桌面，2026-11-24）。新增 `managers/WriteJournal.ts`：每项目 `<项目id>.journal.ndjson`，超 200 条裁到最近 100 条，损坏行跳过、读写失败一律吞掉；`indexIo` 增加 `journal` 文件名后缀（仅桌面需要）。接入 `commit`：写锁内并行采集 `headBefore`（`log -1 --format=%H%x00%D`）、`branchBefore`（同一条命令的 `HEAD -> x` 装饰）、`reflogBefore`（`reflog show -1`），锁外落盘；空仓库首个提交无 headBefore 不入账；删除项目时清理对应日志。桌面 typecheck 通过、85 文件 / 969 例全绿、`gate:it` 通过（新增「写操作日志」步骤，验证第二次提交的 headBefore 等于前一提交）。插件侧按 F0.4「仅桌面」不引入日志功能，只补了 `indexIo` 的 `journal` 文件名后缀与对应用例（当前无使用方），插件 typecheck 与定向 9 例通过。

#### F0.5 可操作 Toast

- **目标**：操作完成后提供 10 秒内「撤销」入口。
- **落点**：`host/notify.ts`、`host/HostToaster.vue` 支持一个动作按钮；仅桌面。
- **风险**：Toast 生命周期与卡片切换、窗口失焦的关系；重复操作时需覆盖上一条。
- **跨仓**：仅桌面。工作量 S。
- **状态**：已实施（2026-11-24）。`host/notify.ts` 增加可选操作按钮与同键覆盖（`showMessage` 第 4 参保持旧调用不变），新增 `showUndoMessage`（10 秒、按钮「撤销」、默认 `key=undo`，连续同类操作只保留最新一条）；共享 `Toast` 增加通用 `action` 按钮（点击执行回调并关闭，回调抛错只告警），`HostToaster` 透传。提示挂全局队列，切卡片/失焦不打断，悬停暂停由 Toast 负责。当前无调用方，F6 用 `showUndoMessage` 一行接入；因此本次没有可点击入口，未做 Electron 内点击验证。共享 Toast 组件库三个文件已同步插件（插件无调用方）。桌面 typecheck 通过、977 例（唯一失败为已知 `runtime.spec` 并发时序用例，单跑 8/8 绿）；插件 typecheck 通过。

### 3.1 第一层：日常提交闭环

#### F1 hunk/行级暂存

- **状态**：已实施（2026-12-05，桌面端 + 插件同步）。hunk 级与行级两种粒度均可用：`WorktreeOps` 的 `stageHunk/unstageHunk/discardHunk` 统一「先 `--check` 再 apply」，整块暂存额外做工作区反向校验（行级补丁是工作区补丁的子集，由调用方传 `worktreeCheck:false` 跳过）；补丁由 `utils/patchModel.ts` + `utils/hunkPatch.ts` 从界面上的 diff 重建。UI 入口在审阅流 hunk 行尾（按块 / 按行选择）。验收：`hunkStage.git.spec.ts` 5 例、`diffText.spec.ts` 行 id 对齐 3 例；桌面 133 文件 / 1417 例、插件定向 5 文件 / 111 例全绿；插件 `pnpm build` 按约定交人工。
- **目标**：在 diff 视图按 hunk 或选中行执行暂存/取消暂存/丢弃，对齐 Fork/GitKraken/GitHub Desktop。
- **落点**：`managers/WorktreeOps.ts` 增加 `stageHunk/unstageHunk/discardHunk(projectPath, file, patchText)`；`GitPushManager.ts` 增加三个上锁门面方法；UI 扩展 `components/ListView/DiffFileSection.vue`，行选择复用 `components/Checkbox.vue`（支持 indeterminate）。
- **git**：
  - 暂存：`git apply --cached --recount --whitespace=nowarn -`（stdin）
  - 取消暂存：同上 + `--reverse`
  - 丢弃未暂存：`git apply --reverse --whitespace=nowarn -`
  - 执行前先 `git apply --check`；失败则强制刷新 diff 并提示「文件已变化，请重试」。
- **边界**：untracked 文件保持整文件暂存；二进制不提供 hunk UI；已暂存 + 工作区双份差异仍由现有范围切换承载。
- **风险**：CRLF 与无换行标记；rename/copy header；外部编辑器/终端并发导致 index.lock；大文件只渲染可见行时选择状态需按 hunk 索引保存；`execGitStreaming` 没有 AbortSignal，超时只能靠命令超时。
- **验收**：`hunkStage.git.spec.ts`（双 hunk 只暂存其一、取消暂存、丢弃未暂存、外部改动后拒绝）；手工验证 CRLF 与无换行文件。
- **跨仓**：可同步（需同意）。工作量 M。

#### F2 分支生命周期

- **状态**：已实施（2026-12-06，两侧同步）。新增 `managers/BranchOps.ts`：`check-ref-format --branch` 预校验 + 重名/起始点校验，`branch` / `checkout -b`（切换前一次 `status --porcelain` 脏工作区守卫）、`branch -m`、`--set-upstream-to`（要求远程跟踪 ref 已存在）；门面过写锁，创建并切换沿用 `switchBranch` 的 `markWrite + setBranch + 强制重载`。UI：`BranchManageDialog.vue` 增加新建 / 重命名 / 设置上游（行内编辑，不嵌套遮罩），新增 `BranchCreateDialog.vue`；`BranchInfo` 增加可选 `upstream` 并在行尾展示。验收：`branchLifecycle.git.spec.ts` 10 例；桌面 134 文件 / 1428 例、插件定向 3 文件 / 130 例全绿。
- **目标**：新建、新建并切换、从指定提交/Tag 建分支、重命名、设置 upstream。
- **落点**：新增 `managers/BranchOps.ts`；门面增加 `createBranch/renameBranch/setBranchUpstream`；UI 扩展 `BranchManageDialog.vue`，新增 `BranchCreateDialog.vue`；成功后按 `useGitOps.ts:85-103` 的模式失效 `branch/log/branches/pushStatus`。
- **git**：`git check-ref-format --branch <name>` 预校验；`git branch <name> <start>`；`git checkout -b <name> <start>`（复用脏工作区守卫）；`git branch -m <old> <new>`；`git branch --set-upstream-to=<remote>/<branch>`（先 `rev-parse --verify`）。
- **风险**：Windows 大小写不敏感重名；detached HEAD 下重命名/设 upstream 明确拒绝；上游不存在时提示 `git push -u`；不暴露破坏性的 `-B`。
- **验收**：`branchLifecycle.git.spec.ts`（from-sha、from-tag、重命名当前分支、对 bare 临时远程设 upstream、非法名拒绝）。
- **跨仓**：可同步（需同意）。工作量 M。

#### F3 Amend 并入暂存内容

- **状态**：已实施（2026-12-06，两侧同步）。`WorktreeOps.amendCommit(projectPath, message | null)`：空消息走 `--no-edit`，有消息走 stdin `-F -`；守卫 unborn HEAD 与 `MERGE_HEAD` / `CHERRY_PICK_HEAD` / `REVERT_HEAD`。门面过写锁；`useGitOps` 与 `doCommit` 同口径刷新并失效 `log/logStats`；UI 在提交表单增加「并入上次提交」，始终二次确认（重写哈希，已推送需 force push）。验收：`amend.git.spec.ts` 5 例；桌面 135 文件 / 1433 例、插件定向 2 文件 / 11 例全绿。amend 刻意不写撤销日志：它改写 HEAD 而非新增操作。
- **目标**：把已暂存改动并入上一次提交，可选改写提交信息。
- **落点**：`WorktreeOps.amendCommit(projectPath, message | null)`；消息不变用 `git commit --amend --no-edit`，否则 `git commit --amend -F -`（stdin）；门面上锁。
- **守卫**：`MERGE_HEAD`/`CHERRY_PICK_HEAD` 存在时拒绝；HEAD 已在 upstream 时警告（会重写已发布历史）。
- **验收**：`amend.git.spec.ts`（并入已暂存、保留未暂存、无消息变更、merge 中拒绝）。
- **跨仓**：可同步（需同意）。工作量 S。

#### F4 本地合并

- **状态**：已实施（2026-12-06，两侧同步）。新增 `managers/MergeOps.ts`：`previewMerge` 用 `git merge-tree --write-tree --name-only`（只读；旧版 git 降级为无预览）、`mergeBranch`（`--no-ff`；守卫已有合并 / 无共同祖先 / 工作区不干净；冲突不抛错而是回传冲突路径）、`continueMerge`（`--no-edit` 或 stdin；仍有未解决文件时拒绝）。UI：分支管理弹窗每行「合并到当前分支」→ `MergeDialog`（打开即预览冲突清单），冲突区在 merge 时显示「继续合并」。验收：`merge.git.spec.ts` 7 例（预览只读、干净合并双父、冲突→解决→继续、脏工作区拒绝、无共同祖先拒绝、重复合并拒绝）；桌面 136 文件 / 1440 例、插件定向 2 文件 / 13 例全绿。
- **目标**：把指定分支合并进当前分支，带预检预览；支持继续与中止。
- **落点**：新增 `managers/MergeOps.ts`；门面 `mergePreview/mergeStart/mergeContinue`；复用 `RepoOps.getConflictFiles/abortMerge` 与 `ConflictSection.vue`。
- **git**：
  - 预览：`git merge-tree --write-tree <a> <b>`（git ≥ 2.38）解析冲突路径；旧版本回退为「干净工作区下 `merge --no-commit --no-ff` 检查后立即 abort」。
  - 开始：`git merge --no-ff <ref> -m ...`；继续：冲突全部解决后 `git commit --no-edit`；中止复用现有实现。
- **风险**：脏工作区/未跟踪文件会被覆盖；已有 `MERGE_HEAD` 时阻止；无共同祖先；CRLF；`merge.conflictStyle=zdiff3`；自定义 merge driver；二进制冲突；submodule 指针冲突；解析器与 index.lock 竞争。
- **验收**：`merge.git.spec.ts`（干净合并、冲突→解决→继续、abort、无共同祖先拒绝）、`mergeTreePreview.git.spec.ts`。
- **跨仓**：可同步（需同意）。工作量 L。

#### F5 冲突编辑器

- **状态**：已实施（提交 `e5b92d0`，两侧同源）。`utils/conflictText.ts` 解析 `<<<<<<< / ||||||| / ======= / >>>>>>>`，`components/ListView/ConflictResolveDialog.vue` 逐块选「本地 / 远程 / 两者保留」后写回并 `git add`，同时保留整文件 ours/theirs 与终止冲突操作的入口；标记不配对时禁用按块写回，宁可回退整文件策略也不写出半截冲突文件。
- **目标**：逐标记区解决冲突，而不是只能整文件取一侧。
- **落点**：新增 `utils/conflictMarkers.ts` 解析 `<<<<<<< / ||||||| / ======= / >>>>>>>`；扩展 `components/ListView/ConflictSection.vue`，提供「取当前 / 取对方 / 两者保留」；写回文件后 `git add`；保留整文件 ours/theirs；提供「在外部合并工具中打开」（`git mergetool --no-prompt`）。
- **风险**：`zdiff3` 需识别 base 段，否则回退原文视图；二进制与自定义 driver 只能整文件策略；编码与行尾；index.lock 竞争。
- **验收**：`conflictMarkers.spec.ts`（双栏、diff3、zdiff3、无换行）；`conflictResolve.git.spec.ts`（逐区解决后 commit）。
- **跨仓**：可同步（需同意）。工作量 L。

#### F6 撤销、Reset 与 Reflog

- **目标**：撤销上一操作；显式 reset soft/mixed/hard 到任意提交；reflog 浏览器恢复丢失提交。
- **落点**：新增 `managers/UndoOps.ts`、`ResetDialog.vue`、`ReflogDialog.vue`；把 `RepoCleanOps.ts:150-168` 的 bundle 备份抽成 `managers/BackupOps.ts`；消费 F0.4 的写日志与 F0.3 的 `reflog` 查询。
- **git**：`git reflog show --date=iso --format=%H%x00%gs%x00%gD`；`git reset --soft|--mixed|--hard <sha>`；撤销提交用 `--soft`，撤销 merge/reset 用 `--hard` 到 journal 的 `headBefore`。
- **风险**：`--hard` 丢失暂存+工作区改动（未跟踪文件不恢复）——确认弹窗必须列出受影响文件；merge/rebase 进行中禁止 reset；detached HEAD；reflog 过期（默认 90 天）；多 worktree 各自 reflog；submodule 残留脏状态；不做静默自动撤销。
- **验收**：`reflogParse.spec.ts`、`resetModes.git.spec.ts`（soft/mixed/hard、备份存在、merge 中拒绝）、`undoLastOp.git.spec.ts`（commit / merge / reset 三类撤销；merge 为合成日志用例，生产入口待 F4 记账）。
- **跨仓**：可同步（需同意）。工作量 M。
- **状态**：已实施（2026-11-24）。新增 `managers/UndoOps.ts`（`listReflog` / `reset(soft|mixed|hard)` / `undo`）、`utils/reflogParse.ts`、`managers/BackupOps.ts`（从 RepoCleanOps 抽出，bfg/reset 分目录各留 3 份，测试可注入备份根）；`GitPushManager` 暴露 `listReflog` / `resetTo` / `undoLastOp`（写锁内执行、锁内采集与读取日志、锁外记账；撤销本身不记账，避免撤销再被撤销）。守卫：merge/rebase/cherry-pick/revert 中禁止 reset 与撤销；hard 前 bundle 备份；撤销前校验当前分支、HEAD 仍是该操作结果，且工作区干净（soft/mixed 重置后硬回退会永久丢弃未提交改动）；不符即拒绝并提示走 Reflog 手动恢复。merge 撤销分支已按 F6 口径实现，但合并记账归 F4，当前仅单测覆盖。UI：提交行新增「重置到此提交」、卡片顶栏新增 Reflog 浏览器（恢复交给重置弹窗选模式）、提交/重置成功后共用 `undo-<项目>` 键的 10 秒撤销 Toast（新操作覆盖旧入口）。验收：新增 17 例（reflog 3 / reset 6 / undo 8）全绿；桌面全量单测、typecheck、build、gate:it、smoke:app 通过。未做人工点击验证（无 DOM 测试环境，两个弹窗仅经类型检查）。

### 3.2 第二层：历史可视化

#### F7 提交图

- **目标**：在 LOG 面板展示 DAG 与分支 lane，支持点击提交、查看引用装饰。
- **落点**：新增 `utils/graphLanes.ts`（纯函数分配 lane）、`components/ListView/CommitGraph.vue`；扩展 `BranchCommitList.vue`；复用现有分页与 `LoadMoreButton`。
- **数据**：`git log --topo-order --format=%H%x00%P%x00%D...`；自绘 SVG，不使用 `git log --graph`（需要点击热区与可控样式）。
- **风险**：合并密集仓库 lane 过宽（横向滚动或折叠）；分页时保留 lane 状态与 `--boundary`；500 行以上需虚拟化；根提交/孤立分支。
- **验收**：`graphLanes.spec.ts`（线性、分叉、合并、octopus、criss-cross）；在合并密集仓库手工验证。
- **跨仓**：纯逻辑可同步（需同意）；组件样式按宿主字号红线单独定值。工作量 L。
- **状态**：两侧已实施并同步（2026-12-06）。新增 `utils/graphLanes.ts`（`assignGraphLanes` 纯函数）、`components/ListView/CommitGraph.vue` + `styles/CommitGraph.scss`，`BranchCommitList.vue` 接入图列与分支引用装饰。数据不改取数链路：现有 `CommitLogEntry.parents/refs`（F0.2）已够用；`git log` 默认顺序已保证「父提交不先于子提交出现」，因此**不引入 `--topo-order`**（换成 topo 会改变现有 LOG 排列，收益为零）。算法口径：`lanes[i]` 记录该列等待的提交 hash，逐行收拢节点列、首父沿用节点列、其余父各占一列、已被别的子提交占位的父直接复用该列；贯通线必须「上方有、下方也有」（只看处理后占位会把本行新开的分支列误判为贯通）。分页安全：只对已渲染行计算，布局前缀稳定，加载更多不改变已有行；窗口外父提交保留向下连线。渲染：单行一个 SVG，节点用页面底色遮住穿过线，HEAD 实心高亮；列宽 10px、最多 8 列（超出压到末列，不横向滚动）。行高改为 `min-height: calc(1.2em + 8px)`（纵向 padding 移除，避免内边距不计入 SVG 导致连线断口），并给图列同值 `height` —— SVG 的 `height="100%"` 在容器高度不确定时会退回替换元素默认 150px，把整行撑爆（实测踩过），必须让图列高度是确定值；行间 `gap` 同步置 0，纵向连线才能跨行连续。引用装饰：`refs` 过滤 `tag:` 前缀后展示至多 2 个 secondary Chip（与 Tag 徽标区分），悬停列出全部。验收：新增 8 例（线性/合并/octopus/父先占位/窗口截断/根提交/坏数据去重）；桌面 typecheck、gitPush 全量 140 文件 1469 例、build、smoke:app 通过；插件 typecheck 通过、定向 122 例全绿，插件 `pnpm build` 按约定交人工。同步方式：5 个文件整体复制；`styles/BranchCommitList.scss` 只搬 F7 区块，保留插件自己的 `.bcl-drop-btn` 危险色写法（HEAD 唯一分叉行）。

#### F8 分支/提交对比

- **目标**：比较两个分支或两个提交：提交列表 + 文件列表 + 逐文件 diff。
- **落点**：`utils/gitDiffArgs.ts` 增加 `buildCompareDiffArgs`（三点 diff）；新增 `CompareDialog.vue`。
- **git**：`git diff A...B`、`git log A..B --format=...`。
- **风险**：无 merge-base；大 diff 复用现有超限降级；同名文件重命名。
- **验收**：`compareArgs.spec.ts`、`compare.git.spec.ts`。
- **跨仓**：可同步（需同意）。工作量 M。
- **状态**：两侧已实施并同步（2026-12-06）。新增 `utils/compareParse.ts`（`parseCompareLog` / `parseNameStatus`）、`managers/CompareOps.ts`（`compareRefs` / `compareFile`，只读、不走写锁）、`components/ListView/CompareDialog.vue` + `styles/CompareDialog.scss`；`utils/gitDiffArgs.ts` 增加 `buildCompareRange` / `buildCompareDiffArgs` / `buildCompareLogArgs`。语义取舍：文件差异用三点 `A...B`（自共同祖先，与 GitHub compare 口径一致），提交列表用两点 `A..B`（B 独有提交），两者不混用；`git diff` 显式带 `-M` 防用户 `diff.renames=false` 把改名拆成 A/D。入口：分支管理弹窗每行新增「与当前分支对比」，`CardHeader` 平级挂载 `CompareDialog`（左侧提交 + 文件清单，右侧 `DiffLines` 逐文件补丁，binary/tooLarge/empty 分别提示）。空文本、二进制、超限均降级为可解释状态；两个 ref 相同时返回空结果而非报错。验收：新增 21 例（compareArgs 8 / compareParse 7 / compare.git 6）；桌面 typecheck、gitPush 全量 139 文件 1461 例全绿；插件 typecheck 通过、定向 21 例全绿，插件 `pnpm build` 按约定交人工。同步方式：新增文件整体复制，`gitDiffArgs` / `BranchManageDialog` / `CardHeader` / `useGitOps` / `useGitPush` / `cardServices` 按同一补丁搬（HEAD 两侧字节一致），`GitPushManager` / `index.vue` 做方法级补丁，插件 i18n 分片补 5 键中英文后 `pnpm i18n:merge`。

#### F9 文件历史与 blame

- **目标**：按文件查看历史（跟随重命名），并显示逐行归属。
- **落点**：新增 `managers/FileHistoryOps.ts`、`utils/blameParse.ts`、`FileHistoryDialog.vue`；复用 `WorkspaceFilePreview.vue`。
- **git**：`git log --follow --format=... -- <path>`；`git blame --line-porcelain`（大文件用 `--incremental` 或限制行数）。
- **风险**：`--follow` 成本；编码/二进制；submodule 条目；超大文件响应时间。
- **验收**：`blameParse.spec.ts`、`fileHistory.git.spec.ts`（重命名跟随）。
- **跨仓**：可同步（需同意）。工作量 L。
- **状态**：两侧已实施并同步（2026-12-06）。新增 `utils/blameParse.ts`（porcelain 逐行解析）、`utils/fileHistoryParse.ts`（`--follow --name-status` 解析，记录每条提交中的文件路径）、`managers/FileHistoryOps.ts`（`listFileHistory` / `blameFile` / `filePatch`，只读）、`components/ListView/FileHistoryDialog.vue` + `styles/FileHistoryDialog.scss`；入口在工作区文件预览头部的「文件历史」按钮，经 `WorkspaceFilePreview → WorkspaceExplorerMain → WorkspaceExplorerDialog` 透传。**弹窗必须与工作区 Dialog 平级渲染**：嵌在 Dialog 内部会受父级层叠上下文与内容区裁剪影响，顶部栏被遮住/错位（实测踩过）。取数口径：历史用 `git log --follow --max-count=200 --format=%x01%H%x00%s%x00%an%x00%aI --name-status`，每条记录带「该提交中的路径」（`R100 old new` 取 new，改名前的提交取旧路径）；blame 用 `git blame --line-porcelain -L 1,2000`（实测行数不足时 git 自动收敛，不报错）；点击历史提交用 `git show <hash> -- <该提交中的路径>` 取单文件补丁，右栏在「逐行归属 / 提交改动」间切换，补丁按 `hash:path` 缓存。空路径显式拒绝，未纳入版本控制的文件由 git 报错并转成可读文案。解析口径：porcelain 同一提交每行重复元数据，遇到 `\t` 前缀才落一条记录；`boundary` / `previous` / `filename` / `committer*` 忽略；未提交行（40 个 0）单独标色；CRLF 工作区带回的 `\r` 剥除。UI：左栏历史（hash / 标题 / 相对时间，可点击/键盘选中），右栏逐行归属（短 hash / 行号 / 内容，悬停看作者·时间·提交标题）或选中提交的 diff（沿用 `DiffLines`），大文件、历史截断、二进制/超限/空补丁分别提示。验收：新增 20 例（blameParse 6 / fileHistoryParse 4 / fileHistory.git 10，覆盖重命名跟随与路径映射、行级归属、行数上限、单文件补丁、未跟踪与空路径）；桌面 typecheck、gitPush 全量 143 文件 1489 例、build、smoke:app 通过；插件 typecheck 通过、定向 20 例全绿，插件 `pnpm build` 按约定交人工。同步方式：新增文件与 3 个工作区组件（HEAD 两侧字节一致）整体复制，`GitPushManager.ts` 做方法级补丁，插件 i18n 分片补 11 键中英文后 `pnpm i18n:merge`。

#### F10 图片/二进制 diff

- **目标**：图片并排对比或滑动对比；其他二进制显示变更卡片。
- **落点**：新增 `components/common/ImageDiff.vue`；通过 `git show <ref>:<path>` 读取 blob；必要时用 `cat-file -s` 限制大小。
- **安全**：CSP 已允许 `img-src ... blob:`（`src/main/index.ts:17-28`），无需修改；SVG 需消毒后展示。
- **风险**：大文件/动图；旧版本 blob 不存在；工作区未跟踪图片的基线处理。
- **验收**：`imageDiff.git.spec.ts`（blob 提取与大小限制）；手工验证 PNG/SVG/GIF。
- **跨仓**：仅桌面。工作量 M。
- **状态**：桌面端已实施（2026-12-06）。新增 `managers/ImageDiffOps.ts`（`diffChangeImages`，只读）、`components/common/ImageDiff.vue` + `styles/ImageDiff.scss`，`utils/workspaceFile` 导出 `imageMimeForPath` / `isImagePath` / `toDataUrl` 供复用。接入点：`DiffFileSection` 判定为「二进制且是位图」时，用并排两栏替换原来的二进制提示；其他二进制仍走可解释提示 + 打开文件夹。取数口径：已暂存 = `HEAD:<oldPath|path>` → `:<path>`（index）；未暂存 = `:<oldPath|path>` → 工作区文件；重命名用旧路径取「修改前」。安全与边界：`cat-file -s` 先查大小（上限 8 MB，超过直接标 tooLarge，不把内容读进内存），再用 `execGitStreaming(["show", spec])` 取原始字节拼 data URL；CSP 仅允许 `data:`/`blob:`，一律走 `<img>`（svg 仍按文本 diff，不进图片通道）。新增/删除文件缺失的一侧显示「该版本没有此文件」；读取失败可重试。验收：新增 10 例（workspaceFile 图片映射 3 / imageDiff.git 6 + 非图片拒绝 1）；桌面 typecheck、gitPush 全量 144 文件 1498 例、build、smoke:app 通过；SVG/GIF 等真实图片按约定交人工验证。

### 3.3 第三层：平台协作（仅桌面）

#### F11 平台客户端与账号

- **目标**：接入 GitHub/Gitee API，提供统一的仓库/PR/CI 查询能力。
- **落点**：新增 `managers/platform/PlatformClient.ts` 接口与 `GitHubClient.ts` / `GiteeClient.ts`；渲染侧 `fetch`（参照 `utils/aiApi.ts`）+ `AbortController` + ETag/304 + `x-ratelimit-remaining`/`retry-after` 退避；Token 存储复用 `PushProfileStore`/`settingsCrypto` 模式；设置页在 `SettingsDialog.vue` 的 `accounts` 分区旁新增「平台账号」。
- **安全**：Token 只存本地加密槽，不写日志、不进项目导出白名单；提供「测试 Token」探针并显示权限范围。
- **风险**：GitHub 5000 req/h 与 secondary limit；org SSO；Gitee 字段差异；代理与证书；离线下用旧缓存。
- **验收**：`platformClient.spec.ts`（mock fetch：200/304/403/429/网络错误）、`tokenStore.spec.ts`（落盘密文、无明文）。
- **跨仓**：仅桌面。工作量 L。

#### F12 PR 闭环

- **目标**：项目卡片内查看 PR、创建 PR、查看状态与 CI、checkout PR。
- **落点**：新增 PR 面板组件与缓存槽（在 `types/storage.ts:620-659` 注册）；base 默认取 `useCompareBaseBranch`，标题/正文可用提交预填。
- **git/API**：列表/创建走平台 API；checkout 用 `git fetch <remote> pull/<n>/head:pr-<n>` 后切换；Gitea/CNB 先只读。
- **风险**：fork PR 的 head repo；权限不足；`refs/pull` 在部分平台不可用；分支名冲突；CI 需要 `checks:read` 权限。
- **验收**：`checkoutPr.git.spec.ts`（bare 远程 + `refs/pull`）、平台客户端扩展用例。
- **跨仓**：仅桌面。工作量 L。

#### F13 自动 fetch 与通知

- **目标**：后台检查远程更新并在有新提交/CI 失败时通知。
- **落点**：新增 IPC 四步通道（`src/shared/constants.ts` → `src/shared/types.ts` → `src/preload/index.ts` → `src/main/ipc.ts`），主进程调用 Electron `Notification`；复用 `useGitProbe.ts` 的轮询与 `probeConfig` 配置。
- **策略**：先做 opt-in（当前网络 fetch 默认关闭），稳定后评估默认开启；按 upstream SHA 去重；失败指数退避。
- **风险**：后台 fetch 遇到凭据提示会挂起，必须禁用终端提示；多仓库轮询负载；离线与代理；通知骚扰。
- **验收**：`smoke:app` 验证通道；手工验证通知点击聚焦项目卡片。
- **跨仓**：仅桌面。工作量 M。

#### F14 Issue 与 Release

- **目标**：Issue 只读列表；从 Tag 创建 Release（可自动生成说明）。
- **落点**：平台客户端扩展；Release 面板入口放在项目卡片或统计页侧栏。
- **风险**：范围蔓延；Issue 写操作与评论暂不做；Release 生成说明的 API 平台差异。
- **验收**：`platformClient.spec.ts` 扩展；手工验证只读分页。
- **跨仓**：仅桌面。工作量 M。

### 3.4 第四层：专业能力（逐项独立）

#### F15 cherry-pick / revert / 提交搜索

- **落点**：新增 `managers/RebaseOps.ts`；`git cherry-pick -x <sha>`、区间 `A^..B`（merge 需 `-m 1`）、`git revert --no-edit`；冲突复用 F5。
- **搜索**：`git log --grep/--author/--since/-S`，结果进入提交图；pickaxe 设超时与分页。
- **风险**：冲突、空拣选、顺序；pickaxe 在大仓库的耗时；备份策略。
- **验收**：`cherryPick.git.spec.ts`、`revert.git.spec.ts`、`commitSearch.git.spec.ts`。
- **跨仓**：可同步（需同意）。工作量 M。
- **状态**：两侧已实施并同步（2026-12-06）。新增 `managers/CommitApplyOps.ts`（`cherryPick` / `revert`，写锁由门面包）、`managers/CommitSearchOps.ts`（`searchCommits`，只读）、`components/ListView/CommitSearchDialog.vue` + `styles/CommitSearchDialog.scss`；`RepoOps` 增加 `continueConflictOperation`（merge → `commit --no-edit`，cherry-pick / revert / rebase → 各自 `--continue`，统一注入 `GIT_EDITOR=true` 防桌面端无交互终端挂起），`getConflictOpType` 转为 public 供前置守卫复用。UI：LOG 行内新增「拣选 / 还原」（悬停浮现，二次确认后才执行），冲突区「继续」按钮按操作类型切换文案（继续合并 / 继续拣选 / 继续还原 / 继续变基），原「需在终端执行 --continue」的提示同步改为界面可完成。搜索入口在 LOG 搜索栏，按提交信息 / 作者 / 代码内容（`-S`）/ 起止时间检索，至少一个条件，结果条数默认 200、上限 500。守卫口径：提交必须存在、拒绝 merge 提交（需 `-m` 主线）、工作区必须干净、已有进行中的合并/拣选/回滚操作时拒绝；失败后按 CHERRY_PICK_HEAD / REVERT_HEAD 判断冲突态并回传冲突文件。验收：新增 17 例（cherry-pick 5 / revert 3 / 搜索 5 / i18n 4），覆盖 `-x` 来源记录、冲突中止与继续、merge/脏工作区守卫、信息/作者/pickaxe/空查询/条数上限；桌面 typecheck、gitPush 全量 147 文件 1511 例、build、smoke:app 通过；插件 typecheck 通过、定向 19 例全绿，插件 `pnpm build` 按约定交人工。同步方式：新文件与 HEAD 一致的 6 个文件整体复制，`GitPushManager` / `index.vue` / `ProjectCard.vue` 方法级补丁，`BranchCommitList.scss` 只搬新增块（保留插件危险色写法）；插件 `showMessage` 类型只接受 info/error，冲突提示在插件侧用 info（桌面用 warning），属宿主垫片差异。未做区间拣选（`A^..B`）与搜索结果的提交图联动，留待后续增量。

#### F16 交互式 rebase

- **状态**：两侧已实施并同步（2026-12-06）。`utils/rebasePlan.ts` 负责纯计划：校验 target→HEAD 为连续线性区间（拒绝合并提交/根提交），编译 pick / reword / squash / fixup / drop，并组合 squash 追加、fixup 丢弃的消息；`managers/RebaseOps.ts` 用仓库实时数据重建计划，原位置的提交复用原始 tree，重排/丢弃后改用临时 `GIT_INDEX_FILE` 将补丁 3-way 重放（冲突即中止且未改任何引用），最后交 `FastImportRewriter` 单进程导入 + CAS 更新 ref；新顶端 tree 变化时（drop 真正删改动）在“工作区必须干净”守卫下 `reset --hard` 同步工作区。日志格式与解析抽到 `managers/commitRecordParse.ts` 与 HistoryRewriter 共用。UI：LOG 行新增「交互式变基」入口，弹窗支持上下移排序、动作选择、reword 编辑完整 `%B`、bundle 自动备份与重建进度，区间上限 100 条。验收：`rebasePlan.spec.ts` 19 例、`rebase.git.spec.ts` 9 例（reword/squash/fixup/drop/重排/守卫）；桌面 typecheck、build、smoke:app、全量 153 文件 1559 例全绿；插件 typecheck 通过、定向 28 例 + i18n 覆盖 6 例全绿，插件 `pnpm build` 按约定交人工。同步方式：7 个新增共享文件与 HistoryRewriter / BranchCommitList.vue 整体复制（MD5 一致），GitPushManager / ProjectCard 方法级补丁，`BranchCommitList.scss` 仅加 `.bcl-rebase-btn` 两处（保留插件危险色写法），i18n 分片补 29 键后 `pnpm i18n:merge`。
- **落点**：复用 `managers/HistoryRewriter.ts:116-154` 与 `FastImportRewriter.ts` 的计划模型，新增 squash/fixup/reword/reorder。
- **边界**：fast-import 无法中途停下解冲突，只支持不跨 merge 的线性区间；强制 bundle 备份与中止恢复。
- **风险**：计划执行失败后的 ref 恢复；Windows 不引入 `rebase -i` 编辑器垫片。
- **验收**：`rebasePlan.spec.ts`、`rebasePlan.git.spec.ts`（squash/reword/reorder、拒绝跨 merge）。
- **跨仓**：可同步（需同意）。工作量 L。

#### F17 Worktree 管理

- **落点**：`git worktree add/list/remove/prune`；卡片展示关联 worktree。
- **关键**：`ProjectWriteLock` 目前按项目路径加锁，需改为「git-common-dir + worktree 路径」组合，避免同仓多 worktree 并发撞 ref。
- **风险**：`.git` 为文件的 worktree 识别（现有 `lineScan`/`WorktreeOps` 已有部分处理）；Windows 长路径；删除时未提交改动。
- **验收**：`worktree.git.spec.ts`；写锁并发用例。
- **跨仓**：逻辑可同步（需同意）。工作量 L。

#### F18 Submodule

- **落点**：`git submodule status/update --init/foreach`；diff 中指针变更单独标识。
- **风险**：嵌套仓库识别、递归凭据、导入项目时的子模块路径。
- **验收**：`submodule.git.spec.ts`。
- **跨仓**：可同步（需同意）。工作量 M。

#### F19 Hooks

- **落点**：列 `.git/hooks` 与 `core.hooksPath`，重命名启停，展示最近一次失败输出；不内置脚本编辑器。
- **风险**：执行用户钩子属信任边界；失败输出可能很长；Windows 可执行权限。
- **验收**：`hooks.spec.ts`（枚举/启停/路径解析）。
- **跨仓**：可同步（需同意）。工作量 S。

#### F20 LFS

- **落点**：检测 `git lfs` 是否存在；`lfs track`；pull/checkout 状态徽标。
- **风险**：未安装二进制时的降级；指针文件 diff 不得显示为损坏；LFS 服务端不在范围内。
- **验收**：`lfs.spec.ts`；手工验证指针文件展示。
- **跨仓**：可同步（需同意）。工作量 M。

#### F21 提交签名

- **落点**：设置 `user.signingkey` 与 `gpg.format=ssh`；提交/amend 增加 `-S`；展示 gpg-agent 失败原因。
- **风险**：口令提示与 Windows agent；密钥路径引用；签名失败的提交不应静默降级。
- **验收**：`signing.spec.ts`（参数构造）、手工验证 SSH 签名。
- **跨仓**：可同步（需同意）。工作量 M。

## 4. 依赖与建议顺序

- 依赖链：F0.1 → F1；F2 → F4；F0.4 → F6；F0.2/F0.3 → F7/F8/F9；F11 → F12/F13/F14。
- 建议默认顺序（仅参考，不构成实施承诺）：F0.1/F0.2 → F1/F2/F3 → F4/F5 → F6 → F7–F10 → F11–F14 → F15–F21。
- 每项可单独领取，不要求按整包实施。

## 5. 待产品确认

| 决策 | 推荐 | 影响 |
| --- | --- | --- |
| 冲突解决深度 | 标记区 + 外部 mergetool；三栏编辑器后置 | 三栏编辑器成本高、边界多 |
| 是否做提交图 | 做 | GitHub Desktop 没有；作为与 Fork/GitKraken 对齐的差异化 |
| 平台范围 | GitHub + Gitee 完整 PR；Gitea/CNB 只读 | 控制 API 适配成本 |
| 认证方式 | 先 PAT，OAuth device flow 后置 | OAuth 需注册 client id，无法安全内置 secret |
| 自动 fetch 默认 | 先 opt-in | 影响通知价值与后台负载 |
| 撤销日志持久化 | JSONL 跨重启 | 纯内存只能撤销本会话 |
| 思源插件同步集 | 仅纯逻辑与共享样式 | 跨仓改动需逐次征求同意 |
| 最低 git 版本 | 2.38+，旧版走回退 | 影响 merge 预览实现与文档要求 |

## 6. 不做清单

- 内置文本编辑器 / IDE（已集成外部 IDE）。
- 内置终端模拟器（已集成外部终端）。
- 完整 Issue 跟踪器客户端（只读 + 外链）。
- 自研 Git 实现或迁移 libgit2（现有 executor 已稳定）。
- 二进制文件 hunk 暂存（保持整文件）。
- 托管 CI / 代码托管 / LFS 服务端。
- rebase 计划编辑器内的实时冲突解决（fast-import 不支持中途暂停）。

## 7. 跨仓与工程约束

- 遵循 `AGENTS.md`：领域逻辑进 `managers/*`，`GitPushManager` 只做门面；写操作过 `ProjectWriteLock`；文案只进 `i18n/zh_CN.json`；样式按组件拆 `styles/<Name>.scss`；纯函数配 spec。
- 真实 git 用例命名 `*.git.spec.ts`，隔离 `GIT_CONFIG_GLOBAL` / `GIT_CONFIG_SYSTEM`。
- 每个能力已标注「可同步 / 仅桌面」；与思源插件同步仍须逐次征求同意，且不得把桌面端字号与整页缩放反向搬回插件。
- 平台 Token 属敏感数据：只存本地加密槽，不进入项目配置导出的 4 个白名单槽位，导入导出契约保持不变。

## 8. 文档验收

- 文件存在，标题、元信息、章节完整。
- 关键引用路径可定位（`types/diff.ts`、`managers/GitExecutor.ts`、`managers/WorktreeOps.ts`、`managers/RepoOps.ts`、`src/main/index.ts`）。
- 内容与当前代码事实一致，无臆测的命令或行号。
- 本次仅新增本文件，不改源码、配置或构建产物。
