## 1. 系统概览

GitDesk 渲染进程使用 **Vue 3 + SCSS** 构建自研组件库（`src/renderer/src/components/`，约 54 个 UI 组件），并通过 `src/renderer/src/features/gitPush/styles/` 承载业务面板样式。主题系统基于 CSS 自定义属性（CSS Variables）命名空间 `--b3-*`，由 `components/kit/theme.ts` 在运行时注入明暗两套变量，并在 `<html>` 上切换 `data-theme="dark"`。

样式预处理走 electron-vite → sass；无 Tailwind、无 CSS-in-JS，也不依赖第三方 UI 框架（除 Chart.js 图表）。图标来自 Iconify（`components/kit/iconify.ts` / `icons.ts`），通过 `IconWrapper.vue` 统一封装。

## 2. 关键文件与包

- 全局入口：`src/renderer/src/index.scss` — 引入 gitPush 共享基座、定义 `:root`、`body`、`.app-shell` 等根样式
- Token 转发壳：`src/renderer/src/_variables.scss` → `@forward "./components/kit/variables"`，保留全项目 336 处旧引用路径不变
- 组件库 Token/mixins：`src/renderer/src/components/kit/variables.scss`（真源）、`_mixins.scss`、`_overlay.scss`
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

Token 真源在 `components/kit/variables.scss`，包含字号阶梯 `$t-2xs/$t-xs/$t-sm/$t-base/$t-lg/$t-xl/$t-2xl`、间距 `$s-px2/$s-px6/$s-px10/$s-2/$s-3/$s-4`、圆角 `$r-base`、字体 `$ff-zh/$ff-mono` 等。

组件内部非标准尺寸用语义别名桥接，例如 `_mixins.scss` 中的 `$gap-xs: $s-px6`、`$spacing-2_5: $s-px10`，注释写明“取值统一来自全局 Token”。

### 3.3 主题策略

- 所有颜色一律取 `--b3-*` 主题变量（`index.scss` 注释强调：“这样 index.scss 不参与主题判定，暗色切换只需给 <html data-theme="dark">”）。
- `theme.ts` 同时支持 `[data-theme="dark"]` 和 `.dark` 两种手动挂暗色的方式（迁移指南文档也记录了这一点）。
- 图表检测当前主题通过读取 `html.getAttribute("data-theme-mode")` 并 `MutationObserver` 监听 `data-theme-mode` / class 变更。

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
- **图标通过 IconWrapper 组件**：`components/IconWrapper.vue` 与 `components/kit/icons.ts` 统一管理 Iconify 图标加载，避免直接在模板中引用原始 SVG（来源：组件目录结构）。

## 5. 适用性判断

本仓库是一个 Electron + Vue 3 桌面客户端，拥有完整的组件库样式体系、SCSS 模块化组织、CSS 变量主题系统与业务面板样式，完全符合前端样式分类范畴。