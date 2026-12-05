# GitPush 操作流水线扩展计划（覆盖面 + 视觉强度）

> 日期：2026-11-25
> 状态：**P0/P1/P2-1/P2-3 已落地并验证，桌面端与插件均已同步**（P2-2/P2-4 未做，见第 4 节；插件构建待人工）
> 前置：提交 `6293baf` 的流水线实现与审查修复已完成（远程 push/pull + 本地写操作，卡片 OutputPanel 内真实阶段）
> 范围：桌面端优先。共享层（`composables/`、`utils/`、`types/`、`components/`、`styles/`）改动后
> 同步到思源插件须逐次确认；插件构建仍交人工。
> 插件侧仓库：`E:\demo\plugin\siyuanPluginVueSN`（AGENTS.md 记录的 `E:\programDevelopment\plugin\...` 已失效）。

## 0. 结论摘要

本轮同时扩两条线：

1. **覆盖面**：把同一套 lane 复用到统计刷新、提交分析、行数统计、代码报告、仓库体检与 Tag 推送。
   这些入口的共同点是「用户会等数秒到数分钟，却只有转圈或一句文案」。
2. **视觉强度**：`OpPipeline` 增加 compact 形态、当前阶段详情、lane 级耗时；根组件新增
   `PipelineDock`，聚合展示全局操作与所有卡片正在运行的 lane。

两条线共用同一状态机，**不伪造阶段**：

- 只上报真实 `await` 边界或 git 输出解析出的阶段；
- 未观测到的阶段继续标 `skipped`；
- 200ms 可见阈值、6s「仍在处理」降级、本地 lane 1.5s 收起的既有语义不变；
- 全局操作用保留 key `__global__` 存 lane，不进入任何卡片；`clearProject` 不清理它。

## 1. 现状与缺口

现有数据流：

```
GitExecutor 流式输出 → gitProgress 解析 → RemoteOps / SmartPullOps 事件
本地 composable 的真实 await → runLocalPipeline
        ↓
useOpPipeline（按 projectId 存 lane）→ OpPipeline.vue → 卡片 OutputPanel / 本地 lane
```

缺口：

| 入口 | 现状 | 问题 |
| --- | --- | --- |
| 统计中心刷新 | 工具条状态文案 + 按钮 loading | 只能看到「刷新中」，不知道在查项目还是做链接审计 |
| 提交分析 / 行数统计 | `analyzing`/`lineAnalyzing` 布尔 + 工具条文案 | 全量项目扫描可能很久，期间只有「分析中…」 |
| 代码报告 | `running`/`refreshing` 布尔 | 索引命中时很快，非命中时只有转圈 |
| 仓库体检 | `scanning` 布尔 + 首次扫描 loading 占位 | 三条 git 命令串行，无法判断卡在哪一步 |
| Tag 推送 | `tagPushLoading` 只禁用按钮 | 多远程网络推送没有阶段感 |
| 跨视图总览 | 无 | 同时跑多个卡片操作时，用户必须逐卡查看 |

## 2. 覆盖面矩阵

| ID | 入口 | 触发函数 | 真实步骤（只报真实 await） | 阶段计划 |
| --- | --- | --- | --- | --- |
| C1 | 统计中心手动刷新 | `index.vue: refreshStatsData` | 等待在途加载 → 逐项目 `loadStatus` | `prepare → statsQuery` |
| C2 | 提交分析 | `index.vue` 包装 `runAnalysis` | 全量/子集项目 `git log` 抓取 → 结果聚合与落盘 | `prepare → analysisScan → analysisAggregate` |
| C3 | 行数统计 | `index.vue` 包装 `runLineStatsAnalysis` | 存量行数扫描 → 聚合与落盘 | `prepare → analysisScan → analysisAggregate` |
| C4 | 代码报告 | `index.vue` 包装 `runReport` / `setRange` / `setProject` | 读索引或增量补抓 → 报告聚合与缓存 | `prepare → reportScan → reportAggregate` |
| C5 | 仓库体检 | `RepoCleanPanel.vue: runScan` | `count-objects` → `cat-file --batch-check` → `rev-list --objects` → 锚定 refs → 超大仓库时间扫描 | `prepare → repoPackScan → repoObjectScan → repoPathScan → repoAnchorScan → repoTimeScan` |
| C6 | Tag 推送 | `useGitHandlers: handlePushTag` | 对每个远程执行 `git push tag` | `prepare → tagPushExec` |

