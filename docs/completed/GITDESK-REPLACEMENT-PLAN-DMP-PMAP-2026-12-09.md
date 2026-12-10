# GitDesk 替换计划：diff-match-patch / p-map

> 日期：2026-12-09（计划）／2026-12-10（实施完成，归档）
> 范围：桌面端 `GitDesk` + 插件端 `siyuanPluginVueSN` 的 `features/gitPush`
> 关联文档：`docs/completed/GITDESK-ECOSYSTEM-REVIEW-2026-12-09.md`、`docs/GITDESK-SYNC-AUDIT-2026-12-10.md`（跨仓对账）
> 状态：**两侧已实施并提交**——桌面 `136b810`、插件 `00e81690`，`utils/diffText.ts` / `diffText.spec.ts` 跨仓 blob 一致；p-map 未启动。实测与偏离见 §8，变更记录见 §9。

## 0. 决策摘要

| 候选 | 替换对象 | 决策 | 落地 | 理由 |
| --- | --- | --- | --- | --- |
| `diff-match-patch` | `utils/diffText.ts` 的行内词级 LCS | **Go（分阶段）** | 已上线：桌面 + 插件同补丁，`diffText.ts` 619 → 550 行 | 插件端已有依赖；常见用例输出与现有断言一致；可去掉 165 行自研算法 |
| `p-map` | `utils/runtime.ts` 的 `poolProcess` | **No-Go** | 未启动 | 现有实现仅 15 行；p-map 的错误语义与现有契约不等价；收益不足以抵消依赖与迁移风险 |

**一句话**：diff-match-patch 值得做；p-map 不建议做。本文档同时给出 p-map 的“若坚持替换”方案，供决策留档。

---

## 1. 现状与约束

### 1.1 共同约束

- 两侧 `utils/diffText.ts`、`utils/diffText.spec.ts`、`utils/runtime.ts`、`utils/runtime.spec.ts` 目前**字节一致**，可直接同补丁同步。
- 桌面端可跑 `pnpm typecheck` / `pnpm build` / `smoke:app` / `gate:it`；插件端按 `AGENTS_BUILD.md` **只能跑** `pnpm typecheck` / 定向 `pnpm test`，`pnpm build` / `pnpm lint` 交用户。
- 全量测试不默认跑；须用户点名。插件全量用 `pnpm test --maxWorkers=4`。
- 本次不改 git 行为、索引/写锁/统计口径、项目导入导出契约。

### 1.2 现状文件（计划时点；实施后两侧 `diffText.ts` 均为 550 行，见 §8）

| 文件 | 桌面 | 插件 | 说明 |
| --- | --- | --- | --- |
| `features/gitPush/utils/diffText.ts` | 619 行 | 619 行 | 行内 LCS 在 `:354-618` |
| `features/gitPush/utils/diffText.spec.ts` | 626 行 | 626 行 | 行内用例在 `:264-356` |
| `features/gitPush/utils/runtime.ts` | 40 行 | 40 行 | `poolProcess` 在 `:14-25` |
| `features/gitPush/utils/runtime.spec.ts` | 113 行 | 113 行 | 8 条并发/异常契约 |

---

## 2. diff-match-patch 替换计划

### 2.1 为什么换

当前行内词级高亮是自研 token 级 LCS：

- `tokenize` / `alignBlocks`（O(n²) DP）/ `refineBlock` / `blocksToSegments` / `diffSegments`，约 120 行。
- 已有 `MAX_INLINE_TOKENS = 240` 与 `INLINE_DIFF_MAX_CHANGED_RATIO = 0.6` 两道护栏，说明这段代码的复杂度主要在“性能兜底”，而不是业务本身。
- `diff-match-patch` 实现同一类 Myers 差分，带 `Diff_Timeout`，且插件端已有 `diff-match-patch@1.0.5`（AI 内容对比在用），属于“已有依赖，不新增生态”。

### 2.2 目标设计

**保留**：
- `pairChangeBlock` / `lineAnchors`：决定“哪一行 del 配哪一行 add”，与行内算法无关。
- `markInlineDiff`：遍历 del/add 块、调用行内算法、只给有变化的一侧挂 `segments`。
- `INLINE_DIFF_MAX_CHANGED_RATIO`：整行重写不染色。
- `DiffLine` / `DiffSegment` 类型与渲染层契约。

