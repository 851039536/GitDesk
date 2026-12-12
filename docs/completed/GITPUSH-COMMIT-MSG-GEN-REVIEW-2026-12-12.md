# AI 生成提交信息：审查结论与三轮重构（2026-12-12）

范围：`features/gitPush` 内「AI 生成提交信息」链路 —— `CommitMsgGenerator` 的四条生成路径
（暂存区常规 / 暂存区深度 / 提交修正常规 / 修正深度）、`commitRuleChecker` 的规则与规范化、
提交表单（`WorkingTreePanel`）与一键暂存提交（`useGitHandlers`）的触发与降级展示。

---

## 一、审查结论

### 1.1 冗余

| 位置（重构前） | 问题 | 处理 |
| --- | --- | --- |
| `managers/CommitMsgGenerator.ts` 四个生成方法 | 读 stat、判空、查 Key、读规则、调 AI、normalize、降级、catch 共 8 段完全同构，只差上下文与提示词 | 收敛到 `runAiCommitMsg`（第一轮） |
| 同文件提示词内联 4 段 | 无法单测，措辞漂移只能靠肉眼；正文要求与 systemPrompt 分处两地 | 抽 `utils/commitPrompt.ts`（第二轮） |
| 同文件 `heuristicCommitMessage` | 私有方法，兜底路径不可测 | 抽 `utils/commitHeuristic.ts`（第二轮） |
| `"chore: update files"` × 6 | 生成器 4 处 + `useGitOps` 2 处 | 收敛为 `NO_DIFF_COMMIT_MESSAGE`（第一轮） |
| `WorktreeOps.getStagedDiff` 未被常规生成复用 | 同一取数走两套路径（直接 `execGit` vs 封装），失败语义不一致 | 统一走封装（第二轮） |
| `useGitHandlers` 内联手写结果类型 ×2 | `source` 退化成 `string`，丢失联合类型 | `CommitMsgResult`（第一轮） |
| `type(scope)!:` 文法 3 份（校验 / 修正 / 面板） | 一处漏 `!` 就出现「校验认、改写不认」 | 抽 `utils/commitPrefix.ts`（第二轮） |
| 降级提示 5 个调用点 | `BatchFixDialog` 独缺提示，口径不一致 | 补齐 `aiNote`（第三轮） |
| `buildCommitFileListSection` 注释写「修正场景」 | 深度生成也在用（过期注释） | 修正（第一轮） |

### 1.2 规则问题点

1. **兜底消息本身不合规（最严重）**：旧启发式对 ≤3 个 ASCII 文件名产出 `chore: foo.ts` ——
   无中文（`notChinese`）且低于默认最短字数 10（`subjectTooShort`），被自家校验判违规；
   一键提交因此直接中止，用户看到的是「生成失败」。
2. **校验口径两套**：生成侧按 `storage` 里的用户配置，表单实时校验与一键提交闸门用
   `DEFAULT_COMMIT_RULE_CONFIG`。用户改过规则后，两边结论会打架。
3. **提示词是规则子集**：`buildCommitRulePrompt` 没有「冒号后一个空格」「标题正文空行」，
   靠 `normalizeCommitMessageFormat` 兜底 —— 属隐性契约，已在 `commitRuleChecker` 顶部写明。
4. **AI 前言行被当标题**：`好的，以下是提交信息：\n\nfeat: …` 会把首行当标题、按关键词推断成
   `chore`，能过校验但内容是垃圾。
5. 已记录、本轮不改：`heuristicCommitMessage` 用 `allPaths.includes("fix")` 会把 `prefix.ts`
   判成 fix；`checkCommitRule` 用 UTF-16 `length` 与提示词里的「字」不完全等价。

### 1.3 「偶发生成失败」的六个根因

| # | 根因 | 状态 |
| --- | --- | --- |
| A | 降级消息违规 → 一键提交中止 | 已修（第三轮：启发式规则化） |
| B | 暂存区为空仍回填假消息，输入框立刻飘红 | 已修（第二轮：no-diff 返回空串） |
| C | 完整 diff 取数失败（超 10MB maxBuffer / git 报错）被裸 catch 吞成 `no-diff`，无日志 | 已修（第二轮：退回 `--stat` 继续 + 日志） |
| D | 一键提交的 invalid 分支不展示降级原因 | 已修（第二轮） |
| E | 按文本 watch：同文案重复生成无反应；`immediate` 在面板重挂载时覆盖用户草稿 | 已修（第二轮：`seq` + 不做挂载同步） |
| F | 网关返回结构化 `content` 数组 → `.trim()` TypeError 被记成 api-error | 已修（第二轮：非字符串按 invalid-format） |

