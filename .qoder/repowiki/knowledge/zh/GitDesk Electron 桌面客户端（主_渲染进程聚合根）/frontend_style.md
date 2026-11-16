## 1. 系统概览

GitDesk 渲染进程使用 **Vue 3 + SCSS** 构建自研组件库（`src/renderer/src/components/`，约 54 个 UI 组件），并通过 `src/renderer/src/features/gitPush/styles/` 承载业务面板样式。主题系统基于 CSS 自定义属性（CSS Variables）命名空间 `--b3-*`，由 `components/kit/theme.ts` 在运行时注入明暗两套变量，并在 `<html>` 上切换 `data-theme="dark"`。

样式预处理走 electron-vite → sass；无 Tailwind、无 CSS-in-JS，也不依赖第三方 UI 框架（除 Chart.js 图表）。图标来自 Iconify（`components/focustrap/kit/iconify.ts` / `iconify.ts`），通过 `IconWrapper.vue` 统一封装。

## 2. 关键文件与包

- 全局入口：`src/renderer/src/index.scss` — 引入 gitPush 共享基座、定义 `:root`、`body`、`.app-shell` 等根样式
- Token 转发壳：`src/renderer/src/_variables.scss` → `@forward "./components/kit/variables"`，保留全项目 336 处旧引用路径不变
- 组件库 Token/mixins：`src/renderer/src/components/kit/variables.scss`（真源）、`mixins.scss`、`_overlay.scss`
- 主题运行时：`src/renderer/src/components/kit/theme.ts`（注入 `--b3-*` 变量、注册 `[data-theme="dark"]`）
- 业务样式入口：`src/renderer/src/features/gitPush/styles/index.scss` + `variables.scss`（透传全局 token）
- 每个组件一对 `.vue` + `styles/<Component>.scss`，共 54 对

## 3. 架构与约定

### 3.1 SCSS 模块组织

- 组件级样式位于 `components/<Name>/styles/<Name>.scss`，通过 `@use './styles/<Name>'` 在 SFC 的 `<style lang="scss">` 中按需引入。
- 跨组件共享逻辑集中在两个位置：
  - `components/styles/_mixins.scss`：交互反馈 (`interactive-raised`、`interactive-soft`)、按钮颜色族 (`btn-color-family`)、focus ring、spin keyframes。
  - `components/styles/_overlay.scss`：弹层遮罩基础 + 九档定位修饰类（center/left/right/top/bottom/topleft/topright/bottomleft/bottomright），被 Dialog / ConfirmDialog 各自 `@include`，避免 scoped 产物重复。
- 公共基座（Buttons / Shared / Dialog / Form + 面板根）只从 `index.scss` 一处引入，注释明确说明：过去 56 个组件各自 `@use` 导致 Sass 编译期文本展开，CSS 膨胀到 1.67MB。

### 3.2 设计 Token 分层

Token 真源在 `components/kit/variables.scss`，包含字号阶梯 `$t-2xs/$t-xs/$t-sm/$t-base/$t-lg/$t-xl/$t-2xl/$t-3xl/$t-4xl`、间距 `$s-px2/$s-px6/$s-px10/$s-2/$s-3/$s-4`、圆角 `$r-base`、字体 `$ff-zh/$ff-mono` 等。

命名规范（短名制，2026-09 起全库统一；旧长名已全部移除）：`$c-*` 颜色、`$ff-*` 字体族、`$t-*` 字号、`$fw-*` 字重、`$lh-*` 行高、`$r-*` 圆角、`$s-*` 间距、`$bp-*` 断点。

「px」后缀 = 绝对值（`$s-px10 = 10px`）；无 px 后缀 = 4px 进制档位（`$s-4 = 1rem = 16px`）。

组件内部非标准尺寸用语义别名桥接，例如 `_mixins.scss` 中的 `$gap-xs: $s-px6`、`$spacing-2_5: $s-px10`，注释写明“取值统一来自全局 Token”。

### 3.3 主题策略

- 所有颜色一律取 `--b3-*` 主题变量（`index.scss` 注释强调：“这样 index.scss 不参与主题判定，暗色切换只需给 <html data-theme="dark">”）。
- `theme.ts` 同时支持 `[data-theme="dark"]`、`.dark` 和 `prefers-color-scheme: dark` 三种暗色触发条件。
- 主题注入采用三层保险：宿主已定义 `--b3-theme-primary` 或根元素带 `b3-theme-*` 类时跳过；注入内容包在 `@layer siyuan-kit-theme` 内；style 节点 prepend 到 document.head 首位，保证宿主后加载样式胜出。
- 注入后还通过 `scheduleHostRecheck` 在 load 事件后再次检测宿主主题，若发现宿主持有则自动摘掉自身 style 节点，防止自我覆盖。

### 3.4 命名与选择器

- 组件根类名统一以 `si-` 前缀（如 `.si-button`、`.si-card`），由组件库导出。
- 变体采用 BEM 风格双短横线后缀：`--xsmall`、`--small`、`--medium`、`--primary`、`--danger` 等。
- 状态类如 `.si-button--disabled`、`.si-button--loading` 用于禁用态与 loading 态的伪类排除。

### 3.5 响应式

