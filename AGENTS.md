# AGENTS.md

面向在本仓库工作的 AI 编码代理。先读这一页，再动手。

## 这是什么

GitDesk：Windows 桌面版 Git 客户端（Electron + Vue 3 + TypeScript）。
功能是思源笔记插件 `gitPush` 模块的独立化复刻：项目映射、变更审阅、提交与推送、
提交统计、代码报告、仓库清理（BFG）。

业务代码整体搬运自插件，靠一层「宿主垫片」抹平差异 —— **看到 `import { showMessage } from "siyuan"`
不要以为是漏改**，那是 vite 别名指向的垫片。

### 血缘：与思源插件同源（改动**必须**征求同步确认）

| 侧 | 路径 |
| --- | --- |
| 本仓库（桌面客户端） | `src/renderer/src/features/gitPush/` |
| 上游（思源插件） | `E:\programDevelopment\plugin\siyuanPluginVueSN\src\features\gitPush` |
| 上游样式规范 | 插件**仓库根目录** `AGENTS_STYLE.md` / `AGENTS_BUILD.md`（不在 `features/gitPush/` 内） |

两边同源：`features/gitPush/styles/*.scss` 曾经逐文件字节一致，一处改动通常对另一边同样成立。
但两侧已有结构性分叉（见下方清单），**完全字节一致不再是目标**；血缘管理口径是
「共享样式与纯逻辑同步，宿主适配各自保留」。
**跨仓库改动一律先问后做**，不允许单方面"顺手同步"。硬性流程：

1. **改完先对账**：`diff -rq` 两侧 `styles/`（组件 `.vue` 的 style 块同理），得出本次动了哪几个文件。
2. **必须主动提醒并询问**，每次都要，不能因为"上次没同步"就跳过。提问要带三样东西：
   - 改了哪些文件（列路径）、改动性质（间距/热区/字号/布局/逻辑）；
   - 哪些**与宿主无关可直接搬**，哪些**依赖宿主宽度或字号基线需单独定值**；
   - 同步后的验证方式（本侧 `smoke:app` / `gate:it`；插件侧只能交人工 `pnpm build`）。
3. **未得到用户明确同意，不得改动插件侧任何文件**（含文档）。同意是逐次的，不是一次性授权。
4. 用户同意后：只搬与宿主无关的部分，且遵守下面的字号红线。
5. 用户拒绝或暂缓时：在最终回复里留一行「两侧现有 N 个文件不一致」，供下次对账，不要默默略过。

约束细节：

1. **不得修改插件侧 `features/gitPush` 里的字号**（面板内两级字号制基线，动它会影响思源宿主排版）。
   本仓库的 `.app-shell { font-size }`、整页缩放都属于桌面端适配，**不要反向搬回插件**。
2. 上游 `AGENTS_BUILD.md` 规定 AI 不执行 `pnpm vite build` / `pnpm lint`，那边改完只能交人工构建验证。
3. 插件侧组件不能假设「面板根一定挂载过」，除非该组件确实只由 `gitPush/index.vue` 渲染。

已确认的合理分叉（对账时**不要**当成漏同步）：

| 差异 | 归属 | 原因 |
| --- | --- | --- |
| `bootstrap.ts`、AI 设置分区、`@shared` 别名、图标子集 | 仅桌面端 | 脱离思源宿主后的启动 / 设置 / 打包适配 |
| `PanelHeader.vue` 的「在独立窗口打开」按钮与 `openFloating` | 仅插件侧 | 思源 Dock 特有能力，桌面端无浮动窗口 |
| `README.md` | 仅插件侧 | 上游说明文档 |
| `index.vue` / `GitPushManager.ts` 结构 | 两侧各自演进 | 桌面端 P1 已把领域逻辑下沉到 `managers/*Ops.ts`，插件侧保留原形态 |
| 组件末尾空 `<style lang="scss"></style>` | 2026-11-11 已清理 | 桌面端 CSS 去重残留，插件侧早已删除 |

