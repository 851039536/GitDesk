# 仓库清理：复扫误报修复 + 大文件批量清理 计划

> 日期：2026-12-05
> 状态：**两侧已实施（2026-12-05）**；插件侧仓库路径 `E:\demo\plugin\siyuanPluginVueSN`
> 范围：桌面端 `features/gitPush` 的仓库清理视图（大文件体检 / 敏感信息扫描 / BFG 向导）；插件侧同步清单见第 7 节
> 关联位置：`utils/secretRules.ts`、`utils/repoClean.ts`、`types/meta.ts`、
> `components/RepoCleanPanel/{LargeBlobSection,index,CleanWizardDialog}.vue`、
> `styles/RepoCleanPanel.scss`、`i18n/zh_CN.json`
> 说明：本文不记录任何数据库口令明文，只保留清理后已被替换的占位符形态。

## 1. 结论速览

- **问题 1（清理后复扫仍显示风险）**：不是清理没生效。界面上那条 `pwd=***R…D***` 的命中，原文就是 BFG 自己写进历史的替换标记 `***REMOVED***`；通用口令规则 `genericCredential` 把它当成新口令又报了一次，而占位符过滤器只认「整值都是星号」，不认这种标记。→ 修 `isPlaceholderValue` 即可根治，属于**误报**。
  同时要能区分两类**真**风险：最新提交里仍留明文（BFG 默认保护 HEAD）、以及远程跟踪引用仍指向旧历史（`git log --all` 会扫到）。
- **问题 2（大文件列表多选一起清）**：可行，且不需要新机制。列表加复选框 + 全选 + 一个「清理所选」入口，复用现有 `--delete-files` 计划链路；单行删除、BFG 保护 HEAD、按文件名匹配的既有语义全部不变。

## 2. 问题 1：根因与证据链

### 2.1 现象

清理历史后重新扫描敏感信息，仍出现一条风险，取值形态为：

```
server=<内网地址>;port=3306;database=<库名>;uid=<账号>;pwd=***R…D***;character set=utf8;
```

看起来像"密码还在"，但 `pwd=` 后面的值已经不是原口令。

### 2.2 证据链（可自行复核）

1. 脱敏函数 `maskSecret()`（`utils/secretRules.ts:379-386`）的普通值口径是「首 4 字符 + `…` + 尾 4 字符」。
2. 对 BFG 写入的替换标记 `***REMOVED***`（13 字符）计算：首 4 = `***R`，尾 4 = `D***`，结果正好是 `***R…D***`，与界面显示逐字一致。
3. 因此该命中的 `raw` 就是 `***REMOVED***`——`buildReplaceRule()`（`utils/secretRules.ts:552-565`）固定把它写进 `--replace-text` 规则（`原文==>***REMOVED***`），BFG 执行后历史里就只剩这个占位符。
4. 为什么没被过滤：`genericCredential` 规则（`utils/secretRules.ts:236`）匹配 `\b(pwd|password|...)\b\s*[:=]\s*["']?([^\s"',;]{6,200})`，`***REMOVED***` 长度 13、不含空白/引号/逗号/分号，正常入组；而 `PLACEHOLDER_EXACT_RE`（`utils/secretRules.ts:307-308`）的星号分支是 `^\*{3,}$`（整值锚定），`***REMOVED***` 不命中 → 被当作真实口令。
5. 后果有两个：
   - 每轮清理后再扫，历史里的 `***REMOVED***` 必然被再报一次，用户无法通过「清理 → 复扫」收敛；
   - 再点「加入清理计划」会生成 `***REMOVED***==>***REMOVED***` 的自替换规则，白跑一轮 BFG（`buildReplaceRule` 不判占位符）。

### 2.3 两类「真风险」如何与误报区分

复扫结果里若还有风险，用脱敏值与标签判定性质：

| 界面特征 | 含义 | 处置 |
| --- | --- | --- |
| masked 是「明文首 4 + … + 明文尾 4」，并带「仍在 HEAD」 | HEAD 最新提交仍含明文。BFG 默认保护 HEAD（`RepoCleanOps.cleanRepo` 未传 `--no-blob-protection`，见 `managers/RepoCleanOps.ts:292-297` 注释与 `findPlanResidueInHead`） | 先在工作区改掉明文并提交，再跑一次清理 |
| 带「远程引用」标签，或清理后远端未强推 | `SecretScanOps` 用 `git log --all -p` 扫全引用，`refs/remotes/*` 仍指向旧历史时会扫到明文 | 强推全部平台 + 收尾（`fetch --prune`），或删除对应远程分支 |
| 空仓库 / 范围截断 / 命中上限提示 | 口径问题，不是泄露 | 按提示换范围或先处理已有命中 |