响应式 mixins（`mobile` / `touch-area` / `touch-area-y`）随 Token 一起通过 `_variables.scss` 转发，供组件内按断点复用。组件自身不内嵌媒体查询，而是通过 mixin 调用。

## 4. 观察到的约定与约束

- **Token 唯一真源**：`_variables.scss` 是转发壳，注释禁止在此新增 Token，“新增请到 src/components/kit/variables.scss”（来源：文件头部注释）。
- **颜色仅通过 `--b3-*` 变量**：`index.scss` 注释要求全局基础样式一律取 `--b3-*`，暗色切换仅靠 `data-theme="dark"`（来源：文件顶部注释）。
- **gitPush 共享基座仅全局引入一次**：`index.scss` 注释明确要求公共基座只在该处 `@use`，组件自身仍各自 `@use`，否则 Sass 编译期展开会复制规则（来源：文件顶部注释）。
- **组件样式按组件拆分 SCSS**：54 个组件各有一对 `.vue` + `styles/*.scss`，通过 `@use './styles/...'` 引入（经 grep 统计 52 个文件出现该模式）。
- **弹层遮罩共用 mixin**：`_overlay.scss` 提供 `overlay-mask` / `overlay-positions` mixin，被 Dialog 与 ConfirmDialog 各自 `@include`，避免 scoped 产物重复（来源：文件顶部注释）。
- **按钮交互反馈统一走 mixin**：`interactive-raised` 与 `interactive-soft` 提供 hover/active 亮度变化，且显式排除 `.si-button--disabled` / `.si-button--loading`（来源：`_mixins.scss`）。
- **focus 环优先边框而非 box-shadow**：`focus-ring` mixin 使用 `border-color` + `outline: none`，配合 `&:focus-visible` 仅在键盘导航时显示（来源：`Button.scss`、`_mixins.scss`）。
- **z-index 分层**：局部遮罩 `z-local-overlay: 10`，select 下拉 `z-select-dropdown: 1000`，全屏遮罩硬编码 `z-index: 10000`（来源：`_mixins.scss`、`_overlay.scss`）。
- **过渡动画统一时长**：交互反馈 transition 为 `all 0.12s`，spinner 动画为 `0.6s linear infinite`（来源：`_mixins.scss`）。
- **图标通过 IconWrapper 组件**：`components/IconWrapper.vue` 与 `components/focustrap/kit/icons.ts` 统一管理 Iconify 图标加载，避免直接在模板中引用原始 SVG（来源：组件目录结构）。
- **默认主题注入可被宿主覆盖**：`theme.ts` 在 SSR 安全（document 不存在直接返回）前提下，通过 `applyDefaultTheme()` 副作用自动注入；若宿主已提供主题则完全 no-op，避免污染（来源：`theme.ts` 顶层注释）。
- **Codex 主题语义色**：`variables.scss` 定义暖色风格语义色 `$c-primary`（暖黑）、`$c-accent`（琥珀金）、`$c-danger`（红）、`$c-success`（绿）、`$c-warning`（琥珀黄）、`$c-info`（蓝），作为 `--b3-*` 变量的 fallback（来源：`variables.scss` 颜色区块）。
- **GitPush 面板共享样式收口**：`features/gitPush/styles/index.scss` 集中引入 Buttons / Shared / Dialog / Form / StatsPanel / WorkspaceExplorer / MarkdownContent / RepoCleanPanel / CommitRuleCheckPanel / CommitAnalysisPanel / LineStatsPanel 等跨组件全局规则，避免重复展开（来源：文件注释）。
- **面板卡片网格布局**：`.gp-list--detailed` 使用 `grid-template-columns: repeat(auto-fill, minmax(390px, 1fr))` 实现自适应多列卡片网格，`.gp-list--accordion` 下单行占满容器（来源：`features/gitPush/styles/index.scss`）。
- **滚动条与溢出控制**：`.gp-list` 统一使用 `scrollbar-gutter: stable` + 4px 宽度 webkit 滚动条，并强制 `overflow-x: auto` 防止卡片溢出裁切右侧内容（来源：`features/gitPush/styles/index.scss`）。
- **组件库自包含迁移**：`components/kit/` 目录独立于应用代码，可复制到普通 Vue 3 项目直接使用；`theme.ts` 通过 48 个公开组件以副作用导入触发，模块级幂等（来源：`theme.ts` 注释）。
- **color-scheme 声明**：`:root { color-scheme: light dark; }` 告知浏览器原生控件（滚动条、选框等）跟随主题（来源：`index.scss`）。
- **gitPush 面板本地 CSS 变量**：`.git-push-panel` 下定义 `--gp-file-renamed-color`、`--gp-accent-color`、`--gp-badge-untracked-bg` 等业务变量，通过 `gp-diff-color-vars` mixin 同步 diff 着色（来源：`features/gitPush/styles/index.scss`）。
- **组件库组件数量**：经目录枚举确认 `components/` 下共有 54 个 `.vue` 组件，对应 54 个 `.scss` 样式文件（含 `_mixins.scss`、`_overlay.scss`、`index.scss` 等共享文件）。
- **gitPush 业务样式规模**：`features/gitPush/styles/` 目录下超过 80 个 SCSS 文件，涵盖 CommitAnalysis、CodeReport、CommitRuleCheck、LineStats、ListView、RepoCleanPanel、StatsView 等全部子模块的样式（来源：目录结构）。