对账口径：先 `diff -rq` 两侧 `styles/`，再对 `components/**/*.vue` 的 style 块做同样比对；
以「同名文件内容差异数」衡量分叉，别用目录条目数（空壳、注释会虚增计数）。

### 项目配置导入/导出：跨仓数据契约（强制，2026-11-11 起）

项目配置的导出文件是**两个仓库之间的数据接口**，不是任一仓库的内部格式：插件「导出项目配置（给桌面端）」
或「数据管理 → 按模块导出」产出的 JSON 要能被桌面端直接导入，桌面端导出的 JSON 要能被插件
「导入 JSON」整份接受。单方面改契约的后果是对方**静默读错或整份拒收**，所以它比普通代码更严格。

契约本体：

| 项 | 约定 |
| --- | --- |
| 外壳 | 思源插件 `ModuleExportPayload` v1：`{version:1, exportedAt, owners:["gitPush"], slots, tables, schemas}` |
| 槽位键（只认这 4 个） | `git-push-projects` / `git-push-categories` / `git-push-tags` / `git-push-commit-templates` |
| 桌面端产出 | `utils/projectTransfer.ts` 的 `buildProjectExportPayload`：白名单重建 slots、`tables`/`schemas` 恒空、**不带 `pushProfileId`** |
| 桌面端消费 | `parseTransferText` 宽容解析（slots 形态 / `{projects}` / 裸数组），预览后按路径合并 |
| 合并语义 | 路径优先于 id；`*Remote` 用本机 `git remote -v` 重算；`*Url`（手填链接）保留；字段缺失=保留本地 |
| 插件产出 | ① `+` →「导出项目配置（给桌面端）」= `utils/projectTransferExport.ts` 的 `buildDesktopTransferPayload`，只带 4 槽；② 数据管理 →「按模块导出」= registry 全量（含缓存槽，桌面端会忽略） |

硬性规则：

1. **契约改动必须提前通知对方**。改槽位键名或增删键、改字段含义、改 `version`、改合并判定、
   改导出文件名/范围，都要先说明「哪一侧、改什么、对方会怎样」，得到确认后再动。
   **不因为「只是加个字段」而豁免**；与「跨仓库改动先问后做」同级别。
2. **只做向后兼容的演进**。新增字段必须可选、默认值等于旧行为；删除/重命名/改语义属破坏性变更，
   必须升 `version` 且两侧同时改，同时旧文件仍要能读（宽容解析不许收紧）。
3. **导出侧永远白名单重建**。插件 `parseModulePayload` 遇到未注册 slot key 会**整份拒绝**，
   桌面端会忽略未知键；两边都要求导出对象由白名单构造，禁止把用户传入的原始 payload 原样回吐。
4. **敏感数据不跨仓**：`git-push-profiles`（令牌密文）与项目上的 `pushProfileId` 一律不导出；
   导入侧遇到悬空账号引用要置空（回退全局默认）。
5. **改完必须双向验证**：本侧 `utils/projectTransfer.spec.ts` 全绿 + 拿对方导出的真实样例文件跑一遍
   导入预览（新增 / 已有·有差异 / 已有·无变化 / 路径不可用 四种行至少各覆盖一次）；
   插件侧只能跑 `pnpm typecheck` / `pnpm test`，`pnpm build` 交人工。
6. **契约真源**：桌面端 `features/gitPush/types/projectTransfer.ts` 的 `PROJECT_CONFIG_VERSION` /
   `PROJECT_SLOT_KEYS`；插件端 `features/gitPush/utils/projectTransferExport.ts` 的
   `PROJECT_TRANSFER_SLOT_KEYS`。两组常量必须逐字一致，改一处即触发第 1 条。

## 一句话架构

```
main（窗口 / IPC / 数据目录）
  └─ preload（挂 window.desktop + window.nodeRequire）
       └─ renderer（Vue 应用 = 宿主层 host/ + 业务层 features/gitPush/）
```

渲染进程开 `nodeIntegration`、关 `contextIsolation`，所以 git 子进程、`node:fs`、
`fs.watch` 都是**渲染侧直连**，不走 IPC。这是「只加载本地内容」前提下的
有意取舍，配套兜底在 `src/main/index.ts`（CSP + 导航/弹窗拦截）。**不要引入远程页面。**

