# 项目长期记忆（GitDesk）

## 跨仓库同步：gitPush 与思源插件同源（硬性流程）

`src/renderer/src/features/gitPush/` 与
`E:\programDevelopment\plugin\siyuanPluginVueSN\src\features\gitPush` 同源，
`styles/*.scss` 曾逐文件字节一致。

**铁律：跨仓库改动一律先问后做，逐次确认，不视为一次性授权。**

每次改完 gitPush 的样式（`styles/*.scss` 或组件 `<style>` 块）后必须：

1. `diff -rq` 两侧目录，列出本次实际改动的文件；
2. **主动提醒并询问**是否同步到另一侧，说明三件事：改了哪些文件与改动性质、
   哪些与宿主无关可直接搬、哪些依赖宿主宽度或字号基线需单独定值；
3. 得到明确同意前，**不得改动另一侧任何文件（含文档）**；
4. 用户拒绝或暂缓时，在回复里留一行「两侧现有 N 个文件不一致」，不要默默略过。

约束：插件侧 `features/gitPush` 的**字号一律不许改**；桌面端的 `.app-shell` 字号、
整页缩放（`zoomFactor`）属桌面适配，不得反向搬回插件。插件侧 AI 不跑 `vite build` / `lint`。

详见 `AGENTS.md` 的「血缘：与思源插件同源」小节。

## 项目配置导入/导出 = 跨仓数据契约（2026-11-11 起）

两侧已互通的接口：`ModuleExportPayload` v1 + 4 个槽位键（`git-push-projects` /
`git-push-categories` / `git-push-tags` / `git-push-commit-templates`）。
**改契约（键名、字段语义、version、合并判定、导出文件名）必须先通知对方并获确认**，
规则已写入 GitDesk `AGENTS.md`（「项目配置导入/导出：跨仓数据契约」）与插件
`AGENTS_STYLE.md`（同名小节）。

- 桌面端：`types/projectTransfer.ts`（常量真源）→ `utils/projectTransfer.ts`（纯函数）
  → `managers/ProjectTransferOps.ts` → `components/common/ProjectTransferDialog.vue`
- 插件侧：`utils/projectTransferExport.ts`（`buildDesktopTransferPayload` 白名单构造）
  + `composables/useProjectTransferExport.ts`；入口 `+` →「导出项目配置（给桌面端）」

## 当前未同步项

**2026-11-18 统计中心 · 项目状态页面审查修复已两侧同步并归档。**
- 来源 `docs/completed/STATS-PROJECT-STATUS-REVIEW-2026-11-18.md`；桌面提交 `a445fdf`，插件提交 `64f87743`。
- 三项 High：①平台矩阵行来源改为「配置缺失 ∪ 可行动校验异常（mismatch/linkOnly/error）」，
  `utils/platformAudit.ts` 纯函数 + `platformAudit.spec.ts`；仅 `remoteOnly` 的齐全项目不补行（避免全量噪音）。
  ②审计指纹 `buildRepoAuditKey` 含四个 `*Url`；去掉 `audited` 永久门槛，切回统计页按 `runAuditIfChanged` 补审，
  加载/刷新强制重审。③`ProjectStore.detectRemotesStrict` + manager 转发；路径失效/非仓库真正进入 `error` 行，
  `detectRemotes` 保留吞错契约。
- Medium：问题 chip 过滤 0 值并补 `error` chip；健康图例补互斥优先级 tooltip；刷新按钮说明「不拉取远端」。
  **M3 跨远程合计语义保留**（现有测试锁定，镜像会重复计入），**remoteOnly 是否算问题**仍待产品确认。
- 清理：删除 `remoteCoverage.hasRemote`、死 chip 样式、未加载态重复「加载」入口；收敛远程计数/表格行类型；
  裁剪 `auditRows` / `displayedProjectIds` / `runSeq`。`RepoLinkAuditRow.name/path/id` 因 H1 合并行而保留。
- 验证：桌面 `typecheck` + **71 文件 / 866 例** + build/smoke/gate；插件 `typecheck` + **92 文件 / 1290 例**
  （插件 `pnpm build` 交人工）。两侧真实 git 用例并行跑曾 1 次超时，串行复跑全绿。
