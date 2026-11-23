# 统计中心 · 项目状态页面审查（逻辑 / 冗余 / 内存 / 死代码 / 类型）

> 审查日期：2026-11-18
> 审查对象：`src/renderer/src/features/gitPush/components/StatsView/**`、
> `composables/useGitStats.ts`、`composables/useRepoLinkAudit.ts`、
> `index.vue` 中统计页装配段、`styles/StatsPanel.scss`、`types/meta.ts` 统计相关类型
> 审查方式：静态阅读 + 调用链盘点 + 与上游插件同名文件 `diff`
> 状态：**已实施、已双向同步、已归档（2026-11-18）。** 实施与同步记录见 §7 / §8。
> 归档结论：H1/H2/H3 与 M1/M2/M4、L1/L3/L4/L5/L6/L7 已处理；M3 与 L2 经评估保留并注明原因。

## 0. 结论摘要

页面的三层信息架构（健康概览 → 待处理清单 → 平台矩阵）本身是清楚的，`useGitStats`
的单次遍历与 `useRepoLinkAudit` 的并发池也做了针对性优化。当前主要问题集中在
**平台矩阵的「校验」语义与数据来源不一致**：矩阵只展示「平台配置缺失」的项目，
而链接校验结果覆盖全部项目；同时审计在本会话内基本只跑一次，刷新与链接编辑都不会更新它。
这会让页面最核心的「链接一致性」结论长期陈旧或漏项。

按影响排序，建议优先处理 3 项 High：

| 优先级 | 问题 | 一句话影响 |
| --- | --- | --- |
| H1 | 平台矩阵只从 `platformStatusProjects`（仅缺配置项目）建行 | 四个平台齐全但链接不一致 / 路径失效的项目完全不展示、也不计数 |
| H2 | 审计结果本会话不再刷新：`audited` 永久门槛 + watch 未含 `*Url` | 改链接/路径、点「全部刷新」、重新进入统计页都看到旧校验结果 |
| H3 | `detectRemotes` 内部吞错返回 `[]`，`auditProject` 的 `error` 分支实际不可达 | 路径失效/非仓库被误报成「仅配置链接」，`auditError` 后缀是死代码 |

其余 Medium/Low 见 §2。本文档末尾给出分阶段实施建议与验收标准。

**跨仓提示**：本次涉及的 `components/StatsView/**`、`composables/useGitStats.ts`、
`composables/useRepoLinkAudit.ts`、`styles/StatsPanel.scss`、`types/meta.ts` 与上游
`E:\programDevelopment\plugin\siyuanPluginVueSN\src\features\gitPush` 下同名文件
**当前逐字节一致**（`diff -q` 无输出）。H1/H2/H3 的修复必然触及共享逻辑，实施前需要
按 `AGENTS.md` 的跨仓流程单独征得同步确认；`index.vue`（桌面端装配）属本侧独有分叉，不参与同步。

---

## 1. 调用链与数据来源

```text
index.vue
  ├─ useGitStats(projects, categories, pushStatuses, workingTrees)
  │     projectStats（单次遍历）
  │        ├─ pendingMap        → StatsView.pendingProjects  → PendingProjectsSection
  │        ├─ pushStatusStats   → HealthOverview
  │        ├─ remoteCoverage    → PlatformSection 覆盖率行
  │        └─ platformMissing   → StatsView.platformStatusProjects → PlatformSection 矩阵
  ├─ useRepoLinkAudit(projects)
  │     auditRows: Record<projectId, { cells[4], error, hasIssue }>
  └─ loadStatsData / refreshStatsData / scheduleStatsAudit
```

关键事实：

- `platformStatusProjects` **只收 `missingCount > 0` 的项目**（`useGitStats.ts:199-202`）。
- `auditRows` **覆盖全部项目**（`useRepoLinkAudit.ts:95-103`），但消费方只在
  `platformStatusProjects` 的循环里取值（`PlatformSection.vue:155-157`）。
- `scheduleStatsAudit` 在 `audited.value === true` 时直接返回（`index.vue:1485`），
  而 `audited` 只写 true、从不重置（`useRepoLinkAudit.ts:45/105`）。
- `watch(currentView)` 的统计分支没有触发审计（`index.vue:1536-1550`）。

---