启动链路：`main.ts` 依次 `loadAppPaths()` → `loadSettings()` → `setLocale/applyTheme` → 挂载 `App.vue`；
`App.vue` 构造 `GitPushManager` 并 `await init()` 完成后才挂 `GitPushPanel`（顺序不能提前）。
门禁靠三个全局量取结果：`window.__gitdeskSelfCheck`（smoke）、`window.__gitDeskManager`（it）、
`window.__uiProbe`（ui-probe，排查空白/透明）。

## 常用命令

```bash
bun install            # 安装依赖（Bun 1.5.0；提交 bun.lock）
bun run dev            # 开发（HMR）
bun run typecheck      # tsc(node) + vue-tsc(web)，提交前必跑
bun run test           # vitest run，覆盖 src/renderer/src/**/*.spec.ts
bun run build          # 三段产物 → out/
bun run build:win      # 打包 NSIS + portable → release/

bun run smoke:app      # 自检门禁：preload 桥接 + Node 能力 + 面板渲染（需先 build）
bun run gate:it        # 集成门禁：临时仓库跑 加项目→暂存→diff→提交→历史→Stash→切分支→行数→索引

bun scripts/ui-probe.mjs "<表达式>"   # UI 探针：连 CDP 在渲染进程里查元素（界面「没反应」先用它）
```

两个门禁都是无窗口运行、30 秒超时、退出码即判据，对 `release/win-unpacked/GitDesk.exe`
同样可用（`--smoke` / `--it`）。改完涉及启动链路或核心 Git 流程的代码后，跑门禁比看日志快。

包管理固定 Bun 1.5.0（`bun.lock`，`packageManager` 与构建脚本白名单 `trustedDependencies` 在 `package.json`）。无 ESLint 配置，风格靠本文约定。

**包管理器边界：GitDesk 仓库只用 Bun。** 装包用 `bun install`，脚本用 `bun run`，一次性命令用 `bunx`；
禁止在本仓库使用 npm、pnpm、npx、yarn，也不要生成它们的锁文件。`preinstall` 与
`bun run check:toolchain` 会挡住错误的包管理器、Bun 版本和竞争锁文件。装包配置在 `bunfig.toml`，
不要再加 `.npmrc`。单测继续走 Vitest，必须写 `bun run test` 或 `bunx vitest run <路径>`；
**不要写成 `bun test`**，那是另一个测试运行器。本文上游插件段落的 pnpm 命令只属于插件仓。

终端用户安装后不需要 Node、Bun、npm 或 pnpm：Electron 自带运行时。开发/构建仍需要 Node（现有工具链与
Electron 主进程使用它）；Bun 接管的是依赖与命令入口，不代表把 Electron 换成了 Bun 运行时。

## 验证分级：按改动面选门禁，别动辄全量

全量 `bun run test` 在这台机器上约 4–6 分钟（111 文件 / 1167 用例），而且真实 git 用例在机器负载高时会撞 60s 超时假红。
所以**按改动面选验证范围**，不是每改一行都全量跑；反过来，该跑对应门禁的地方也不能省
（全量的门槛见下方「硬性禁区」，默认不跑）。

| 改动面 | 最少要跑 |
| --- | --- |
| 单个 `.vue` 组件 / 单个纯函数，不动导出与公共接口 | `bun run typecheck` + 目标 spec（`bunx vitest run <文件或目录>`） |
| `features/gitPush` 内的 composable / manager 内部逻辑 | `bun run typecheck` + `bunx vitest run src/renderer/src/features/gitPush` |
| 公共层：`types/`、`utils/`、`components/kit/`、`shared/`、别名、构建配置 | `bun run typecheck` + 全量（须用户点名，见硬性禁区） |
| 红线区：写锁 / 提交索引 / 行数统计口径 | 全量（须用户点名）+ `bun run gate:it` |
| `src/main`、`src/preload`、IPC、启动链路 | 全量（须用户点名）+ `bun run build` + `bun run smoke:app` |
| 打包配置（electron-builder / NSIS / 签名） | 上述 + `bun run build:win`，再对 release 产物跑 `--smoke` / `--it` |