---

## 二、三轮改动 / 为什么 / 风险

### 第一轮：清理冗余（行为不变）

**改了什么**
- 新增 `managers/CommitMsgGenerator.spec.ts` 特征测试（mock `@/utils/aiApi`），锁住四条路径的
  提示词片段、返回值形状与降级原因；后续两轮以它作防漂移护栏。
- `CommitMsgResult` 迁到 `types/commitMsg.ts`（`CommitMsgGenerator` 保留再导出，签名不变）。
- 四个公开方法共用 `runAiCommitMsg`（Key 短路 / no-diff / 调 AI / normalize / 降级）。
- 占位消息收敛为 `NO_DIFF_COMMIT_MESSAGE`；`detail` 截断与日志摘要收敛为 `snippet`。
- 修正过期注释；`stash 描述` 的裸 catch 补日志。

**为什么**：同一行为只留一处实现，后续修改（尤其是降级语义）不需要同步四个副本。

**风险**：抽象若把「常规读 stat / 深度读完整 diff + 文件清单」的差异抹平会悄悄改提示词 ——
由特征测试逐段断言兜底；`export type` 再导出保证外部 import 不炸。

### 第二轮：结构优化（含生成流程健壮性）

**改了什么**
- 抽纯函数：`utils/commitPrompt.ts`（4 个提示词构造 + 采样参数）、`utils/commitHeuristic.ts`、
  `utils/commitPrefix.ts`（前缀解析、未完成判定、类型替换、模板套用）。
- `CommitMsgGenerator` 只做编排与取数，常规生成也走 `WorktreeOps.getStagedDiff`；完整 diff
  取不到时退回 `--stat` 继续生成。
- no-diff 返回空串；缺项目时同样返回空串（不再塞假消息）。
- AI 返回非字符串按 invalid-format 降级。
- 生成状态加 `seq` 并由 `setGenerating` / `setGenerated` 收口；`useGeneratedMsgSync` 改为
  「按 seq 触发、不做挂载即同步」。
- 一键提交的 invalid 分支前置降级原因。

**为什么**：把「编排」与「文本/规则」分开，纯函数可单测；同时修掉 B/C/D/E/F 五类偶发失败。

**风险**：三处行为变化（不回填、stat 继续、同文案可重写）需手工验收；`seq` 是卡片注入契约的
typed 结构变更，漏改会被 typecheck 抓住；面板前缀逻辑改为共享函数，已用 `commitPrefix.spec`
覆盖 `feat(a)!:`、`feat:描述`、无前缀三种 case。

### 第三轮：规范对齐（规则口径 / 日志 / 异常 / 接口 / 文档）

**改了什么**
- 启发式改为规则感知：中文描述 + `checkCommitRule` 终验 + 按阈值补足 + 兜底长句；
  新增「任意规则配置下都合规」的矩阵用例。
- `normalizeCommitMessageFormat` 增加前言行跳过与「代码块 + 寒暄」剥离。
- 规则配置单源：`CardSharedData.commitRuleConfig`（index.vue 提供）下发到 `ProjectCard` →
  `WorkingTreePanel`；`useGitHandlers` 新增 `getCommitRuleConfig`，一键提交闸门按用户配置判定；
  LOG 页的修正入口同样改用配置。
- 日志：统一 `[gitPush]` 前缀 + 场景名，降级 `warn`、异常 `error`，AI 输出只留 80 字摘要；
  `getStagedDiff` / `getCommitDeepContext` 失败补 warn。
- 接口：`CommitMsgResult` 写明不变量，四个公开方法补 `@param` / `@returns`；规则口径分层写入
  `commitRuleChecker` 顶部注释。
- `BatchFixDialog` 补 `aiNote`（与单条修正弹窗同口径）。

**为什么**：A 类失败占偶发失败的大头，兜底消息合规后任何 AI 异常都仍有可提交结果；
规则单源后生成、实时校验、提交闸门不再互相打脸。

**风险**：启发式文案变化（用户可见），且在极端 `minSubjectLength`（如 100）下会产出较长的
填充式描述；前缀行扫描可能把「描述里恰好有 `xxx:`」的行当标题，已限制为「首行不含前缀且
只取第一处命中」。

---

## 三、验证记录（实际执行）