## 2. 问题清单

严重度约定：High = 结论错误 / 功能长期失效；Medium = 特定场景结论偏差或明显体验缺陷；
Low = 冗余、死代码、类型可收敛、可维护性。

### H1（High）平台矩阵与问题计数漏掉「配置齐全但校验异常」的项目

**位置**

- `composables/useGitStats.ts:193-202`（只有 `missCount > 0` 才进入 `platformMissing`）
- `composables/useGitStats.ts:232/258`（排序并透出为 `platformStatusProjects`）
- `components/StatsView/PlatformSection.vue:151-187`（`auditAggregate` 只遍历 `platformStatusProjects`）

**证据**

```ts
// useGitStats.ts
const missCount = PLATFORM_META.length - configured.size
if (missCount > 0) {
  platformMissing.push({ project: p, github: hasGithub, ... })
}
```

```ts
// PlatformSection.vue
const rows = props.stats.platformStatusProjects.map((item) => {
  const audit = props.auditRows[item.project.id]
  if (audit?.hasIssue) issueCount++
  ...
})
```

**影响**

一个项目四个平台全部配置齐全（`missingCount === 0`），但手动填写的 `githubUrl`
与实际 `git remote -v` 不一致（`mismatch`）、或路径失效（`error`）时：

- 它不出现在平台矩阵里；
- `issueCount`、`issueChips`（不一致 / 仅配置链接 / 仅存在远程）都不计它；
- 区块计数徽章与「全部正常」空态可能给出错误结论。

这与区块标题「平台配置与链接校验」的承诺直接冲突。当前逻辑实际只校验了
「缺配置的项目」，而缺配置的项目往往根本没有对应的手动链接，校验价值反而最低。

**修复建议**

把行的来源从「单集合」改为「并集」：

1. 矩阵行集合 = `platformStatusProjects`（缺配置）∪ `auditRows` 中 `hasIssue === true` 的项目；
   两集合按 `project.id` 去重。
2. `issueCount` / `issueChips` 改为基于并集（或直接基于 `auditRows`）聚合，不再依赖
   `platformStatusProjects`。
3. 由于 `PlatformSection` 目前拿不到完整 `projects`，推荐把并集逻辑抽成纯函数
   `utils/buildPlatformAuditRows.ts`，输入 `{ platformStatusProjects, auditRows }`，
   输出 `{ rows, issueCount, counts }`，并配 `*.spec.ts` 锁住四种场景：
   缺配置 + 一致 / 缺配置 + 不一致 / 配置齐全 + 不一致 / 配置齐全 + 路径失效。
4. 若产品口径确实是「只关心缺配置项目」，则至少把区块标题和空态文案改成
   「平台配置检查」，避免「校验」二字造成错误预期。

**验证**

- 单测：配置齐全 + `mismatch` 的项目必须出现在 `rows`，且 `issueCount` / `counts.mismatch` 加 1。
- 手工：临时把某项目的 `githubUrl` 改成另一个仓库地址，确认矩阵新增一行且显示红色不一致。

---

### H2（High）审计结果本会话基本不再更新（刷新、进入页面、改链接都不触发）

**位置**

- `index.vue:1473-1490`（`scheduleStatsAudit`）
- `index.vue:1485`（`if (gitOpsPaused.value || audited.value) return`）
- `index.vue:1536-1550`（`watch(currentView)` 不含统计页审计）
- `composables/useRepoLinkAudit.ts:127-132`（watch 签名不含 `*Url`）
- `composables/useRepoLinkAudit.ts:58/66`（审计比对的是 `p[pl.urlProp]`）

**证据**

```ts
// useRepoLinkAudit.ts —— 签名只含 remote 名与 path，不含 xxxUrl
watch(
  () => projects.value.map((p) =>
    `${p.id}:${p.path}:${p.githubRemote}:${p.giteeRemote}:${p.giteaRemote}:${p.cnbRemote}`).join("|"),
  () => { if (enabled()) void runAudit() },
)
```

```ts
// index.vue —— refreshStatsData 末尾
statsRefreshedAt.value = new Date().toISOString()
scheduleStatsAudit()          // audited=true 时直接 return，不再审计
```

**影响（可复现路径）**