底线（不论改动多小）：**提交前 `bun run typecheck` 必须绿，改到哪块就跑那块相关的 spec**。

### 硬性禁区：全量只能由用户点名（2026-12-08 定死）

- **禁止**在无用户明确指令时跑全量：`bun run test` 不带参数、`bunx vitest run` 不带路径、
  以及任何等价的全仓 / 全 feature 目录跑法。插件仓（`siyuanPluginVueSN`）同理，
  `pnpm test` 不带路径即全量，默认不跑。
- 默认只跑「目标 spec」：一次一个文件，或与被改文件同目录的最小集合；先 `bun run typecheck`，再跑它。
- 只有两种情况允许全量，且都必须先问、说明理由，得到点头后再跑：
  1. 用户明确说「跑全量 / 全量跑一遍」；
  2. 改动同时命中两类以上「公共层 / 红线区 / 主进程」改动面（跨模块重构）。
- 全量红灯不等于改动有问题：只复跑失败的那几个文件，两次都在同一处复现才当真问题；
  **禁止**因为一红就再跑一遍全量，也禁止把全量当成「确认一下」的默认动作。
- 交付回复里必须写明**实际执行过的测试命令与范围**（如 `vitest run <路径>`），
  不得用「测试全绿」概括没跑的全量。
- 纯只读审计不跑门禁。

## 界面问题：先探针，后改代码（2026-12-14 起）

界面出现「悬停没反应 / 元素看不到 / 位置不对 / 空白」时，**禁止先猜着改样式或加 `console.log` 重试**。
两类探针按场景选，都是只读：

| 场景 | 用什么 | 产出 |
| --- | --- | --- |
| 启动后整体空白 / 透明 / 主题没生效 | `bunx electron . --ui-probe`（读 `App.vue` 的 `window.__uiProbe`） | 面板文本、对话框节点、明暗背景色的快照 |
| 某个元素交互后「没反应」 | `bun scripts/ui-probe.mjs "<表达式>"`（CDP） | 任意表达式的 JSON 结果：class / rect / opacity / 父节点 / 状态变量 |

`scripts/ui-probe.mjs` 会启动 `out/` 产物、连 Chrome DevTools Protocol、在渲染进程里执行你给的表达式，
结束自动关掉它启动的窗口：

```bash
bun run build                                               # 探针读 out/；产物过期它会先告警
bun scripts/ui-probe.mjs --wait-for ".gp-card" "document.querySelectorAll('.gp-card').length"
bun scripts/ui-probe.mjs --file probe.js                   # 表达式写文件里，避免 PowerShell 引号地狱
bun scripts/ui-probe.mjs --keep "..."                      # 保留窗口，之后用 --attach 9333 连同一实例
bun scripts/ui-probe.mjs --hover ".bcl-entry" --wait 700 "document.querySelector('.si-tooltip')?.className"
```

操作口径：① 先把界面点到要测的状态（页签/展开；表达式里也可以点一次只读控件）；② 悬停类问题用
`--hover` 再读浮层；③ 按下表判读，再动代码。

| 探针现象 | 结论 | 改法 |
| --- | --- | --- |
| `rect` 与 `style.top/left` 不一致 | 祖先给 `position: fixed` 建立了包含块（`transform` / `filter` / `contain` / **`content-visibility`** / `will-change`） | 浮层 `Teleport to="body"`（`Tooltip.vue` 已按此修，见「硬性约定 11」） |
| `opacity: 0` 且带 `*-enter-from` | 过渡没走完：窗口被遮挡时 rAF 被节流（先看 `document.visibilityState`） | 不是业务 bug，把窗口切前台再看 |
| 元素压根不存在 | 组件没挂载 / `v-if` 不满足 / 数据没来 | 顺数据链查上游，别改 CSS |
| 元素在但 rect 宽高为 0 | 被裁剪或未布局 | 查祖先 `overflow` / `content-visibility` / `display` |

