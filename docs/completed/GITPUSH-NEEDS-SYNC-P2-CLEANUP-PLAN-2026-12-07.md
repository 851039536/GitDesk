# 「需同步」P2 清理计划

> 日期：2026-12-07（2026-12-09 实施完成，归档）
> 状态：**桌面端已完成；插件侧已同步（2026-12-09）**，插件 `pnpm build` 待人工验证
> 范围：桌面端 `features/gitPush` 的「需同步」检查链路；插件侧同步面见第 9 节
> 前置：2026-12-07 的 P0/P1 修复已完成并同步插件侧（桌面端提交 `23f8fe7`，插件侧提交 `e389ae7e`；串行、取消、多远程漏报、首次推送误报失败、空态谎报最新均已修）

## 1. 背景与边界

P0/P1 修的是「功能承诺是否成立」；本文只处理剩余 P2：

- 不改变现有正确行为（P2-4 除外，属于空态体验补齐）；
- 不涉及 `src/main`、preload、IPC、启动链路；
- 不涉及写锁、提交索引、行数统计口径；
- 不改存储 schema、不新增依赖；
- 共享面文件改动仍需按 AGENTS 走「先对账、先询问、再同步插件侧」。

本次已顺手清掉的 P2（不在本文重复）：

- 删除死字段 `NeedsSyncProgressView.currentProjectName`、`NeedsSyncPhaseCounters.active`；
- 删除未使用的 `useNeedsSyncCheck().isActive`；
- 三份 phase 判断合并为 `isNeedsSyncActivePhase`（`types/syncProgress.ts`）；
- `PendingProjectItem` / `UncommittedItem` / `PendingProjectRowView` 的重复字段收敛为 `ChangeCounts` / `RemoteSyncTotals`；
- `NEEDS_SYNC_RENDER_BUDGET_MS` / `SMART_VIEW_RENDER_BUDGET_MS` / `STATS_RENDER_BUDGET_MS` 合并为 `RENDER_BUDGET_MS`。

剩余项按建议实施顺序排列：

| 编号 | 项 | 类型 | 建议 | 预估 |
| --- | --- | --- | --- | --- |
| P2-1 | phase→文案两份 switch | 可维护性 | 先做 | 0.5 天 |
| P2-4 | 其他智能视图空态空白 | 边界体验 | 次做 | 0.5 天 |
| P2-2 | `useGitStats` 全量重算 | 性能 | 先测量再决定 | 1 天（含测量） |
| P2-3 | `generations` Map 只增不删 | 内存/注释 | 可只落结论 | 0.2 天 |
| P2-5 | `shortCircuit` 残留 | 死代码/语义 | 可延后 | 0.5 天 |

---

## 2. P2-1：phase→文案两份 switch

### 2.1 现状

同一套「阶段 → 文案」逻辑写在两处：

- `components/ListView/NeedsSyncProgress.vue` 的 `text` computed：preparing / local / remote / canceled / done；
- `index.vue` 的 `listEmptyHint`：needsSync 分支里再写一遍，done 还区分 budget / partialFailed / empty，idle 区分 `lastCheckedAt`。

两处已经出现**有意的分叉**：进度条的 done 文案带「用时」，空态的 done 文案优先报预算/失败。这是合理的，但 phase 枚举与占位符参数必须保持一致，否则以后加阶段/改文案只改一处就会漂移。

### 2.2 方案

新增纯函数模块 `utils/needsSyncText.ts`（桌面端与插件侧共享）：

```ts
import type { NeedsSyncProgressView } from "../types/syncProgress"

export type NeedsSyncTextMode = "progress" | "empty"

export interface NeedsSyncTextOptions {
  progress: NeedsSyncProgressView
  i18n: Record<string, any>
  /** progress = 进度条主文案；empty = 列表空态文案 */
  mode: NeedsSyncTextMode
  /** 仅 empty 模式使用：暂停中不显示「正在检查…」 */
  paused?: boolean
}

/**
 * @returns 空态模式下返回 null 表示「不需要 needsSync 专属空态」（调用方再决定其他提示）
 */
export function formatNeedsSyncText(opts: NeedsSyncTextOptions): string | null
```

约束：

