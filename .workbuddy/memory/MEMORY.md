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

截至 2026-11-11（最新一轮）：差异已从「纯样式」扩到少量逻辑文件，插件侧均未回灌。

- 样式：`PanelHeader.scss`（搜索框布局依赖桌面端 1200px 宽头部，需单独定值；另有 `.gp-add-sep`）、
  `index.scss`（仅「2~8 次 vs 3~8 次」实测值注释差异）、`AiSettingsSection.scss`（仅桌面端，合理分叉）。
- 桌面端独有：`managers/ProjectStore.ts` 的 `mintLocalId` / `importProjects`（纯数据合并，可直接搬）、
  `types/projectTransfer.ts`、`utils/projectTransfer.ts`、`managers/ProjectTransferOps.ts`、
  `components/common/ProjectTransferDialog.vue`、`composables/useProjectTransfer.ts`、
  `styles/ProjectTransferDialog.scss`。
- 插件独有（本轮新增，属设计如此）：`utils/projectTransferExport.ts`、
  `composables/useProjectTransferExport.ts`。
- `diff -rq` 两侧 `features/gitPush` 当前 82 行差异（含历史合理分叉）。

插件侧改动需用户逐次确认，未获同意不得动。