约束：探针里**不许**做写操作（提交 / 暂存 / 丢弃 / 删除）；`--keep` 起的窗口自己关；临时探针脚本不提交，
要复用的能力就扩 `scripts/ui-probe.mjs`。

实例（2026-12-14）：提交日志的悬停气泡「没反应」。探针读到 `style.top=424` 而 `rect.y=907`、视口高 783 ——
行上的 `content-visibility: auto` 把 fixed 气泡按行偏移到视口外。改 `Tooltip.vue` Teleport 后
`rect == style` 且 `inViewport: true`。

## 目录导航

| 位置 | 职责 |
| --- | --- |
| `src/main/` | 窗口、IPC 注册、数据目录解析、两个自动化门禁的驱动 |
| `src/preload/index.ts` | 桥接对象，**唯一**往全局挂东西的地方 |
| `src/shared/` | 主/渲染共享的常量（IPC 通道名）与类型（`DesktopBridge`、`AppPaths`） |
| `src/renderer/src/host/` | 宿主层：`siyuan` 垫片、Plugin 门面、设置、中文文案表、JSON 槽 |
| `src/renderer/src/features/gitPush/` | 业务主体（manager / composables / components / styles） |
| `src/renderer/src/components/` | 通用组件库 + `kit/`（设计 Token 与默认主题真源） |

两层组件别搞混：`src/renderer/src/components/` 是与业务无关的可复用 UI 件（Dialog / Select /
Tabs 等，可整目录复制到别的 Vue 项目）；`features/gitPush/components/` 是 gitPush 业务组件。
通用件缺了才往 `components/` 加，业务专用的一律放 `features/gitPush/components/`。

别名（`electron.vite.config.ts`、`vitest.config.ts`、`tsconfig.web.json` 三处必须一致）：

`@` → `src/renderer/src` · `@host` → `src/renderer/src/host` · `@shared` → `src/shared` · `siyuan` → `host/siyuanShim.ts`

## 硬性约定

**1. Node 能力必须经 `requireNode` 拿。**
禁止 `import fs from "node:fs"`，也禁止字面量 `require("node:fs")` —— Vite 在浏览器目标下会把
可静态分析的 `require` 替换成垫片，打包后直接抛错（已实测踩过）。统一入口是
`@/utils/nodeModules` 的 `getNodeModules()` / `getNodeProcessModules()` / `getNodeCrypto()` 等，
它们返回 `null` 表示当前环境无此能力，调用方必须处理。

**2. 路径统一走 `@host/appPaths`。**
`getAppPaths()` 返回 `dataRoot / storageDir / settingsFile / indexDir / binDir / backupDir`。
不要在业务代码里自己拼 `userData`，便携版判定在主进程 `paths.ts` 里做。

**3. 扩展 IPC 是四步，不是一步。**
`src/shared/constants.ts` 加通道名 → `src/shared/types.ts` 补 `DesktopBridge` 签名 →
`src/preload/index.ts` 挂到 `bridge` → `src/main/ipc.ts` 实现。
渲染侧只准读 `window.desktop.*`；主进程侧对入参做校验（参考 `openExternal` 的协议白名单）。

**4. 存储按用途分层，别混。**

| 用途 | 方案 | 位置 |
| --- | --- | --- |
| 配置 / 项目列表 / 小结构 | `PluginStorage` / `TypedStorage` | `storage/<key>.json` |
| 行数统计等体量较大的可重算缓存 | 单个 JSON 槽，与插件共用 `LineStatsStore` 内存合并 + 串行写盘实现 | `storage/git-push-line-stats-store.json` |
| 提交索引 | NDJSON 分片，读写封装在 `managers/indexIo.ts` | `git-push-index/` |

敏感字段（AI Key）落盘前必过 `settingsCrypto`，内存保持明文（见 `host/settings.ts`）。

**5. `GitPushManager` 是门面，不是实现。**
领域逻辑放 `managers/*`（`RemoteOps` / `RepoOps` / `WorktreeOps` / `CommitIndex` / `ReportOps` …），
门面只做组合、只读缓存与薄转发。新增能力 = 加一个 manager + 在门面暴露少量方法。
**不要把新逻辑堆回 `GitPushManager.ts`**，它已经 1000+ 行了。