- `progress` 模式只返回主文案；`failedText` / `elapsedText` 仍留在组件里，避免把「主文案 + 附加计数」耦合成一个函数；
- `empty` 模式返回 `null` 时，调用方继续走 `gitOpsPaused` / `selectCategoryHint` 等既有分支；
- 文案键、`fmtTemplate` 参数顺序与当前实现逐字一致，**不改用户可见文案**；
- 函数不读 `Ref`、不依赖 Vue，可在 Node 单测环境直接跑。

`NeedsSyncProgress.vue` 的 `text` 改为调用 `formatNeedsSyncText({ progress, i18n, mode: "progress" })`；`index.vue` 的 needsSync 分支改为 `formatNeedsSyncText({ progress: p, i18n, mode: "empty", paused: gitOpsPaused.value })`。

### 2.3 测试

新增 `utils/needsSyncText.spec.ts`，覆盖：

- preparing / local / remote 的 `{0}/{1}` 参数；
- canceled：远程已启动用 `remote.total - remote.done`，本地阶段取消用 `local.total - local.done`；
- done：budgetExceeded、failed > 0、正常完成（progress 带用时 / empty 报空态）；
- idle：`lastCheckedAt > 0` 与 `= 0`；
- paused：empty 模式返回暂停文案；
- 所有分支的文案与当前实现逐字一致（可用固定 i18n 桩断言）。

### 2.4 验收

- `pnpm typecheck` 通过；
- 新增/现有 spec 全绿；
- 手工对比进入「需同步」时的进度条与空态文案，与改动前一致；
- 不新增 i18n 键。

### 2.5 跨仓

共享文件：`utils/needsSyncText.ts`（新增）、`components/ListView/NeedsSyncProgress.vue`、`index.vue`（桌面端分叉，需手工合）。插件侧同步前需确认。

---

## 3. P2-4：其他智能视图空态空白

### 3.1 现状

`index.vue` 的 `listEmptyHint`：

```ts
if (projects.value.length === 0) return null
// ...
if (viewMode.value === "needsSync") { ... }
if (viewMode.value !== "all") return null
if (activeCategory.value) return null
return props.i18n.selectCategoryHint
```

因此：

- `uncommitted` / `starred` / `archived` 命中集为空时返回 `null`，`ListView` 渲染空列表，没有「暂无收藏 / 暂无变更」引导；
- 项目数为 0 时也返回 `null`，列表区空白（头部仍有添加入口）。

这不是 needsSync 的正确性问题，但它与 needsSync 共用同一个「空态 + 是否渲染列表」开关，适合一起收。

### 3.2 方案

1. 新增 i18n 键（桌面端 `src/renderer/src/i18n/zh_CN.json`）：
   - `uncommittedEmpty`：如「当前没有未提交变更的项目」；
   - `archivedEmpty`：如「还没有归档的项目」；
   - `noProjectsHint`：如「还没有项目，点击顶部「+」添加或扫描导入」；
   - 收藏空态**复用**已有 `viewModeStarredEmpty`（2026-12-08 已随默认视图改造加入），
     不再新增 `starredEmpty`，避免同一文案两个键。
2. `listEmptyHint` 在 needsSync 分支之后、`return null` 之前按 `viewMode` 返回对应文案；零项目分支返回 `noProjectsHint`。
3. 保持现有优先级不变：`filteredGroups.length > 0` 永远返回 `null`（不能遮住已有卡片）；搜索态仍优先 `searchNoMatch`。
4. `EmptyState` 的图标：可按视图给 `mdi:folder-multiple-outline` / `mdi:star-outline` / `mdi:archive-outline`；不引入 `spin`。

### 3.3 验收

- 四个视图分别清空后显示对应空态；
- 任意一个有命中时立即回到卡片列表；
- 搜索零命中仍显示 `searchNoMatch`；
- needsSync 的空态/进度不受影响；
- `i18nCoverage.spec.ts` 通过（新增键均被引用）。

### 3.4 跨仓

- 若只修桌面端：`index.vue` 是桌面分叉，i18n 键也只落在桌面 `zh_CN.json`，插件侧不受影响；
- 若同步插件侧：`index.vue` 需手工合，插件 i18n（`src/i18n/zh_CN.json`，如有 `en_US` 也要补）需同步新增键；按 AGENTS 先给清单再改。

