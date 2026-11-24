# gitPush 列表与卡片 UI 简化审查

> 审查日期：2026-11-24
> 审查对象：`src/renderer/src/features/gitPush/components/ListView/**` 及相关 `styles/*.scss`
> 审查口径：只做「信息不丢失、事件与数据链路不变」的展示简化；跨仓改动先落桌面，经确认后同步插件
> 状态：**待用户点名实施**（本文档只列候选与验收口径，不代表已排期）

## 0. 结论摘要

提交日志（LOG）行的简化已于本日实施：去掉重复的「查看文件」按钮、绝对时间改为仅年月日、行内操作按钮悬停浮现、Tag 徽标瘦身。

本轮继续审查列表与卡片的其余面板，给出 5 项候选，全部为模板/样式级改动，**不改 manager、composable、事件签名与存储**。按「收益 / 风险」分两阶段：低风险项可直接做，涉及入口隐藏的项需确认可发现性。

## 1. 候选汇总

| ID | 优先级 | 位置 | 问题 | 建议 | 行为变化 |
| --- | --- | --- | --- | --- | --- |
| U1 | 高 | `WorkingTreePanel.vue` 摘要条 | 变更摘要条一行并排 6 个动作（快速提交 / 全部暂存 / 取消暂存 / 多选丢弃 / 全部丢弃 / 刷新） | 保留前三个文字按钮；「多选丢弃 / 全部丢弃 / 刷新」改为行悬停或摘要条悬停时浮现的图标组（保留占位与 tooltip） | 无（入口与事件不变） |
| U2 | 高 | `StashSection.vue` 行内操作 | 每条 stash 常驻「恢复 / 应用 / 删除」三个文字按钮，挤占描述宽度 | 保留文字标签、改为行悬停或聚焦时浮现（图标化会弱化 pop / apply 区分，误点 pop 会删除 stash，故不采用） | 无（按钮默认不显示，文案不变） |
| U3 | 中 | `CardHeaderActions.vue` 卡片顶栏 | 每张卡片常驻 7 个图标（平台链接 / IDE / 浏览文件 / 编辑 / Git 配置 / Reflog / 删除） | 常规 5 项改为卡片悬停/聚焦时浮现；「删除」保持常驻危险色 | 可发现性下降（需确认） |
| U4 | 中 | `ListViewToolbar.vue` 工具栏 | 5 个视图模式 + 4 个 toggle（归档 / 暂停 / 布局 / 紧凑）+ 批量推送全常驻，窄窗口拥挤 | 视图模式保留文字；4 个 toggle 收进「视图设置」popover（或图标化），批量推送维持仅「需推送」视图出现 | 多一次点击（需确认） |
| U5 | 低 | `CardHeader.vue` 分支行 | 「管理分支」齿轮常驻，与分支切换按钮抢视觉权重 | 与 U3 同规则：悬停/聚焦浮现 | 无 |

## 2. 分级明细

### U1 工作区摘要条动作分组（高）

- 位置：`components/ListView/WorkingTreePanel.vue:30-133`
- 证据：非选择模式下 `quickCommit`、`stageAll`、`unstageAll`、`enterSelection`、`discardAll`、`refreshWorkingTree` 六个按钮同排；`stageAll` / `unstageAll` 已按 `hasUnstaged` / `hasStaged` 条件隐藏，但存在部分暂存时两者同时出现。
- 建议：主动作「快速提交」保持 primary；「全部暂存 / 取消暂存」保持文字；丢弃类（多选、全部）与刷新改为 hover 浮现的图标组，`opacity` 保留占位避免按钮跳动。选择模式下的批量动作条不动。
- 影响面：模板 + `WorkingTreePanel.scss`；无事件改动。
- 风险：低。丢弃按钮有危险语义，hover 浮现时仍需保留红色与 tooltip。

### U2 Stash 行内操作收起（高）

- 位置：`components/ListView/StashSection.vue:82-108`
- 证据：每行三个文字按钮固定占位，stash 描述 `text-ellipsis` 被压缩；三按钮的语义靠 tooltip 区分（pop / apply / drop）。
- 建议（实施口径）：三按钮保留文字标签，改为行悬停或 `focus-within` 时浮现，默认占位隐藏。**不做图标化**：pop 与 apply 的图标难以区分，误点 pop 会删除 stash 记录。
- 影响面：模板新增 `gp-stash-hover-btn` 类 + 新增 `styles/StashSection.scss`。
- 风险：低。

