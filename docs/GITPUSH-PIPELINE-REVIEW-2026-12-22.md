# GitDesk 操作流水线：性能 / 闭环 / 冗余审查（2026-12-22）

> 范围：`src/renderer/src/features/gitPush` 的操作流水线状态、计时、关系图与失败闭环。
> 不改 Git 执行层、写锁、索引口径、阶段计划或 200ms / 1.5s / 6s 时延语义。

## 结论

| 问题 | 处理 |
| --- | --- |
| 每条 `stage/detail` 都复制 lane 列表并重设停滞定时器 | 阶段 / detail 按 lane 排队，每 16ms 合并一次；控制事件与结束前同步冲刷，事件顺序、到达时间和最终状态不变 |
| 每个 `OpPipeline` 实例、关系图各自每秒 tick | `usePipelineNow` 共用一个秒级时钟，只有存在运行中 lane 的订阅者才启动，最后一个离开即停 |
| 大型嵌套状态走深层响应式代理 | `opPipelines` / `stageHistory` / `lastFailures` 改为 `shallowRef`；写入本来都是整表 / 整 lane 替换 |
| 关系图模板对同一入口反复扫失败表、重算诊断与徽标 | 入口状态、失败诊断、上次耗时合并为一份 `entryViews`，模板只读结果 |
| 一个远程成功会清掉同项目另一远程的旧失败；两个远程同时失败只留一条 | 失败键改为“入口 + 项目作用域 + 运行目标”；成功只清自己的目标，两个目标各自保留 |
| 空错误文本或缺少终态结果时失败消失 | 空文本仍留失败记录，UI 显示“未返回错误输出”；缺终态按失败处理，只有明确的 `skipped` 才跳过 |
| 诊断是死路，看到原因后还要自己找处理入口 | 失败详情增加“去处理”，复用已有项目定位 / 统计 / 分析 / 报告 / 仓库清理入口，只导航、不自动重试 |

## 性能计数（同一输入、同一临时测试夹具，未入库）

输入：一条 push lane 在同一个同步块内收到 1000 条 `writing` 的 `stage` 进度，阶段与百分比均在推进。

| 指标 | 改前 | 改后 |
| --- | --- | --- |
| `opPipelines` 状态写入次数 | 1000 | 1 |
| 停滞计时 `setTimeout` 调用次数 | 1000 | 1（此数不含 1 个合并刷新定时器） |

这是确定性次数，不是墙钟耗时或线上吞吐承诺。合并刷新最多把进度延后一个 16ms 时间片；`finishRemote`、重试、跳过和组件卸载都先冲刷或丢弃，不会把最后一帧留到操作结束后。

## 需要保留的边界

- 阶段只前进、同阶段百分比只增不减、未观测阶段标 `skipped`、真实输出不改写，均沿用原 reducer 的语义。
- 耗时历史仍只取一批多远程中最慢的一条代表，避免时间线重复；失败清除则对每个成功目标分别执行。
- 历史 / 失败仍只存在内存中；不落盘，不变成长期统计。
- 不增加自动重试。“去处理”只切换视图，重新执行继续走各操作自己的按钮、确认与写锁。
- 当前视图自己的全局 lane 不进 Dock、流水线页不显示 Dock，这两个已有去重规则未动。

## 验证

实际执行的目标命令：

- `pnpm typecheck`（node + web + `pnpm audit:dialogs`）
- `pnpm exec vitest run src/renderer/src/features/gitPush/composables/usePipelineClock.spec.ts src/renderer/src/features/gitPush/composables/useOpPipeline.spec.ts src/renderer/src/features/gitPush/composables/useRemoteProgress.spec.ts src/renderer/src/features/gitPush/utils/opPipeline.spec.ts src/renderer/src/features/gitPush/utils/pipelineGraph.spec.ts src/renderer/src/features/gitPush/utils/pipelineTimeline.spec.ts src/renderer/src/features/gitPush/utils/pipelineRemediation.spec.ts`
- `pnpm build`
- 对构建产物运行只读 UI 探针：切到“流水线关系图”后 `.gpg-panel` 存在、16 个图例 chip、时间线存在，无 Dock 重复渲染
- `pnpm smoke:app`，在本环境需先清掉 `ELECTRON_RUN_AS_NODE`；否则 Electron 被当作 Node 启动，主进程拿不到 `electron.app`（环境假失败，不是本次代码问题）

没有运行全量 `pnpm test`。同步到思源插件侧前需按仓库约定对账并单独征求确认；本次只改桌面端。
