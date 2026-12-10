# GitDesk + 思源插件 gitPush 生态替代 / 性能 / 冗余审查

> 审查日期：2026-12-09（2026-12-10 收口归档）
> 审查对象：
> - 桌面端：`E:\programDevelopment\desktop\GitDesk`（`src/renderer/src/features/gitPush`、`src/renderer/src/utils`、构建配置）
> - 插件端：`E:\programDevelopment\plugin\siyuanPluginVueSN`（`src/features/gitPush`、`src/utils`、`vite.config.ts`）
> 审查方式：静态阅读 + 产物按包拆分 + 调用链盘点 + GitHub/npm 生态核验
> 结论状态：**已落地 4 项低风险改动（第 4 项为 2026-12-10 追加的 chart.js 异步化）；其余为保留/评估/后续工单。**
> 归档说明：审查本身已收口（4 项落地改动均验证通过，见 §4、§8）。§9 剩余工单（P2 大 diff 前缀解析、P3 gitleaks / safeStorage / 大文件拆域 / `escapeHtml` 去重）**未实施**，后续需要时另开工单，不在本文档内推进。

## 1. 结论摘要

**不建议做“整体换生态”。** GitDesk 的自研部分大多与领域强耦合（hunk 暂存、BFG 清理、双池 git 执行器、查询单飞、跨仓存储契约），换成通用库的收益小于风险。真正值得做的只有三类：

1. **生态用法修正（两侧同步）**：`highlight.js` 现为整包引入 193 种语言，改用官方推荐的 `highlight.js/lib/common`（36 种常用语言）。桌面端这一项原本占 renderer 产物 1,263 KB / 4.82 MB（26%）。
2. **桌面构建修正（仅桌面）**：`electron-vite` 6 默认给 renderer 设 `minify: false`，生产包是未压缩的 4.82 MB JS + 805 KB CSS；开启 Vite/Oxc 压缩后降为 **1.78 MB JS + 325 KB CSS**。插件端 `vite.config.ts` 已是 `minify: !isWatch`，**不要同步这一项**。
3. **共享语义去重（两侧同步）**：`reportChart.ts` 与 `htmlReport/svgCharts.ts` 各自实现蜡烛图涨跌/配色/工作时间语义；抽出 `reportMetrics/candles.ts` 后两侧共用，两个消费文件保持字节一致。

2026-12-10 在本轮基础上追加落地第四项（仅桌面）：**统计中心面板按需加载**，chart.js 移出首屏 chunk（首屏入口 JS -44.4%），见 §4.4。

**明确不替换**：`simple-git` / `dugite` / libgit2、`parse-diff` / `diff2html` / `jsdiff`、`@gitgraph/js`、`electron-store`、`@tanstack/vue-query`、`vue-virtual-scroller`、`dayjs` / `date-fns`、`git-url-parse` / `hosted-git-info`、`p-limit` / `async-mutex`、`chokidar`。
**只评估不落地**：`@git-diff-view/vue`、`gitleaks`、Electron `safeStorage`。

## 2. 双仓基线