1. 首次「加载项目状态」→ 审计跑一次，`audited = true`。
2. 在列表视图编辑某项目的仓库链接（`updateProjectMeta` 支持 `githubUrl` 等，
   `useProjectCrud.ts:54`）。
   - 审计 watch 因签名不含 `*Url` **不触发**；即便触发，此时 `enabled()` 为 false。
3. 返回统计页 → `watch(currentView)` 不触发审计；矩阵仍显示旧校验态。
4. 点击「全部刷新」→ `scheduleStatsAudit` 因 `audited === true` 直接返回。

结果：除非关闭/重开面板（组件重挂载），平台矩阵的链接校验结果永远不会再更新。
路径修改、外部 `git remote` 变更、新增项目同理。

**修复建议**

- 审计 watch 签名补上四个 `urlProp`（`githubUrl/giteeUrl/giteaUrl/cnbUrl`）；
  建议抽成纯函数 `buildRepoAuditKey(projects)` 并单测，避免以后新增平台漏字段。
- 去掉 `scheduleStatsAudit` 里 `audited.value` 这一门槛，只保留
  「`statsAuditPending` / `auditing` 在飞去重」。`audited` 若要保留，只用于
  「按钮/空态区分是否跑过」，不应用作跳过条件。
- 在 `watch(currentView)` 的 `stats` 分支里补一次触发：
  `if (view === "stats" && statsLoaded.value && !gitOpsPaused.value) scheduleStatsAudit()`。
  注意保持性能红线：仍应等状态加载完成后再跑，不要进入即并发。
- 更简单可选：`refreshStatsData` 末尾直接 `void runAudit({ force: true })`，
  与状态刷新串行。

**验证**

- 单测：`buildRepoAuditKey` 在 `githubUrl` 变化时返回不同字符串。
- 手工：改链接 → 回统计页 → 观察矩阵变为「不一致」；点刷新后仍能重新出现/消失。
- 性能：进入统计页在未点「加载」时 `git remote -v` 次数必须为 0（保持现有门控）。

---

### H3（High）`detectRemotes` 吞错导致 `error` 分支不可达，失败被误报为「仅配置链接」

**位置**

- `managers/ProjectStore.ts:499-532`（`detectRemotes` 整体 `try/catch` 后 `return []`）
- `utils/project.ts:83-123`（`resolveValidPath` 永不抛错，失败时回退主路径）
- `composables/useRepoLinkAudit.ts:55-70`（依赖 `auditProject` 的 `catch` 置 `error`）

**证据**

```ts
// ProjectStore.detectRemotes
} catch {
  return []
}
```

```ts
// useRepoLinkAudit.auditProject
try {
  const remotes = await manager.detectRemotes(resolveValidPath(p))
  cells = PLATFORM_META.map(...)         // 路径不存在时 remotes=[]
} catch {
  error = true                           // ⚠ 实际不可达
  ...
}
```

**影响**

- 路径不存在、目录不是 Git 仓库、git 命令失败时，`remotes` 为空数组，
  `resolveCellState(link, "")` 对已填链接返回 `linkOnly`（仅配置链接），
  对未填链接返回 `none`。页面把「检测失败」呈现成「用户少配了远程」，误导排查方向。
- `RepoLinkAuditRow.error`、`PlatformSection.vue:170` 的 `auditError` 名称后缀、
  `hasIssue` 的 `error` 分支都是事实上的死代码。
- 又因为 H1，配置齐全但路径失效的项目连行都不出现。

**修复建议（二选一）**

1. 给 `ProjectStore` 增加一个不吞错的只读原语，例如
   `detectRemotesOrThrow(path)`（内部仍可保留 `detectRemotes` 给旧调用方），
   审计侧用新原语，失败进入 `error` 行。
2. 或在 `auditProject` 内显式预检：
   - `resolveValidPathWithSource(p).source === "fallback"` 且 `fs.existsSync` 为 false → 直接 `error`；
   - 再执行一次 `git rev-parse --git-dir` 判定目录是否为仓库（失败也置 `error`）。

推荐方案 1，避免把「是否仓库」的判定散落到视图层；同时给审计补 `*.spec.ts`：
路径不存在 → `error === true`，且 `cells` 不产生 `linkOnly`/`remoteOnly` 计数。

**验证**