### U3 卡片顶栏操作悬停浮现（中，需确认）

- 位置：`components/ListView/CardHeaderActions.vue:213-260`
- 证据：浏览文件 / 编辑 / Git 配置 / Reflog 四项常驻图标，与平台链接、IDE 两个菜单按钮加删除共 7 个，逐卡占用横向空间；四项均为低频操作。
- 建议：常规项悬停/`focus-within` 浮现（同 LOG 行规则），删除保持常驻；`gp-actions-divider` 维持分组。
- 影响面：模板类名 + `CardHeaderActions.scss` / `CardHeader.scss`。
- 风险：中。入口默认不可见，首次使用者可能找不到；需确认接受。

### U4 工具栏 toggle 收敛（中，需确认）

- 位置：`components/ListView/ListViewToolbar.vue:9-73`
- 证据：归档、暂停、手风琴、紧凑 4 个 `ToggleButton` 常驻，均为「状态型」开关；视图模式 5 个按钮带文字标签。
- 建议：4 个 toggle 收进一个「视图设置」popover（带当前状态角标），视图模式保留文字以便扫视；批量推送维持条件渲染。
- 影响面：模板 + `ListViewToolbar.scss`，可能新增一个 popover 复用 `MenuPopover`。
- 风险：中。开关从「一眼可见」变为「点开可见」，需确认接受；也可先只做图标化压缩宽度。

### U5 分支管理入口（低）

- 位置：`components/ListView/CardHeader.vue:171-183`
- 建议：随 U3 一并改为悬停/聚焦浮现，规则统一。
- 风险：低。

## 3. 审查后决定「不做」的项

| 项 | 原因 |
| --- | --- |
| `CardSummary` 摘要行徽章（变更 / Stash / 冲突 / 远程异常） | 收起态的核心扫视信息，删减会降低「扫出待处理项目」的效率 |
| `CardRemotes` 刷新按钮 | 手动刷新是排障入口，且不与其它控件重复 |
| `StashSection` 的「待暂存的变更」预览 | 与 CHANGES 页签重复，但用于确认 stash 范围（含未跟踪文件），属于操作前核对信息 |
| LOG 行变更规模 Tooltip | 已是最低噪声形态（仅悬停/聚焦出现） |
| `CardTabs` 计数徽标 | 数量为 0 时已隐藏，无冗余 |

## 4. 阶段与验收

| 阶段 | 范围 | 验收 |
| --- | --- | --- |
| 阶段 1（低风险） | U1、U2、U5 | `pnpm typecheck` / `pnpm test` / `pnpm build` + `pnpm smoke:app`；桌面人工检查工作区、Stash、卡片顶栏三处悬停行为与键盘 Tab 可达 |
| 阶段 2（需确认） | U3、U4 | 同上，另需确认入口隐藏后的可发现性符合预期 |

跨仓同步：所有项均为宿主无关的展示改动，可直接搬；仍按「先桌面、后逐次确认插件同步」执行。插件侧构建验证需人工。

## 5. 接口影响面

无。不涉及 `managers/*`、`composables/*`、事件签名、i18n 键与存储；U2 仅把既有文案从按钮文本移到 tooltip。

## 6. 执行记录

| 日期 | 项 | 结果 | 验证 |
| --- | --- | --- | --- |
| 2026-11-24 | LOG 行简化（前置批次） | 桌面已实施并同步插件 | typecheck / test / build / smoke 通过；插件 typecheck + spec 通过 |
| 2026-11-24 | U1 工作区摘要条动作分组 | 桌面已实施并同步插件 | typecheck / build / smoke 通过；插件 typecheck 通过 |
| 2026-11-24 | U2 Stash 行内操作收起 | 桌面已实施并同步插件 | typecheck / build / smoke 通过；插件 typecheck 通过 |
| 2026-11-24 | U5 分支管理入口 | 桌面已实施并同步插件 | typecheck / build / smoke 通过 |
| 2026-11-24 | U3 卡片顶栏常规操作 | 桌面已实施（含 hover 能力降级），待视觉确认后同步插件 | typecheck / build / smoke 通过 |