- 同步口径：14 个文件整文件一致（StatsView 5 + 3 composable + 2 types + StatsPanel.scss + 2 新 utils 文件
  + ProjectStore.detectRemotes.spec）；`ProjectStore.ts` / `GitPushManager.ts` / `index.vue` 按插件结构手工补丁；
  插件 i18n 新增 `healthPriorityHint`、`statsRefreshHint`（zh/en）。
- **仅桌面测试**：`composables/useRepoLinkAudit.spec.ts` —— 插件 vitest 无 `siyuan` 别名，无法加载该
  composable 的桶依赖；不要为此给插件加别名（既定口径）。
- 对账：`styles/` 仍有 **9** 处不一致，均为本次之前已存在（3 个桌面独有 + 6 个共享文件差异）。
- 注意：桌面与插件都可能被外部流程自动 `git add` + commit，收尾前先看 `git log` / `git status`。

**2026-11-17 P2-2 读失败语义（方案 A）已两侧同步（批次 F）。**
- 约定：5 个只读方法「成功但为空 → 空集合；命令失败 → 抛出」
  （`WorktreeOps.getCommitLog/getBranches/stashList`、`RepoOps.getTags/getConflictFiles`）。
  `getCommitShortStats` 仍静默（纯展示增强）。
- 卡片：`useCardData.detailsError` + 首载 2 次失败后 30s 冷却；手动刷新失败**不进冷却**；
  后台 dirty 重载继续静默。`ProjectCard.vue` Tab 前错误条 + `styles/CardDataError.scss`（不设字号）。
- **唯一未搬的测试**：`composables/useCardData.spec.ts` —— `useCardData.ts` 走 `../types` /
  `../utils` 桶会拉入运行时 `siyuan`，插件 vitest 无该别名（按既定规矩也不该加），加载即失败。
  要补这份用例得先把桶导入改成直连模块。
- 对账现状：同名不一致 **28**、仅桌面 **26**、仅插件 7。

**2026-11-17 性能台账收尾（P2-6 / P2-3 提交 `e329f4d`；P3 三项提交 `42d7f2b`）两侧均已同步。**
对账口径：`git diff --no-index --name-status`（CRLF 不算差异）→ 同名不一致 **28**、仅桌面 25、仅插件 7。

- 2026-11-17 同步口径（可复用）：`git diff <commit>^ <commit> -- <文件列表>` → 插件仓库
  `git apply -p3`（`-p3` 正好把 `a/src/renderer/src/features/...` 剥成 `src/features/...`）；
  冲突的文件才整文件判断。批次 D 只有 `smartPull.git.spec.ts` 冲突（插件侧是旧版、无 `ISOLATED_ENV` 隔离），
  确认两侧实现已一致后整文件替换；批次 E 六个文件全部干净应用。
- **注意**：桌面仓库会被外部流程自动 `git add` + commit（本次两笔都是这么产生的），
  所以生成同步补丁前先看 `git log` / `git status`，别再假定改动还在工作区。
- 同步后仍保留的两处宿主分叉（勿当漏同步）：
  ① 插件 `WorktreeOps.ts` 从 `../utils/diffText` / `../utils/format` / `../utils/gitOutput` 直连导入，
  不走 `../utils` 桶；② 插件 `worktreeFastPath.git.spec.ts` 的 `beforeAll` 不带桌面端 `30_000` 超时放宽。
- 工作区状态唯一生产路径已是 `git status --porcelain=v2 --branch -z`，v1 解析器仅作旧 git 回退；
  判断拉取同理，且「工作区必须干净」判定已提到 `fetch` 之前。
- 写锁 `chains` 已按 `normalizePathKey` 归一并在链尾 settle 后回收（插件侧同样）。

**2026-11-16 P2 性能那笔（`29d8b82`）+ 审查修复，两侧均已同步。**
对账口径：`git diff --no-index --name-status`（CRLF 不算差异）→ 同名不一致 30、仅桌面 25、仅插件 7。
`managers/RemoteOps.ts`、`managers/CommitIndex.ts` 现已两侧一致。