**6. git 写操作必须过 `ProjectWriteLock`。**
本地写与 push/pull 按项目路径串行，否则并发会撞 `index.lock`。只读命令不受此限。

**7. 索引正确性是红线。**
`git-push-index/` 只是缓存，增量扫描结果必须与直接跑 `git log` **逐字段等价** ——
这正是 `managers/*.git.spec.ts` 在断言的东西。任何索引优化都要保住这条。

**8. 只有中文，不再有多语言机制。**
`@host/i18n` 导出 `gitPushI18n` 响应式文案对象，组件通过 props 拿 `i18n`（`i18n.xxx`）。
文案唯一真源是 `i18n/zh_CN.json` 的 `gitPush` 分组；不要新增 `en_US.json`、语言切换或
`setLocale`。注意业务侧存在 `i18n[KEY_META[x].labelKey]` 这类动态取键，清理「未引用键」
前必须核对常量映射，不能只靠字面量搜索判定死键。

**9. 样式与逻辑分离。**
`.vue` 底部的 `<style lang="scss">` 里**不写规则**，只 `@use` 样式文件：

```scss
<style lang="scss">
@use "../../styles/LineStatsPanel.scss";
@use "../../styles/index.scss";   // gitPush 的共享基座（Buttons/Shared/Dialog/Form + 面板根）
</style>
```

真实规则按组件拆在 `features/gitPush/styles/<组件名>.scss`，类名统一 `gp-` 前缀。
新增组件 = 加一个 scss 文件 + 在组件 style 块 `@use` 它，**不需要**改 `styles/index.scss`
（那里只放跨组件共享的东西）。每个 scss 文件首部 `@use "@/variables.scss" as *;`，
颜色一律取 `--b3-*` CSS 变量（`kit/theme.ts` 注入明暗两套），不要硬编码色值。

**10. 设计 Token / 图标的真源在 `components/kit/`。**
`src/_variables.scss`、`src/config/icons.ts` 都只是转发壳，改它们等于白改 ——
见 `components/kit/README.md` 的约束清单。

**11. 卡片内弹窗一律 `Teleport to="body"`，标题栏用自定义 `#header`。**
卡片/面板存在 `overflow: hidden` 与缩放层级，未 Teleport 的遮罩在部分宿主席位下会被裁，
表现就是「窗体顶部缺失 / 贴边 / 像被切掉一半」。新增或改动弹窗必须同时满足：

- 根节点包 `<Teleport to="body">`；`Dialog` 设 `:closable="false"`，在 `#header` 插槽里
  自己排「图标 + 标题 + 关键上下文（路径 / 区间等）+ 关闭按钮」，不要依赖默认标题栏；
- 标题 `flex-shrink: 0`，上下文 `min-width: 0` + `@include text-ellipsis`，长路径不得把标题挤换行；
  - 内容宽度超过 `large` 档 680px 时，用内联 `:style="{ '--si-dialog-width': 'min(Npx, 94vw)' }"`
    覆盖，不要改 `Dialog` 全局档位；
  - 验收时按 400px 窄 Dock 与 100% 宽度各看一次：顶部完整、关闭按钮可见、标题不换行、内容不横向溢出。

  **结构门禁**：`bun run audit:dialogs` 已串进 `bun run typecheck`，用 Vue 模板 AST 检查上述
  Teleport / `:closable="false"` / 自定义 `#header` / header 内关闭按钮。当前已无存量例外，
  不接受白名单豁免；新增或修改弹窗必须一次通过，缺一项即失败。

  参考实现：`CompareDialog.vue`、`RebaseDialog.vue`。

**12. 全局 z-index 一律走 `components/kit/variables.scss` 的 `$z-*` Token。**
真源在 `kit/variables.scss`；业务样式里禁止再写 ≥1000 的数字字面量（局部层见下）。

