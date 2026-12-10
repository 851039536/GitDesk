# GitDesk ↔ 思源插件 gitPush 双仓一致性审计

> 审计日期：2026-12-10
> 审计范围：两侧 `features/gitPush` 全树（同名文件内容、单侧独有文件）
> 触发：diff-match-patch 替换完成后的跨仓对账（计划见 `docs/completed/GITDESK-REPLACEMENT-PLAN-DMP-PMAP-2026-12-09.md`）
> 审计方式：逐文件 SHA256 + **git blob 哈希**（排除检出 EOL 干扰）+ 逐行 diff 按「代码 / 注释 / 样式 Token」分类
> 结论：569 个同名文件中 **70 个实质不同（12.3%）**，其中 **69 个可归因于已声明分叉、单侧重构或功能分叉**，**1 处为未决行为分歧**；真正需要动作的是 4 项（§5）。

## 1. 为什么按 git blob 比而不是工作区字节

两侧 `core.autocrlf` 都是 `true`，但工作区检出状态不同：**50 个同名文件工作区字节不同、git 内容完全相同**。
用工作区哈希对账会把这 50 个当成差异，且这个数字会随一次 checkout 变化，不可复现。

所以本文的口径是：先按工作区 SHA256 快速分流，疑似不同的再**统一行尾后逐字比较**，需要引用到提交层面时用 `git rev-parse <commit>:<path>`。

## 2. 总量

| 类别 | 数量 |
| --- | --- |
| 同名文件 | 569 |
| ├ 字节完全相同 | 449 |
| ├ 仅行尾不同（git 内容一致） | 50 |
| └ **实质不同** | **70** |
| 仅桌面存在 | 30 |
| 仅插件存在 | 15 |

70 个实质差异按目录：

| 目录 | 文件数 | 说明 |
| --- | --- | --- |
| `styles/` | 36 | 20 个纯 Token 化、2 个 partial 拆分、14 个面板结构/规则差异 |
| `managers/` | 13 | 桌面 P1 下沉 `*Ops.ts` + 行数统计改 SQLite |
| `components/` | 7 | 面板结构、图片 diff |
| `utils/` | 5 | 桶导出、纯函数实现 |
| `composables/` | 4 | 编排差异 |
| `types/` | 3 | 类型定义与导出顺序 |
| 根 | 2 | `GitPushManager.ts`、`index.vue` |

## 3. 归因分类

### A. AGENTS.md 已声明的分叉（不需动作）

- **架构**：`GitPushManager.ts`（262 代码行差异）、`index.vue`（123）、`managers/ProjectStore.ts`（103）、`LineStatsStore.ts`（287，行数统计桌面改 SQLite、插件保留 JSON 槽）、`components/RepoCleanPanel/*`。桌面 P1 把领域逻辑下沉到 `managers/*Ops.ts`，插件保留原形态。
- **宿主**：`PanelHeader.vue`（33，插件独有「在独立窗口打开」/ `openFloating`）、AI 设置分区、`bootstrap.ts`、`@shared` 别名、图标子集。
- **备份目录布局**：`BackupOps.ts`（15）里桌面 `bfg/` vs 插件 `bfg-backups/` —— 插件文件头已写明两侧目录布局不同，**不是漏同步**。
- **`DiffFileSection.vue`（90）**：桌面多出图片并排预览整块（`ImageDiff.vue` / `ImageDiffOps.ts` / `ImageDiff.scss` / `imageDiff.git.spec.ts` 均为桌面独有）。

### B. 插件侧做过、桌面没跟的重构（2 项，可单向同步）

1. **SCSS 拆 partial**：桌面 `styles/index.scss`（804 代码行）与 `PipelineGraph.scss`（530）在插件侧被拆成
   `_core.scss` / `_console.scss` / `_edit-dialog.scss` / `_tag-aux.scss` 与 `PipelineGraphStage.scss` / `PipelineGraphDetail.scss`。
   合计约 **1740 行，纯搬家、规则未变**（抽查 `.gp-divider` / `.gp-loading` / `.gp-empty-icon` 均在 `_core.scss`）。