明确不做（避免伪进度）：

- **统计首次加载**：`ensureStatsDataLoadedBudgeted` 在 800ms 预算到期即返回，后台还在继续；不能把
  「预算返回」当成操作结束。仍用现有加载进度文案。
- **统计链接审计**：目前由 `scheduleStatsAudit` 后台触发，不与刷新 Promise 同生命周期；单独接 lane 会
  产生「刷新已完成但 lane 还在跑」的错位，暂不纳入。后续若需要，先让审计返回可等待的 Promise。
- **BFG 清理**：已有六步步骤条与实时日志，不重复造一套。
- **后台探测 / 缓存新鲜度刷新**：不是用户显式等待的操作，不弹动画。

## 3. 视觉矩阵

| ID | 改动 | 位置 | 说明 |
| --- | --- | --- | --- |
| V1 | `OpPipeline` 增加 `compact` | `components/ListView/OpPipeline.vue` | 单行 lane：图标 + 名称 + 当前阶段 + 百分比 + 耗时；阶段链保留为小圆点 |
| V2 | 阶段详情行 | 同上 | `showDetail` + 当前 `running` 阶段 `detail`（git 最后一条真实输出 / 项目进度） |
| V3 | lane 级耗时 | 同上 | 每秒刷新一次；与 OutputPanel 的总耗时并存，不互相替代 |
| V4 | 根级 `PipelineDock` | `components/common/PipelineDock.vue` | 顶部聚合：全局操作完整展示，卡片操作带项目名前缀；可滚动、限高 |
| V5 | 活动计数 | 同上 | 标题「进行中 N 项」；只有 1 项时也显示，避免用户不知道 Dock 是什么 |
| V6 | 动画降级 | `styles/OpPipeline.scss` | 沿用 `prefers-reduced-motion`；Dock 不新增第二种动画语言 |
| V7 | 卡片 ↔ Dock 联动高亮（P2-3） | `components/ListView/OpPipeline.vue` + `composables/usePipelineHighlight.ts` | 悬停同一 lane 两侧互亮；折叠态组头按项目通配点亮；无 scope 的全局 lane 不参与 |

Dock 展示规则：

- 全局 lane（`__global__`）：`stats` / `analysis` / `lineStats` / `report` / `repoScan`，完整阶段链；
- 卡片 lane：`push` / `pull` / `smartPull` / `fetch` / `commit` / `stash` / `switch` / `discard` / `tagPush`，
  label 前置项目名（`项目名 · 平台/操作`），compact 展示；
- 只显示 `visible === true` 的 lane；终态 lane 由状态机清理，Dock 不单独做延时；
- 多项目并发（≥2 个项目）时按项目折叠：组头报「项目名 + 计数」，默认折叠，展开才渲染该项目 lane；
  单项目保持原单行平铺，不额外增加点击；
- 卡片内 lane 与 Dock 联动高亮：悬停任一侧点亮另一侧；折叠态悬停卡片 lane 时，对应项目组头点亮；
- 没有 lane 时整个 Dock 不渲染，避免常驻空条。

## 4. 分阶段实施

### P0 状态层与展示组件（基础）

1. `types/pipeline.ts`
   - `PipelineOp` 增加 `stats` / `analysis` / `lineStats` / `report` / `repoScan` / `tagPush`；
   - `PipelineStageKey` 增加 `statsQuery` / `analysisScan` / `analysisAggregate` / `reportScan` /
     `reportAggregate` / `repoPackScan` / `repoObjectScan` / `repoPathScan` / `repoAnchorScan` / `tagPushExec`；
   - 增加 `GLOBAL_PIPELINE_SCOPE = "__global__"`。
2. `utils/opPipeline.ts`
   - 新阶段文案映射；
   - 新增 `STATS_STAGE_PLAN` / `ANALYSIS_STAGE_PLAN` / `REPORT_STAGE_PLAN` / `REPO_SCAN_STAGE_PLAN` /
     `TAG_PUSH_STAGE_PLAN`；
   - 既有 reducer 不改语义。
3. `composables/useOpPipeline.ts`
   - `runGlobalPipeline(op, label, plan, fn)`：固定写入 `__global__` 槽；
   - `globalPipelines` / `allPipelines` 只读派生；
   - `clearProject` 不处理全局槽，`dispose` 统一清空。