| Token | 值 | 用途 |
| --- | ---: | --- |
| `$z-local` | 10 | 组件内局部叠层（Badge / Card / Chart） |
| `$z-menu` | 100 | 就地菜单 / 浮层侧栏 / feature popover |
| `$z-dropdown` | 1000 | 表单下拉 / 速度拨盘 |
| `$z-modal` | 10000 | 全屏遮罩 / 模态根（Dialog / Drawer / gitPush overlay-base） |
| `$z-confirm` | 10001 | 二次确认：永远高于发起它的弹窗 |
| `$z-popover` | 10002 | 遮罩之上的非模态浮层（Tooltip / TieredMenu popup / ConfirmPopup） |
| `$z-toast` | 10003 | 全局消息：必须盖过遮罩 |
| `$z-help` | 11000 | 帮助浮层（现有最高） |

- 角色不同的浮层不得共用同一档：二次确认 `$z-confirm` 永远高于发起弹窗；`$z-toast` 盖过遮罩。
- 同级多个 Dialog（同为 `$z-modal`）按 body 下 Teleport 的声明/挂载顺序叠放；**带遮罩的弹窗
  必须 Teleport 到 body** —— `ConfirmDialog`、`Drawer`、自写 `.gp-mask` 也一样，不能因为
  「它只是确认框」就留在卡片里（`BranchManageDialog` 的删除确认曾被同层遮罩盖住）。
- 组件内局部叠层（sticky 表头、角标、图表控件等的 `1/2/10/20/-1`）不在此列，仍就地声明。
- 门禁：`bun run audit:zindex`（已串进 typecheck）扫 ≥1000 的数值字面量；
  `audit:dialogs` 同时检查 `ConfirmDialog` / `Drawer` / 自定义遮罩组件使用点是否 Teleport。

## 代码风格

照现有代码来，别按通用偏好改写：

- 无分号、2 空格缩进、双引号、多行字面量带尾逗号；`strict` 开启，尽量别用 `any`
  （现存的少数几处基本是 `catch` 与第三方类型的兜底，别照抄）。
- 注释写**为什么**，不是写**是什么**；中文注释，允许长注释解释取舍与踩过的坑。
- 每个模块顶部一段 JSDoc 说明职责；对外函数带参数/返回值注释。
- 类型导入用 `import type`，并且**只作类型引用**。这是硬要求：`siyuan` 包在 Node 条件下
  无法被值导入，否则单测加载整条模块图会挂（`utils/pluginStorage.ts` 有说明）。
- 纯函数抽到 `utils/*.ts` 并配同名 `.spec.ts`，组件只做渲染与编排。

## 优化旧代码：分三轮，每轮先交「改了什么」（2026-12-14 起）

对已有代码做「优化 / 重构 / 清理」时，**禁止一次性丢一整段重写后的代码**。按三轮推进，
每轮结束先说明「改了什么、为什么改、可能带来什么风险」，可逐项复核后再进下一轮：

1. **第一轮 · 清理冗余**：删无用代码（死分支、没人调的函数、只为「以后可能用」留的壳）、
   重复逻辑、调试输出（`console.log` / `debugger` / 临时计时）、过期注释（与代码不符的说明、
   注释掉的旧实现）。这一轮**不改行为**，只减面积。
2. **第二轮 · 结构优化**：拆过长函数（按职责切，不按行数切）、提取公共逻辑（重复两处以上才抽，
   抽到 `utils/*.ts` 并配 `.spec.ts`）、统一命名与返回值形态（同类函数只有一种返回约定：
   抛错或 `{ ok, data }`，别一半一半）。这一轮可以改内部结构，**对外接口与行为保持不变**。
3. **第三轮 · 规范对齐**：按本文件「代码风格」「硬性约定」过一遍——格式（无分号 / 2 空格 / 双引号 /
   尾逗号）、日志（该留的留、该降级的降级、不打印路径以外的敏感字段）、异常处理（`catch` 是兜底
   不是吞错，该抛就抛，`try/finally` 别丢写锁释放）、接口设计（参数与返回值可读、不新增
   「以后可能用」的可选参数）、文档（模块顶部 JSDoc、对外函数带参数/返回值说明、注释写为什么）。