| 项 | 桌面 GitDesk | 插件 `siyuanPluginVueSN` |
| --- | --- | --- |
| renderer 产物（审查前） | 4.82 MB JS + 805 KB CSS | `dist/index.js` 12.49 MB（11.91 MiB）+ `index.css` 1.83 MB（2026-11-02 旧产物，仅参考） |
| 构建压缩 | `electron-vite` 默认 `minify: false`（`node_modules/electron-vite/dist/chunks/lib-DoUt4oMD.js:595`） | `vite.config.ts`：`minify: !isWatch`，生产已压缩 |
| highlight.js 入口 | `src/renderer/src/utils/mdRenderer.ts:10` 整包 import | `src/utils/mdRenderer.ts:10` 整包 import |
| mdRenderer 差异 | 无 `clearRendererCache` | 多一个 `clearRendererCache`（HMR / onunload），其余逐行一致 |
| mdRenderer 测试 | 审查前无 | `src/utils/mdRenderer.spec.ts` 仅 5 条消毒用例 |
| gitPush 规模 | 501 文件 / 97,821 行 | 482 文件 / 94,079 行 |
| 大文件 | `GitPushManager.ts` 1,662 / `RemoteOps.ts` 1,559 / `index.vue` 2,182 / `CleanWizardDialog.vue` 1,280 | 1,712 / 1,559 / 2,212 / 1,279 |
| 两侧共享文件 | `reportChart.ts`、`htmlReport/svgCharts.ts`、`utils/diffText.ts`、`components/common/DiffLines.vue`、`reportMetrics/*`、`types/report.ts`、`utils/analysis.ts` 字节一致 | 同上 |
| 已分叉文件 | `DiffFileSection.vue` 桌面 761 / 插件 619；`mdRenderer.ts` 仅多缓存清理；`GitPushManager.ts` / `index.vue` 结构不同 | 同上 |
| 构建权限 | AI 可 `pnpm build` / `smoke:app` / `gate:it` | **AI 禁止 `pnpm vite build` / `pnpm lint`**；只可 `pnpm typecheck` / `pnpm test`，构建交用户 |

> 当前 `release/win-unpacked/resources/app.asar` 是 2026-11-11 的旧产物（文件 50.7 MB，asar 内容 47.8 MiB，含 35.1 MiB `node_modules`），**不作为基线**；需要重新 `pnpm build:win` 后才可评估安装包体积。

## 3. 生态替代矩阵