2. **设计 Token 化**：20 个 styles 文件 / **112 行**，桌面写死 `margin-left: 4px`、`color: #fff`、`var(--b3-theme-warning)`，
   插件换成 `$s-1`、`$c-bg`、`$c-warning`。插件仓库有 `audit:tokens` 脚本强制这条，桌面没有对应脚本，所以一路没跟。

### C. 桌面侧做过、插件没跟的（功能分叉 + 少量加固）

- `styles/Form.scss`：桌面多 `.gp-input` / `.gp-checking` / `.gp-check-result` 三条规则（35 行）。
- 测试超时加固：`worktreeFastPath.git.spec.ts` / `incrementalScan.git.spec.ts` 的 `}, 30_000)`（为全量并发下 Windows 假超时加的）。
- 整块功能（30 个桌面独有文件）：图片 diff、项目配置导入导出（`projectTransfer*` / `ProjectTransferOps`）、批量清理（`useRepoCleanBatch` / `RepoCleanBatchSection`）、`budgetWaiter` / `statisticsTabs` / `commitLogTime`。
  > 注意：项目配置导入导出是**跨仓数据契约**（见 AGENTS.md），插件侧对应实现是 `projectTransferExport.ts`，两侧槽位键必须逐字一致。

### D. 未决行为分歧（1 处，需人决策）

| 位置 | 桌面 | 插件 | 判断 |
| --- | --- | --- | --- |
| `composables/useRepoCleanPrune.ts:61` | `showMessage(..., 6000, "warning")` | `showMessage(..., 6000, "info")` | 同一函数内其余 5 处 `showMessage` 全为 `info`，插件侧自洽；分界点在两侧对应提交（桌面 `3003d58` / 插件 `9720bc7f`），属移植时被单向改动 |

## 4. 本次已确认一致的部分

diff-match-patch 替换涉及的两个共享文件，提交后**跨仓 blob 哈希相同**：

| 文件 | 桌面提交 | 插件提交 | blob |
| --- | --- | --- | --- |
| `utils/diffText.ts` | `136b810` | `00e81690` | `c7b13ab084…` |
| `utils/diffText.spec.ts` | `136b810` | `00e81690` | `2ea4d6a1b2…` |

## 5. 建议动作

| # | 动作 | 方向 | 量级 | 风险 | 建议 |
| --- | --- | --- | --- | --- | --- |
| 1 | 设计 Token 化 | 插件 → 桌面 | 20 文件 / 112 行 | 低（纯字面值 → token，不动 `font-size`） | **做**，一次消掉 20 个文件的对账噪声 |
| 2 | SCSS 拆 partial | 插件 → 桌面 | 约 1740 行 | 中（大搬家，`index.scss` 是桌面共享基座） | **不做**，纯结构、不影响行为 |
| 3 | `Form.scss` 三条规则 | 桌面 → 插件 | 35 行 | 中（插件若无对应组件即为死规则） | 先确认插件是否有 `.gp-input` 使用方 |
| 4 | `useRepoCleanPrune` 提示级别 | 二选一 | 1 行 | 低 | 倾向统一为 `info`（与函数内其余 5 处一致），但属 UI 决策 |

## 6. 下次对账怎么做（可复用）

```powershell
# 1) 总量分流：字节相同 / 仅行尾不同 / 实质不同（本文 §2 的数字就是这一步得出的）
$desk = "E:\programDevelopment\desktop\GitDesk\src\renderer\src\features\gitPush"
$plug = "E:\programDevelopment\plugin\siyuanPluginVueSN\src\features\gitPush"
$df = Get-ChildItem $desk -Recurse -File | ForEach-Object { $_.FullName.Substring($desk.Length + 1) -replace '\\','/' }
$pf = Get-ChildItem $plug -Recurse -File | ForEach-Object { $_.FullName.Substring($plug.Length + 1) -replace '\\','/' }
$same = 0; $eol = 0; $real = @()
foreach ($f in $df) {
  if ($pf -notcontains $f) { continue }
  $ta = ([IO.File]::ReadAllText("$desk/$f")) -replace "`r`n","`n"
  $tb = ([IO.File]::ReadAllText("$plug/$f")) -replace "`r`n","`n"
  if ($ta -cne $tb) { $real += $f }
  elseif ((Get-Item "$desk/$f").Length -eq (Get-Item "$plug/$f").Length) { $same++ }
  else { $eol++ }
}
"同名 $($same+$eol+$real.Count)｜字节同 $same｜仅行尾 $eol｜实质 $($real.Count)"
$real                      # 实质不同的文件清单
$df | Where-Object { $pf -notcontains $_ }   # 仅桌面
$pf | Where-Object { $df -notcontains $_ }   # 仅插件