**替换**：
- `tokenize`、`alignBlocks`、`commonPrefixLen`、`commonSuffixLen`、`refineBlock`、`blocksToSegments`、`diffSegments`、`MAX_INLINE_TOKENS`、`TOKEN_RE`、`InlineBlock`。
- 新增 `buildInlineSegments(delText, addText)`，内部用 `diff-match-patch`。

**算法**：

1. 两行完全相等 → 返回 `null`（不生成 segments）。
2. 任一行超过 `MAX_DMP_LINE_CHARS`（方案建议 4000，**实施定为 1000**，依据见 §8.3）→ 不走 dmp，只做公共前后缀裁剪（`trimCommonAffixes`），避免超长行把 DP/超时拖满。
3. `dmp.diff_main(del, add)` + `dmp.diff_cleanupSemantic(diffs)`。
4. 把 `[op, text]` 序列投影到 del/add 两侧：
   - `op === 0`：两侧都是 `changed=false` 的 `eq` 段；
   - `op === -1`：仅 del 侧 `changed=true`；
   - `op === 1`：仅 add 侧 `changed=true`。
5. 合并相邻同类分段，统计变化字符数；`max(changedDel, changedAdd) / max(lenDel, lenAdd) > 0.6` → 返回 `null`。
6. 一侧完全没有变化段时，该侧返回空数组，由 `markInlineDiff` 继续沿用“纯插入/纯删除不拆段”的现有逻辑。

**超时**：模块级 `const dmp = new DiffMatchPatch(); dmp.Diff_Timeout = 0.1`（秒）。dmp 超时后返回粗粒度差异，后续 ratio 阈值会把它退化为整行染色或不高亮，不会卡死。

### 2.3 代码映射

| 现有 | 处理 |
| --- | --- |
| `tokenize` / `alignBlocks` / `refineBlock` / `blocksToSegments` | 删除，由 dmp + 投影替代 |
| `commonPrefixLen` / `commonSuffixLen` | 保留为 `trimCommonAffixes` 的内部实现，仅超长行走这条（实施时把两段 while 循环直接内联进 `trimCommonAffixes`，没有保留独立函数） |
| `diffSegments` | 改名为 `buildInlineSegments`，签名不变（`{ del, add } \| null`） |
| `lineAnchors` / `pairChangeBlock` | 原样保留 |
| `markInlineDiff` | 只改调用名，逻辑不变 |
| `MAX_INLINE_TOKENS` / `TOKEN_RE` / `InlineBlock` | 删除 |

### 2.4 依赖与类型

**桌面**：
- `package.json` 增加 `diff-match-patch@^1.0.5` 到 `dependencies`。
- 新增 ambient 声明（可放 `src/renderer/src/env.d.ts` 或独立 `.d.ts`）：
  ```ts
  declare module "diff-match-patch" {
    class DiffMatchPatch {
      Diff_Timeout: number
      diff_main(text1: string, text2: string): Array<[number, string]>
      diff_cleanupSemantic(diffs: Array<[number, string]>): void
    }
    export default DiffMatchPatch
  }
  ```
- 插件已有 `src/types/vite-env.d.ts` 的同名声明；确认 `Diff_Timeout` 字段被声明（若没有，补一行）。

**插件**：`package.json` 已有 `diff-match-patch`，无需新增依赖，只确认类型声明完整。

### 2.5 测试计划

**现有用例**（`diffText.spec.ts:264-356`，共 11 条）预期全部不改断言通过：

- `foo(1)` / `foo(2)` → `foo(`、`1`/`2`、`)`。
- `const a = 1` / `const a = 2` → 前缀相同、数字变化。
- 相同行 → 无 segments。
- 10 个 `a` / 10 个 `b` → 占比 100% → 无 segments。
- 多 del 少 add → 只对配上的行生成 segments。
- 孤立 del、ctx/hunk/meta → 无 segments。
- 多个 del/add 块 → 各自独立。
- `a` / `b` → 占比 100% → 无 segments。
- 多处改动 → del 侧 changed 仍为 `["1","2"]`，未变文本仍连续。
- 纯插入 → del 侧无 segments，add 侧为 `" && b"`。

**新增用例**：