- 手工：把项目路径改成不存在的目录，重新加载后矩阵该行显示「路径无效或检测失败」，
  问题 chip 不再出现「仅配置链接」。

---

### M1（Medium）问题 chip 与区块徽章口径不一致：0 值 chip 仍渲染，`error` 无对应 chip

**位置**

- `components/StatsView/PlatformSection.vue:38-57`（`v-if="!auditing && issueCount > 0"`）
- `components/StatsView/PlatformSection.vue:128-133`（`ISSUE_CHIPS` 只含三类状态）
- `components/StatsView/PlatformSection.vue:193-201`
- `composables/useRepoLinkAudit.ts:69`（`hasIssue` 含 `error`）

**影响**

- 只有路径失效（`error`）时：`issueCount = 1` → 状态条展示「不一致 0 / 仅配置链接 0 / 仅存在远程 0」，
  用户看不到真正的原因。
- 任意一类为 0 时仍占位，窄面板下挤压其他 chip。
- 区块徽章按「项目数」、chip 按「平台单元格数」，单位不同但无任何标注，
  同一个数字（例如「不一致 2」）可能来自一个项目的两个平台。

**修复建议**

- `issueChips` 过滤 `value === 0` 的项；全为 0 时不渲染状态条。
- 增加 `error` chip（`auditError` 文案，计数 = `error` 项目数），与 `issueCount` 口径对齐。
- 若保留单元格计数，在 chip 或 tooltip 中标注「处/个平台」；否则统一改为项目数。

**验证**

- 单测：`error` 项目产生 `issueCount=1` 且有一个错误 chip；0 值 chip 不渲染。

---

### M2（Medium）健康四态的互斥归类让「既领先又落后」的项目只计为待推送

**位置**

- `composables/useGitStats.ts:147-157`

**证据**

```ts
if (vals.some((r) => hasUnpushedCommits(r))) ahead++
else if (vals.some((r) => r.behind > 0)) behind++
else if (!vals.some((r) => r.error)) synced++
```

**影响**

diverged 项目（某远程 `ahead > 0` 且另一远程 `behind > 0`，或同一远程两者都有）
只进入「待推送项目」图例；「待拉取项目」数偏小，但下方待处理表格会同时展示两列计数。
两个区块对同一项目给出不同倾向的结论，用户容易误判还剩多少项目需要拉取。

**修复建议**

- 若分布条必须互斥：把规则写进图例 tooltip（如「同类项目按 推送 > 拉取 > 已同步 优先级只计一次」），
  并考虑把标签改为「有本地提交待推送」这类不含总量暗示的措辞。
- 或把图例改为非互斥计数（分布条仍用互斥份额），明确两者口径不同。

**验证**

- 单测：`ahead=2, behind=3` 的项目在 `pushStatusStats` 中的归属与文档一致；
  若改文案，图例与待处理表在演示数据上不出现「0 个待拉取却有待拉取行」。

---

### M3（Medium）待推送/待拉取合计跨远程求和，镜像仓库会重复计数

**位置**

- `composables/useGitStats.ts:169-178`
- `components/StatsView/PendingProjectsSection.vue:15-18/28-51`

**影响**

同一批提交同时未推到 GitHub 与 Gitee 时，`totalAhead` 为两远程 ahead 之和，
表格「待推送提交」显示 2×实际提交数。tooltip 虽能拆到单远程，但主列数字会被理解为
「还差多少提交没推」。`totalBehind` 同理。

**修复建议**

- 若列语义是「待推送提交」，取各远程最大值或去重（无法跨远程去重时用最大值更接近真实）。
- 若确实想表达「各远程待补总数」，把表头/文案改为「待推送（各远程合计）」，并在 tooltip 中
  保留逐远程明细。
- 排序仍可用合计，但需与列语义一致。

**验证**

- 单测：两个远程各 ahead=3 的项目，列值与文案口径一致。

---

### M4（Medium）「全部刷新」不刷新远端引用，也不重跑审计，与按钮文案预期不符

**位置**

- `components/StatsView/index.vue:36`（`refreshAll` = 「全部刷新」）
- `index.vue:1512-1533`（只 `scheduler.loadStatus(..., { mode: "refresh" })`）

**影响**