---

## 4. P2-2：`useGitStats` 全量重算

### 4.1 现状

`composables/useGitStats.ts` 的 `projectStats` 是一个大 computed，依赖：

- `projects`、`categories`、`pushStatuses`、`workingTrees`。

每次任一项目的 `pushStatus` / `workingTree` 变化，都会：

1. 遍历全部项目重建 `groupedMap`、`pendingMap`、`uncommitted`、`platformMissing`、`starred`；
2. 重建 `needsSync` 子集；
3. 对 `pending` 原地排序。

needsSync 一轮检查会对 N 个项目各写一次 `pushStatus`，即 N 次全量遍历（O(N²) 量级）。64 项目下可忽略；200+ 项目或低配机器可能可见。`needsSync` 子集在非 needsSync 视图也会每次重建。

### 4.2 先测量，再决定是否改

建议先做一次可复现的测量，而不是直接重构：

1. 用现有 `useGitStats.spec.ts` 的构造方式，造 200 个项目；
2. 连续写 200 次 `pushStatuses.value[id] = status`（模拟一轮 needsSync）；
3. 用 `performance.now()` 记录 `projectStats` 求值总耗时与单次平均；
4. 记录基线（当前实现）与目标（例如 P95 < 16ms/次）。

如果 200 项目下单次仍在毫秒级、总耗时不影响交互，**结论就是「暂不改」**，把测量结果写回本文档即可。

#### 实测结果（2026-12-09）

构造方式与 `useGitStats.spec.ts` 相同：200 个项目（每 2 个配置 1 个 gitee 远程，含收藏/归档），
逐个写 `pushStatuses.value[id]` 200 次，每次读 `needsSyncProjects` 与 `statsView`（视图真实消费面）。
临时测量用例跑完即删，未入版本库。

| 场景 | 冷启动 1 次 | 200 次更新合计 | 单次平均 | P50 | P95 | 最大 |
| --- | --- | --- | --- | --- | --- | --- |
| 200 项目 × 200 次 `pushStatus` 更新 | 7.01 ms | 551 ms | 2.76 ms | 2.62 ms | 3.35 ms | 6.58 ms |

结论：**单次 < 4 ms，远低于 16 ms 帧预算；一轮 200 项目检查的纯计算约 0.55 s，且与网络 fetch 并行/重叠（检查的主成本在 git fetch），不构成瓶颈 → 按 4.2 约定「测量即结论」，P2-2 不改代码。**

### 4.3 若需要改

优先顺序：

1. **拆 `needsSyncProjects` 独立 computed**：只遍历 `projects` + `pushStatuses`，复用 `hasUnpushedCommits` / `PLATFORM_META`，不构建 `pending`、不排序。`useProjectFilters` 继续消费同一 shape。
2. **逐项目条目记忆化**：以 `project`、`pushStatuses[id]`、`workingTrees[id]` 的引用为键缓存 `PendingProjectItem`；只有引用变化才重建该条目。不要用深比较。
3. **避免在非 needsSync 视图构建子集**（可选）：`needsSync` 只在 `viewMode === "needsSync"` 或统计需要时求值；但这会让 `projectStats` 依赖视图，需评估是否值得。

不要：

- 不要用 `shallowRef` 一把梭替换 `pushStatuses`（会破坏现有的按字段更新与单飞写回）；
- 不要复制一份 `needsSync` 判定到 `useProjectFilters`（会形成第二真源）。

### 4.4 验收

- `needsSyncProjects` 的 id、`totalAhead`、`totalBehind`、逐远程明细与当前实现逐字段一致；
- `useGitStats.spec.ts` 全绿；
- 200 项目 × 200 次更新有前后对比数据，写入本文档；
- 若未改代码，记录「测量后不构成瓶颈」的结论与数据。

### 4.5 跨仓

`useGitStats.ts` 是共享面；若改，按共享面同步流程处理。

---

## 5. P2-3：`generations` Map 只增不删

### 5.1 现状

`composables/useProjectQueryScheduler.ts` 中：

- `generations: Map<string, number>` 记录每个项目的查询代数；
- `clearProject(id)` 执行 `generations.set(id, generationOf(id) + 1)`，但**不删除**；
- 删除/导入项目后，旧 id 会长期留一个 `string → number` 条目。