### 2.4 正确的清理顺序（两种都行，但轮次不同）

- **A（推荐）**：改工作区文件去掉明文 → 提交 → 跑 BFG。此时 HEAD 已干净，BFG 能一次清掉全部旧提交。
- **B（先跑了 BFG）**：BFG → 改文件 → 提交 → **再跑一次 BFG**。因为第一次的 HEAD 提交含有明文、被 BFG 保护而原样保留；改完提交后它变成普通历史，才能在第二轮被重写。

## 3. 目标与非目标

### 目标

- 复扫不再把清理工具写入的脱敏标记当作新泄露，扫描结果能收敛到「未发现」。
- 大文件列表支持多选，一次把多个文件交给同一个清理计划，减少「一个一个点」的往返。
- 单行删除、按文件名匹配、HEAD 不可清、bundle 备份等既有语义完全不变。
- 两侧（桌面端 / 思源插件）保持一致：共享文件同改，宿主差异各自保留。

### 非目标（本次不做）

- 不改扫描范围（仍是 `git log --all`），不新增 `--no-blob-protection` 之类的危险开关。
- 不改 BFG 的 HEAD 保护语义，不替用户自动提交。
- 不动项目配置导入/导出的数据契约（`projectTransfer` 与本改动无关）。
- 不引入 UI 自动化测试设施（仓库测试跑在 Node 环境、无 DOM，组件靠 `typecheck` + 手动验收）。
- 不清理历史里已经存在的 `***REMOVED***`（它是结果，不是泄露）。

## 4. 改动 A：占位符过滤（根治误报）

文件：`src/renderer/src/features/gitPush/utils/secretRules.ts`（与插件侧字节一致）

### 4.1 具体改动

在规则区新增常量：

```ts
/** 清理工具写入的脱敏标记（BFG --replace-text 的替换值等）：不是新泄露，必须放过 */
const REDACTION_MARKER_RE = /^\*{3,}(?:removed|redacted|masked|hidden)\*{3,}$/i
```

在 `isPlaceholderValue()`（`secretRules.ts:356-363`）里，`KNOWN_EXAMPLE_VALUES` 判断之后加一行：

```ts
if (REDACTION_MARKER_RE.test(v)) return true
```

### 4.2 为什么不用更宽的通配

不要写成 `^\*{3,}.*\*{3,}$` 或「含 `***` 即放过」：真实口令也可能被用户写成 `***abc123***` 这种样式，一律放过会把真泄露吞掉。只认 `removed / redacted / masked / hidden` 这几个明确的脱敏标记词，范围可控。

### 4.3 影响面

- `matchSecretLine`、`collectLineMasks`（上下文脱敏）、`isRealUrlCredential`（URL 内嵌凭据判占位）、`buildReplaceRule` 全部走同一个 `isPlaceholderValue`，改动只让命中**变少**，不新增命中。
- 历史里已有的 `***REMOVED***` 不会被再改写（也不需要改）。
- 对其它仓库的兼容收益：gitleaks/trufflehog 之类工具留下的 `***REDACTED***` 同样不再误报。

### 4.4 测试

`utils/secretRules.spec.ts`（在现有「占位符 / 环境变量读取 / 示例值不报」附近追加）：

```ts
it("清理工具写入的脱敏标记不算新泄露（BFG ***REMOVED***）", () => {
  expect(isPlaceholderValue("***REMOVED***")).toBe(true)
  expect(isPlaceholderValue("***REDACTED***")).toBe(true)
  expect(isPlaceholderValue("***x***")).toBe(false) // 不认识的星号包裹值仍报

  const line = '"server=10.0.0.1;uid=app;pwd=***REMOVED***;character set=utf8;"'
  expect(matchSecretLine(line)).toHaveLength(0)
})
```

`managers/SecretScanOps.git.spec.ts`（真实 git，沿用该文件既有的临时仓库与 git 配置隔离写法）：

```ts
it("复扫不把 BFG 的替换标记当成新命中", async () => {
  const repo = newRepo("removed-marker")
  writeFileSync(join(repo, "appsettings.json"),
    '{"Conn":"server=10.0.0.1;uid=app;pwd=***REMOVED***;"}\n')
  commit(repo, "cleaned history")
  const result = await ops().scan(repo)
  expect(result.findings.some((f) => f.masked.startsWith("***R"))).toBe(false)
})
```