- `ahead/behind` 基于本地 `refs/remotes/*`，不 fetch 就不会反映远端新提交；
  用户点「全部刷新」后「待拉取」可能纹丝不动。
- 审计不重跑（见 H2），「链接校验」也不刷新。

这不是必须改成网络刷新（会显著变慢），但当前文案承诺过强。
**建议**：至少把 tooltip 改为「重新检测本地状态（不拉取远端）」，并在说明中注明
拉取数据依赖上次 fetch；若产品希望刷新包含远端，则需另行设计带进度的 fetch 批处理，
不要直接塞进现有按钮。

**验证**

- 文案评审即可；若改行为，需补性能与超时回归。

---

### L1（Low）死字段：`RemoteCoverage.hasRemote` 从未被消费

**位置**：`types/meta.ts:63-70`、`composables/useGitStats.ts:141/226`

`remoteCoverage.hasRemote` 计算后没有任何读取方（覆盖率行只用四个平台计数与 `multiple`）。
建议删除，或在覆盖率行补「有远程 n/total」（注意与平台计数口径不同，避免再次重复表达）。

---

### L2（Low）死字段：`RepoLinkAuditRow.name/path/id` 无消费方

**位置**：`types/meta.ts:140-149`、`composables/useRepoLinkAudit.ts:69-70`

消费方只读取 `hasIssue` / `error` / `cells`（`PlatformSection.vue:156-170`）；
行的名称/路径来自 `stats.platformStatusProjects` 的 `item.project`。建议删除这三个字段，
让审计行只承载校验结果，减少每轮 N 个对象的多余字符串引用。

---

### L3（Low）死样式与注释残留

**位置**：`styles/StatsPanel.scss:225-239`、`:19-33`

- `.gps-status-chip--synced`、`.gps-status-chip--none` 没有任何模板产出（`ISSUE_CHIPS` 只有
  error/behind/ahead）。
- 文件头注释仍提到「共享 Tag / StatCardGrid」，当前页面已不使用 `StatCardGrid`。
- `.gps-health-seg` 的 `transition: opacity` 没有对应 hover/状态变更规则（可保留，属无害冗余）。

建议清理死类，避免后续误以为存在第四种/第五种 chip 语义。

---

### L4（Low）重复类型可收敛

1. **远程计数字形**重复出现在多处：
   - `NeedsPushItem.aheadByRemote: { key: string, ahead: number }[]`（`types/meta.ts:83`）
   - `NeedsPullItem.behindByRemote: { key: string, behind: number }[]`（`:98`）
   - `PendingProjectItem` 同时重复两者（`:105-107`）
   - `PendingProjectsSection.remoteTitle` 又内联一份 `{ key: string, ahead?: number, behind?: number }`
     （`PendingProjectsSection.vue:123`）

   建议抽出：

   ```ts
   interface RemoteAheadCount { key: PlatformKey; ahead: number }
   interface RemoteBehindCount { key: PlatformKey; behind: number }
   ```

   同一形状只定义一次，`key` 用 `PlatformKey` 而非 `string`。

2. **表格行基形**重复：`StatsTable.vue:51-57` 的 `StatsTableRow` 与
   `PlatformTableRowView`（`types/meta.ts:164-171`）、`PendingProjectsSection` 的行视图
   是同一组 `id/name/path/nameSuffix`。建议把 `StatsTableRow` 移到 `types/meta.ts`，
   让 `PlatformTableRowView extends StatsTableRow`，待处理行也显式标注
   `PendingProjectRowView extends StatsTableRow`，避免插槽泛型推断靠结构兼容。

3. **视图模型 key 类型过宽**：`PlatformTableCellView.key: string` 实际恒为 `PlatformKey`
   （`types/meta.ts:153-161`），建议收紧，新增平台时才能被编译器提示。

4. **审计计数 `Record<string, number>`**（`PlatformSection.vue:152`）可收紧为
   `Record<Exclude<RepoLinkAuditState, "match" | "none">, number>`，避免未来新增状态时
   chip 静默缺失。

5. `statisticsTabs.ts` 的 `StatisticsTabId` 与 `PanelView` 子集重复是刻意的（视图组语义），
   不属于问题。

---

### L5（Low）同屏重复「加载」入口

**位置**：`components/StatsView/index.vue:20-39` 与 `:42-60`

