# 流水线关系图扩展方向调研（2026-11-26）

> 状态：仅调研，未实施。基于网上同类工具的公开资料归纳，供后续排期参考。
> 定位回顾：该页面是「学 git 如何操作 / 执行过程」的知识图谱，不是纯监控面板。

## 一、当前已实现（截至 56df2f7 之后的本地扩展）

| 能力 | 位置 |
| --- | --- |
| 静态 DAG 图谱（15+ 入口、共享节点、聚焦高亮、缩放/小地图） | `components/PipelineGraph/` + `utils/pipelineGraph.ts` / `pipelineViewport.ts` |
| 实时运行状态（远程真实阶段事件 + 本地真实步骤） | `composables/useOpPipeline.ts` + `utils/opPipeline.ts` |
| 阶段教学卡（是什么 / 对应命令 / 常见坑） | `utils/stageDocs.ts` |
| 失败诊断（真实 stderr → 规则匹配 → 建议） | `utils/pipelineDiagnosis.ts` |
| 最近运行时间线（甘特 + 回放 + 总耗时对比） | `components/PipelineGraph/PipelineTimeline.vue` + `utils/pipelineTimeline.ts` |
| 阶段级变化（最新 vs 上一次，变慢优先） | 同上 `buildStageDeltas` |

已知短板：耗时/失败历史只在内存（`stageHistory` / `lastFailures`），重启即失；
阶段耗时靠解析 stderr 推进，精度受输出格式限制。

## 二、可扩展方向（按参考来源归类）

### 1. 沙盒挑战模式 —— 参考 Learn Git Branching

最成功的 git 可视化教学工具：不止展示，还设「关卡」——给出目标状态，
让用户操作达成，通关解锁下一关。

对应到本页面：设计闯关任务（如「完成一次推送并观察 writing 阶段」
「制造一次 non-fast-forward 并按诊断修复」），用真实运行结果判定通关。
教学卡从「读」升级为「练」。

- 价值：最贴合「学习」定位；现有诊断/历史/教学卡都是判定素材。
- 成本：最高。需要关卡定义、判定器、进度持久化、引导 UI。
- 风险：纯桌面端，无跨仓改动。

### 2. Git 内部对象浏览器 —— 参考 Gitoscope / Git Internals 可视指南

这类工具把 `.git` 里的 blob/tree/commit 对象画成可点击的图。

对应扩展：点击图谱某阶段时，用真实仓库数据展示该阶段动了什么——
如 commitWrite 阶段展示刚生成的 commit → tree → blob 链
（`git cat-file` / `git log --format` 只读即可），把「执行过程」和「数据变化」连起来。
是现有教学卡最自然的深化。

- 价值：高。教学内容从文字变成真实数据，独一份的差异化。
- 成本：中。只读 git 命令 + 一个对象链视图组件。
- 风险：纯桌面端只读，最低。

### 3. 长期趋势与瓶颈分析 —— 参考 GitLab CI/CD Analytics / Jenkins Pipeline Graph View

CI 工具标配：耗时趋势线（p50/p95）、成功率、最慢阶段排行。

对应扩展：已有 6 次历史 + 阶段对比，缺持久化后的长期视图——
跨天趋势图、「本周 push 平均比上周慢 30%」这类结论。

- 前置：历史落 SQLite（`gp_` 前缀表，走 `@/utils/sqliteDb`），
  重启后时间线/徽标/诊断仍在。这本身也是独立可交付的第一步。
- 价值：高，且持久化是多个方向的公共地基。
- 成本：中低（持久化）→ 中（趋势视图）。
- 风险：纯桌面端。注意历史裁剪上限要随持久化重新定（现在 32 签名 × 6 次是内存防泄漏值）。

### 4. 真实性能追踪 —— 参考 GIT_TRACE_PERFORMANCE / trace2

社区排查 push 慢的标准手段是开 trace 看子命令耗时
（典型案例：44 秒花在 `git pack-objects`）。

对应扩展：给 git 调用加 `GIT_TRACE2_PERF` 环境变量，拿官方结构化耗时事件，
时间线精度直接升级，还能画火焰图。

- 价值：高，数据质量质变。
- 成本：高。要动执行层（GitExecutor / RemoteOps），与思源插件同源，
  **必须先走跨仓同步确认流程**（AGENTS.md 血缘条款）。
- 风险：跨仓 + 各平台 git 版本 trace2 输出差异需兜底。

### 5. 执行前预演（dry-run 可视化）—— 参考现代 Git 客户端的「操作前预览」

GitKraken 等强调操作前可预览。

对应扩展：点推送前先在图谱上高亮「即将走过的路径」，结合已有 `preflightPush`
结果预告哪些阶段会跳过（如已是最新则 writing 跳过），
让图谱从「事后回放」变「事前导航」。

- 价值：中高，交互闭环（预演 → 运行 → 回放 → 对比）。
- 成本：中低。preflight 已存在，主要是图谱侧的预演态渲染。
- 风险：纯桌面端。

## 三、建议排序

**2（对象浏览器）> 3（趋势，先做持久化）> 5（预演）> 1（挑战模式）> 4（trace2）**

理由：2 和 5 纯桌面端只读/渲染改动、风险最低且教学价值直接；
3 的持久化是公共地基可先行；1 价值高但工程量最大；
4 数据质量最好但跨仓成本最高，放最后单独立项。

## 四、实施约束备忘

- 本页面为桌面端独有功能，以上方向默认不触碰插件侧；
  唯方向 4 动执行层，需逐次征求跨仓同步确认。
- 存储走三层约定：大体量历史用 SQLite（`gp_` 前缀），小结构用 JSON 槽。
- 纯逻辑抽 `utils/*.ts` 配 `.spec.ts`；样式按组件拆 scss，`gp-`/`gpg-`/`gpt-` 前缀延续。
- 每轮交付验证：`pnpm typecheck` + `pnpm test` + `pnpm build` + `smoke:app` + `gate:it`。

## 五、参考来源

- Learn Git Branching：<https://learngitbranching.js.org/>
- pcottle/learnGitBranching：<https://github.com/pcottle/learnGitBranching>
- GitLab「5 Git resources for visual learners」：<https://about.gitlab.com/blog/git-resources-for-visual-learners/>
- Gitoscope（git 内部对象可视化教学工具）：<https://github.com/intresrl/gitoscope>
- A Visual Guide to Git Internals（freeCodeCamp）：<https://www.freecodecamp.org/news/git-internals-objects-branches-create-repo/>
- Git Internals / Git Graph 对象可视化：<https://git.harshkapadia.me/>
- GitLab CI/CD analytics：<https://docs.gitlab.com/user/analytics/ci_cd_analytics/>
- GitLab Pipeline efficiency：<https://docs.gitlab.com/ci/pipelines/pipeline_efficiency/>
- Jenkins Pipeline Graph View：<https://plugins.jenkins.io/pipeline-graph-view/>
- 故障排除 Git（GIT_TRACE_PERFORMANCE 用法）：<https://gitlab.cn/docs/jh/topics/git/troubleshooting_git/>
- git push 慢案例（pack-objects 占 44s）：<https://stackoverflow.com/questions/69335234/git-push-is-very-slow-for-a-merely-small-change>
- GitKraken vs Sublime Merge（2026 功能对比）：<https://slashdot.org/software/comparison/GitKraken-vs-Sublime-Merge/>