## 5. 改动 B：大文件列表多选批量清理

现状：`LargeBlobSection.vue` 每行只有一个「从历史删除」按钮，点击后把**这一个文件的 basename** 预填成 `--delete-files` 规则（`RepoCleanPanel/index.vue:470-480`），并关闭阈值清理。多选要做的是同一件事的批量版本。

### B1 公共函数 `utils/repoClean.ts`

与插件侧字节一致，新增两个纯函数（不要复制到组件里，两处口径要一份）：

```ts
/** 取 BFG --delete-files 用的文件名；含 { } 或逗号会破坏 BFG 花括号合并语法，返回 null */
export function blobDeleteGlob(path: string): string | null {
  if (!path) return null
  const slash = path.lastIndexOf("/")
  const name = slash >= 0 ? path.slice(slash + 1) : path
  if (!name || /[{},]/.test(name)) return null
  return name
}
```

> 注意：git 里的路径分隔符恒为 `/`，不要按 Windows 的 `\` 切；BFG 的 `--delete-files` 匹配的是**名字**而不是完整路径（已有注释与向导提示说明同名连带删除）。

### B2 类型 `types/meta.ts`

`RepoCleanWizardPreset` 只加一个可选字段（向后兼容，既有 `fromPath` / `fromInHead` 保持给单文件用）：

```ts
/** 批量来源文件完整路径（>1 时向导展示多文件提示；不参与匹配） */
fromPaths?: string[]
```

### B3 `components/RepoCleanPanel/LargeBlobSection.vue`

- 新 emit：`deleteBlobs: [blobs: RepoBlobItem[]]`，保留原 `deleteBlob`。
- 行首加共享 `Checkbox`（`binary`、`size="xsmall"`），`import Checkbox from "@/components/Checkbox.vue"`，选中键用 `row.hash`（同一个路径在不同历史版本会对应不同 blob，不能用 path 作键）。
- 行可选条件：`!row.inHead && blobDeleteGlob(row.path) !== null`；否则 `disabled` + 对应 `title`（`repoCleanDeleteInHeadTip` / `repoCleanSelectNameInvalid`）。
- 标题行右侧动作组：全选 `Checkbox`（三态：`allSelected` / `indeterminate = someSelected && !allSelected`）+ `Button`「清理所选（N）」，N=0 时禁用。
- 全选范围 = 整个 `blobs`（Top N ≤ 50，包含尚未「加载更多」出来的行）：按钮直接显示计数，避免"选了看不见的行却不知道"。
- `watch(() => props.blobs, () => { selectedHashes.value = new Set() })`：重扫 / 换项目 / 换阈值后清空选择。
- 模板列头补一个 `aria-hidden` 空单元格，与数据行保持同一网格（见 B6）。

### B4 `components/RepoCleanPanel/index.vue`

```ts
/** 批量删除：把所选文件的文件名合并成一个 --delete-files 计划（去重保序） */
function onDeleteBlobs(blobs: RepoBlobItem[]) {
  const globs = [...new Set(
    blobs.map((b) => blobDeleteGlob(b.path)).filter((g): g is string => !!g),
  )]
  if (globs.length === 0) return
  wizardPreset.value = {
    stripBiggerThanMb: 0,          // 与行内删除一致：只处理选中的，不顺手按阈值清全场
    deleteFileGlobs: globs,
    fromPaths: blobs.map((b) => b.path),
  }
  showWizard.value = true
}
```

模板：`<LargeBlobSection ... @delete-blob="onDeleteBlob" @delete-blobs="onDeleteBlobs" />`。
原 `onDeleteBlob` 改成用 `blobDeleteGlob(blob.path)` 取名字（行为不变，顺带消掉 `lastIndexOf` 手写）。

### B5 `components/RepoCleanPanel/CleanWizardDialog.vue`

- 计算 `presetPaths = props.preset?.fromPaths ?? (props.preset?.fromPath ? [props.preset.fromPath] : [])`。
- `presetPaths.length > 1`：显示 `bfgPresetDeleteHintMulti`（参数 1 = 去重后的 glob 数，参数 2 = 前 2~3 条路径样例），替换现有单文件提示。
- 其余阶段（检查 / 执行 / 结果 / 强推）、敏感信息摘要块一律不动。

### B6 样式 `styles/RepoCleanPanel.scss`

```scss
// 列网格：复选框 / 体积 / 最后变更 / 占比 / 来源 / 路径 / 行内删除
.grcp-list-head,
.grcp-item-head {
  grid-template-columns: 18px 72px 84px 52px 120px minmax(0, 1fr) 32px;
}