# 2) 看单个文件的差异（加 --stat 只要数字）
git diff --no-index --stat -- "$desk/styles/Form.scss" "$plug/styles/Form.scss"

# 3) 提交层面确认两仓同内容（忽略检出 EOL）
git -C E:\programDevelopment\desktop\GitDesk rev-parse "136b810:src/renderer/src/features/gitPush/utils/diffText.ts"
git -C E:\programDevelopment\plugin\siyuanPluginVueSN rev-parse "00e81690:src/features/gitPush/utils/diffText.ts"
```

对账口径提醒：

- **不要**用工作区字节数当「分叉数」，否则每次 checkout 后数字都会变（§1）。
- 目录条目数不能当指标（空壳、注释会虚增）。
- 已知合理分叉见 AGENTS.md「已确认的合理分叉」表，不要重复计入漏同步。

## 7. 附录：70 个实质不同文件（按代码行差异降序）

「代码行」= 非注释、非空行的 +/- 行数；「注释行」= 纯注释改动。

| 文件 | 代码行 | 注释行 | 主要成因 |
| --- | --- | --- | --- |
| `styles/index.scss` | 804 | 121 | B1 partial 拆分 |
| `styles/PipelineGraph.scss` | 530 | 19 | B1 partial 拆分 |
| `managers/LineStatsStore.ts` | 287 | 80 | A 存储层（SQLite vs JSON 槽） |
| `GitPushManager.ts` | 262 | 80 | A 架构下沉 |
| `index.vue` | 123 | 23 | A 架构 |
| `managers/ProjectStore.ts` | 103 | 32 | A 架构 |
| `components/RepoCleanPanel/index.vue` | 102 | 42 | A/C 面板结构 |
| `components/ListView/DiffFileSection.vue` | 90 | 4 | A 图片 diff（桌面独有） |
| `styles/GitConfigDialog.scss` | 52 | 1 | B2 Token |
| `styles/RepoCleanPanel.scss` | 52 | 7 | A/C 面板结构 |
| `composables/useGitHandlers.ts` | 38 | 4 | A 编排 |
| `styles/Form.scss` | 35 | 0 | C 三条规则 |
| `managers/branchDelete.git.spec.ts` | 33 | 2 | A 用例差异 |
| `components/common/PanelHeader.vue` | 33 | 7 | A 宿主（`openFloating`） |
| `components/RepoCleanPanel/RepoCleanToolbar.vue` | 28 | 9 | A/C |
| `types/meta.ts` | 25 | 15 | A 类型 |
| `managers/CommitMsgGenerator.ts` | 23 | 7 | A |
| `styles/StatsPanel.scss` | 22 | 0 | B2 Token |
| `utils/workspaceFile.spec.ts` | 20 | 0 | C 用例 |
| `managers/ReportOps.ts` | 18 | 1 | A |
| `styles/PipelineTimeline.scss` | 18 | 0 | B2 Token |
| `styles/HotspotSection.scss` | 16 | 0 | B2 Token |
| `managers/BackupOps.ts` | 15 | 11 | A 备份目录布局 |
| `styles/CommitFixDialog.scss` | 14 | 0 | B2 Token |
| `styles/PanelHeader.scss` | 14 | 10 | B2/A |
| `managers/WorktreeOps.ts` | 13 | 4 | A |
| `managers/BfgOps.ts` | 12 | 5 | A |
| `components/common/SettingsDialog.vue` | 12 | 1 | A |
| `utils/index.ts` | 10 | 0 | A 桶导出 |
| `styles/AuthorContributionSection.scss` | 10 | 0 | B2 Token |
| `styles/OpPipeline.scss` | 8 | 0 | B2 Token |
| `styles/ResetDialog.scss` | 8 | 0 | B2 Token |
| `styles/DropCommitDialog.scss` | 8 | 0 | B2 Token |
| `styles/ConsistencyAuditDialog.scss` | 8 | 0 | B2 Token |
| `utils/workspaceFile.ts` | 8 | 5 | A |
| `styles/CodeReportPanel.scss` | 8 | 0 | B2 Token |
| `components/ListView/ProjectCard.vue` | 6 | 1 | A |
| `styles/Dialog.scss` | 6 | 0 | B2 Token |
| `styles/WorkingTreePanel.scss` | 6 | 0 | B2 Token |
| `styles/Shared.scss` | 6 | 0 | B2 Token |
| `styles/DiffStream.scss` | 5 | 2 | B2 Token |
| `types/storage.ts` | 5 | 4 | A |
| `styles/PushProfilesSection.scss` | 4 | 0 | B2 Token |
| `styles/CardHeader.scss` | 4 | 0 | B2 Token |
| `styles/FetchFailuresDialog.scss` | 4 | 0 | B2 Token |
| `styles/StatCardGrid.scss` | 4 | 0 | B2 Token |
| `composables/useRepoCleanPrune.spec.ts` | 4 | 0 | D 提示级别 |
| `styles/MarkdownPreviewDialog.scss` | 4 | 0 | B2 Token |
| `components/RepoCleanPanel/CleanWizardDialog.vue` | 3 | 0 | C import 合并 |
| `styles/ReflogDialog.scss` | 2 | 0 | B2 Token |
| `types/index.ts` | 2 | 0 | A 导出顺序 |
| `utils/analysis.spec.ts` | 2 | 0 | C 导入项 |
| `composables/useRepoCleanPrune.ts` | 2 | 0 | **D 提示级别** |
| `styles/CommitFilesList.scss` | 2 | 0 | B2 Token |
| `managers/incrementalScan.git.spec.ts` | 2 | 1 | C 超时加固 |
| `managers/indexIo.ts` | 2 | 15 | A 注释为主 |
| `managers/indexRewriteConsistency.git.spec.ts` | 2 | 9 | A 注释为主 |
| `styles/ListViewToolbar.scss` | 2 | 0 | B2 Token |
| `managers/worktreeFastPath.git.spec.ts` | 2 | 1 | C 超时加固 |
| `styles/AnalysisGate.scss` | 2 | 0 | B2 Token |
| `styles/BranchCommitList.scss` | 2 | 0 | B2 Token |
| `styles/Buttons.scss` | 2 | 0 | B2 Token |
| `styles/CandlestickSection.scss` | 2 | 0 | B2 Token |
| `styles/DiffView.scss` | 2 | 0 | B2 Token |
| `styles/CardDataError.scss` | 2 | 0 | B2 Token |
| `styles/CommitRuleCheckPanel.scss` | 2 | 0 | B2 Token |
| `managers/BackupOps.spec.ts` | 2 | 0 | A 备份目录布局 |
| `styles/CommitAnalysisPanel.scss` | 2 | 0 | B2 Token |
| `composables/useCommitAnalysis.ts` | 0 | 4 | A 注释措辞（SQLite vs JSON 槽） |
| `utils/i18nFormat.ts` | 0 | 8 | A 注释为主 |

## 8. 边界

- 本文只覆盖 `features/gitPush`。宿主层（`src/renderer/src/host`、`src/main`、`src/preload`）、通用组件库、构建配置不在范围内。
- 只读审计：除 diff-match-patch 替换自身（`136b810` / `00e81690`）外，本文没有改动两侧任何文件。
- 单侧独有文件的清单按文件名给出（§2），未逐个读实现；「功能级分叉」的判断依据是文件命名与所在目录，不是逐行审阅。