硬性要求：

- **三轮分开成批**，不要混在一次提交里；每轮跑该改动面对应的最小门禁（见「验证分级」：
  `bun run typecheck` + 目标 spec），回复里写明实际执行的命令与路径，不得用「测试全绿」概括没跑的全量。
- 每轮说明必须分三段：**改了什么**（文件 + 行为）、**为什么改**（说不清理由就不是优化，只是变样）、
  **可能带来什么风险**（性能、边界、调用方、跨仓契约）。缺「风险」一段视为不合格。
- 重构**不得顺手改语义**：文案、样式数值、导出格式、索引口径、写锁粒度一律不动；涉及「血缘 /
  跨仓数据契约 / 主进程」的，先按本文对应章节提问，不要借重构夹带。
- 改不动的地方写明放弃理由，留在报告里，不要为了凑整洁强行改。

## 测试

- 单测与源码同目录，命名 `*.spec.ts`，跑在 Node 环境（无 DOM，无 Electron）。
- 需要真实 git 的用例命名 `*.git.spec.ts`，自己建临时仓库，并**隔离全局 git 配置**
  （`GIT_CONFIG_GLOBAL` 等，见 `incrementalScan.git.spec.ts`），否则结果随开发机而变。
- `vitest.setup.ts` 给 Node 环境补了 `globalThis.nodeRequire`，所以测试里也能走
  `@/utils/nodeModules` 那条路。
- 主进程（`src/main`）目前无单测，靠 `smoke:app` / `gate:it` 兜。

## 常见改动路线

| 想做的事 | 改哪里 |
| --- | --- |
| 加一个 Git 操作 | `managers/` 内实现 → 写操作包 `writeLock` → 门面转发 → composable 调 → 组件渲染 |
| 加一个统计视图 | `reportMetrics/` 算 → `ReportOps` 出数据 → `components/...Section.vue` + `styles/*.scss` |
| 加 gitPush 业务设置 | `components/common/SettingsDialog.vue` + `common/settings/*` 分区，数据走 `manager.storage` |
| 加应用级设置（主题 / AI Key） | `host/settings.ts` 的 `AppSettings` + `DEFAULT_SETTINGS`；只提供中文界面，不再有 `locale` 字段。注意 `gitPath` / `javaPath` 只是预留字段，**尚未接线**（git 固定从 PATH 调 `"git"`，java 走 `BfgPrefs`） |
| 加主进程能力 | 见「硬性约定 3」四步 |
| 换主题色 | `components/kit/theme.ts` 的 `LIGHT_VARS` / `DARK_VARS`，或全局覆盖 `--b3-theme-*` |

## 容易踩的坑

- 改完渲染侧代码忘了 `bun run typecheck`，`vue-tsc` 才查模板里的 props 不匹配。
- `smoke:app` / `gate:it` 读的是 `out/`，不先 `bun run build` 跑的是旧代码。
- 新增公共组件忘了 `import "./kit/theme"` 副作用，样式在无宿主注入时全裸。
- 往 `src/_variables.scss` 加 Token —— 那是转发壳，加在 `kit/variables.scss`。
- 在渲染进程 `import` 远程资源或 `file://` 之外的页面，会被 CSP 与导航拦截挡掉。
- 卡片内新增弹窗忘了 `Teleport to="body"` 或用默认标题栏 —— 顶部会被裁/贴边，见「硬性约定 11」。
- `content-visibility: auto` / `transform` / `filter` / `contain` 会给 `position: fixed` 子元素建立**包含块**，
  浮层坐标被整体偏移（实测气泡被按行偏移到视口外，表现为「悬停没反应」）—— 悬浮层一律 `Teleport to="body"`。
- 改了代码却对着旧 `out/` 测：「界面毫无变化」不等于改动没生效。`bun run start` / `bun run dev` 才是新代码，
  `bun scripts/ui-probe.mjs` 会在产物落后于 `src/` 时先告警。
- 手改 `out/` 或 `release/` 里的东西 —— 都是构建产物（已 gitignore），改了下次构建就没了。