1. CJK：`中文提交信息` / `中文提交内容` → 只高亮“信息/内容”。
2. 长行降级：5000 字符的 del/add → 不抛错、不产生大量碎片；按 ratio 结果为 `null` 或仅前后缀。
3. 空串/单字符：`""` / `"x"`、`"a"` / `"ab"`。
4. 与 `diff_cleanupSemantic` 的边界：`foo_bar` / `foo_baz` → changed 为 `r`/`z`。
5. 性能护栏：1000 对 400 字符行，`buildInlineSegments` 总耗时 < 500ms（宽松阈值，避免 CI 抖动）。

**实测**：5 条新增用例全部通过（`diffText.spec.ts` 共 80 例）。性能护栏用的是「1000 对约 400 字符的典型代码行」（两侧只有一处小改动），整个 `parseDiffLines` 实测约 10ms，阈值 500ms 余量充足。
需注意这条护栏**不覆盖**「长公共前缀 + 尾段整段替换」形态——那种单对就 0.7ms、1000 对会到 700ms，靠 §8.2 的长度上限兜住而不是靠这条断言，实测数据见 §8.3。

### 2.6 验证与验收

**桌面**：
- `pnpm typecheck`
- `npx vitest run src/renderer/src/features/gitPush/utils/diffText.spec.ts`
- `pnpm build`；对比 JS 体积增量（预期 +20~30KB minified）
- `pnpm smoke:app`、`pnpm gate:it`

**插件**：
- `pnpm typecheck`
- `npx vitest run src/features/gitPush/utils/diffText.spec.ts`
- 不跑 `pnpm build` / `pnpm lint`，交用户

**手工**：
- 打开一个 TS/JSON 大文件的 diff，确认行内高亮不破碎、不整行染色。
- 看一个 CJK 字符串改动、一个多处改动、一个纯插入。
- 看 5000+ 字符长行（压缩产物/单行 JSON）不卡顿。

**验收**（结果见下表；与计划的偏离见 §8.2）：

| 项 | 目标 | 实际 | 结论 |
| --- | --- | --- | --- |
| 现有 11 条行内用例 | 不改断言全绿 | 全绿（只改了一条用例标题里的「token 级对齐」→「字符级对齐」） | ✅ |
| `diffText.ts` 行数 | 净减少 ≥ 80 | 619 → 550，**净减 69** | ⚠️ 未达（原因见 §8.2） |
| 桌面 bundle 增量 | ≤ 40KB minified | +18.23KB（1,868.70 → 1,886.93） | ✅ |
| 两侧文件哈希 | 改后一致 | `utils/diffText.ts` / `utils/diffText.spec.ts` blob 哈希相同 | ✅ |

实测命令与结果：

- 桌面：`pnpm typecheck` 绿；`vitest run .../utils/diffText.spec.ts` 80 passed；`vitest run .../gitPush/utils` 66 文件 / 939 passed；`pnpm build` 绿；`pnpm smoke:app` ok；`pnpm gate:it` 全项 ok。
- 插件：`pnpm typecheck` 绿；`vitest run src/features/gitPush/utils/diffText.spec.ts` 80 passed；`vitest run src/features/gitPush/utils` 63 文件 / 879 passed。`pnpm build` / `pnpm lint` 未跑（按 `AGENTS_BUILD.md` 交用户）。
- 未跑全量 `pnpm test`（两侧均按 `AGENTS.md` 硬性禁区，须用户点名）。
- 手工替代方案：因无法在无人值守下开窗比对，改为「取两个真实提交的 diff 跑新旧两套实现并逐行比对」——`c81e67b`：高亮行数 7 vs 7，碎片 31 → 17；`1083e47`：2 vs 2，碎片 8 → 6；`onlyOld` / `onlyNew` 均为 0（没有任何一行是高亮从有到无或从无到有）。另在 rolldown 打出的 bundle 上验证过 CJS 默认导出在真实构建产物里可用（单测走 vitest 的 ESM 路径，证不了这一条）。

### 2.7 风险与回滚

| 风险 | 缓解 |
| --- | --- |
| dmp 分段比 token LCS 碎 | `diff_cleanupSemantic` + 现有 ratio 阈值；手工看 3 类 diff（实测未发生：真实 diff 上碎片反而更少，31 → 17、8 → 6） |
| 超长行/恶意输入卡顿 | `MAX_DMP_LINE_CHARS` + `Diff_Timeout=0.1` + 超长行只做前后缀 |
| 测试断言变化 | 先用一个分支跑现有用例；若只有 1~2 条需改，记录原因再合并 |
| 插件端无法构建验证 | 只跑 typecheck + 定向 vitest；构建交用户，合并前明确告知 |