.grcp-list--no-time .grcp-list-head,
.grcp-list--no-time .grcp-item-head {
  grid-template-columns: 18px 72px 52px 120px minmax(0, 1fr) 32px;
}

// 行首复选框：只负责居中，外观/禁用态由共享 Checkbox 承担
.grcp-item-check {
  display: flex;
  align-items: center;
  justify-content: center;
}

// 标题行右侧动作组（对齐 CommitRuleCheckPanel 的 .grc-select-all / .grc-select-count 写法）
.grcp-title-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: $s-1;
}

.grcp-select-count {
  font-family: $ff-mono;
  font-variant-numeric: tabular-nums;
  font-size: $t-2xs;
  opacity: 0.6;
}
```

窄窗（≤719px）下 `.grcp-item-head` 是 flex 换行布局，复选框自然排首位，无需额外规则。**不新增字号**（两侧字号基线都不动，插件侧尤其不能改）。

### B7 文案 `i18n/zh_CN.json`（`gitPush` 分组）

| 键 | 中文 |
| --- | --- |
| `repoCleanSelectAll` | 全选 |
| `repoCleanSelectRow` | 选中该文件 |
| `repoCleanSelectNameInvalid` | 文件名含 { } 或逗号，BFG 无法按名合并清理，不能加入批量清理 |
| `repoCleanDeleteSelected` | 清理所选 |
| `bfgPresetDeleteHintMulti` | 将按文件名删除 {0} 个文件（历史中所有同名文件都会被删除）；例如：{1} |

## 6. 边界与失败模式

| 场景 | 行为 |
| --- | --- |
| 只选 1 个 | 与现有行内删除完全等价（`stripBiggerThanMb: 0` + 单个 glob） |
| 多行同名（同一文件的不同历史版本） | glob 去重，`--delete-files` 仍是一个值 |
| 选满 Top N（≤50） | `buildBfgArgs` 合并为单个 `{a,b,c}` 参数，命令长度与现有单值语义一致 |
| 文件名含 `{` `}` 或逗号 | 行级直接不可选（避免拼坏 BFG 花括号语法），tooltip 说明原因 |
| 选中 0 个 | 按钮禁用，不会打开空计划 |
| 选择后重扫 / 换项目 / 换阈值 | `watch(props.blobs)` 清空选择 |
| 选中项仍在 HEAD | 不可选（与行内按钮禁用同口径）；向导里仍有 `bfgWarnHeadProtected` 总提示 |
| 与敏感信息带入的 `deleteFileGlobs` | 各自开向导，互不影响（后者还带 `secretReplaceRules`） |
| `blobs` 为空 | 区块本身不渲染，无影响 |

## 7. 插件侧同步（2026-12-05 已确认「两侧一起改」）

两侧文件现状与同步方式：

| 文件 | 两侧现状 | 同步方式 |
| --- | --- | --- |
| `utils/secretRules.ts` / `secretRules.spec.ts` | 字节一致 | 直接同改 |
| `utils/repoClean.ts` | 字节一致 | 直接同改 |
| `components/RepoCleanPanel/LargeBlobSection.vue` | 字节一致 | 直接同改 |
| `components/RepoCleanPanel/CleanWizardDialog.vue` | 仅差 1~2 行 import 顺序 | 手工套用同一处多文件提示 |
| `components/RepoCleanPanel/index.vue` | 插件无「全部项目体检排行 / 批量敏感扫描」（约 61 行差异） | 只加 `onDeleteBlobs` + 模板 `@delete-blobs`，不搬桌面端独有的 batch 区块 |
| `types/meta.ts` | 插件少桌面端 batch 类型 | 只在同一 `RepoCleanWizardPreset` 加 1 个可选字段 |
| `styles/RepoCleanPanel.scss` | 颜色写 `$c-warning` 而非 `var(--b3-theme-warning, ...)`；右栏区块不同 | 只改网格与新增选择器，颜色保持插件写法 |
| `src/i18n/zh_CN.json` | 各自文件 | 桌面端直接补 5 个键；插件侧 i18n 是**分片制**，改 `src/i18n/zh_CN/gitPush.json` 后跑 `node scripts/merge-i18n.mjs` 再改合并产物 |

约束与顺序：

1. 插件侧**不改任何字号**（本次也不涉及，新列宽用 px 与既有 72px/84px 同风格）。
2. 插件侧不执行 `pnpm vite build` / `pnpm lint`，只跑 `pnpm typecheck` / `pnpm test`；构建交人工。
3. 先桌面端改完并验证，再按上表改插件侧；改完输出 `diff -rq` 两侧 `styles/` 的对账结果，并逐文件标注「可直搬 / 需按宿主定值」。

## 8. 验证与验收

### 8.1 桌面端

改动含 `types/` 公共层，按仓库验证分级：

```bash
pnpm typecheck
npx vitest run src/renderer/src/features/gitPush/utils \
  src/renderer/src/features/gitPush/managers/SecretScanOps.git.spec.ts