| 命令 | 范围 | 结果 |
| --- | --- | --- |
| `pnpm typecheck` | tsc(node) + vue-tsc(web) | 通过（三轮各跑一次） |
| `npx vitest run src/renderer/src/features/gitPush/managers/CommitMsgGenerator.spec.ts` | 15 例 | 通过 |
| `npx vitest run src/renderer/src/features/gitPush/commitRuleChecker.spec.ts` | 21 例 | 通过 |
| `npx vitest run src/renderer/src/features/gitPush/utils/commitPrompt.spec.ts` | 7 例 | 通过 |
| `npx vitest run src/renderer/src/features/gitPush/utils/commitHeuristic.spec.ts` | 6 例 | 通过 |
| `npx vitest run src/renderer/src/features/gitPush/utils/commitPrefix.spec.ts` | 9 例 | 通过 |
| `npx vitest run src/renderer/src/features/gitPush/composables/useGeneratedMsgSync.spec.ts` | 4 例 | 通过 |
| `npx vitest run src/renderer/src/features/gitPush/utils/i18nFormat.spec.ts` | 11 例 | 通过 |

未跑：全量 `pnpm test`、`features/gitPush` 整目录、`pnpm build` / `smoke:app` / `gate:it`
（不涉及 main/preload 与打包；全量需用户点名）。

手工验收建议（需真实 Key / 断网各一轮）：单文件小改动生成 + 一键提交、多文件深度生成、
无 Key 生成、断网生成、切页签后草稿保留、提交成功后表单清空。

---

## 五、跨仓库同步（2026-12-12 已获用户同意后执行）

**整份复制（两侧现已逐字节一致，忽略换行）**：
`commitRuleChecker.ts`（含 spec）、`managers/CommitMsgGenerator.ts`（含 spec）、
`composables/useGitOps.ts`、`composables/useGeneratedMsgSync.ts`（含 spec）、
`composables/useCardServices.ts`、`components/ListView/WorkingTreePanel.vue`、
`components/common/BatchFixDialog.vue`、`types/cardServices.ts`、新建 `types/commitMsg.ts`、
`utils/commitPrompt.ts`、`utils/commitHeuristic.ts`、`utils/commitPrefix.ts`（各含 spec）。

**按宿主结构手工改（不复制，避免覆盖宿主适配）**：
- `types/index.ts`：只补 commitMsg 的 4 行再导出。
- `managers/WorktreeOps.ts`：只补 `getErrorMessage` 导入与两处 catch 日志（插件侧刻意直连纯模块，
  不合并成 `../utils` 桶导入）。
- `composables/useGitHandlers.ts`：只改生成段（类型 / `getCommitRuleConfig` 依赖 / seq 状态与
  三个写入口 / 两个 handler），保留插件侧 `../notify` 导入与既有 `doDiscard` 位置。
- `components/ListView/ProjectCard.vue`：只改 4 处（两个新 prop、`commitRuleConfig` 常量、
  `openCommitFix` 的规则口径），保留 `showMessage` 的 `error/info` 档位（思源无 warning 档）。
- `index.vue`：只加 `getCommitRuleConfig` 依赖与 `shared.commitRuleConfig`。
- `utils/i18nFormat.ts`：不动（函数相同，仅注释措辞差异）。

**验证（插件侧）**：`pnpm typecheck`（`vue-tsc --noEmit`）通过；目标 spec 6 个文件 62 例全绿
（`commitRuleChecker` / `CommitMsgGenerator` / `commitPrompt` / `commitHeuristic` /
`commitPrefix` / `useGeneratedMsgSync`）。按上游 `AGENTS_BUILD.md`，`pnpm build` 不执行，交人工。

**样式对账（本次未改任何 scss）**：`styles/` 同名 96 个文件中，忽略换行后仍有 35 个既有差异，
另有 6 个插件独有文件（`_console` / `_core` / `_edit-dialog` / `_tag-aux` / `PipelineGraphDetail` /
`PipelineGraphStage`）；均为本次同步之前既有分叉，与生成提交功能无关。组件内 `<style>` 块未改动，
不涉及思源字号基线。

**仍未同步 / 两侧仍不一致的文件**：`index.vue`、`ProjectCard.vue`、`useGitHandlers.ts`、
`WorktreeOps.ts`、`types/index.ts`、`i18nFormat.ts`（均为宿主适配或既有分叉，符合
「共享样式与纯逻辑同步，宿主适配各自保留」口径）。

---

## 六、未做 / 后续

- 不改 `src/renderer/src/utils/aiApi.ts`（共享层，需点名全量测试）：`extractResponseText`
  对结构化 `content` 的兼容在生成侧做了容错，没有回改共享层。
- 不改提示词语义与采样参数（除前言行容错），不改公开方法名。
- 未做 AI 重试 / 流式生成 / 请求取消。
- 已知质量问题记录：`fix` 关键词误判、`length` 与「字」的口径差异、极端最短字数的填充式描述。