**回滚**：纯函数替换，单文件回滚即可；不涉及数据/存储/契约。

---

## 3. p-map 替换计划（No-Go，附 if-forced 方案）

### 3.1 现有契约

`poolProcess(items, concurrency, fn)`：

1. 固定 N 个 worker，空槽立即接下一个任务（无批次屏障）。
2. 每个下标恰好执行一次；完成顺序乱序。
3. `fn` 抛错会冒泡；`Promise.all` 立即 reject；**其他 worker 仍继续把剩余任务跑完**（直到队列空）。
4. `concurrency <= 0` 钳位为 1；空数组不执行。
5. 无取消、无 signal、无 backpressure。

`runtime.spec.ts` 的 8 条用例正是锁定这些语义，尤其是“异常冒泡”和“调用方逐项 catch 后其余项目仍完成”。

### 3.2 p-map 语义对比

| 维度 | `poolProcess` | p-map `stopOnError: true` | p-map `stopOnError: false` |
| --- | --- | --- | --- |
| 并发上限 | 有 | 有 | 有 |
| 首个失败 | 立即 reject，其他 worker 继续跑 | 立即 reject，**停止调度新任务** | 等全部 settle，抛 `AggregateError` |
| 未开始的任务 | 仍会执行 | 可能不执行 | 仍会执行 |
| 取消 | 无 | `signal` | `signal` |
| 返回值 | `void` | 结果数组 | 结果数组 |
| 依赖 | 0 | 新增依赖（v7 ESM-only） | 同左 |

**结论**：没有一种模式与现有契约完全等价；“立即 reject + 其余继续”需要额外 deferred 包装，代码量超过现有 15 行。

### 3.3 决策

**No-Go。** 保留 `poolProcess`。

理由：
- 代码量 15 行，逻辑清晰，已有 8 条契约测试。
- 生产调用点全部逐项 `try/catch`（失败隔离），p-map 的取消/backpressure 能力当前没有需求。
- 引入 ESM-only 依赖 + 改错误语义，收益为负。

### 3.4 若坚持替换（if-forced）

只有在“需要 signal 取消 / 需要 pMapIterable 背压 / 需要统一并发工具”三个需求至少一个成立时，才启动该方案：

1. 保留 `poolProcess` 签名与调用点不变。
2. 内部用 `pMap(items, fn, { concurrency, stopOnError: false })`。
3. 为满足“立即 reject”契约，增加一个 deferred：
   - mapper 内 `try/catch`，首个错误 `rejectEarly(error)` 并继续抛出；
   - `Promise.race([pMap(...), early])`；
   - 末尾吞掉 pMap 的 AggregateError，避免 unhandled rejection。
4. 更新 `runtime.spec.ts`：明确“其余任务是否继续”的新契约；调用方逐个复核。
5. 验证同 diff-match-patch（typecheck、定向测试、build、smoke、gate；插件只 typecheck + test）。

**工作量**：0.5~1 天；**风险**：中；**收益**：低。除非需求变化，不建议启动。

---

## 4. 双仓同步计划

| 阶段 | 桌面 | 插件 | 验证 | 状态 |
| --- | --- | --- | --- | --- |
| 1. diff-match-patch 分支 | 改 `diffText.ts` + spec + 依赖/类型 | 先不动 | 桌面 typecheck + 定向 spec + 手工 | 已完成 2026-12-10 |
| 2. 合并桌面 | 通过验收后合并 | 同步同一补丁 | 插件 typecheck + 定向 spec | 已完成 2026-12-10 |
| 3. p-map | 不启动 | 不启动 | — | 未启动 |

同步方式：
- `diffText.ts` / `diffText.spec.ts` 整文件复制，复制后两侧 git blob 哈希一致（`c7b13ab0…`）。
- 桌面新增的 `diff-match-patch` 依赖不要求插件新增（已有）。
- **插件侧需额外补一行**：`src/types/vite-env.d.ts` 的 `declare module "diff-match-patch"` 原本没有 `Diff_Timeout` 字段，不补会在 `dmp.Diff_Timeout = …` 处 typecheck 报错（已补）。
- 插件侧 `components/ListView/DiffFileSection.vue` 有一句同样过时的注释（还在写 `O(MAX_INLINE_TOKENS²)`），已同步改掉；其余部分两侧本就分叉，不动。
- 插件不跑 build/lint；构建交用户，合并说明里注明。