实际内存极小（每删除项目一个 id + 一个数字），不是可观测泄漏；但不能直接删：在飞任务靠 `isCurrentGeneration(id, gen)` 丢弃迟到结果，删掉 generation 会让旧任务重新变成「当前代」，把旧状态写回缓存。

### 5.2 方案（建议只落结论）

**推荐 A：接受并注释。**

在 `generations` 声明处补一段「为什么只增不删」：

- 它是「项目 id 的墓碑」，保证 `clearProject` 之后旧任务永远不能回写；
- 体量与项目增删次数线性，单条为字符串 + 数字，实测可忽略；
- 若未来要清，必须先证明该 id 没有任何在飞任务，收益远小于风险。

**可选 B：安全清理（不建议本期做）。**

需要额外维护「该 id 的在飞任务计数 + 超过 TTL 的退役代」，在确认无任务且项目已不存在时删除。`clearProject` 已经删除了 `inflight` 条目，因此无法从 `inflight` 判断旧任务是否还在跑；必须另记账。复杂度高，收益低。

### 5.3 验收

- 选 A：只改注释，`useProjectQueryScheduler.spec.ts` 全绿；
- 选 B：必须补「删除项目后旧 force/旧非 force 任务晚到不得回写」的用例，且 `clearProject` 后新查询仍能正常写缓存。

### 5.4 跨仓

`useProjectQueryScheduler.ts` 是共享面；注释级改动可随下次同步一起带过去。

---

## 6. P2-5：`shortCircuit` 残留

### 6.1 现状

2026-12-07 的修复把 needsSync 改成 `branchOnly`（逐远程全 fetch、不短路），因此：

- `RemoteRefreshOptions.shortCircuit` 在生产侧**没有调用方**；
- `RemoteOps.fetchUntilMoved` 的默认短路路径、`moved` / `attempted` 返回值只在测试里使用；
- 注释仍写着「需拉取专用」，容易被后来者误以为 needsSync 还在走短路。

### 6.2 方案

**推荐 A：保留能力，收紧注释。**

- `types/queryScheduler.ts` 的 `shortCircuit` 注释明确「当前生产无调用方；保留给未来的拉取判定/测试」；
- `RemoteOps.fetchUntilMoved` 的 `@returns` 标明 `moved` / `attempted` 当前无生产消费者；
- `GitPushManager.fetchUntilMoved` 同步注释。

**可选 B：删除默认短路路径。**

- `fetchUntilMoved` 只保留 `branchOnly` 与「全量 fetch」两条路径，移除 `remoteBehind` 短路；
- 删除 `moved` / `attempted`，调用方与测试同步调整；
- 收益是少一条难维护的分支，代价是未来若恢复「需拉取」判定要重写。

本期建议 A；除非确认「需拉取」判定不会回归，再做 B。

### 6.3 验收

- 选 A：纯注释，typecheck/test 全绿；
- 选 B：`fetchBehind.git.spec.ts` 的短路用例改写/删除，`useProjectQueryScheduler.spec.ts` 的 `shortCircuit` 用例同步调整，全量 gitPush 套件绿。

### 6.4 跨仓

`RemoteOps.ts`、`types/queryScheduler.ts`、`GitPushManager.ts`（分叉文件）都涉及；选 B 时插件侧要手工核对。

---

## 7. 实施顺序与工作量

| 顺序 | 项 | 前置 | 预估 | 产出 |
| --- | --- | --- | --- | --- |
| 1 | P2-1 phase→文案纯函数 | 无 | 0.5 天 | 新 util + spec，两处调用 |
| 2 | P2-4 其他智能视图空态 | 无 | 0.5 天 | `listEmptyHint` 分支 + i18n |
| 3 | P2-2 测量 | 无 | 0.5 天 | 基线数据 + 是否重构的结论 |
| 4 | P2-2 重构（仅当测量支持） | 3 | 0.5 天 | 独立 computed / 记忆化 + spec |
| 5 | P2-3 注释或清理 | 无 | 0.2 天 | 注释或额外用例 |
| 6 | P2-5 注释或删除 | 无 | 0.5 天 | 注释或简化后的 fetch 路径 |