未加载态下，工具条有一个下载图标按钮，空态又有一个「加载项目状态」主按钮，两者都 emit `load`。
注释解释了「分支一致性入口」为什么要保留，但主导航按钮没有必要重复。
建议未加载时工具条按钮只保留一致性入口/状态文案，或让空态动作按钮成为唯一入口。

---

### L6（Low）集合/缓存清理不完整（内存增长有限但可收敛）

- `useRepoLinkAudit.auditRows` 按项目 id 保留全部行；删除项目后若审计不再运行（H2），
  已删除项目的行会一直留到组件卸载。建议在 watch/审计完成时按当前项目 id 裁剪，
  或在删除项目时同步 `delete auditRows[id]`。
- `index.vue:1185-1197` 的 `displayedProjectIds` 只增不减；统计页加载会把全部项目 id 放进去，
  长会话内反复增删项目会持续累积已删除 id。建议随 `projects` 变化做差集裁剪
  （注意保留仍在列表中的 id）。
- `useProjectQueryScheduler.clearProject`（`useProjectQueryScheduler.ts:374-389`）清理了
  `lastLoadedAt` / `inflight` / `branchCache`，但 `runSeq`（以及刻意保留的 `generations`）
  的键不删除。单条开销极小，可在删除项目时顺手 `runSeq.delete`；`generations` 若保留用于
  拒绝迟到结果，建议加注释说明并接受其增长。

---

### L7（Low）审计以「全部项目」重跑，缺少变更集裁剪

**位置**：`composables/useRepoLinkAudit.ts:95-106/127-132`

任何一次项目签名变化都会重跑全部项目的 `git remote -v`。当前已被 `enabled()` 限制在
统计页已加载状态，且并发 6，影响可控；但若按 H2 修复为「进入统计页也触发」，
建议同时做差集：只重审签名发生变化的项目，其余保留旧行。

---

## 3. 实施建议（分阶段）

### 阶段 A：修正校验语义（H1 + H3）

1. 新增纯函数 `utils/platformAudit.ts`：
   - `buildRepoAuditKey(projects)`（H2 也会用）
   - `mergePlatformAuditRows({ platformStatusProjects, auditRows, i18n })`
     → `{ rows, issueCount, counts }`
2. `ProjectStore` 增加可区分失败的远程检测原语（或审计侧显式预检），让 `error` 真正可达。
3. `PlatformSection` 改为消费合并结果；补 `platformAudit.spec.ts`。
4. 预期接口：不改变 `StatsView` 对外 props（仍是 `stats + auditRows + auditing`），
   只在 `PlatformSection` 内部换数据来源；如需要完整项目集合，优先用 `auditRows`
   （它已含 id/name/path），避免再加一层透传。

### 阶段 B：修正刷新链路（H2 + M4 + L7）

1. watch 签名补 `*Url`；抽纯函数并单测。
2. 去掉 `audited` 跳过条件；进入统计页（已加载）触发审计；刷新显式重跑审计。
3. 视产品口径调整「全部刷新」文案，或明确该按钮只刷新本地状态。

### 阶段 C：口径与文案（M1 + M2 + M3）

1. chip 过滤 0 值、补 error chip、标注单位。
2. 健康图例的互斥规则写进 tooltip 或改标签。
3. 待推送/待拉取合计口径与列名对齐。

### 阶段 D：清理（L1-L6）

删死字段/死样式、收敛类型、去重加载入口、补集合裁剪。

> 阶段 D 大多会改动与上游逐字节一致的文件；即使只是删字段，也属于跨仓契约变化，
> 需按 `AGENTS.md` 先同步确认。

---

## 4. 验收标准

**自动化**

- `pnpm typecheck`、`pnpm test`（新增 `platformAudit.spec.ts`、`repoAuditKey.spec.ts`）。
- `pnpm build` 后 `pnpm smoke:app`、`pnpm gate:it` 通过（涉及 `index.vue` 装配时必跑）。

**手工场景（至少各覆盖一次）**