---

## 5. 排期与工作量

| 项 | 工作量 | 说明 |
| --- | --- | --- |
| diff-match-patch 实现 + 单测 | 0.5~1 天 | 算法替换 + 10 条现有用例 + 5 条新增 |
| 桌面验证（typecheck/build/smoke/gate + 手工） | 0.5 天 | 含 bundle 体积对比 |
| 插件同步 + typecheck/定向测试 | 0.25 天 | 不含构建（用户执行） |
| p-map | 0（No-Go） | if-forced 另计 0.5~1 天 |

---

## 6. 决策确认（2026-12-10，均已确认）

1. 接受 `diff-match-patch` 的体积代价？——**接受**。实测 +18.23KB minified（1,868.70 → 1,886.93KB），换掉 165 行自研算法。
2. 允许行内高亮出现与当前**略有不同**的分段边界？——**允许**。同一处改动仍会染色；两个真实提交 diff 上「有高亮 / 无高亮」的行完全一致，只是碎片更少（31 → 17、8 → 6）。
3. p-map 确认 No-Go？——**确认 No-Go**，未启动。将来若要做「取消批量操作」，再按 §3.4 单独评估 `signal` 需求。

---

## 7. 参考

- [google/diff-match-patch](https://github.com/google/diff-match-patch)（Apache-2.0）
- [sindresorhus/p-map](https://github.com/sindresorhus/p-map)（MIT）
- 实现（实施后）：`features/gitPush/utils/diffText.ts:356-449`（`buildInlineSegments` / `trimCommonAffixes`）、`utils/runtime.ts:14-25`（`poolProcess`，未改）
- 计划时点：`features/gitPush/utils/diffText.ts:354-618`（自研 token LCS，已删除）

## 8. 实施记录（2026-12-10）

### 8.1 改动清单

| 侧 | 文件 | 改动 |
| --- | --- | --- |
| 桌面 | `features/gitPush/utils/diffText.ts` | 行内高亮换算法：删 165 行（`tokenize` / `alignBlocks` / `refineBlock` / `blocksToSegments` / `commonPrefixLen` / `commonSuffixLen` / 常量 / `diffSegments`），加 `buildInlineSegments` + `trimCommonAffixes`；`lineAnchors` / `pairChangeBlock` / `markInlineDiff` 未动 |
| 桌面 | `src/renderer/src/diff-match-patch.d.ts` | 新增 ambient 声明（单独成文件：`env.d.ts` 有顶层 `export {}`，是模块，里面的 `declare module` 会退化成模块扩展） |
| 桌面 | `features/gitPush/utils/diffText.spec.ts` | 11 条原断言不动，新增 5 条（CJK、5000 字符降级、空串/单字符、语义清理边界、1000 对 400 字符行性能护栏） |
| 桌面 | `features/gitPush/components/ListView/DiffFileSection.vue` | 1 行注释（`O(MAX_INLINE_TOKENS²)` 已不存在） |
| 桌面 | `package.json` / `pnpm-lock.yaml` | `diff-match-patch@^1.0.5` 进 dependencies |
| 插件 | `utils/diffText.ts`、`utils/diffText.spec.ts` | 整文件同步，blob 哈希与桌面一致 |
| 插件 | `src/types/vite-env.d.ts` | 补 `Diff_Timeout: number` |
| 插件 | `components/ListView/DiffFileSection.vue` | 同 1 行注释 |

`utils/runtime.ts` 与 `runtime.spec.ts` 未改（p-map No-Go）。

### 8.2 与计划的偏离

| 项 | 计划 | 实施 | 原因 |
| --- | --- | --- | --- |
| `MAX_DMP_LINE_CHARS` | 建议 4000 | **1000** | dmp 的 `diff_halfMatch_` + bisect 在「长公共前缀 + 长整段重写」行上最坏 O(n²)：实测 4000 字符 ≈50ms/对、2000 字符 ≈13ms、1000 字符内 <5ms。一屏 200 对就是秒级卡顿，而超限的几乎只有压缩产物 / 单行 JSON |
| 净减少行数 | ≥ 80 | 69 | 新增 96 行里 22 行是「为什么这么定」的注释；为凑行数砍注释不入账 |
| 环境变量 | — | 跑 `smoke:app` / `gate:it` 前需 `$env:ELECTRON_RUN_AS_NODE = $null` | 会话环境里该变量会让 `electron .` 以纯 Node 启动，报 `electron.app` undefined |

### 8.3 性能实测（本机，单对 del/add 行）

| 行形态 | 400 字符 | 1000 字符 | 2000 字符 | 4000 字符 |
| --- | --- | --- | --- | --- |
| 长公共前缀 + 尾段整段替换 | 0.7ms | 2.8ms | 12.9ms | 49.3ms |
| CJK 长串（重复短语） | ≈1.0ms | 3.9ms | 15.9ms | 54.0ms |
| 典型代码行（少量小改动） | 0.02ms | — | — | — |
| 中间一处小改（前后缀被摘掉） | 0.006ms | 0.007ms | 0.019ms | 0.011ms |

对照：旧实现同样场景 0.03ms（前缀 + 尾段替换）/ 0.014ms（CJK 300 字符）——**但它对 >240 token 的行直接放弃高亮**，所以 CJK 那条不是同一件事。

### 8.4 遗留

1. **净减 69 行 < 80**：见 §8.2。若坚持达标，可把 `DiffOp` 别名与两段「为什么」注释压掉，不推荐。
2. **两侧仍有 70 个文件实质不同**（styles 36｜managers 13｜components 7｜utils 5｜composables 4｜types 3｜`GitPushManager.ts`｜`index.vue`），另有桌面独有 30、插件独有 15。归因：已声明分叉（架构下沉 / 宿主适配）、插件侧做过而桌面未跟的 SCSS 拆 partial（约 1740 行，纯搬家）与设计 Token 化（20 文件 / 112 行）、桌面侧独有功能（图片 diff、项目配置导入导出、批量清理）。完整清单、分类与建议动作见 `docs/GITDESK-SYNC-AUDIT-2026-12-10.md`。
3. **`useRepoCleanPrune.ts:61` 的真实行为分歧未决**：本地落后提示桌面是 `warning`、插件是 `info`（同函数其余 5 处 `showMessage` 全为 `info`）。属 UI 决策，待定。
4. 行尾差异：50 个文件工作区字节不同、git 内容相同（两侧 `core.autocrlf=true` 但检出状态不同）。对账请按 git blob 比，别按工作区字节。

## 9. 变更记录

| 日期 | 项 | 结果 | 验证 |
| --- | --- | --- | --- |
| 2026-12-09 | 计划落盘 | 仅新增本文档，未改代码 | 依 §2.5 口径 |
| 2026-12-10 | 桌面实施 | `diffText.ts` 换 dmp（619 → 550 行）+ 新增 ambient 声明 + 5 条用例 + `diff-match-patch@^1.0.5` 依赖 + 1 行注释 | `pnpm typecheck` 绿；`diffText.spec` 80 例；`gitPush/utils` 66 文件 / 939 例；`pnpm build`（+18.23KB）；`smoke:app` / `gate:it` 全绿 |
| 2026-12-10 | 跨仓同步 | 经用户确认：`diffText.ts` / `diffText.spec.ts` 整文件复制，插件 `vite-env.d.ts` 补 `Diff_Timeout`，`DiffFileSection.vue` 同 1 行注释 | 插件 `vue-tsc` 绿；`diffText.spec` 80 例、`gitPush/utils` 63 文件 / 879 例；两侧 blob `c7b13ab084` / `2ea4d6a1b2` 相同；插件 `pnpm build` 交人工 |
| 2026-12-10 | 两侧提交 | 桌面 `136b810`、插件 `00e81690` | 提交内文件清单已核对（含新增 `.d.ts` 与依赖锁） |
| 2026-12-10 | 跨仓对账 | 569 同名文件：449 字节同 / 50 仅行尾 / 70 实质不同；桌面独有 30、插件独有 15。详表见 `docs/GITDESK-SYNC-AUDIT-2026-12-10.md` | 逐文件 SHA256 + 行尾归一 + git blob |
| 2026-12-10 | 归档 | 文档移入 `docs/completed/` | 本文档 |

> 验证口径说明：按 AGENTS.md「全量测试须用户点名」，本次两侧都只跑目标 spec 与目录级定向测试，未跑 `pnpm test` 全量；插件侧按 `AGENTS_BUILD.md` 不执行 `pnpm build` / `pnpm lint`，构建与最终验收交人工。