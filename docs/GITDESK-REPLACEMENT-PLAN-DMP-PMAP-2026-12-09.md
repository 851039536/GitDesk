# GitDesk 替换计划：diff-match-patch / p-map

> 日期：2026-12-09
> 范围：桌面端 `GitDesk` + 插件端 `siyuanPluginVueSN` 的 `features/gitPush`
> 关联文档：`docs/GITDESK-ECOSYSTEM-REVIEW-2026-12-09.md`
> 状态：**计划文档，未改代码**

## 0. 决策摘要

| 候选 | 替换对象 | 决策 | 理由 |
| --- | --- | --- | --- |
| `diff-match-patch` | `utils/diffText.ts` 的行内词级 LCS | **Go（分阶段）** | 插件端已有依赖；常见用例输出与现有断言一致；可去掉约 120 行自研算法 |
| `p-map` | `utils/runtime.ts` 的 `poolProcess` | **No-Go** | 现有实现仅 15 行；p-map 的错误语义与现有契约不等价；收益不足以抵消依赖与迁移风险 |

**一句话**：diff-match-patch 值得做；p-map 不建议做。本文档同时给出 p-map 的“若坚持替换”方案，供决策留档。

---

## 1. 现状与约束

### 1.1 共同约束

- 两侧 `utils/diffText.ts`、`utils/diffText.spec.ts`、`utils/runtime.ts`、`utils/runtime.spec.ts` 目前**字节一致**，可直接同补丁同步。
- 桌面端可跑 `pnpm typecheck` / `pnpm build` / `smoke:app` / `gate:it`；插件端按 `AGENTS_BUILD.md` **只能跑** `pnpm typecheck` / 定向 `pnpm test`，`pnpm build` / `pnpm lint` 交用户。
- 全量测试不默认跑；须用户点名。插件全量用 `pnpm test --maxWorkers=4`。
- 本次不改 git 行为、索引/写锁/统计口径、项目导入导出契约。

### 1.2 现状文件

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
2. 任一行超过 `MAX_DMP_LINE_CHARS`（建议 4000）→ 不走 dmp，只做公共前后缀裁剪（保留一个 `trimCommonAffixes` 小函数），避免超长行把 DP/超时拖满。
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
| `commonPrefixLen` / `commonSuffixLen` | 保留为 `trimCommonAffixes` 的内部实现，仅超长行走这条 |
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

**验收**：
- 现有 11 条行内用例不改断言全绿。
- `diffText.ts` 净减少 ≥ 80 行。
- 桌面 bundle 增量 ≤ 40KB（minified）。
- 两侧 `diffText.ts` / `diffText.spec.ts` 改后哈希一致。

### 2.7 风险与回滚

| 风险 | 缓解 |
| --- | --- |
| dmp 分段比 token LCS 碎 | `diff_cleanupSemantic` + 现有 ratio 阈值；手工看 3 类 diff |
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

| 阶段 | 桌面 | 插件 | 验证 |
| --- | --- | --- | --- |
| 1. diff-match-patch 分支 | 改 `diffText.ts` + spec + 依赖/类型 | 先不动 | 桌面 typecheck + 定向 spec + 手工 |
| 2. 合并桌面 | 通过验收后合并 | 同步同一补丁 | 插件 typecheck + 定向 spec |
| 3. p-map | 不启动 | 不启动 | — |

同步方式：
- `diffText.ts` / `diffText.spec.ts` 两侧当前字节一致，可直接整文件复制；复制后哈希必须一致。
- 桌面新增的 `diff-match-patch` 依赖不要求插件新增（已有）。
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

## 6. 待确认

1. 是否接受 `diff-match-patch` 新增约 20~30KB minified 产物，换取删除约 120 行自研 LCS？
2. 行内高亮是否允许出现与当前**略有不同**的分段边界（同一处改动仍会染色，只是切分点可能变化）？
3. p-map 是否确认 No-Go？若未来要做“取消批量操作”，再单独评估 `signal` 需求。

---

## 7. 参考

- [google/diff-match-patch](https://github.com/google/diff-match-patch)（Apache-2.0）
- [sindresorhus/p-map](https://github.com/sindresorhus/p-map)（MIT）
- 当前实现：`features/gitPush/utils/diffText.ts:354-618`、`features/gitPush/utils/runtime.ts:14-25`