- 关键约定（2026-11-16 确立）：插件侧需要 Node 单测的 manager **不得从 `../utils` 桶导入** ——
  桶经 `utils/fileStatus` → `types` 桶 → `GitPushManager` 拉入运行时 `siyuan`，spec 一 import 即整体
  加载失败。已按此把插件 `ProjectStore.ts` 改为直连 `../utils/{platform,project,pushProfile}`。
  新增 manager 单测时沿用该口径，**不要**给插件 vitest 加 `siyuan` 别名来绕过。
- 索引条数：`ProjectIndexMeta.commitCount`（append/trimOrphanTail 两处维护）+
  `IndexFileIO.readLinesStrict?`（区分「文件不存在」与「读失败」，读失败不回填 meta）。

截至 2026-11-14：**推送修复那一轮已双向同步完毕**，剩余差异均为历史合理分叉。

- 已同步（2026-11-14 第二轮，推送前预检）：`managers/RemoteOps.ts`（`preflightPush`）、
  `composables/useRemoteProgress.ts`、`composables/useGitOps.ts`、`composables/useGitPush.ts`、
  `GitPushManager.ts`、`index.vue`（handlePushToAll / pullThenPush）、两侧 i18n 的 3 个
  `preflight*` 键、`managers/pushPreflight.git.spec.ts`（新增）。`vitest.config.ts` 桌面端
  testTimeout 改 45s，**不回灌**插件侧（其 20s 下测试仍全绿）。
- 已同步（2026-11-14，勿重复搬）：`managers/RemoteOps.ts`、`composables/useRemoteProgress.ts`、
  `components/ListView/OutputPanel.vue`、`components/ListView/CardActionBar.vue`、
  `composables/useGitOps.ts`、`composables/useGitPush.ts`、`types/storage.ts`、
  `types/cardServices.ts`、`GitPushManager.ts`（仅 import 与两个单推方法返回类型）、
  `managers/cancelWhileQueued.git.spec.ts`（新增）、两侧 `i18n/zh_CN.json` 的
  `canceled` / `opResultCanceled` 两键。
- 刻意保留的分叉：`useRemoteProgress.getPushStatus` 参数 `PlatformKey`（插件）vs `string`（桌面）；
  `useGitOps` 的 `CommitMsgResult`（桌面有 AI fallback 增强）；`GitPushManager.ts` 整体结构
  （桌面已下沉 `managers/*Ops`）。
- 样式：`PanelHeader.scss`（搜索框布局依赖桌面端 1200px 宽头部，需单独定值；另有 `.gp-add-sep`）、
  `index.scss`（仅「2~8 次 vs 3~8 次」实测值注释差异）、`AiSettingsSection.scss`（仅桌面端，合理分叉）。
- 桌面端独有：`managers/ProjectStore.ts` 的 `mintLocalId` / `importProjects`（纯数据合并，可直接搬）、
  `types/projectTransfer.ts`、`utils/projectTransfer.ts`、`managers/ProjectTransferOps.ts`、
  `components/common/ProjectTransferDialog.vue`、`composables/useProjectTransfer.ts`、
  `styles/ProjectTransferDialog.scss`。
- 插件独有（属设计如此）：`utils/projectTransferExport.ts`、
  `composables/useProjectTransferExport.ts`。
- `diff -rq` 两侧 `features/gitPush` 当前 85 行差异（含历史合理分叉）。

插件侧改动需用户逐次确认，未获同意不得动。

## 门禁环境：必须清 `ELECTRON_RUN_AS_NODE`

本机 shell 默认带 `ELECTRON_RUN_AS_NODE=1`（WorkBuddy 自身是 Electron 应用），直接跑
`pnpm smoke:app` / `pnpm gate:it` 会用 Node 而非 Electron 启动，报
`TypeError: Cannot read properties of undefined (reading 'getPath')`（`electron.app` 不存在）。
正确姿势：`unset ELECTRON_RUN_AS_NODE && pnpm smoke:app`。`ELECTRON_RUN_AS_NODE=` 置空无效，必须 unset。