| 候选 | 桌面现状 | 插件现状 | 生态替代 | 结论 |
| --- | --- | --- | --- | --- |
| Markdown 高亮 | 整包 hljs，193 语言 | 同一文件整包 hljs | `highlight.js/lib/common`（36 语言） | **两侧替换（已落地）** |
| 生产压缩 | renderer 未压缩 | 生产已压缩 | Vite/Oxc | **仅桌面启用（已落地）** |
| git 子进程 | `GitExecutor` 双池、abort、超时、stdin 流式、进度 | 同一体系 | [simple-git](https://github.com/steveukx/git-js) / [dugite](https://github.com/desktop/dugite) / libgit2 | **保留**：拿不到同等进度/取消/超时控制；换 libgit2 会丢 rebase/fast-import/BFG 语义 |
| diff 解析与渲染 | 行 id 与 hunk 暂存、`patchModel` 对齐 | 同一 `diffText.ts` / `DiffLines.vue` | [parse-diff](https://github.com/sergeyt/parse-diff) / [diff2html](https://github.com/rtfpessoa/diff2html) / [@git-diff-view/vue](https://github.com/mrwangjusttodo/git-diff-view) | **保留**：行 id / 原始 patch 是 staging 契约；插件已有 `vue-diff`，但用于 AI 内容对比，不适合 gitPush 行级暂存 |
| 提交图 | `graphLanes` 纯函数 + SVG | 同一实现 | `@gitgraph/js` | **保留**：分页、lane 截断、点击热区都自控 |
| 敏感信息扫描 | 17 条规则 + BFG 替换规则 + 流式进度 | 同一体系 | [gitleaks](https://github.com/gitleaks/gitleaks) / [secretlint](https://www.npmjs.com/package/secretlint) | **保留；gitleaks 只评估**：secretlint 掩码输出拿不到 BFG 需要的原值；gitleaks 要带二进制、丢流式进度 |
| 配置加密 | 内置密钥 AES-GCM + PBKDF2 | 同源 `settingsCrypto` | [Electron safeStorage](https://www.electronjs.org/docs/latest/api/safe-storage) | **桌面保留**：便携版跨机器复制后 DPAPI 密文不可解；插件无 Electron 主进程，不适用 |
| JSON 存储 | `TypedStorage` + 宿主槽 | `TypedStorage` + 思源槽 | [electron-store](https://github.com/sindresorhus/electron-store) | **保留**：与插件共用契约，换库破坏跨仓一致 |
| 查询调度 | 单飞、新鲜度、脏域、双池 | 同源 | [TanStack Query](https://tanstack.com/query) | **保留**：领域失效信号（gitdir watcher/ref/index）比通用 query key 更细 |
| 列表 | `usePagedList` + 500/200 上限 | 同源 | [vue-virtual-scroller](https://github.com/Akryum/vue-virtual-scroller) | **保留**：当前 DOM 量可控；diff 变高虚拟化成本高 |
| 日期/格式化 | `format.ts` 40 行，中文文案 | `format.ts` 78 行 | [dayjs](https://day.js.org/) / [date-fns](https://date-fns.org/) | **保留**：现有代码更小，且相对时间是 i18n 驱动 |
| URL 解析 | 自写归一化，覆盖 Gitee/CNB | 同源 | [git-url-parse](https://github.com/IonicaBizau/git-url-parse) / [hosted-git-info](https://github.com/npm/hosted-git-info) | **保留**：库不覆盖 Gitee/CNB，替换后仍要补平台分支 |
| 并发/写锁 | `semaphore` / `ProjectWriteLock` | 同源 | [p-limit](https://github.com/sindresorhus/p-limit) / async-mutex | **保留**：按项目路径串行不是通用库默认语义 |
| 目录监听 | `fs.watch` + 事件分类 + 退避 | 同源 | [chokidar](https://github.com/paulmillr/chokidar) | **保留**：Windows 递归 `fs.watch` 已够用，chokidar 增加依赖与事件量 |
| 图标 | 已做 iconify 子集 | 已有 `iconifySetup.ts` | `@iconify/vue` | **两侧已优化，保持** |
| 图表 | chart.js + 静态 SVG | 同源字节一致 | echarts / chartjs-node-canvas | **保留**：导出必须离线自包含；只抽公共蜡烛语义 |
| AI 客户端 | 多 provider + 流式 + 搜索 RAG | 同源（插件版 `aiApi` 更早） | OpenAI/Anthropic SDK | **保留**：国内 provider 兼容更直接 |

## 4. 已落地改动

### 4.1 两侧：highlight.js 改按需子集

**文件**
- 桌面：`src/renderer/src/utils/mdRenderer.ts`
- 插件：`src/utils/mdRenderer.ts`

**改动**：`import hljs from "highlight.js"` → `import hljs from "highlight.js/lib/common"`。

**依据**：highlight.js 官方文档明确说明“默认导入会加载全部 193 种语言，只使用少数语言时应按需导入”，否则会显著增大 bundle（<https://highlightjs.org/>）。`lib/common` 注册 36 种常用语言（xml/bash/c/cpp/csharp/css/markdown/diff/ruby/go/graphql/ini/java/javascript/json/kotlin/less/lua/makefile/perl/objectivec/php/php-template/plaintext/python/python-repl/r/rust/scss/shell/sql/swift/yaml/typescript/vbnet/wasm），源码合计约 291 KB；整包语言目录 386 个文件、约 1.5 MB。

**行为边界**：
- 未知语言继续走 `hljs.getLanguage` 判断并回退 `escapeHtml`；`ts` / `tsx` / `js` / `jsx` / `sh` / `yml` / `html` 等别名由 hljs 自带。
- `dockerfile`、`powershell`、`toml`、`vue` 等不在 `common` 中，代码块会退化为无高亮的转义文本（仍可读）；后续需要时再单独注册。
- `highlightCode` / `parseMarkdown` / `sanitizeHtml` 签名与行为不变。

**测试**：
- 桌面新增 `src/renderer/src/utils/mdRenderer.spec.ts`（31 例，含语言子集、别名、未知语言回退、Markdown 围栏、inline style、消毒）。
- 插件将 `src/utils/mdRenderer.spec.ts` 扩展到同一份 31 例；两侧测试文件字节一致。

### 4.2 仅桌面：renderer 生产压缩

**文件**：`electron.vite.config.ts`

```ts
renderer: {
  build: {
    minify: true, // electron-vite 6 默认 false；Vite 8 用 Oxc
  },
}
```

**效果（实测）**：

| 产物 | 改动前 | 改动后 | 变化 |
| --- | --- | --- | --- |
| `out/renderer/assets/*.js` | 5,055,119 B（4.82 MB） | 1,868,700 B（1.78 MB） | **-63%** |
| `out/renderer/assets/*.css` | 804,721 B（805 KB） | 332,360 B（325 KB） | **-60%** |
| `out/main/index.js` | 18.52 KB | 18.52 KB | 不变 |
| `out/preload/index.js` | 1.04 KB | 1.04 KB | 不变 |

**为什么不在插件同步**：插件 `vite.config.ts` 已经是 `minify: !isWatch`，生产构建本来就压缩；重复加 `build.minify` 只会制造无意义分叉。插件 `dist` 是 2026-11-02 旧产物，需用户手动 `pnpm build` 后重新记录体积。

**风险**：生产堆栈可读性下降；dev 模式不受影响；无 `eval`/动态类名依赖，`smoke:app` / `gate:it` 已通过。

### 4.3 两侧：抽取蜡烛图公共语义

**新增**
- 桌面：`src/renderer/src/features/gitPush/reportMetrics/candles.ts` + `candles.spec.ts`
- 插件：`src/features/gitPush/reportMetrics/candles.ts` + `candles.spec.ts`（与桌面字节一致）

**改动**
- `reportChart.ts`：删除本地 `trendOf` / `colorOf` / `bodyRange`，改用 `candleTrend` / `candleColor` / `candleBodyRange`。
- `htmlReport/svgCharts.ts`：涨跌配色改用 `candleColor`，工作时间区改用 `WORK_START_HOUR` / `WORK_END_HOUR`。
- 导出的 SVG 视觉不变：SVG 仍用自己的像素级最小实体高度，只共享语义与配色。

**同步结果**：`reportChart.ts`、`htmlReport/svgCharts.ts`、`reportMetrics/candles.ts`、`reportMetrics/candles.spec.ts` 两侧**哈希一致**；`candles.spec.ts` 8 例在两侧全绿。

### 4.4 仅桌面：统计中心面板按需加载（2026-12-10，P2 工单提前落地）

**文件**：`src/renderer/src/features/gitPush/index.vue`

**改动**：`StatsPanel` / `CommitAnalysisPanel` / `CodeReportPanel` 由静态导入改为 `defineAsyncComponent`（`delay: 150`，加载期渲染 `i18n.loading` 骨架，复用既有 `.gp-loading` 样式，不新增 scss）。首屏（列表视图）不再包含 chart.js 与三棵面板组件树。

**实测（`pnpm build`）**：

| 项 | 改动前 | 改动后 | 变化 |
| --- | --- | --- | --- |
| 首屏入口 chunk | 1,886,932 B（单文件） | 1,049,282 B | **-44.4%** |
| 首屏实际加载 JS（入口 + modulepreload） | 1,886,932 B | 1,613,847 B（入口 + `OpPipeline` + `candles` + runtime） | **-14.5%** |
| 延迟加载 chunk | — | `StatsView` 12,274 / `CommitAnalysis` 62,729 / `CodeReport` 33,776 / `RhythmSection` 171,693 B | 合计 280,472 B 移出首屏 |
| 首屏实际加载 CSS | 332,360 B | 287,499 B | **-13.5%** |

chart.js 位于 `RhythmSection` chunk（`chartArea` 标记只在该 chunk）；入口 chunk 已不含 `gps-panel` / `gpa-panel` / `gpr-panel` / `chartArea` 任一标记，即三块面板代码确实不在首屏包内。

**行为**：首次切到「项目状态 / 提交分析 / 代码报告」时才拉对应 chunk；本地 chunk 读取通常快于 150ms，因此多数切换不闪骨架，慢盘时才显示「加载中...」。切回列表不卸载已加载模块（浏览器模块缓存），再次切换不再请求。

**仅桌面**：`index.vue` 属 AGENTS 已声明分叉文件（桌面与插件各自演进），本次不改插件侧。

**验证**：`pnpm typecheck` 绿；`pnpm build` 绿；`pnpm smoke:app` `ok: true`；`pnpm gate:it` 14 步全 `ok`；另用 CDP 连真实 Electron 窗口依次点「统计 → 提交分析 → 代码报告 → 列表视图」，三块面板均挂载、加载骨架消失、无异常（证明 `file://` 下动态 import 可用）。

## 5. 性能热点（已记录，未改）

### 5.1 大 diff 全文解析

`DiffFileSection.vue:518` 的 `allLines` 对 `props.diffText` 做整篇 `parseDiffLines`，`:532` 只 `slice(0, lineCap)` 渲染前 200 行。也就是说，打开一个 10 MB 补丁时，仍会为全部行建对象，只为显示前 200 行。`:507-508` 已对超大 diff 关闭词级高亮/自动折叠，但解析本身仍是 O(n)。

- 现状：可接受（有 200 行渲染上限 + 2000 行自动折叠 + 3000 行关闭词级高亮）。
- 后续：可做“流式/前缀解析 + 独立总数扫描”，但必须保持 `patchLineId` 与 `patchModel` 对齐、`onlyChanges` 过滤语义不变；属于独立工单，不与本次替换混做。
- 插件 `DiffFileSection.vue` 已分叉（761 vs 619 行），任何改动需要两份补丁。

### 5.2 chart.js 首屏加载

`index.vue` 原先静态导入 `StatsPanel` / `CommitAnalysisPanel` / `CodeReportPanel`，chart.js（压缩前 310 KB）在首屏 chunk 里。2026-12-10 已按本工单实测并落地：三块面板改 `defineAsyncComponent`，chart.js 移入 `RhythmSection` 懒加载 chunk，首屏入口 JS 下降 44.4%、首屏实际加载 JS 下降 14.5%（数据与验证见 §4.4）。

### 5.3 巨型文件

| 文件 | 桌面 | 插件 | 说明 |
| --- | --- | --- | --- |
| `GitPushManager.ts` | 1,662 行 / 186 个方法 | 1,712 行 | 门面膨胀；按域拆分（项目/远程/工作区/清理）能降单文件复杂度，但调用面广、跨仓同步成本高 |
| `RemoteOps.ts` | 1,559 行 | 1,559 行 | 推送/拉取/预检/ahead-behind/远程提交混在一起；可拆 `PushPreflightOps` |
| `index.vue` | 2,182 行 | 2,212 行 | 编排层；可按视图拆子组件 |
| `CleanWizardDialog.vue` | 1,280 行 | 1,279 行 | 向导步骤可拆子组件 |

这些是**结构性复杂度**，换库解决不了；本次不拆，避免把“审查”变成高风险重构。

### 5.4 陈旧产物

- 桌面 `release/win-unpacked/resources/app.asar`：文件 50.7 MB（asar 内容 47.8 MiB，2026-11-11），含 35.1 MiB `node_modules`；当前 `files` 配置只打包 `out/**/*` 与 `package.json`，重打包后会显著缩小。
- 插件 `dist/index.js`：12.49 MB（11.91 MiB，2026-11-02），需用户重新 `pnpm build` 后再评估。

## 6. 冗余与复杂度

- **已消除**：蜡烛图涨跌/配色/工作时间语义在 `reportChart.ts` 与 `htmlReport/svgCharts.ts` 各写一份；现统一到 `reportMetrics/candles.ts`，两侧字节一致。
- **仍存在（低价值）**：`htmlReport/format.ts` 的 `escapeHtml` 与 `utils/stringUtils.ts` 的 `escapeHtml` 重复。前者刻意不经过 `../utils` 桶（避免拉入运行时 siyuan 依赖），可改为直连 `@/utils/stringUtils`，但收益仅 7 行，暂不动。
- **设计性重复**：页面 chart.js 与导出 HTML 的静态 SVG 是两套渲染器，但共享 `reportMetrics` 聚合与 `candles` 语义；这是“离线自包含导出”的必要成本，不建议合并成一套。
- **门面转发**：`GitPushManager` 的 186 个方法大多是薄转发，符合 AGENTS 的“门面只做组合”约定；问题是数量而非重复，拆域比换库更合适。

## 7. 双仓同步矩阵

| 文件 | 桌面 | 插件 | 改后状态 | 后续动作 |
| --- | --- | --- | --- | --- |
| `utils/mdRenderer.ts` | 已改 import | 已改 import | 仅 `clearRendererCache` 差异 | 下轮对账只允许这一处差异 |
| `utils/mdRenderer.spec.ts` | 新增 31 例 | 扩展为 31 例 | **字节一致** | 直接对拷 |
| `reportChart.ts` | 已改 | 已改 | **字节一致** | 直接对拷 |
| `htmlReport/svgCharts.ts` | 已改 | 已改 | **字节一致** | 直接对拷 |
| `reportMetrics/candles.ts` | 新增 | 新增 | **字节一致** | 直接对拷 |
| `reportMetrics/candles.spec.ts` | 新增 | 新增 | **字节一致** | 直接对拷 |
| `electron.vite.config.ts` | 已改 minify | 不存在 | 仅桌面 | **不向插件同步** |
| `DiffFileSection.vue` | 未动 | 未动 | 已分叉（761 / 619） | 后续大 diff 优化需两份补丁 |
| `GitPushManager.ts` / `index.vue` | 未动 / 已改（§4.4 面板异步化） | 未动 | 已分叉（1,662 / 1,712、2,182 / 2,212）；`index.vue` 属已声明分叉文件 | 插件侧是否跟进异步化另行确认 |
| `vite.config.ts` | 不存在 | `minify: !isWatch` | 仅插件 | **不向桌面同步** |

**同步原则（本次执行口径）**：
- 纯逻辑/共享样式：两侧同改，改完用哈希核对。
- 宿主/构建适配：各自保留，不反向搬运。
- 分叉文件（`DiffFileSection.vue`、`GitPushManager.ts`、`index.vue`）：本轮不碰，避免把桌面端结构带进插件。
- 插件构建与 lint 由用户执行；AI 只跑 `pnpm typecheck` / 定向 `pnpm test`。

## 8. 验证记录

### 桌面

| 命令 | 范围 | 结果 |
| --- | --- | --- |
| `pnpm typecheck` | tsc(node) + vue-tsc(web) | 通过 |
| `npx vitest run src/renderer/src/utils/mdRenderer.spec.ts src/renderer/src/features/gitPush/reportMetrics/candles.spec.ts` | 2 文件 / 39 例 | 全绿 |
| `npx vitest run src/renderer/src/features/gitPush/reportChartColors.spec.ts` | 1 文件 / 8 例 | 全绿 |
| `pnpm build` | main/preload/renderer | 通过；产物 1.78 MB JS + 325 KB CSS |
| `pnpm smoke:app` | preload 桥接 + Node 能力 + 面板渲染 | 通过（`ok: true`） |
| `pnpm gate:it` | 加项目→暂存→diff→提交→历史→Stash→切分支→行数→索引 | 通过（`ok: true`，14 步） |

2026-12-10 面板异步化（§4.4）复跑：

| 命令 | 范围 | 结果 |
| --- | --- | --- |
| `pnpm typecheck` | tsc(node) + vue-tsc(web) | 通过 |
| `pnpm build` | main/preload/renderer | 通过；首屏入口 1,049,282 B，懒加载 4 个 chunk（合计 280,472 B） |
| `pnpm smoke:app` | preload 桥接 + Node 能力 + 面板渲染 | 通过（`ok: true`） |
| `pnpm gate:it` | 与上表同链路 | 通过（`ok: true`，14 步） |
| CDP 运行时探针（一次性脚本，未入库） | 真实 Electron 窗口：统计 → 提交分析 → 代码报告 → 列表 | 三面板均挂载、加载骨架消失、无异常；证明 `file://` 下动态 import 正常 |

### 插件

| 命令 | 范围 | 结果 |
| --- | --- | --- |
| `pnpm typecheck` | vue-tsc | 通过 |
| `npx vitest run src/utils/mdRenderer.spec.ts src/features/gitPush/reportMetrics/candles.spec.ts` | 2 文件 / 39 例 | 全绿 |
| `npx vitest run src/features/gitPush/reportChartColors.spec.ts` | 1 文件 / 8 例 | 全绿 |
| `pnpm build` | — | **未执行**（按 `AGENTS_BUILD.md` 交用户） |
| `pnpm lint` | — | **未执行**（交用户） |

**未跑全量**：桌面 `pnpm test` 与插件 `pnpm test` 均未执行。按两份 AGENTS，`utils/` 公共层与构建配置的全量测试须用户点名；本次只跑定向用例，交付说明同样注明。

## 9. 后续工单

> 2026-12-10 补充：§5.1 提到的「行内词级高亮」已单独成计划并实施（换成 diff-match-patch 字符级差分，见 `docs/completed/GITDESK-REPLACEMENT-PLAN-DMP-PMAP-2026-12-09.md`）。这只影响行内分段，**整篇解析仍是 O(n)**，下表工单不变。

| 优先级 | 工单 | 落点 | 验收 |
| --- | --- | --- | --- |
| P2 | 大 diff 前缀/流式解析 | `DiffFileSection.vue` + `diffText.ts`（两侧） | 10 MB 补丁首屏解析时间下降；`patchLineId` 与 staging 用例不回归 |
| P2 | ~~chart.js 异步化~~（**已完成 2026-12-10，仅桌面，见 §4.4**） | `index.vue` 对统计/报告面板 `defineAsyncComponent` | 首屏 chunk 去掉 chart.js；切换面板有 loading 态 |
| P3 | gitleaks 评估 | `SecretScanOps` / `secretRules` | 决策备忘：二进制体积、JSON 报告、进度、BFG 原值映射四项过才换 |
| P3 | safeStorage 决策 | `settingsCrypto` / IPC | 明确便携跨机是否必须；若必须，保留应用层加密 |
| P3 | 大文件拆域 | `GitPushManager` / `RemoteOps` / `index.vue` | 单文件 ≤ 800 行；调用面与测试同步 |
| P3 | `escapeHtml` 去重 | `htmlReport/format.ts` | 删除重复实现，报告导出用例不回归 |

## 10. 假设与边界

1. 本次只审查 `features/gitPush` 与它使用的共享 `utils` / `styles`，没有逐项审查插件的其他 24+ 功能（`video`、`htmlViewer`、`s3Backup` 等）。
2. 插件 `dist/` 与桌面 `release/` 都是旧产物，体积数字只用于说明“需要重打包”，不作为精确前后对比。
3. `highlight.js/lib/common` 不含 `dockerfile` / `powershell` / `toml` / `vue`；这些代码块会退化为无高亮的转义文本，属可接受降级，后续按需追加。
4. 压缩只影响生产构建，dev 模式仍可读；生产堆栈可读性下降是发布构建的常规取舍。
5. 本次不改 git 行为、索引/写锁/统计口径、项目导入导出契约，因此没有额外的 git 语义回归。
6. 插件侧改动仅限本报告列出的 6 个文件；其余插件文件未动。跨仓同步仍遵循“逐次同意、先 diff 后改”的约定。