P2-2 的「测量」与「重构」拆开，避免为一个可能不存在的瓶颈引入新真源。

---

## 8. 验证矩阵

| 改动 | 最少验证 |
| --- | --- |
| P2-1（util + 组件） | `pnpm typecheck`；`npx vitest run src/renderer/src/features/gitPush` |
| P2-4（index.vue + i18n） | `pnpm typecheck`；`npx vitest run src/renderer/src/i18n/i18nCoverage.spec.ts`；列表手工验收 |
| P2-2（useGitStats） | `pnpm typecheck`；`useGitStats.spec.ts`；200 项目测量数据 |
| P2-3（scheduler） | `pnpm typecheck`；`useProjectQueryScheduler.spec.ts` |
| P2-5（fetch 路径） | `pnpm typecheck`；`fetchBehind.git.spec.ts`；gitPush 全量 |
| 任一共享面 | 上述 + 插件侧 `pnpm typecheck` / `pnpm test`；`pnpm build` 交人工 |

---

## 9. 跨仓同步清单

2026-12-07 核对时 13 个共享面文件与插件侧逐字节一致。2026-12-09 桌面端实施完成后，经用户确认
已把**与宿主无关的部分**同步到插件侧（插件仓 11 个文件改动，无样式/字号改动），对账结果：

| 文件 | 桌面端变化 | 插件侧状态 | 同步性质 |
| --- | --- | --- | --- |
| `utils/needsSyncText.ts` + `.spec.ts` | 新增共享纯函数与 18 条用例 | **已同步（字节一致）** | 直接搬 |
| `components/ListView/NeedsSyncProgress.vue` | 改为调用 `formatNeedsSyncText`（删本地 switch） | **已同步（字节一致）** | 直接搬 |
| `components/ListView/index.vue` | 空态图标按视图区分 | **已同步（字节一致）** | 直接搬 |
| `composables/useProjectQueryScheduler.ts` | 仅注释：`generations` 只增不删的理由 | **已同步（字节一致）** | 直接搬（注释） |
| `managers/RemoteOps.ts` | 仅注释：`moved` / `attempted` 生产无消费者 | **已同步（字节一致）** | 直接搬（注释） |
| `types/queryScheduler.ts` | 仅注释：`shortCircuit` 生产侧无调用方 | **已同步（字节一致）** | 直接搬（注释） |
| `GitPushManager.ts` | 仅注释：同上 | **已手工合**（分叉文件，其余差异未动） | 手工核对 |
| `index.vue` | P2-1 调用点 + P2-4 空态分支 | **已手工合**（分叉文件） | 手工合 |
| `i18n`（zh_CN + en_US） | 3 个新键 | **已同步**：按插件分片流程改 `src/i18n/{zh_CN,en_US}/gitPush.json` 后跑 `merge-i18n` | 分片流程 |

本文各项的共享面影响：

| 项 | 新增共享文件 | 修改共享文件 | 分叉文件 |
| --- | --- | --- | --- |
| P2-1 | `utils/needsSyncText.ts` + spec | `NeedsSyncProgress.vue` | `index.vue`（手工合） |
| P2-4 | 无 | 无（i18n 视同步范围） | `index.vue`、`i18n/zh_CN.json` |
| P2-2 | 无 | `useGitStats.ts` | 无 |
| P2-3 | 无 | `useProjectQueryScheduler.ts` | 无 |
| P2-5 | 无 | `RemoteOps.ts`、`types/queryScheduler.ts` | `GitPushManager.ts` |

同步规则不变：

1. 改完先对账（`styles/`、组件 style 块、共享面文件）；
2. 主动给出「改了哪些文件 / 哪些可直接搬 / 哪些依赖宿主」；
3. 得到明确同意后再改插件侧；
4. 插件侧只跑 `pnpm typecheck` / `pnpm test`，`pnpm build` 人工。

---

## 10. 完成标准

- [x] P2-1：`formatNeedsSyncText` 落地，两处调用，文案逐字不变，新增 spec 全绿（18 例）。
- [x] P2-4：三个新空态（有变更 / 归档 / 零项目）+ 收藏空态分支落地，搜索/needsSync 优先级不变，i18n 覆盖测试通过。
      （收藏空态复用已有 `viewModeStarredEmpty`，未另建 `starredEmpty`，避免重复键；**应用内手工验收待人工**，见 §11。）