| 场景 | 期望 |
| --- | --- |
| 首次进入统计页、未点加载 | 不发任何 git（含 `remote -v`），显示未加载空态 |
| 点「加载项目状态」 | 状态分桶完成，审计随后后台完成，矩阵出现校验图标 |
| 缺一个平台 + 链接一致 | 行存在，四态显示一致/未配置，不计问题 |
| 四平台齐全 + 链接不一致 | 行存在、计入 `issueCount`、红色不一致 chip |
| 路径失效 | 行显示「路径无效或检测失败」，不产生「仅配置链接」误报 |
| 修改仓库链接后返回统计页 | 矩阵在校验完成后更新为新结果 |
| 点「全部刷新」 | 本地状态重查；若按方案实施，审计也重跑并更新图标 |
| 项目全删或全配置正常 | 不再出现 0/0/0 的问题 chip，空态文案正确 |

**性能红线**

- 进入统计页未加载：0 次 git。
- 加载/刷新：审计仍走并发池（6），且与状态加载串行，不出现 3N 进程峰值。
- 若做差集重审，需在报告中给出 `remote -v` 调用次数对比。

---

## 5. 明确不做 / 待产品确认

- **不把「全部刷新」改成全量 fetch**：网络成本与超时风险另议，需要独立交互设计。
- **审计是否应把「远程存在但未填手动链接」视为问题**（`remoteOnly`）：
  当前默认项目大多未填 `*Url`，这会让「仅存在远程」成为常态噪音。
  是否只在用户开启「链接校验」或项目曾填写过链接时才校验，需产品确认。
- **H1 若确认为「只看缺配置项目」的设计**，则改标题/空态文案即可，不改数据源。

---

## 6. 本次未做

- ~~未改动上游插件任何文件。§0 的 5 个共享文件当前与上游一致，
  但本轮已修改其中 5 个，同步范围需按 `AGENTS.md` 单独确认后再执行。~~
  已于 2026-11-18 经用户确认后完成同步，见 §8。
- 不调整 M3 的跨远程合计语义（已有测试锁定），不改「全部刷新」为 fetch。

---

## 7. 实施记录（2026-11-18）

已按 §3 顺序完成 A–D 的代码级改动（本仓库）。未改动上游插件任何文件。

| 项 | 状态 | 落点 | 备注 |
| --- | --- | --- | --- |
| H1 矩阵漏检 | ✅ | `utils/platformAudit.ts`（新增）、`PlatformSection.vue` | 行来源改为「配置缺失 ∪ 可行动校验异常（mismatch/linkOnly/error）」；问题计数/ chips 同步按并集聚合。仅 `remoteOnly` 的齐全项目不补行，避免未填手动链接造成全量噪音 |
| H3 审计失败判定 | ✅ | `ProjectStore.detectRemotesStrict`、`GitPushManager.detectRemotesStrict`、`useRepoLinkAudit` | 检测失败现在真正进入 `error` 行，不再伪装成 linkOnly |
| H2 审计陈旧 | ✅ | `utils/platformAudit.buildRepoAuditKey`、`useRepoLinkAudit`、`index.vue` | 指纹含 `*Url`；去掉 `audited` 永久门槛；切回统计页按指纹补审；加载/刷新强制重审 |
| M1 chip 口径 | ✅ | `PlatformSection.vue` | 过滤 0 值 chip；新增 `error` chip；状态条按非零 chip 渲染 |
| M2 四态互斥 | ✅（说明） | `useGitStats.ts`、`HealthOverview.vue`、i18n `healthPriorityHint` | 保持互斥分布条，优先级规则写入图例 tooltip |
| M4 刷新语义 | ✅（文案） | `StatsView/index.vue`、i18n `statsRefreshHint` | 仍只查本地状态；tooltip 明确「不拉取远端」 |
| L1 hasRemote | ✅ | `types/meta.ts`、`useGitStats.ts` | 死字段已删除 |
| L2 审计行冗余字段 | ⏸ 保留 | `types/meta.ts` `RepoLinkAuditRow` | H1 的「配置齐全 + 校验异常」行需要 `name/path/id`，已从死字段转为实际消费 |
| L3 死样式 | ✅ | `styles/StatsPanel.scss` | 删除未产出的 `--synced` / `--none` chip 样式与过期注释 |
| L4 重复类型 | ✅ | `types/meta.ts`、`StatsTable.vue`、`PendingProjectsSection.vue` | 新增 `RemoteAheadCount/RemoteBehindCount`、`StatsTableRow/PendingProjectRowView`；`PlatformTableCellView.key` 收紧为 `PlatformKey` |
| L5 重复加载入口 | ✅ | `StatsView/index.vue` | 未加载态只保留空态主按钮，工具条按钮改为仅 loaded 时出现 |
| L6 集合裁剪 | ✅ | `useRepoLinkAudit`、`index.vue`、`useProjectQueryScheduler.clearProject` | 裁剪 `auditRows` / `displayedProjectIds` / `runSeq` |
| L7 全量重审 | ✅ | `useRepoLinkAudit.runAuditIfChanged` | 进入统计页按指纹变化决定是否重跑，未变化零 git |
| M3 合计语义 | ⏸ 保留 | `useGitStats.ts` | 现有测试明确锁定「跨远程求和」；已补注释说明镜像会重复计入，待产品确认后再改列名/口径 |

