# gitPush 提交分析 / 统计报告 UI 简化审查

> 审查日期：2026-11-24
> 审查对象：`components/CommitAnalysis/**`、`components/CodeReport/index.vue`、`components/StatsView/index.vue` 及其 `styles/*.scss`
> 审查口径：遵守「入口不默认隐藏」（2026-11-24 用户明确要求）；只做展示统一 / 去重，不改事件、数据与设置结构
> 状态：**待用户点名实施**

## 0. 结论摘要

这三块此前已做过信息架构收敛（StatsView 三层结构、热力图常用项上提工具条、CodeReport 四分区 Tab），本轮未发现新的「信息重复渲染」问题。剩余可做项集中在**控件形态不一致**：热图指标在标题行与设置弹窗是两种控件；CodeReport 工具条是自绘按钮，与分析类面板的共享 Button 风格不一致。

## 1. 候选汇总

| ID | 优先级 | 位置 | 问题 | 建议 | 行为变化 |
| --- | --- | --- | --- | --- | --- |
| A1 | 高 | `CommitAnalysis/HeatmapSection.vue:16-23` | 热力图指标（提交数 / 项目数 / 活跃作者，共 3 项）用 `Select` 下拉；同一设置在其他位置是分段按钮 | 标题行改为与设置弹窗一致的内联分段按钮（`gpa-settings-seg` 同款），入口常驻不隐藏；符合「2~3 个选项用内联常驻控件」偏好 | 无（取值与联动不变） |
| A2 | 中 | `CodeReport/index.vue:32-58` | 工具条「生成 / 导出」用裸 `vp-btn` 自绘按钮，与分析类面板的共享 `Button` / `AnalysisToolbar` 风格不一致；文案随状态变化（生成→重新生成、导出→导出中）导致按钮宽度跳动 | 改用共享 `Button`（ghost + xsmall + dense），loading 交给 `Button` 的 loading，文案固定「生成报告 / 导出 HTML」 | 无（点击与禁用逻辑不变） |

## 2. 分级明细

### A1 热力图指标控件统一（高）

- 位置：`components/CommitAnalysis/HeatmapSection.vue:14-30`
- 证据：标题行 `Select` 绑定 `viewSettings.heatMetric`；`AnalysisSettingsForm.vue:36-55` 对同一字段使用分段 `Button`（`aria-pressed`）。3 个选项用下拉需要先点开才能看到候选，与偏好相反。
- 建议：改成两段式内联按钮组，复用 `gpa-settings-seg` / `gpa-settings-seg-btn` 样式类；`onMetricChange` 逻辑保留。
- 风险：低。标题行在窄宽度下可能换行，需确认布局（分段按钮约比下拉宽 40~60px）。

### A2 CodeReport 工具条按钮统一（中）

- 位置：`components/CodeReport/index.vue:31-59`
- 证据：两个按钮均为 `<button class="vp-btn vp-btn--ghost vp-btn--sm gpr-run-btn">`，与其它分析面板的共享 `Button` 外观不同；文案在「生成/重新生成」「导出/导出中」间切换，宽度变化会让右侧按钮位移。
- 建议：改用共享 `Button`（`variant="ghost" size="xsmall" dense`，`loading` 受 `running` / `exporting` 控制），文案固定；`gpr-run-btn` 中与新按钮冲突的尺寸/颜色规则同步删除。
- 风险：低。需同步检查 `styles/CodeReport.scss` 的 `.gpr-run-btn` 规则，避免死样式。

## 3. 审查后决定「不做」的项

| 项 | 原因 |
| --- | --- |
| `CodeReport` 生成信息行中的「时间范围」 | 记录的是**生成时**的范围，与工具条当前选择可能不同（改了范围未重新生成），是有效信息 |
| `StatsView` 工具条 | 已按「未加载主按钮 / 已加载刷新」收敛，无冗余 |
| `CommitAnalysis` 的 SectionTabs + AnalysisToolbar 双层 | 视角切换与运行入口职责不同，合并会把两个不同操作混在一个控件组里 |
| `AnalysisSettingsForm` 的范围/指标 `omitPrimary` 隐藏 | 属于「设置弹窗完整、快速入口在工具条」的分层，不是入口缺失 |

## 4. 阶段与验收

| 阶段 | 范围 | 验收 |
| --- | --- | --- |
| 阶段 1 | A1 | `pnpm typecheck` / `pnpm build` + `pnpm smoke:app`；桌面人工检查提交分析 → 提交概览 → 热力图标题行切换指标生效 |
| 阶段 2 | A2 | 同上；另检查代码统计报告工具条在生成中 / 未生成 / 已生成三态的按钮状态与宽度稳定 |

跨仓同步：均为宿主无关的展示改动，按「先桌面、确认后同步插件」执行；插件侧构建验证交人工。

## 5. 接口影响面

无。不涉及 `managers/*`、`composables/*`、事件签名、i18n 键与设置字段。

## 6. 执行记录

| 日期 | 项 | 结果 | 验证 |
| --- | --- | --- | --- |
| 2026-11-24 | 初审 | 产出 A1 / A2 两项候选，待点名 | — |
| 2026-11-24 | A1 热力图指标控件 | 桌面已实施并同步插件 | typecheck / build / smoke 通过；插件 typecheck 通过 |
| 2026-11-24 | A2 CodeReport 工具条按钮 | 桌面已实施并同步插件（含 i18n 废弃键 `reportExporting` 清理与重新合并） | typecheck / build / smoke 通过；插件 i18n:verify + typecheck 通过 |