- [x] P2-2：有 200 项目基线数据（§4.2）；结论为「不构成瓶颈」，未改代码。
- [x] P2-3：注释说明「只增不删」的理由（未做安全清理，按推荐 A）。
- [x] P2-5：注释明确无生产调用方（按推荐 A，保留短路能力）。
- [x] 桌面端 `pnpm typecheck` + 相关 spec 全绿（见 §11）。
- [x] 插件侧同步（经用户确认）：7 个共享文件字节一致、`index.vue` / `GitPushManager.ts` 手工合、
      i18n 按分片流程新增 3 键；插件 `pnpm typecheck` + 4 个目标 spec 绿，`pnpm build` 交人工。
- [x] 两侧对账结果写入本文档「实施记录」（§9 + §11）。

---

## 11. 实施记录

| 日期 | 项 | 结果 | 验证 |
| --- | --- | --- | --- |
| 2026-12-07 | 计划落盘 | 仅新增本文档，未改代码 | 待实施 |
| 2026-12-09 | P2-1 | 新增 `utils/needsSyncText.ts` + `.spec.ts`；`NeedsSyncProgress.vue` 的 `text` 与 `index.vue` 的 needsSync 分支改为调用；进度条/空态的有意分叉用 `mode` 参数保留，文案逐字不变 | `pnpm typecheck` 绿；`vitest run needsSyncText.spec.ts`（18）、`useProjectQueryScheduler.spec.ts`（29）、`useGitStats.spec.ts`（7）、`i18nCoverage.spec.ts`（4）全绿 |
| 2026-12-09 | P2-4 | `zh_CN.json` 新增 `uncommittedEmpty` / `archivedEmpty` / `noProjectsHint`；`listEmptyHint` 补「有变更 / 归档 / 零项目」三条分支；收藏复用 `viewModeStarredEmpty`；ListView 空态图标按视图区分 | 同上 typecheck + `i18nCoverage.spec.ts`；**应用内手工验收未做**（需人工点按四个视图） |
| 2026-12-09 | P2-2 | 200 项目 × 200 次实测：单次平均 2.76 ms、P95 3.35 ms → 不构成瓶颈，按「测量即结论」不改代码；临时测量用例已删除 | 数据见 §4.2 |
| 2026-12-09 | P2-3 | `generations` 补「只增不删（项目 id 墓碑）」注释，未改逻辑 | `useProjectQueryScheduler.spec.ts` 29 例绿 |
| 2026-12-09 | P2-5 | `shortCircuit` / `fetchUntilMoved` / 门面注释标明生产无调用方，保留能力（方案 A） | `fetchBehind.git.spec.ts` 13 例绿 |
| 2026-12-09 | 归档 | 文档移入 `docs/completed/`；插件侧未同步（§9），待用户确认 | 桌面端 typecheck + 上述 5 个 spec 绿 |
| 2026-12-09 | 跨仓同步 | 经用户确认后同步插件侧：7 个共享文件字节一致（新增 `needsSyncText.ts` + spec、`NeedsSyncProgress.vue`、`ListView/index.vue`、3 个注释文件）；`index.vue` 与 `GitPushManager.ts` 手工合；i18n 按分片流程改 `src/i18n/{zh_CN,en_US}/gitPush.json` 后 `merge-i18n`（en_US 同步补 3 键） | 插件 `vue-tsc` 绿；`needsSyncText.spec`（18）、`useProjectQueryScheduler.spec`（29）、`fetchBehind.git.spec`（13）、`i18nCoverage.spec`（6）全绿；`verify-i18n` 通过（6536 叶子键双侧一致）；**插件 `pnpm build` 待人工** |

> 验证口径说明：按 AGENTS「全量测试须用户点名」，本次只跑目标 spec（逐个文件），
> 未跑两侧 `pnpm test` 全量、未跑 `build` / `smoke:app`（P2-4 属列表空态，不涉及启动链路）；
> 插件侧按上游约定不执行 `pnpm vite build` / `pnpm lint`，构建与最终验收交人工。