4. `components/ListView/OpPipeline.vue`
   - `compact` / `showDetail` props、lane 耗时、阶段详情；
   - 保持现有 `aria-live` 与状态类。
5. `components/common/PipelineDock.vue`
   - 标题 + lane 列表 + 滚动限高；复用 `OpPipeline`。
6. `index.vue`
   - `useGitPush` 暴露 `runGlobalPipeline` / `globalPipelines` / `allPipelines`；
   - 在 `PanelHeader` 之后渲染 Dock；
   - 计算 Dock lane（全局 + 项目前缀），项目名从 `projects` 取。

### P1 覆盖面接线

1. **统计刷新（C1）**
   - `refreshStatsData` 用 `runGlobalPipeline("stats", i18n.refreshingLabel, STATS_STAGE_PLAN, ...)` 包住
     `runBatchWithProgress`；`stepper.detail` 写「已完成/总数」；
   - `StatsPanel` 增加 `pipelineLanes` prop，工具条下方渲染 `OpPipeline`；
   - 首次加载（`loadStatsData`）不接 lane，保留现有加载进度。
2. **提交分析 / 行数统计（C2/C3）**
   - `index.vue` 新增 `runAnalysisWithPipeline` / `runLineStatsWithPipeline`，检查在途状态后包住原函数；
   - `CommitAnalysisPanel` 增加 `pipelineLanes` prop，按当前 Tab 过滤（`linestats` → `lineStats`，其余 → `analysis`）；
   - 单项目行数详情刷新也套同一条 lane 的 `analysisScan → analysisAggregate`。
3. **代码报告（C4）**
   - `index.vue` 新增 `runReportWithPipeline`，用于 `@run-report`、`setRange`、`setProject`；
   - `ensureReport` 的自动后台刷新不包，避免首屏被动画遮挡；
   - `CodeReportPanel` 增加 `pipelineLanes` prop。
4. **仓库体检（C5）**
   - `RepoCleanOps.scan` 与 `GitPushManager.scanRepoObjects` 增加可选 `onStage` 回调；
   - `RepoCleanPanel` 用 `usePipelineScope()` 注入的 `run` 包住扫描，回调映射到阶段；
   - 扫描阶段在无大文件时 `repoAnchorScan` 不触发，由 reducer 标 `skipped`。
5. **Tag 推送（C6）**
   - `useGitHandlers.handlePushTag` 用 `runLocalPipeline(id, "tagPush", ..., TAG_PUSH_STAGE_PLAN, ...)`
     包住 `Promise.allSettled`；失败仍走原有 toast。
6. **i18n**
   - `zh_CN.json` 的 `gitPush` 分组补 `opStageStatsQuery`、`opStageAnalysisScan`、`opStageAnalysisAggregate`、
     `opStageReportScan`、`opStageReportAggregate`、`opStageRepoPackScan`、`opStageRepoObjectScan`、
     `opStageRepoPathScan`、`opStageRepoAnchorScan`、`opStageTagPushExec`、`pipelineActivity`、
     `pipelineGroupCount`、`pipelineGlobalScope`。

### P2 视觉增强（已完成 2/4，其余待点名）

- [x] Dock 内按项目分组折叠（已完成：≥2 个项目才折叠，单项目保持单行平铺；组头报「项目名 + 计数」，
      展开才渲染 lane；标题计数始终报真实总数；项目收工后清掉展开态）；
- [ ] 全局 lane 的聚合百分比/速度（仅在能拿到可信总量时做，拿不到不估算）；
- [x] 卡片内 lane 与 Dock 的「同一操作高亮联动」（已完成：`scope + lane.id` 精确匹配 + 组头通配键，
      跨项目同名 id 不误亮；全局 lane 无 scope 不参与）；
- [ ] 统计链接审计改为可等待 Promise 后接入 lane。

## 5. 接口与跨仓边界

- `RemoteOpOptions` / `RemoteProgressEvent` 不变；`onStage` 复用 `PipelineStageKey`，不新增事件总线。
- `RepoCleanOps.scan` 的 `onStage` 与 `GitPushManager.scanRepoObjects` 都是**可选尾参**，旧调用零改动。
- `PipelineDock` 只由各端根组件使用；`OpPipeline` 的 `compact` / `showDetail` / `scope` 都是可选 props，
  两侧可整文件同步（`scope` 未传时退化为无联动）。