验证：

- `pnpm typecheck`：通过。
- `pnpm test`：71 个测试文件 / 866 个用例全部通过（新增 `platformAudit.spec.ts` 8 例、`ProjectStore.detectRemotes.spec.ts` 4 例、`useRepoLinkAudit.spec.ts` 2 例）。
- `pnpm build` + `pnpm smoke:app`：通过（`ok: true`）。
- `pnpm gate:it`：通过（退出码 0）。
- 注：桌面/插件两套真实 git 测试并行执行时曾出现 1 次超时失败，串行复跑全绿；判定为并发资源竞争导致的偶发超时。
- 手工场景（改链接后回统计页、路径失效、四平台齐全但不一致）仍需在真实面板中按 §4 走一遍。

---

## 8. 跨仓同步记录（2026-11-18）

用户确认后，已按 `AGENTS.md` 口径同步「共享样式与纯逻辑」，宿主适配各自保留。

**整文件同步（同步后两侧逐字节一致，14 个文件）**

- `components/StatsView/HealthOverview.vue`
- `components/StatsView/PendingProjectsSection.vue`
- `components/StatsView/PlatformSection.vue`
- `components/StatsView/common/StatsTable.vue`
- `components/StatsView/index.vue`
- `composables/useGitStats.ts`
- `composables/useRepoLinkAudit.ts`
- `composables/useProjectQueryScheduler.ts`
- `types/meta.ts`
- `types/index.ts`
- `styles/StatsPanel.scss`
- `utils/platformAudit.ts`（新增）
- `utils/platformAudit.spec.ts`（新增）
- `managers/ProjectStore.detectRemotes.spec.ts`（新增）

**仅桌面侧的测试**

- `composables/useRepoLinkAudit.spec.ts`（新增）：覆盖「指纹未变不重审 / 改 *Url 重审 / 检测失败产出 error」。
  插件 vitest 未配置 `siyuan` 别名，无法直接加载该 composable 的桶依赖，故不复制；
  运行时源码已双向同步，桌面侧用例覆盖的是同一份逻辑。

**按插件结构手工补丁（不整文件覆盖）**

- `managers/ProjectStore.ts`：补 `detectRemotesStrict`，`detectRemotes` 转调并保留原吞错契约。
- `GitPushManager.ts`：补一行 `detectRemotesStrict` 转发。
- `index.vue`：审计调度改为 `runAuditIfChanged` / `onlyIfChanged`，切回统计页补审；补 `displayedProjectIds` 裁剪。
- `src/i18n/zh_CN/gitPush.json`、`src/i18n/en_US/gitPush.json`：新增 `healthPriorityHint`、`statsRefreshHint`。

**未同步（两侧结构分叉）**

- 桌面端 `index.vue` 的统计页装配整体、`GitPushManager.ts` 的桌面侧结构。

**验证**

- 插件侧 `pnpm typecheck`：通过（退出码 0）。
- 插件侧 `pnpm test`：92 个测试文件 / 1290 个用例全部通过。
- `pnpm build` 按上游 `AGENTS_BUILD.md` 交人工执行（AI 不执行）。

**同步后分叉口径**

- `styles/` 目录仍有 9 处不一致，均为本次改动前已存在（3 个桌面独有文件 + 6 个共享文件差异），
  本次 `StatsPanel.scss` 已从差异清单中消除。
- 字号未做任何跨仓调整；本次改动不含间距/字号/热区变更。