# 合并前再跑全量（约 4–6 分钟）
pnpm test
```

手动验收（`pnpm dev`）：

1. 体检一个含大文件的仓库 → 勾选 2 行 → 点「清理所选」→ 检查页应看到：删文件规则是 `{a,b}`、提示显示「2 个文件」；**不执行**直接返回。
2. 对含 `pwd=***REMOVED***` 的历史复扫敏感信息 → 结果里不再出现 `***R…D***` 那条。
3. 若 HEAD 里确实还有明文 → 仍应报出（masked 为明文首尾）、带「仍在 HEAD」标签，证明不是把所有风险都吞掉。

### 8.2 插件侧

```bash
pnpm typecheck
pnpm test
# pnpm vite build / pnpm lint 不跑，交人工构建
```

### 8.3 验收标准

- 复扫结果收敛：`***REMOVED***` 不再上报；真泄露（HEAD 明文 / 远程旧历史）仍如实上报并带标签。
- 大文件多选可用，规则与提示和勾选数量一致；单行删除、inHead 禁用、同名连带删除提示等行为不变。
- 两侧 `typecheck` 通过、相关测试绿；样式不新增字号；`i18n` 无缺键（`repoClean*` / `bfg*` 均有中文）。

## 9. 假设与风险

- **假设**：本次复扫那条风险确实来自占位符误报——依据是脱敏值 `***R…D***` 与 `***REMOVED***` 的首尾 4 字符逐字吻合，且 `pwd=` 后不含其它明文。若复扫里另有一条 masked 为明文首尾的命中，那属于 HEAD 保护的真问题，按 2.4 的顺序补一次提交 + 再跑一轮。
- **风险 1**：占位符放行面稍宽（`***REDACTED***` 等）→ 只影响"已被脱敏工具处理过"的值，不会放过原始口令；测试里用 `***x***` 兜住边界。
- **风险 2**：多选一次删很多文件，误操作面变大 → 向导的「按名删除会连带删除同名文件」提示与 bundle 全量备份仍在，属可恢复操作。
- **风险 3**：`--delete-files` 多值合并依赖 `{}` 语法，文件名含特殊字符时不合并 → 已用行级禁用规避。

## 10. 决定记录

- 2026-12-05：用户确认**两侧一起改**（桌面端 + 思源插件），但插件侧改动仍是逐次确认制；本次只落文档，不动代码。
- 2026-12-05：问题 2 采纳「复选框 + 全选 + 清理所选」方案，不做拖拽选择、不做跨视图选择持久化。

## 11. 执行记录

| 日期 | 范围 | 结果 | 验证 |
| --- | --- | --- | --- |
| 2026-12-05 | 改动 A + B（桌面端） | `secretRules` 占位符过滤、`repoClean.blobDeleteGlob`、`meta.fromPaths`、LargeBlobSection 多选、index 批量计划、向导多文件提示、样式 + i18n 5 键 | `pnpm typecheck` / `pnpm build` 通过；`utils/**` 全量 818 例 + `SecretScanOps.git.spec` 11 例通过 |
| 2026-12-05 | 插件侧（`E:\demo\plugin\siyuanPluginVueSN`） | 共享文件直搬；`CleanWizardDialog` / `index` / `meta` / `RepoCleanPanel.scss` 按宿主差异手工套用；i18n 改分片后跑 merge | `pnpm typecheck` 通过；`pnpm test` 全量 2169 例通过（含 i18n 分片一致性护栏） |