- `index.vue`、`GitPushManager.ts` 两侧结构已分叉：只做方法级补丁，不整文件覆盖。
- 插件同步必须在 P1 桌面验证通过后单独征求确认；未确认前不修改插件任何文件。

## 6. 验收

代码级：

```bash
pnpm typecheck
pnpm test
pnpm build
pnpm smoke:app
pnpm gate:it
```

重点单测：

- `useOpPipeline.spec.ts`：全局槽与项目槽隔离、`runGlobalPipeline` 复用/收敛、`allPipelines` 只含可见 lane；
- `RepoCleanOps` 若有纯函数可测，补 `onStage` 调用顺序；否则靠 `scanRepoObjects` 集成路径验证；
- 既有 `useRemoteProgress` / `gitProgress` / `opPipeline` 用例不得回归。

人工验收清单：

1. 统计中心点刷新：Dock 出现「统计刷新」lane，阶段从准备到查询完成；首次加载不出现假 lane。
2. 提交分析 / 行数统计：运行中出现 lane 与当前阶段，完成后 1.5s 内收起；切换 Tab 不串 lane。
3. 代码报告：手动生成出现 lane；切项目/范围时 lane 跟随新请求，不复用旧完成态。
4. 仓库体检：大仓库能看到三条 git 命令依次推进；无大文件时锚定阶段标跳过。
5. Tag 推送：多远程时出现单 lane（项目内），失败仍弹原有错误提示。
6. 多卡片同时操作：Dock 显示带项目名的 compact lane；卡片内仍显示自己的完整 lane。
7. 系统开启「减少动态效果」：连接线/圆点停止动画，阶段与详情仍可读。
8. 两个项目并发时：Dock 出现两行折叠组头且默认收起；点开各自展开自己的 lane，标题计数不变。
9. 悬停卡片内 lane：Dock 对应 lane（已展开）或项目组头（折叠态）点亮；反之悬停 Dock lane 时卡片内同一条 lane 点亮。

## 7. 执行记录

| 日期 | 阶段 | 改动 | 验证 |
| --- | --- | --- | --- |
| 2026-11-25 | 计划 | 本文档建立 | — |
| 2026-11-25 | P0 | 全局保留槽 + `runGlobalPipeline`、新阶段键与计划、`OpPipeline` compact/详情/耗时、`PipelineDock`、`usePipelineScope` | typecheck 通过；流水线相关单测 30/30 |
| 2026-11-25 | P1 | 统计刷新、提交分析/行数统计、代码报告、仓库体检、Tag 推送接入真实 lane；分析/报告聚合阶段下沉到真实边界 | 全量单测 1027/1027；`pnpm build`、`smoke:app`、`gate:it` 全绿 |
| 2026-11-25 | 视觉修正 | Dock 改为单行状态条（compact 隐藏阶段链、去掉重复计数 chip）；当前视图自己的全局任务不再进 Dock | typecheck / build / smoke / gate 全绿 |
| 2026-11-25 | 跨仓 | 共享层与 i18n 已同步插件；保留 `../notify` 宿主路径与 JSON 槽注释；`index.vue` / `GitPushManager.ts` 方法级补丁 | 插件 `pnpm typecheck` + 111 文件 / 1445 用例通过；插件 `pnpm build` 交人工 |
| 2026-12-05 | P2-1 | Dock 按项目分组折叠：≥2 个项目才折叠，单项目保持单行平铺；组头报「项目名 + 计数」，展开才渲染 lane；标题计数始终报真实总数 | `typecheck` / `build` / `smoke:app` 全绿；流水线单测 39/39；桌面端人工验收通过 |
| 2026-12-05 | P2-3 | 卡片 ↔ Dock 联动高亮：`scope + lane.id` 精确匹配加上组头通配键；跨项目同名 id 不误亮，无 scope 的全局 lane 不参与 | 同上；`opPipeline.spec.ts` 新增 4 条联动用例 |
| 2026-12-05 | 跨仓 | P2-1/P2-3 共享层与文案同步插件（`PipelineDock`、`OpPipeline`、`OutputPanel`、`ProjectCard`、`utils/opPipeline.ts`、`usePipelineHighlight.ts`、样式与 i18n 分片）；`OpPipeline.scss` 保留插件侧 `$s-px2` / `$c-warning` 写法 | 插件 `pnpm typecheck` 绿；全量 2200 用例 2195 passed / 5 skipped；插件 `pnpm build` 交人工 |
