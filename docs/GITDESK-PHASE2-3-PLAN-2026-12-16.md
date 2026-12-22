# GitDesk 第 2–3 期实施计划

> 文档日期：2026-12-16
> 范围：第 2 期 7 / 8 / 9 / 10 / 11 / 15；第 3 期 4 / 12 / 13 / 14 / 16 / 17 / 19；18 多窗口待确认，不在本轮
> 状态：计划稿。本文档只定义范围、方案、验证与待确认决策，不代表已开始实施。
> 关联：[GITDESK-FEATURE-ROADMAP-2026-11-23.md](./GITDESK-FEATURE-ROADMAP-2026-11-23.md)（F5 / F8 / F12 / F13 / F17 等可对照）

## 0. 共同前提

### 0.1 分期与当前完成度

第 1 期已完成的只有：

- **1 命令面板 + 快捷键**：桌面端与插件侧均已同步（`CommandPalette.vue` / `utils/commandPalette.ts`）。
- **2 只读全库文本搜索**：桌面端与插件侧均已同步（`WorkspaceSearchPanel.vue` / `utils/workspaceSearch.ts` / `useWorkspaceSearch.ts`）。

第 1 期尚未领取、也未包含在本计划里的项：

- 3 快速打开、5 会话恢复、6 通知恢复动作、20 保存搜索查询。

与本计划相关的依赖：

- 第 3 期 4「标签页审阅」可以先用会话内状态；若先做 5「会话恢复」，需要把标签状态一起持久化。
- 第 3 期 19「开发面板」预览通知时会用到第 6 项已实现的恢复动作；当前 Toast 已支持单 action，但业务侧尚未系统接入。

本计划只覆盖用户确认的第 2、3 期条目。18 多窗口只保留待确认说明，不做实施拆解。

### 0.2 现状核对（避免重复造能力）

| 主题 | 现状事实 | 依据 |
| --- | --- | --- |
| 冲突 | 已有逐块冲突解析与「本地 / 远程 / 两边」选择；写回后已自动 `git add`；支持整文件 ours/theirs、删除型冲突、终止/继续合并 | `utils/conflictText.ts`、`ConflictResolveDialog.vue`、`managers/RepoOps.ts`、`conflictText.spec.ts` |
| 对比分支 | 已有三点 diff（`A...B`）+ 两点提交列表（`A..B`）；入口是分支管理弹窗，基线固定为当前分支；无 ref 选择器、无 merge-base 展示、无工作区对比、无 incoming/outgoing 计数 | `managers/CompareOps.ts`、`CompareDialog.vue`、`utils/gitDiffArgs.ts` |
| Worktree | **没有 git worktree 管理能力**。现有 `WorktreeOps.ts` 是「工作区变更」操作，不是 linked worktree；`gitDirDomains.ts` 还忽略 `worktrees/` | `managers/WorktreeOps.ts`、`managers/ProjectWriteLock.ts` |
| 自动 fetch | **已有**：`probeConfig.network` 定时 fetch，默认关闭，间隔下限 5 分钟（默认 10 分钟），支持失焦后重聚焦补一次；只 fetch 不 pull；设置 UI 目前只有开关 | `types/probeConfig.ts`、`useGitProbe.ts`、`ProbeSettingsSection.vue` |
| 行号链接 | **没有** commit / 文件行永久链接构造器；`utils/logLinks.ts` 是脚本输出的 http(s) 链接切分，不是仓库链接 | `utils/platform.ts`、`utils/logLinks.ts`、`DiffLines.vue` |
| 脚本输出 | 已有会话托管、8 个并发上限、输出 200k 字符截断、停止/复制/清空、http(s) 自动链接；**没有** `file:line` 点击跳转与截断提示 | `ScriptSessionStore.ts`、`ScriptExecutor.ts`、`ScriptRunnerPanel.vue` |
| 审阅弹窗 | 文件预览、提交文件 diff、变更流 diff、文件历史、分支对比目前都是独立弹窗；文件树、搜索和脚本面板在 `WorkspaceExplorerDialog` 内 | `WorkspaceExplorerDialog.vue`、`CommitFileDiffDialog.vue`、`FileHistoryDialog.vue`、`CompareDialog.vue` |
| 预览 | 只支持 text / markdown / image（文本 256 KB、图片 2 MB）；二进制、超大文件只给提示和外部打开；CSP `media-src 'self' blob:` 不允许直接流式加载 `file:` | `utils/workspaceFile.ts`、`WorkspaceFilePreview.vue`、`src/main/index.ts` |
| PR | 没有 `gh`、没有 GitHub API 客户端；现有 PR/Compare 只是浏览器深链 | `utils/platform.ts`、`CardActionBar.vue` |
| 信任 | 没有项目信任模型；运行时可直接启动项目脚本；BFG 会启动 Java/BFG；Git 自身还会执行仓库 hooks | `ScriptExecutor.ts`、`BfgOps.ts` |
| 更新 | 只有 electron-builder 打包；没有 electron-updater、没有 publish 配置、没有发布流水线 | `package.json`、`electron-builder.yml` |
| 启动器 | 单实例 `second-instance` 只聚焦窗口，不解析路径参数；没有 PATH 启动器 | `src/main/index.ts` |
| 开发面板 | 开发态只有主进程 F12 / Ctrl+R 快捷键；没有 renderer 侧预览面板 | `src/main/index.ts`、`App.vue` |

### 0.3 工程约束与验证分级

所有条目遵守仓库 `AGENTS.md`：

- 领域逻辑进 `managers/*`，`GitPushManager` 只做门面；纯函数放 `utils/*.ts` 并配 `.spec.ts`。
- 写操作必须过 `ProjectWriteLock`；索引、行数统计、写锁属于红线区。
- 只提供中文；文案只进 `src/renderer/src/i18n/zh_CN.json`。样式按组件拆到 `styles/<Name>.scss`，不硬编码色值。
- Node 能力必须经 `@/utils/nodeModules` 获取；渲染进程不开远程页面，主进程 CSP / 导航拦截不动。
- UI 问题先探针后改代码；探针里不做提交、暂存、丢弃、删除等写操作。
- 跨仓同步仍需**逐次**征得同意；插件侧不得反向搬桌面字号和整页缩放；插件侧只能跑 `typecheck` / `test` / `i18n:verify` / `audit:scss` 等，`lint` / `build` 交人工。

验证分级摘要（按 `AGENTS.md`）：

| 改动面 | 最少验证 |
| --- | --- |
| 单个纯函数 / 单个组件 | `bun run typecheck` + 目标 spec（一次一个文件或同目录最小集合） |
| `features/gitPush` 的 manager / composable | `bun run typecheck` + 目标 spec；feature 目录批量运行需按文档范围和用户约定 |
| 公共层 / 写锁 / 索引 / 主进程 / IPC / 启动链路 | 全量测试须用户点名；主进程另跑 `bun run build` + `bun run smoke:app`；写锁另跑 `bun run gate:it` |
| 共享设置组件、i18n 分片 | 桌面端对应 spec；插件侧同步时另跑插件 `typecheck` + `i18n:verify` + 目标 spec |

### 0.4 应用级桌面设置入口（16 / 17 / 19 共用）

现状 `SettingsDialog.vue` 的分区是固定列表（general / categories / display / accounts / ai / gitconfig），用于 gitPush 业务设置。更新、启动器属于应用能力，不应该塞进 gitPush 业务存储。

**决定**：不新建第二个设置弹窗。给共享的 `SettingsDialog` 增加一个可选的「宿主附加分区」入口（`hostSections?: { id, label, icon, component }[]`），桌面端由 `index.vue` 注入「应用更新」「命令行启动器」等分区；插件端不传，行为和现在完全一致。这个入口位于共享组件上，实施时需要按跨仓流程同步。

开发面板（19）不放进设置弹窗：它只在开发构建存在，放在 `App.vue` 宿主层，避免把开发态 UI 带进发布链路和共享组件。

### 0.5 跨仓归属约定

每个条目在文中标注归属：

- **可同步**：涉及 `features/gitPush` 内的共享逻辑 / 组件 / 样式，实施完可按用户指令同步到插件；同步前按仓库规则重新核对样式差异。
- **仅桌面**：落在 `src/main`、`src/preload`、`src/shared`、桌面宿主、打包或发布流程，不进入插件。

同步不是一次授权：每批改动结束都要列出改了哪些文件、哪些与宿主无关、哪些依赖宿主差异，并再问一次。

## 1. 第 2 期（Git 流程）

### 7. 冲突增强

- **归属**：可同步（共享逻辑 + 共享 UI） · **工作量**：M
- **See 对应**：冲突文件逐块处理、比较 Current / Incoming、保留双方、Save & Stage。

**已有基础**：`conflictText.ts` 已能解析普通 / diff3 冲突块并支持 `ours` / `theirs` / `both`，标记不完整时拒绝写回；`ConflictResolveDialog.vue` 已能选文件、整文件取某侧、按块选择、写回并 `git add`、删除型冲突 `git rm`、终止/继续操作。`both` 目前固定为「本地在前、远程在后」，每块只展示原文，没有逐块 diff、没有上一处/下一处导航，冲突码能力判断散在组件里。

**目标与差距**

1. 让用户在写回前看到每一块的真实差异，而不只是两段原文。
2. 支持「两边都保留」的先后顺序选择。
3. 支持在同一文件内及跨文件逐块导航，解决后自动推进到下一处。
4. 把 UU / AA / DD / DU / UD / AU / UA 的可执行动作收敛为纯函数，明确二进制与删除冲突的处理边界。

**方案**

1. **纯函数：冲突块 diff**
   - 新增 `utils/conflictDiff.ts`：输入 `ConflictHunk` 的 `ours` / `theirs` 行数组，输出统一或并排视图可用的差异行；复用现有 `diff-match-patch` / `diffText` 的差异能力，不另写一套 LCS。
   - 大块限制：保留现有 80 行预览阈值；超过时只对前后截取窗做 diff，并显示「剩余 N 行」；解析失败 / 二进制 / 超大文件回退到当前原文视图。
   - 组件用 `DiffLines` 或轻量差异行组件渲染；不引入新的 diff 样式体系。
2. **纯函数：`both` 顺序**
   - 扩展 `applyConflictChoices(doc, choices, options?)` 增加 `bothOrder?: "ours-first" | "theirs-first"`，默认 `ours-first`，保持旧行为。
   - 在冲突弹窗顶部增加顺序选择（只影响选择为 `both` 的块）；`ConflictChoice` 类型本身不变，避免改动已有存储 / 调用方。
   - 测试覆盖 ours-first / theirs-first、CRLF、BOM、末尾无换行、0 块、块数不匹配。
3. **纯函数：冲突码能力矩阵**
   - 新增 `conflictCapabilities(code)`，返回 `{ canUseOurs, canUseTheirs, canUseBoth, canRemove, canEditHunks }`；`AU/UA` 只能保留存在的 stage 侧，`DU/UD/DD` 允许保留删除，`UU` 可逐块和整文件，`AA` 作为两侧都新增的冲突单独提示。
   - 组件按矩阵显示/禁用按钮，替代目前 `canRemoveFile` 的局部判断。
4. **导航与解除阻断**
   - 增加「上一处 / 下一处未解决」按钮和键盘快捷键（建议 `Alt+↑` / `Alt+↓`，不与弹窗 Esc 冲突），按「当前文件内块 → 下一个未解决文件」推进。
   - 应用当前选择成功后，如果本文件还有未解决块就跳到下一块；本文件解决完就切到下一个有冲突的文件；全部解决后显示对应操作提示（合并 / 变基 / cherry-pick / revert 的继续入口）。
   - 顶部显示进度：已解决块数 / 总块数、已解决文件数 / 总文件数。
5. **二进制与删除冲突**
   - 二进制、超大文件、标记残缺时保留「整文件取某一侧」「删除 / 保留删除」等仍然合法的动作；明确说明为什么不能逐块解决。
   - 不自动调用外部 `git mergetool`；可复制可执行的命令提示作为兜底（后续可再单独加「打开外部工具」）。
6. **保持不变**
   - `resolveConflictWithContent` 继续写文件 + `git add`；弹窗按钮文案明确为「应用并暂存」；写操作继续走写锁，不改变管理器的写语义。

**改动面**：`utils/conflictText.ts`、新增 `utils/conflictDiff.ts`、新增 `utils/conflictCapabilities.ts`（或合并进 conflictText）、`components/common/ConflictResolveDialog.vue`、`styles/ConflictResolveDialog.scss`、i18n，以及对应 spec。写回链路本身不动。

**边界与失败模式**：残缺 / 嵌套标记；`diff3` / `zdiff3` 的 base 段；自定义 merge driver 不产生标准标记；CRLF / BOM；空行与无末尾换行；二进制与超大文件；用户选文件期间文件被外部改动（读取失败 / `git add` 失败要提示，不能显示成功）；并发 `index.lock`；块非常大的显示性能。

**验证与验收**

- 纯函数：`conflictText.spec.ts` 增加顺序用例；新增 capability / diff spec。
- 真实 git：扩展 `conflictOps.git.spec.ts`（逐块选择、两边保留两种顺序、删除型冲突、二进制）。
- UI：用探针打开冲突弹窗并验证差异块、导航按钮、能力禁用态（只读，不执行写操作）。
- 验收：逐块解决后文件内容、暂存状态和继续操作语义与现在一致；旧行为（默认 ours-first、整文件策略、删除型冲突）不回归。

### 8. 对比分支完善

- **归属**：可同步 · **工作量**：M
- **See 对应**：选择本地 / 远程 base，查看自共同祖先以来的改动（含工作区），在提交列表中区分 incoming / outgoing。

**已有基础**：`CompareOps.compareRefs` 已实现日志 `A..B`、文件清单用 `A...B`；`compareFile` 支持二进制 / 超大 / 空差异状态；`CompareDialog` 已有提交列表、文件清单、逐文件 diff 和本次打开内缓存；`buildCompareDiffArgs` / `buildCompareLogArgs` 已集中构造参数。入口来自 `BranchManageDialog`：base 固定为当前分支，target 为选中分支，弹窗内不能换 ref。`compareBaseBranch` 设置只用于网页 Compare / PR 深链。

**目标与差距**

1. 在弹窗内选择 base / target，不再只能从当前分支单向对比。
2. 显示 merge-base（共同祖先）并处理无共同祖先。
3. 支持「与工作区对比」（仅当目标就是当前分支时）。
4. 显示目标独有 / 基线独有提交数，明确两个方向。

**方案**

1. **ref 列表**
   - 新增只读 `listCompareRefs(projectPath)`：`git for-each-ref` 读取 `refs/heads` 与 `refs/remotes`，输出本地分支、远程跟踪分支、短 SHA 与最近提交时间；排除符号引用（如 `origin/HEAD`），本地在前。
   - 新增纯解析器 `utils/compareRefs.ts` 并配 spec。
   - `CompareDialog` 增加 base / target 选择器与「交换」按钮；从分支管理入口打开时预填原来的 base / target，保持现有习惯。
2. **merge-base**
   - 新增 `CompareOps.mergeBase(base, target)`，执行 `git merge-base` 并取 commit 短 SHA + subject。
   - 无共同祖先时显示明确提示（不允许三点 diff），不把 git 原始报错直接当 UI 文案。
3. **提交方向计数**
   - 用 `git rev-list --left-right --count <base>...<target>` 取得「目标独有 / 基线独有」数量；解析为纯函数并测试。
   - 对比头部显示两个方向的计数；提交列表仍显示目标独有提交。提供交换两侧，方向随之互换，避免在图上硬编码 ↑↓ 造成歧义。
4. **包含工作区改动**
   - 新增 `includeWorktree` 选项，仅当 target 是当前分支 / HEAD 所在分支时可用。
   - 文件清单与单文件 diff 用 `git diff <base>` / `git diff <base> -- <file>`；提交列表仍用 `<base>..HEAD`。界面明确标注「工作区」与「未跟踪文件不计入」。
   - 不修改工作区、不进写锁。
5. **入口与状态**
   - 保留 `BranchManageDialog` 入口；`CardHeader` 传入当前分支作为默认 base。后续可在卡片操作区增加「对比当前分支」快捷入口（本项可选）。
   - 切换 base / target / 模式时清空文件缓存与选中文件；请求乱序时只接受最后一次结果。

**改动面**：`managers/CompareOps.ts`、`GitPushManager.ts` 薄转发、`components/ListView/CompareDialog.vue`、`utils/gitDiffArgs.ts`、新增 `utils/compareRefs.ts`、`utils/compareParse.ts`、i18n / 样式、spec；入口组件 `CardHeader.vue` / `BranchManageDialog.vue` 小改。

**边界与失败模式**：非法或不存在的 ref；无共同祖先；detached HEAD；未 fetch 导致远程 ref 过期；本地 / 远程同名；ref 带 `/`、中文或其他特殊字符；工作区包含未跟踪文件（明确不计）；暂存与未暂存同时存在（`git diff <base>` 已包含两者）；超大 diff / 二进制；入口从删除中的分支打开。

**验证与验收**

- `compareArgs.spec.ts`：三点 / 两点、工作区参数、`--` 与文件限定。
- `compareParse.spec.ts`：refs、方向计数、merge-base 输出。
- `compare.git.spec.ts`：远程 ref、无共同祖先、工作区脏文件、未跟踪文件排除、二进制 / 超大。
- UI 探针验证选择器、交换、merge-base 文案、工作区模式；不改工作区。
- 验收：默认入口行为与现在一致；所有查询只读，不持有写锁。

### 9. Worktree 管理页

- **归属**：可同步（共享 manager / UI 逻辑；写锁改动两侧同源） · **工作量**：L
- **See 对应**：所选仓库的 checkout 列表、分支、locked / missing；选中后才扫描改动；可打开、复制路径、定位、移除；移除前对脏工作区或锁定确认，分支始终保留。

**先澄清命名**：现有 `WorktreeOps` 是工作区变更操作（status / diff / stage / commit 等），**没有** linked worktree（`git worktree`）能力。新增能力必须用独立名字（建议 `LinkedWorktreeOps` / `GitWorktreeOps`），不得复用或重命名现有 `WorktreeOps`。

**方案**

1. **纯解析与策略**
   - 新增 `utils/worktreeParse.ts`，解析 `git worktree list --porcelain`：`worktree`、`HEAD`、`branch` / `detached` / `bare`、`locked [reason]`、`prunable [reason]`。
   - 新增纯策：是否可移除（locked / missing / dirty 的提示级别）、是否可锁定 / 解锁、branch 展示名与路径错误提示。配 spec。
2. **管理器 `LinkedWorktreeOps`**
   - 只读：`list(projectPath)`（porcelain）、`status(worktreePath)`（复用工作区状态读取，懒加载）。
   - 写操作（全部过写锁）：`add`（`git worktree add [-b new] <path> <start>` / `--detach` / 复用既有分支）、`remove`（默认不带 `--force`；脏或锁定时拒绝并返回可读原因）、`lock` / `unlock`、`prune`。
   - 分支名校验用 `git check-ref-format --branch`；路径参数始终用 `--` 分隔；绝不对分支做删除。
3. **写锁前置（红线）**
   - 现状 `ProjectWriteLock` 只按项目路径串行，linked worktree 与主仓共享 refs，却各自有独立的 index / HEAD；两个路径并发提交 / 变基 / 删除会竞争共享 ref。
   - 新增 `resolveRepoLockKey(projectPath)`（`git rev-parse --git-common-dir`，解析为绝对路径并归一化，缓存带 TTL）。
   - 扩展写锁支持显式 key；所有 ref 变更类操作（commit / amend / merge / rebase / cherry-pick / revert / reset / branch / tag / stash 变更 ref 的部分 / push / pull / fetch / worktree 管理）统一按 common-dir key 串行；纯工作区操作可保持 worktree 级 key。
   - 这是写锁红线项：必须单独一批、经用户点名跑全量测试和 `bun run gate:it`，并新增「两个 worktree 并发写 ref」的真实 git 用例。
4. **UI**
   - 新增 `LinkedWorktreeDialog.vue`，入口放在卡片头部操作的「更多」菜单或操作区（按钮只读列表，不影响主流程）。标题带项目名。
   - 列表列：路径（basename + 完整路径 tooltip）、分支 / detached / main 标记、locked / prunable 标记；懒加载选中项的 `git status` 摘要，不遍历全部 worktree。
   - 操作：「复制路径」「在资源管理器中显示」「锁定 / 解锁」「移除」「清理失效记录（prune）」；若路径对应已有项目则显示「切换到该项目」，否则提供「添加为项目」（打开现有添加弹窗并预填路径）。**不新建窗口**（18 多窗口待确认）。
   - 添加表单：模式（新分支 / 既有分支 / detached）、路径选择（复用 `window.desktop.pickDirectory`）、起点 / 分支名；成功后刷新列表，不自动新增项目。
   - 移除确认：脏 / 锁定 / 缺失分别说明原因与后果；不提供双击强制；分支始终保留。
5. **刷新与观察**
   - v1 打开弹窗、执行写操作后手动刷新列表；`gitDirDomains.ts` 目前刻意忽略 `worktrees/`，本项不顺带打开该监听，避免增加无关事件。
   - 选中项状态读取失败不清空其它 worktree；缺失目录显示为 missing 而非报错。

**改动面**：新增 `managers/LinkedWorktreeOps.ts`、新增 `utils/worktreeParse.ts` + spec、`managers/ProjectWriteLock.ts`（显式 key）、`GitPushManager.ts` 薄转发、`components/ListView/LinkedWorktreeDialog.vue`、样式、i18n、入口 `CardHeaderActions.vue` / `CardHeader.vue`；涉及写锁调用方的 manager 改动范围需在实施前单独列清单确认。

**边界与失败模式**：Windows 路径与长路径；路径含空格；worktree 路径已存在或非空；分支已被其它 worktree 检出；bare 仓库与根 worktree；`prunable` 路径缺失；锁原因含特殊字符；用户手动删目录；并发 remove / prune；分支保留校验；submodule 场景；权限不足；Windows 文件占用导致移除失败。

**验证与验收**

- `worktreeParse.spec.ts`：main / linked / detached / bare / locked / prunable / 多行原因。
- 新增 `linkedWorktree.git.spec.ts`：add（新分支、既有分支、detached）、list、lock/unlock、dirty 拒绝 remove、force 语义仅按确认路径、prune、分支保留。隔离全局 git 配置。
- 写锁：新增双 worktree 并发读写用例；经用户点名跑全量 + `gate:it`；涉及写锁的改动必须等用户确认后再动。
- UI 探针：打开弹窗、列表渲染、选中懒加载、移除确认（不真正执行破坏性操作）。
- 验收：不改变既有「工作区」语义；不删除分支；多 worktree 并发写 ref 不再竞争。

### 10. 自动 fetch

- **归属**：可同步（若插件侧使用同一 probe 配置同步修改） · **工作量**：S
- **See 对应**：打开仓库即 fetch，定时 fetch 只更新远端引用，不动工作区。

**重要事实**：自动 fetch **已经实现**，不是从零新增。现有 `probeConfig.network` 是三层探测的第 3 层：

- 默认关闭；间隔范围 5 分钟 ~ 60 分钟，默认 10 分钟；重聚焦补 fetch 阈值默认 30 分钟；
- 串行遍历项目，30 秒单项目超时，跳过「需同步」视图刚查过的项目；
- 调 `scheduler.refreshRemote`，行为是刷新远程配置 → fetch → 状态重查，**不会 pull**；
- 只在面板可见、窗口聚焦、未暂停时运行。

**剩余差距**

1. 设置 UI 只能开关，不能设置间隔和重聚焦阈值。
2. 面板启动 / 重新激活后要等一个完整间隔才会第一次 fetch；See 是打开即 fetch。
3. 用户看不到自动 fetch 的「何时运行 / 上次结果」。
4. 「每 2 分钟 fetch」与当前仓库刻意设置的 5 分钟下限冲突，需要明确取舍。

**方案**

1. **设置暴露**：在 `ProbeSettingsSection.vue` 的「网络轮询」下增加间隔（分钟）与重聚焦补 fetch 阈值输入，复用 `clampProbeConfig` 的钳位和现有草稿提交模式；开关关闭时输入禁用。文案说明「只 fetch，不会 pull；仅在面板可见时运行」。
2. **首次抓取**：网络轮询开启时，在面板启动 / 恢复可见后若距上次成功网络轮询超过一个间隔（或本次启动尚无记录），经短防抖先跑一轮，再按现有间隔调度。必须复用 `isFresh` 与在途合并，不能产生第二条并发链；关闭时行为不变。
3. **状态可见性**：在探测配置旁增加一行只读状态（上次网络检查时间 / 上次是否有变化 / 当前是否运行中），由 `useGitProbe` 现有网络轮询回调扩展或一个只读 getter 提供；不新增持久化字段，不进入项目导出。
4. **不自动 pull、不默认打开**：保持默认关闭；不把 fetch 失败弹成打扰式 Toast，最多在设置状态行记录。远端新提交通知不属本项（留给后续通知能力）。
5. **默认值决定**：建议保留最小 5 分钟、默认 10 分钟，不照抄 See 的 2 分钟（减少远程压力、与现有设计一致）；如果用户明确要求 2 分钟，只下调 `PROBE_NETWORK_INTERVAL_MIN` 并同步文档。

**改动面**：`types/probeConfig.ts`（如需新增字段则不破坏旧配置）、`composables/useGitProbe.ts`、`composables/useGitProbe.spec.ts`、`ProbeSettingsSection.vue`、i18n；如加状态回调则 `ListView/index.vue` 小改。**不改网络执行语义**。

**边界与失败模式**：离线 / 超时 / 远程不可达；面板隐藏或窗口失焦时到期不跑；暂停状态下不跑；刚手动刷新过的项目不重复 fetch；多项目串行期间用户切走；配置读取失败的兜底；用户把间隔改小后立即重排定时器。

**验证与验收**

- `probeConfig.spec.ts`：新输入钳位、旧配置兼容、默认值不变。
- `useGitProbe.spec.ts`：开启后首轮触发、在途合并、关闭不触发、隐藏不触发、fetch 只调用既有 `refreshRemote`。
- UI 探针：设置输入保存后重开仍生效；不修改真实项目。
- 验收：默认仍关闭；启用后只 fetch 不 pull；不增加额外 git 进程风暴。

### 11. 行号链接

- **归属**：可同步 · **工作量**：M
- **See 对应**：复制当前行 / 选区的引用或 GitHub 等宿主的永久链接。

**已有基础**：`DiffLines.vue` 已显示行号并支持暂存用的行勾选，但没有「链接选择」；`DiffViewBar.vue` 是审阅栏按钮容器；`platform.ts` 只有 `buildCompareUrl`；`logLinks.ts` 是脚本输出 URL 切分，和仓库链接无关；`WorkspaceFilePreview` 源码预览没有行号列。**需要新建 permalink 构造器。**

**方案**

1. **纯函数：链接构造**
   - `utils/repoLinks.ts`：`buildCommitUrl`、`buildFileLineUrl`、`formatLineReference`。入参明确包含平台、仓库 web 根或 remote URL、ref、相对路径、起止行。
   - 首批支持 GitHub 与 Gitee（均由现有 `PLATFORM_META` 的链接 / remote 推导 web 根）；Gitea / CNB 在没有验证真实 URL 形态前只输出纯文本引用，不生成可能错误的链接。
   - 路径逐段 URL 编码，保留 `/`；ref 中的 `/` 保留、其它字符编码；行区间：单行 `#L12`，多行 `#L12-L20`（具体锚点按平台常量表）。
   - `buildCommitUrl` 用于提交级永久链接；`formatLineReference` 输出 `path:line` 或 `path:start-end`；不支持 / 缺 remote 时回退纯引用。
   - 只生成 https web URL；不拼 token、不放凭据、不打开未经校验的 URL（继续走 `openRepoWebUrl` 的白名单）。
2. **差异行选择**
   - 扩展 `DiffLines`：新增可选的「链接选区」模式（建议点击行号，Shift+点击选择同一侧连续范围；选中行高亮）。与现有暂存勾选列共存，互不触发。
   - 纯函数 `utils/diffLineSelection.ts` 负责从选中行计算旧侧 / 新侧的行区间；选择跨增删行时只允许同一侧（新侧用新行号，旧侧用旧行号）。
   - `DiffViewBar` 增加「复制引用」「复制永久链接」两个动作；无选区或当前上下文不支持时禁用 / 隐藏；点击后走现有剪贴板工具并给 Toast 反馈。
3. **各审阅场景的 ref 语义**
   - 提交 diff（`CommitFileDiffDialog` / 审阅标签中的 commit tab）：新侧使用提交 hash，旧侧使用父提交（根提交无旧侧）。文件路径取该版本路径（删除 / 重命名用对应路径）。
   - 分支 / 提交对比：新侧用 target ref（若 target 是 commit 则用 hash），旧侧用 base ref。
   - 工作区 diff：只有工作区新侧的链接可指向当前分支（若当前分支存在）；旧侧指向 HEAD。无 remote 或无法确定分支时只给纯文本引用；不声称工作区未提交内容存在于远端。
   - `WorkspaceFilePreview` 源码视图纳入第二阶段：先加行号列，再复用同一套选区 / 链接能力；没有行号之前不强行做预览链接。
4. **入口与反馈**
   - 相关宿主把 `linkContext`（project、base/target 或 commit、路径、平台映射）传给 `DiffViewBar` / `DiffLines`；组件本身不读 manager。失败（无 remote / 不支持平台）时回退复制引用并给出简短提示。

**改动面**：新增 `utils/repoLinks.ts`、`utils/diffLineSelection.ts`、对应 spec；`components/common/DiffLines.vue`、`DiffViewBar.vue`、`CommitFileDiffDialog.vue`、`DiffStreamDialog.vue`、`CompareDialog.vue`、`FileHistoryDialog.vue`（如适用）；`WorkspaceFilePreview` 行号（第二阶段）；母组件上下文透传；i18n / 样式。

**边界与失败模式**：根提交没有旧侧；文件删除 / 重命名 / 复制；跨 hunk 的选区；仅选择删除行；子模块；路径含空格、`#`、`%`、非 ASCII；Windows 分隔符转 `/`；分支名含 `/`；无 remote、remote 为本地路径或未知平台；私有仓库链接在浏览器中需登录（仍可复制）；Gitea / CNB 锚点未确认。

**验证与验收**

- `repoLinks.spec.ts`：GitHub / Gitee URL、单行 / 多行、路径/ref 编码、缺失 remote 回退引用、Gitea/CNB 不生成坏链。
- `diffLineSelection.spec.ts`：单侧范围、跨增删行拒绝、旧侧/新侧映射。
- 目标 UI 探针：选择行后按钮出现、点击只写剪贴板（不写仓库）；构建后检查 `typecheck`。
- 验收：在提交 diff、对比、工作区 diff 中得到的链接与该版本文件位置一致；无链接能力时至少得到可用的 `path:line`。

### 15. 任务输出增强

- **归属**：可同步 · **工作量**：S/M
- **See 对应**：任务面板点击 `file:line` 打开文件、停止任务、限制保留输出、关闭工作区取消任务。

**已有基础**：`ScriptRunnerPanel.vue` 已能识别并运行项目脚本、停止、复制、清空、接入运行中的会话；`ScriptSessionStore` 已限制 8 个运行中会话、每项目最近 3 个已结束会话、日志 200k 字符（超出裁到 150k）；日志里已能把 http(s) 识别成链接。`ScriptExecutor` 用 shell 启动项目脚本并杀进程树。

**剩余差距**

1. 日志中的 `file:line(:column)` 不可点击；点击后不能跳到工作区预览的对应行。
2. 日志被截断时没有提示，用户不知道前面内容已丢。

**与 See 的刻意差异**（需要写进文档、不要误当缺陷）：

- 现有脚本会话在收起 / 关闭工作区浏览器后继续运行，并支持最多 8 个并发运行会话；**不采用** See 的「一窗口单任务、关闭工作区即取消」。这是现有有意设计，改为关闭即杀会破坏 dev server 等使用场景；如要改，应另立决策。

**方案**

1. **纯函数：输出链接解析**
   - 新增 `utils/outputLinks.ts`（或扩展 `logLinks` 但保留旧 API 兼容）。先识别 http(s) URL，再识别文件位置：
     - `相对/或绝对路径:行号`、`路径:行号:列号`；Windows 盘符 `C:\...` 不能把盘符冒号当分隔符；
     - 常见构建器格式 `file(line,col)`、`file:line:col: error ...`；
     - 忽略 `http://`、`https://`、`node:fs`、单独的数字 / 版本号，避免误判。
   - 返回片段：普通文本、URL、文件引用（原始路径、行、列）；纯函数配 spec，覆盖 tsc / eslint / vite / dotnet build 风格输出、Windows 路径、含空格路径、括号结尾标点、ANSI 已剥离的输入。
   - 路径解析与权限校验在点击时做：优先按脚本 `cwd`（若在项目根内）再按项目根解析；使用 `resolveWorkspacePath` 风格限制在项目内，越界或不存在则不显示为可点击文件链接。
2. **点击跳转**
   - `ScriptRunnerPanel` 接收项目路径并发射 `openFile(path, line, column)`；`WorkspaceExplorerDialog` 接收后复用刚完成的搜索定位状态（`selectedPath` + `focusLine` + `focusColumn`），右侧预览滚动并高亮。可在文件树 / 搜索 / 脚本三种来源间共用定位逻辑。
   - 保留已有网页 URL 点击行为；同一段文本不要同时渲染成两种链接。
3. **截断可见**
   - `ScriptSessionStore` 在日志裁剪发生时记录会话级 `truncated` 标志；面板在输出区显示「仅保留最近 N KB」类提示，不改变裁剪策略。`clearLog` 清空时复位该标志。
   - `ScriptSessionStore.spec.ts` 增加超限裁剪、标志复位、读取快照用例。
4. **测试与交互**
   - 输出区保持等宽、可滚动；链接点击后不抢走脚本列表的选中状态。
   - 不改变 `ScriptExecutor` 的进程启动 / 终止语义。

**改动面**：新增 `utils/outputLinks.ts` + spec、`ScriptRunnerPanel.vue`、`ScriptSessionStore.ts`（truncated 标志）、`WorkspaceExplorerDialog.vue`（事件连接）、i18n、可能的样式小改。

**边界与失败模式**：Windows 盘符与 UNC 路径；带空格 / 括号的路径；构建器输出带行列和错误前缀；链接跨日志 chunk 被切断（按已物化日志解析，若分块边界导致识别不到可接受，需在 spec 注明）；路径在项目外；文件被删除；脚本 cwd 不在项目内；URL 里含 `:端口` 不能误判成文件；日志截断恰好切断链接。

**验证与验收**

- `outputLinks.spec.ts`；`ScriptSessionStore.spec.ts` 新增截断用例。
- UI 探针：在现有工作区弹窗中触发脚本输出（优先使用无害的测试脚本 / 只读方案），点击 `file:line` 确认选中文件与预览定位；不运行会修改仓库的脚本。
- 验收：URL 链接行为不回归；日志仍受上限约束；8 会话并发与「收起/关窗不断」语义不变。

## 2. 第 3 期（架构 / 交付）

### 4. 标签页审阅

- **归属**：可同步（审阅组件与状态）；宿主细节按需保留 · **工作量**：L
- **See 对应**：preview 与 pinned 标签、标签右键关闭、单标签时隐藏标签栏；分栏 / 多编辑器组在 See 中存在，本项暂不做。

**现状**：工作区文件树、搜索、预览与脚本面板在 `WorkspaceExplorerDialog.vue`；文件历史从预览打开，是嵌套的 `FileHistoryDialog`；提交文件 diff 由 `CommitFileDiffDialog` 在 `CommitFilesList.vue` / `ListView/index.vue` 中打开；变更流 diff 由 `DiffStreamDialog` 在 `WorkingTreePanel.vue` 中打开；分支对比 `CompareDialog` 由 `CardHeader.vue` 打开。

**目标**：把「审阅内容」集中到同一个可切换的标签区，避免每看一个文件就叠一层弹窗、关闭后丢上下文。

**决定**

- v1 **复用 `WorkspaceExplorerDialog` 作为审阅宿主**：左侧保持文件树 / 搜索，右侧由单文件预览改为审阅标签区；底部脚本面板不变。不新建顶层视图或窗口（多窗口待确认）。
- 标签只在**同一个项目内**存在；不跨项目混排（跨项目需要多窗口 / 多 manager 设计，留到 18）。
- 单标签且未固定时隐藏标签栏，沿用当前头部；出现第二个标签或任一固定标签时显示。
- 不做编辑器本体、不做未保存内容确认（全部只读）；不做分栏 / 多编辑器组（后续评估）。

**方案**

1. **纯逻辑：标签模型**
   - 新增 `utils/reviewTabs.ts` + spec：`ReviewTab` 判别联合（`file` / `commit` / `history` / `compare`，后续可扩展 `pr`）；唯一键按「类型 + 目标」生成；操作包括 `open`、`openPreview`、`pin`、`activate`、`close`、`closeOthers`、`closeRight`、`closeAll`；关闭当前标签后激活相邻标签；打开已存在标签时激活而非重复。
   - 预览标签语义：从文件树 / 搜索结果单击打开 preview，新的 preview 替换上一个未固定的 preview；双击、显式「固定」或提交 diff / 历史 / 对比等显式动作打开 pinned 标签。
   - 标签状态按项目 id 存内存（模块级 Map），关闭并重开审阅宿主时仍在本次会话内保留；项目被删除 / 移除时清理。持久化留给 5 会话恢复。
2. **标签栏 UI**
   - 新增 `ReviewTabBar.vue`（或放在 `WorkspaceExplorerMain.vue` 右栏上方）：标签标题、固定标记、关闭按钮、溢出滚动；右键菜单提供「关闭 / 关闭其他 / 关闭右侧 / 关闭全部」。
   - 不引入新交互快捷键作为必需项；`Ctrl+W` 等不全局接管，避免和窗口 / 宿主冲突。
3. **内容组件抽取**
   - 把 `CommitFileDiffDialog.vue`、`FileHistoryDialog.vue`、`CompareDialog.vue` 的「弹窗外壳」和「内容」拆开，内容组件接收已有 props/数据与 `embedded` 场景；`WorkspaceFilePreview` 直接作为文件标签内容。
   - 审阅宿主同一时间只渲染当前激活标签的内容（保持内存可控）；切换回来时用标签数据 / 已有缓存恢复；不在后台挂载大量大 diff。
4. **入口迁移顺序**
   - 第一步：文件树 / 搜索结果 → 文件预览标签；文件历史 → history 标签；先验证预览 / 固定 / 关闭逻辑。
   - 第二步：提交文件列表 / 提交 diff → 打开审阅宿主并创建 commit 标签；把原 `CommitFilesList.vue` 与 `ListView/index.vue` 的弹窗入口改到新宿主，旧弹窗在迁移完成前保留回退。
   - 第三步：分支对比 → compare 标签；变更流 diff 视内容组件拆分成本决定是否纳入（如纳入，作为 changes 标签）；文件历史与对比的原独立弹窗在入口全部迁移且验证后再删。
   - 迁移期间不改 `WorkingTreePanel` 的 diff 取数与暂存逻辑；只换承载壳。
5. **联动**
   - 搜索点击结果打开文件标签并携带行 / 列定位（复用 `openSearchResult` 逻辑）。
   - 脚本输出点击文件（第 2 期 15）也复用同一 tab 打开逻辑。
   - 标签打开 / 关闭不修改工作区；退出 / 关闭不清空脚本会话。

**改动面**：新增 `utils/reviewTabs.ts` + spec、`components/ListView/ReviewTabBar.vue`、`WorkspaceExplorerDialog.vue`、`WorkspaceExplorerMain.vue`、`WorkspaceFilePreview.vue` 的 props；抽取 `CommitFileDiffContent` / `FileHistoryContent` / `CompareContent`（具体命名实施时定），修改相关入口组件与 `cardServices` / 事件；样式与 i18n。

**边界与失败模式**：大 diff 缓存占内存；同一文件同一行重复打开；关闭文件后返回占位；历史 / 对比标签切项目；Markdown 渲染与搜索源码视图切换；标签的焦点归还；嵌套弹窗（旧弹窗仍在时）的遮罩层叠；项目被删除时清理内存状态；并发打开同一标签（去重）。

**验证与验收**

- `reviewTabs.spec.ts`：preview 替换、pin、去重、关闭其他 / 右侧、边界关闭、激活邻居。
- `typecheck` + 目标 spec；涉及入口或共享持久化时按需扩大。
- UI 探针：打开多个文件、固定、右键关闭、切换提交 diff 与历史后关闭重开；核对无写操作。
- 验收：所有原有入口仍可到达相应内容；单标签外观与现在一致；关闭弹窗不残留脚本会话 / 写锁 / 文件句柄。

### 12. PR 审阅

- **归属**：仅桌面（v1） · **工作量**：L（只读 M/L；发布写操作另加）
- **See 对应**：用 `gh` 读取当前分支 PR、按上次审阅以来查看、行内讨论、Viewed / 草稿、提交 review。

**决定**：v1 **只做 GitHub，通过 `gh` CLI**；不自建 OAuth、不存 GitHub Token。平台 API + PAT 的路线（旧路线图 F11）不在本项实现。GitLab / Gitee / Gitea 的 PR/MR 留作后续。

**分阶段范围**

- **M1 只读**：PR 元信息、提交、文件、diff、已有评论 / 线程、当前分支关联 PR；本地记录 viewed 文件状态。
- **M2 本地草稿 + 发布**：行内草稿保存在本机；发布 review / 解决讨论需二次确认；任何 API 写操作都在确认后执行。
- **M3 增强**：按「上次审阅以来」查看（需要上次审阅 SHA 与 compare 数据）、过滤已查看文件；如数据模型复杂可后置。

**方案**

1. **命令执行层 `GhOps`**
   - 使用 `getNodeProcessModules` 的 `execFile` 风格调用（`shell:false`），显式超时、缓冲上限、取消；不把 PR 内容 / 输出写入日志。
   - 检测：`gh --version`、`gh auth status`、`gh repo view --json nameWithOwner`（或从 remote URL 推导 owner/repo 并校验）。
   - 命令（在项目目录执行）：`gh pr view <n> --json ...`、`gh pr list --json ...`、`gh pr diff <n>`、`gh api` 读取评论 / 审阅线程；发布：`gh api` 创建 review、回复 / 解决线程（仅 M2）。
   - 错误分类：gh 未安装、版本过旧、未登录、无仓库权限、网络 / 限流、PR 不存在、非 GitHub remote；都给可操作文案且不阻塞主流程。
2. **数据模型与纯解析**
   - 类型：`PullRequestSummary`、`PullRequestFile`、`PullRequestCommit`、`ReviewThread` / `ReviewComment`、`ReviewDraft`。
   - 纯解析 `utils/prReview.ts`：解析 `gh pr view --json` / `gh api` 返回的 JSON；把评论按文件、回复关系、resolved/outdated 状态分组；解析 PR URL / 分支关联；测试只用静态 fixture，不依赖 gh。
   - diff 复用 `parseDiffLines`；PR 文件路径只用于展示 / 与本地 remote 对应，不用来执行本地命令。
3. **本地状态**
   - 只存本机：`viewed` 文件集合、草稿评论、上次审阅 SHA；键 = `repo 标识 + PR 号 + head SHA`；可用现有 TypedStorage / JSON 槽或 localStorage，**不进入项目导入导出，不跨设备同步**。
   - head SHA 变化时：草稿标记为过期 / 与旧行号脱钩，不允许直接发布；已 viewed 状态可保留或提示重新确认。发布前校验 head SHA 未变（PR 已 push 新提交时要求刷新）。
   - 发布前必须二次确认（列出将发布的评论数 / 事件 / PR 编号）；成功后清空已发布草稿，失败保持草稿并提示。
4. **UI**
   - 入口：GitHub 项目卡片操作 / 更多菜单或命令面板「审阅 Pull Request」；若第 4 项审阅标签已完成，PR diff 复用标签宿主；否则 v1 用独立 `PullRequestReviewPanel.vue` 弹窗，后续并入标签。
   - 显示：PR 标题 / 编号 / 作者 / 分支 / 状态、提交列表、文件列表（Viewed 标记）、diff、已有讨论线程、草稿表单；加载 / 空 / 错误状态明确。
   - 行内草稿需要选定 diff 行（可复用行选择基础设施）；行号过期或不在 diff 中时禁止发布。
5. **安全**
   - 不读取 / 不保存凭据；不把 gh 输出中的 token 或环境变量写入日志；`gh` 参数逐个传入，禁止 shell 拼接；PR 编号只接受数字或合法 PR URL。
   - 外部链接继续走 `openRepoWebUrl`（https 白名单）；发布动作由用户显式触发。

**改动面**：新增 `managers/GhOps.ts`、`utils/prReview.ts` + spec、`components/.../PullRequestReviewPanel.vue`（或并入审阅标签）、i18n、项目卡片入口 / 命令面板；可能新增`ghPath` 设置（如需允许指定 gh）。**不新增网络凭据存储。**

**边界与失败模式**：gh 缺失 / 未登录 / 旧版本；PR 来自 fork；draft / merged / closed PR；超大 PR 与限流；head 变更导致评论 outdated；删除文件 / 重命名路径；多行评论与 reply 线程；离线；无 review 权限；重复发布；并发提交同一 review。

**验证与验收**

- `prReview.spec.ts`：fixture 解析（view JSON、diff、线程、outdated、fork、空评论）、草稿键与 head 失效、发布前校验、错误分类。
- `GhOps` 命令构造 / 超时 / 取消用注入 runner 测试；真实 gh 仅手工验证（CI 不一定有 gh / 登录）。
- 桌面 `typecheck` + 目标 spec；如并入共享审阅组件需按第 4 项要求。
- 验收：读操作不改 GitHub 状态；发布必须显式确认；head 变化后旧草稿不误发。

### 13. 预览扩展

- **归属**：可同步（共享预览） · **工作量**：M
- **See 对应**：Markdown / 图片 / 视频 / 音频 / 二进制 hex 视图（偏移跳转、hex 搜索、复制范围）。

**现状**：`workspaceFile.ts` 的 `WorkspaceFileKind` 只有 `text | markdown | image`；预览上限文本 256 KB、图片 2 MB；binary / oversized 只显示提示和外部打开；CSP 的 `media-src` 为 `'self' blob:`（打包态生效），因此不能直接用 `<video src="file://...">` 流式播放。

**方案**

1. **媒体预览（视频 / 音频）**
   - 扩展文件分类与 MIME 映射：新增 `video` / `audio` 大类（mp4 / webm / mov / m4v / mp3 / wav / ogg / flac / m4a 等，具体列表在实现时按浏览器可解支持收敛）。搜索等消费方改为只扫描 `text` / `markdown`，避免把媒体当文本。
   - v1 通过**有上限的整文件读取生成 `blob:` URL** 播放（例如 64 MB 上限，常量可配）；CSP 已允许 `blob:`，不需要改主进程。超限时显示「文件过大，无法内置预览」并提供用默认程序打开。切换文件 / 卸载时必须 revoke URL 并暂停播放。
   - `<video controls preload="metadata">` / `<audio controls>`，不自动播放；无声视频 / 无音轨不报错。
   - 若后续需要超大视频流式播放，再单独设计主进程自定义协议或安全白名单，不在本项一并做。
2. **二进制 / 任意文件 hex 视图**
   - 新增纯函数 `utils/hexView.ts`：字节行格式化（偏移、16 字节 hex、ASCII）、页尺寸 / 偏移换算、hex 文本解析（接受 `0x` / 十进制 / 十六进制偏移）、选区范围、搜索输入解析（文本 / `hex:` 字节模式）及搜索分块拼接。配 spec。
   - 新增 `HexViewer.vue`：按页读取文件（不整文件进内存），显示偏移 + hex + ASCII；支持跳转偏移、在文件内搜索（分块流式扫描，需支持跨块命中）、选择字节范围并复制 hex / ASCII / 偏移。读取取消 / 切文件时丢弃旧结果；显示文件大小与当前页范围。
   - 读取函数放 `utils/workspaceFile.ts` 或新的 `workspaceBinary.ts`：基于 `node:fs` handle 读取指定区间，限制单页 / 单次读取字节数；路径继续经 `resolveWorkspacePath` 校验。二进制嗅探 / 图片识别继续复用现有常量。
   - 预览主体：`WorkspaceFilePreview` 增加「以十六进制查看」入口（二进制、超大、以及任意文件的「查看字节」），可切换回普通提示 / 文本预览；二进制不再只提供外部打开。
3. **Markdown / 图片**：已有能力不重做。Markdown 在搜索定位时的源码视图和本次 hex 视图共用同一「源 / 渲染」状态管理，避免两套切换逻辑。
4. **样式与交互**：继续使用 `we-preview-*` 样式命名与现有 Token；hex 视图等宽字体、等宽列，窄窗口下可横向滚动，不引入新字号档位（尤其是插件侧）。

**改动面**：`utils/workspaceFile.ts`（分类 / MIME / 区间读取 / preview kind）、新增 `utils/hexView.ts` + spec、`WorkspaceFilePreview.vue`、新增 `HexViewer.vue`、`styles/WorkspaceExplorer.scss` 或新 `HexViewer.scss`、`useWorkspaceFilePreview.ts`（如需要媒体结果类型）、`useWorkspaceSearch.ts`（媒体跳过）、`workspaceFile.spec.ts`、i18n。

**边界与失败模式**：超大文件（媒体超限 / hex 分页）；视频编码浏览器不支持；文件在预览期间变化 / 删除；内存与 blob URL 泄漏；搜索跨块命中与取消；偏移越界；大小写 hex；空文件；奇数长度 hex；权限错误；路径越界；CSP（保持 blob，不改策略）；音频与视频同时存在时不抢占资源。

**验证与验收**

- 纯函数：`hexView.spec.ts`（格式化、分页、搜索、跨块命中、偏移解析）、`workspaceFile.spec.ts`（分类 / MIME / 上限 / 二进制）。
- 目标 UI 探针：打开一个有内容的媒体 / 二进制（只读）验证 type、控件存在与超限提示；不启动下载 / 写操作。
- 验收：搜索仍只扫文本文件；CSP 不再扩大；切文件后 blob URL 被释放；hex 不整读大文件。

### 14. 信任模型

- **归属**：可同步思路；存储按宿主实现 · **工作量**：M
- **See 对应**：打开源码目录时要求信任，未信任不启动语言服务器 / 工具链，且不执行仓库内可执行文件。

**现状**：没有项目信任概念。`ScriptRunnerPanel` 可直接运行由项目文件识别出来的脚本（shell）；`BfgOps` 会启动 java / BFG；`GitExecutor` 运行 git，而 git 自身会执行仓库 hooks / 可能受仓库本地配置影响（如自定义 fsmonitor 等）；外部 IDE / 终端入口由用户主动打开，用户能看到命令。

**决定（v1 范围）**

- 信任对象是「GitDesk 主动启动的非 git 外部程序 + 项目脚本」：项目脚本运行、BFG 清理。BFG 已有的二次确认和备份仍然保留，信任只是前置门槛。
- 纯只读 git 操作、读取文件、搜索、查看历史**不需要**信任。
- 打开外部终端 / IDE 不自动替用户执行项目代码，不纳入本项强制门槛（用户自己能决定运行什么）。
- Git hooks 与 git 仓库本地配置带来的代码执行属于 Git 自身行为，v1 不拦截；在提示文案与文档中如实说明这一残余风险（避免让用户误以为信任模型能阻止 hook）。如果后续要覆盖，需要单独设计（例如禁用 hook / 隔离 config 的写操作路径）。
- 信任按**解析后的真实本地路径**记录，不跟随项目配置导入导出；同一仓库换路径 / 换机器需要重新信任。

**方案**

1. **存储与模型**
   - 新增 `ProjectTrustStore`（本地 JSON 槽，例如 `trusted-projects`）：`normalizedPath → { trustedAt, projectId? }`；不写进 `GitProject` 导出白名单，不进入项目导入导出契约，不做跨设备同步。
   - 写入前用 `resolveValidPath` / 真实路径归一化（大小写、尾斜杠按 `normalizePathKey`）；撤销信任、项目删除、路径变更时清理对应条目（或保留路径但不匹配项目）。
   - 只记录最小信息：路径、时间、可选项目 id；不保存命令内容 / 用户数据。
2. **策略与守卫**
   - 纯函数 `trustDecision(trustSet, resolvedPath, mode)`：`untrusted` / `trusted` / `once`；默认未信任。
   - 中央守卫（例如 `useProjectTrust` / `ensureProjectTrust(project, purpose)`）：返回可执行 / 需确认 / 拒绝，UI 层统一弹 `TrustProjectDialog`。脚本启动入口（`ScriptRunnerPanel.runScript`）和 BFG 启动入口必须在启动前调用；测试注入/直接调用 `ScriptSessionStore.start` 的路径也要能验证「未经过守卫不启动」（最好把启动包装集中到一个函数）。
   - 不把信任检查塞进 `ScriptExecutor` / `BfgOps` 的纯执行器内部，避免破坏它们的可单测性；守卫放在 UI / 编排层并明确所有入口。
3. **提示界面 `TrustProjectDialog.vue`**
   - 显示项目名、真实路径、将要运行的脚本 / 工具名称与命令（若有）；说明只影响 GitDesk 发起的执行，只读 git 不受影响，并说明 hook 残余风险。
   - 按钮：`取消`、`仅本次运行`（会话内存，不落盘）、`信任此项目并运行`（持久化）。不提供「信任所有项目」。
   - 拒绝后不执行；取消不产生副作用。撤销信任：在编辑项目弹窗或设置「受信任项目」列表中移除（修改项目路径后旧信任自动失效）。
4. **导入 / 迁移**
   - 项目导入、转移导入、扫描导入一律不携带信任；新项目首次运行脚本 / BFG 必须重新确认。

**改动面**：新增 `managers/ProjectTrustStore.ts`、`composables/useProjectTrust.ts`、`components/common/TrustProjectDialog.vue`、项目编辑弹窗或设置分区（撤销列表）、`ScriptRunnerPanel.vue`、BFG 入口组件、i18n、存储登记；如有新 JSON 槽需要宿主适配（桌面 / 插件可能不同）。

**边界与失败模式**：项目多设备路径（按实际解析路径判定）；项目路径迁移 / 符号链接 / 大小写；信任存储损坏或不可写（失败时按未信任处理，不能默认放行）；同一路径被其它项目复用（路径相同即同一工作区，需在提示中说明）；并发运行请求重复弹窗（需排队或复用同一确认）；用户点「仅本次」后再次运行仍需确认；BFG 运行中撤销信任不打断当前进程但阻止后续。

**验证与验收**

- `ProjectTrustStore` / policy 的纯函数 spec；存储读写与损坏回退；项目路径变化后失效。
- 编排层测试：未信任拒绝时不调用 `ScriptSessionStore.start`；信任后调用；仅本次不写盘。
- UI 探针：打开信任确认弹窗、取消后无进程；不执行真实项目脚本。
- 验收：首次运行项目脚本 / BFG 必须被拦截；导入项目不带信任；只读功能与现有工作流不受影响。

### 16. 应用内更新

- **归属**：仅桌面 · **工作量**：M（含发布基础设施准备）
- **See 对应**：后台检查更新并安装；稳定 / 金丝雀通道；后台更新；当前用户不可写的安装不自动更新。

**现状**：`package.json` 只有 `electron-builder`，没有 `electron-updater` 依赖，也没有 `publish` 配置 / 发布工作流；主进程没有 update IPC；应用菜单已移除，设置弹窗是 gitPush 业务设置。

**决定**

- 使用 `electron-updater`（主进程）+ GitHub Releases 或等价 feed；**仅 NSIS 安装版启用自动更新**；portable 版只能检查更新并提示下载（不自动替换）。
- v1 只做稳定通道；金丝雀 / 预发布通道作为后续可选。自动更新可靠的前提是 Windows 代码签名；没有签名时不能承诺安全、无人值守的更新。
- 更新检查默认启动后延迟自动检查（可在设置关闭）；**下载与安装由用户显式触发**；不静默重启。
- 应用级 UI 通过 0.4 的宿主附加分区注入，不新建第二套设置入口。

**方案**

1. **主进程更新模块**
   - 新增 `src/main/updater.ts`：封装 `autoUpdater` 的 check / download / quitAndInstall；事件归一化为 renderer 可消费的状态机（idle / checking / available / not-available / downloading / downloaded / error）；记录上次检查时间与错误分类。
   - 安装方式判定：便携版（`PORTABLE_EXECUTABLE_DIR` / 现有 paths 逻辑）、安装目录当前用户是否可写；不可自动安装时只允许下载 / 打开发布页。
   - 启动检查延迟执行；手动检查不受延迟限制；关闭检查后不发请求。网络错误不影响应用启动。
   - 更新源 / 签名校验使用 electron-updater 默认校验 + 平台签名；feed 必须 HTTPS；禁止降级（除非用户明确操作）。
2. **IPC / preload（四步）**
   - `src/shared/constants.ts` 新增通道（如 `update:check` / `update:download` / `update:install` / `update:state` 事件）。
   - `src/shared/types.ts` 增加 `DesktopBridge` 方法与状态/错误类型；`src/preload/index.ts` 挂桥 + 事件订阅（返回取消订阅函数）；`src/main/ipc.ts` 处理并校验入参。
   - 主进程只接受白名单动作，不把任意路径或 URL 传给 updater；renderer 只消费状态。
3. **渲染层 UI**
   - `host/` 下新增 `AppUpdatePanel.vue`，通过 0.4 的 `hostSections` 注入 SettingsDialog（标签如「应用更新」）：当前版本、上次检查时间、立即检查、下载进度、重启安装、自动检查开关、便携/不可写安装时的说明与发布页链接。
   - 发现可用更新 / 下载完成时用 `showMessage` 提示（可带操作按钮，例如「重启安装」）；不弹浏览器网页。
4. **发布基础设施（实施前确认）**
   - `electron-builder.yml` 增加 `publish`（GitHub Releases 需 owner/repo；或 generic HTTPS feed）与 NSIS 相关配置；`package.json` 把 `electron-updater` 放 `dependencies`（主进程运行时需要），版本与 Electron 45 兼容。
   - 版本号、CHANGELOG、tag 与 workflow（构建 + 签名 + 上传 `latest.yml` / 安装包 / 校验文件）需要用户提供签名证书 / 仓库信息；这是外部决策，先列在待确认项。
   - 可复用的产物校验脚本 / 手工验证步骤；不要把签名证书或 token 提交仓库。

**改动面**：`src/main/updater.ts`（新）、`src/main/index.ts`、`src/main/ipc.ts`、`src/preload/index.ts`、`src/shared/constants.ts`、`src/shared/types.ts`、`package.json`、`electron-builder.yml`、`host/AppUpdatePanel.vue`、SettingsDialog 的宿主附加分区注入、i18n；发布工作流（如仓库约定放 CI）。

**边界与失败模式**：离线 / feed 不可达 / 404；签名不匹配或未签名；安装目录不可写 / 权限不足；便携版；用户下载中退出；磁盘空间不足；检查与下载并发；预发布版本处理；降级；更新的 feed 与安装包版本不一致；更新失败后应用仍可正常启动。

**验证与验收**

- 纯函数 / 状态机 spec（版本比较、通道过滤、状态转换、不可写安装判定、便携判定）；更新模块用注入的 updater 替代真实网络进行单测。
- 主进程改动：按 `AGENTS.md` 需要**用户点名全量测试** + `bun run build` + `bun run smoke:app`；条件允许时在安装版上人工验证一次检查 → 下载 → 重启安装。
- 验收：发布版默认检查更新并可关闭；未配置发布源 / 未签名时不产生静默失败；便携版不会尝试自替换；手动检查可给出明确结果。

### 17. 启动器与路径参数转交

- **归属**：仅桌面 · **工作量**：M
- **See 对应**：`see <folder>` 命令行启动；已运行实例接收路径并复用窗口；安装 PATH 启动器。

**现状**：`src/main/index.ts` 用 `requestSingleInstanceLock`，`second-instance` 只做 restore + focus，不读取 `argv`；启动参数目前只识别 `--smoke` / `--it` / `--ui-probe`；没有 PATH 启动器或注册表集成。窗口只有一个。

**决定**

- Windows 优先（当前产品），启动器为 `%USERPROFILE%\.local\bin\gitdesk.cmd`；不在安装时静默改 PATH，提供目录说明和「检查 PATH」状态；用户可自行把目录加入 PATH。
- 一次只接收一个路径参数；不支持 URL / 协议处理器；不自动信任或自动添加项目。
- 无效 / 未找到路径给出应用内提示；未知目录打开「添加项目」弹窗并预填，不静默写入项目列表。

**方案**

1. **参数解析（主进程内的纯函数）**
   - `src/main/launchArgs.ts`（或 `src/shared/launchArgs.ts`，如放 shared 需评估既有测试范围）：解析 `process.argv` 与 `second-instance` 的 argv，跳过可执行路径、开发模式下的 app 路径、已知门禁参数（`--smoke` / `--it` / `--ui-probe` / `--remote-debugging-port=...` 等）和 `--` 分隔符。
   - 取第一个合法的本地路径参数，`path.resolve` 后校验存在且为目录或文件；拒绝 `http(s)://`、协议 URL、空字符串、控制字符。相对路径按进程 cwd 解析。Windows 盘符 / UNC 路径保留。
   - **测试**：主进程目前无单测基础设施；优先把纯解析逻辑放主进程并在 smoke / 人工场景验证；如要单测需先决定是否扩展 vitest include（会触及配置公共层，需用户点名全量）。
2. **主进程 → 渲染进程转交**
   - 首次启动解析到路径：在窗口与渲染进程就绪后通过 IPC 事件下发；`second-instance` 收到新 argv：先恢复并聚焦窗口，再下发新路径。
   - 新增 IPC 事件（如 `app:launch-path`）与 bridge 订阅方法（返回取消订阅）；四步接入（constants / types / preload / main）。渲染进程未就绪时主进程缓存最新一条请求，就绪后再发送；同一路径重复请求去重。
3. **渲染层处理**
   - `App.vue` 在 `bootstrapGitPush` 完成后把请求交给面板 / 路由处理；新增一个只读的 host 服务或 `GitPushPanel` prop `launchRequest`（携带可消费/确认标记）。
   - 匹配当前项目：
     - 若路径等于某项目路径（含多设备本地路径归一化后）或是某项目内文件：切到列表视图该项目的分类，聚焦卡片；如果参数是文件，打开工作区文件预览定位；若路径是目录则展开/聚焦项目。
     - 若路径对应一个已有项目但没有该设备路径，按既有 `resolveValidPath` 规则处理。
   - 未知目录：打开 `AddProjectDialog` 并预填路径和名称建议；未知文件：取其父目录作为预填路径并提示；不自作主张添加。
   - 目录不在 Git 仓库、路径不存在等错误用 Toast；打开弹窗 / 模态进行中时先排队，待当前模态关闭或至少不强制抢焦点（具体行为需在实施时用探针验证）。
4. **PATH 启动器**
   - 主进程新增 launcher 相关的安装 / 卸载 / 状态读取 IPC（或 `shell` 接口下的具体方法），以及纯内容的生成函数：
     - 文件内容带唯一标记与 exe 路径；`@echo off` + `start "" "<GitDesk.exe>" %*`（避免 cmd 等待 GUI 进程并转发参数）。
     - 目标目录 `%USERPROFILE%\.local\bin`；已存在非 GitDesk 文件时拒绝覆盖并提示；已存在旧 launcher（带标记）可更新。
     - 「PORTABLE」exe 路径移动后 launcher 失效：状态检查发现内容指向的 exe 与当前 exe 不同，提示重新安装；安装版升级路径变化同理。
     - 检查该目录是否在用户 PATH 中（只读判断）；UI 给出可复制的 `setx PATH ...` / 系统环境变量说明，不自动修改注册表 PATH（避免副作用与截断风险）。
   - 设置 UI 通过 0.4（「命令行启动器」分区）展示：当前状态、安装目录、exe 路径、安装 / 更新 / 卸载按钮、PATH 是否就绪；卸载只删除带标记且内容匹配的文件。也提供命令面板入口（可选）。
5. **安全**
   - 参数只当路径处理，不拼 shell、不执行命令；`%*` 只由用户 shell 传递，安装时校验 exe 路径不含 `"` / 换行；读取 / 写入 launcher 限制在固定目录。

**改动面**：新增 `src/main/launchArgs.ts`、launcher 安装 / 状态逻辑（主进程模块）、`src/main/index.ts`（启动与 second-instance）、`src/main/ipc.ts`、`src/preload/index.ts`、`src/shared/constants.ts`、`src/shared/types.ts`、`App.vue` / `index.vue` 的启动请求处理、`host/LauncherPanel.vue`、SettingsDialog 宿主附加分区、i18n。**涉及主进程 / IPC，按主进程验证分级。**

**边界与失败模式**：Windows 带空格路径 / 引号 / 中文路径；相对路径 cwd；便携版移动；多个参数只取第一个并提示；二次实例在主窗口已关闭 / 启动中到达；同时打开多个文件（只处理首个）；路径是文件但不在任何项目；驱动器不存在 / 权限拒绝；launcher 目录不存在或用户无权限；PATH 中已有旧别名；用户手工删 exe 后 launcher 失效；中文 / 非 ASCII 路径在 cmd 中的编码。

**验证与验收**

- 参数解析纯函数测试（如放在无测试入口的主进程，需用 smoke / 人工覆盖）；主进程 `second-instance` 用实际启动第二个实例验证聚焦 + 路径下发。
- 主进程改动：用户点名全量测试 + `bun run build` + `bun run smoke:app`；打包产物人工验证 `gitdesk <path>` / 运行中第二实例。
- 验收：新实例不重开窗口，已运行实例聚焦并正确处理路径；未知项目不自动写入；便携版 / 卸载行为明确；不修改注册表 PATH。

### 19. 开发面板

- **归属**：仅桌面（且只在开发构建） · **工作量**：S
- **See 对应**：开发构建中的 Dev 面板，能预览 toast 的各种状态与明暗主题，发布构建不包含。

**现状**：`import.meta.env.DEV` 已在组件库中使用（如 Button / Toast 的开发警告），说明 Vite 的开发态常量可用；`host/notify.ts` 的 `showMessage` 支持 info / success / warning / error、可选的 timeout、`action`（label + 回调）和 `key` 去重；`HostToaster` 渲染队列。当前 Toast 没有独立的 description / detail 字段（HostToaster 只传 summary + action）。

**方案**

1. **渲染层宿主级 Dev 面板**
   - 新增 `src/renderer/src/dev/DevPanel.vue` 与挂载入口（可在 `App.vue` 通过 dev-only 动态 import 挂载，或在 `main.ts` 开发分支内挂载）。不要在 gitPush 业务组件里静态 import。
   - 入口：开发构建下固定角标按钮 / 热键（建议 `Ctrl+Shift+Alt+D`，避免冲突）打开；不依赖系统窗口菜单。UI 用现有 Dialog / Drawer 组件，符合 Teleport 规范。
   - 内容：toast 预览按钮组（成功 / 提示 / 警告 / 错误 / 长文本 / 不自动关闭 / 带 action / 连续堆叠 / 清除提示），明暗主题预览（复用 `applyTheme` 临时切换，关闭面板 / 离开预览时恢复原值，不写设置）。如果第 6 项「通知恢复动作」后续实现，再补对应预览。
   - 不提供修改业务数据 / 写仓库的能力；只预览 UI 状态。考虑在按钮旁显示当前版本 / 是否为开发构建字样。
2. **发布构建剔除**
   - 使用 `import.meta.env.DEV` 静态守卫 + 动态 `import()`，确保生产构建替换为 `false` 后整个分支与 chunk 被 tree-shake；不要用运行时 `location.search` / 环境变量开关，否则代码仍会打进 bundle。
   - 验收方式：`bun run build` 后在 `out/renderer` 检索 DevPanel 唯一字符串 / 组件名，确认不存在；生产启动无入口；`bun run dev` 下可用。
   - 若打包器仍保留动态 chunk，改用构建脚本在 production 构建时移除 / 虚拟模块的已登记方案，不要用运行时隐藏。
3. **与现有 dev 快捷键的关系**
   - 主进程 `registerDevShortcuts` 的 F12 / Ctrl+Shift+I / Ctrl+R 保持；Dev 面板热键如放在 renderer，必须在生产分支不注册（或依赖组件根本不挂载）。不接管业务快捷键。

**改动面**：新增 `dev/DevPanel.vue`（及挂载辅助）、`App.vue` 或 `main.ts` 的 dev 分支、必要的 i18n（开发面板可不依赖业务文案表，但必须避免硬编码中文回退逻辑；按组件习惯把可见文案集中）；无主进程改动。

**边界与失败模式**：生产误包含面板（验收必须查产物）；开发时重复挂载 / HMR 泄漏监听（在卸载时移除热键、恢复主题）；toast 动作回调抛错（HostToaster 已有告警和关闭语义）；主题预览可能影响当前会话显示（必须恢复原值）。

**验证与验收**

- 开发模式人工 / UI 探针打开面板，触发各类 toast 与主题切换；关闭后主题恢复、无残留监听。
- `bun run typecheck` + 目标（如新增纯逻辑）+ `bun run build`；构建产物检查不包含 DevPanel；`bun run smoke:app` 不受影响。
- 验收：只在开发构建出现；发布构建零代码残留；不引入业务可写操作。

## 3. 建议执行顺序与批次

原则：先做小、可独立验证、不碰主进程 / 写锁的；把共享内容和审阅容器先补齐，再做较大的 UI 重构；主进程 / 写锁改动单独成批，避免一次验证面过大。

| 批次 | 条目 | 理由 |
| --- | --- | --- |
| A（第 2 期，低风险） | 10 自动 fetch、15 任务输出 | 10 仅设置暴露 + 调度小改；15 复用刚完成的预览定位，依赖最少 |
| B（第 2 期，审阅内容） | 7 冲突增强、11 行号链接 | 纯函数 + 组件内部增强，先于标签页重构，避免把内容改两遍 |
| C（第 2 期，查询与仓库） | 8 对比分支、9 Worktree | 8 只读、中等；9 需先确认写锁 common-dir 前置并按红线验证 |
| D（第 3 期，独立基础） | 19 开发面板、13 预览扩展、14 信任模型 | 19 很小；13/14 不依赖标签页；14 越早落地越能约束后续外部执行 |
| E（第 3 期，大型 UI / 网络） | 4 标签页审阅、12 PR 审阅 | 4 先于 12，使 PR diff 可复用审阅宿主；12 的发布部分需确认 |
| F（第 3 期，主进程 / 交付） | 16 应用内更新、17 启动器 | 都涉及主进程 + 发布 / 系统集成，需用户点名全量门禁；16 的签名 / feed 决策要提前准备 |

如果 4 暂不实现，12 可先用独立面板；如果 16 的发布源 / 签名未就绪，可以先做不依赖发布源的 UI / 状态机部分，但不得在未签名状态下宣称可自动更新。

## 4. 需要用户确认的决策

| 项 | 问题 | 推荐默认 |
| --- | --- | --- |
| 10 | 是否把自动 fetch 下限从 5 分钟降到 See 的 2 分钟 / 是否默认打开 | 保持默认关、5 分钟下限；只暴露设置和首次抓取，不降下限 |
| 9 | 是否接受 common-dir 写锁作为前置（改所有 ref 变更操作的锁粒度，红线） | 接受；先单独做锁改造并全量 / gate:it，再上 Worktree UI；否则仅做管理操作并明确并发风险 |
| 9 | 新 worktree 是否自动加入 GitDesk 项目列表 | 不自动加入；提供「添加为项目」预填入口 |
| 11 | 首批支持哪些平台 / 是否给工作区未提交内容生成永久链接 | GitHub + Gitee；未提交内容只给纯引用，或明确标注不可靠 |
| 12 | 是否接受只支持 GitHub + `gh` CLI；是否允许 M2 发布 review | 接受；先做只读，发布需二次确认 |
| 13 | 视频 / 音频采用 blob 有上限预览（v1）还是直接做流式协议 | v1 blob + 上限（推荐，涉及改动小、CSP 不变）；流式留后续 |
| 14 | 信任门槛范围：仅脚本，还是脚本 + BFG；是否接受 Git hooks 不在 v1 覆盖内 | 脚本 + BFG；hooks 作为已注明残余风险，另案 |
| 16 | 更新源（GitHub Releases / 自有 feed）、Windows 签名证书、是否做预发布通道、自动检查默认是否开启 | 先 GitHub Releases + 稳定通道 + 默认自动检查（可关）；签名必须先准备；便携版只提示下载 |
| 17 | PATH 是自动修改还是只安装 launcher 并给说明；便携版是否支持 launcher | 只安装到 `%USERPROFILE%\.local\bin` 并显示 PATH 状态；不自动改注册表；便携版支持但移动后需重装 |
| 19 | 开发面板是否需要有额外业务状态预览（除 toast / 主题外） | v1 仅 toast + 主题 / 基本 UI 状态 |
| 各共享项 | 7 / 8 / 9 / 10 / 11 / 13 / 14 / 15、4 的共享组件、0.4 的 SettingsDialog 附加分区，实施后是否同步插件 | 默认按用户指令逐项决定，不自动同步 |

## 5. 不在本轮范围 / 明确不照搬

### 5.1 18 多窗口（待确认）

见列表中的多窗口 / 一项目一窗暂不实施。后续如要做，至少需要先确认：

- 每个窗口一个 manager 还是共享主进程服务；项目列表 / 索引 / SQLite / 写锁的并发与一致性。
- 各窗口的探测层（GitDirWatcher / 轮询 / 定时 fetch）如何避免重复启动与相互干扰。
- 标签页、活动项目、弹窗状态跨窗口的作用域；设置变更如何同步。
- 单实例锁、第二实例参数转交、启动器与多窗口的交互（17 的单路径转交 vs 多窗口归属）。
- 多窗口下的写锁与索引缓存策略（尤其 linked worktree 与 common-dir 锁）。

在用户确认前，本计划中的 9 / 4 / 17 均按单窗口设计。

### 5.2 本计划未包含

- 第 1 期剩余项 3 快速打开、5 会话恢复、6 通知动作恢复、20 保存查询。
- See 的编辑器本体、LSP、移动端、内置终端模拟器（GitDesk 已有外部 IDE / 终端入口）。
- 完整 GitHub Issue / Release / CI 客户端、GitLab / Gitee PR。
- 二进制 hunk 暂存、自研 Git 实现、完整提交签名 / hooks 管理（F19 等后续路线图条目）。

### 5.3 与 See 的刻意差异

- 自动 fetch 保持 opt-in 且最小 5 分钟（不照搬 2 分钟默认）。
- 任务会话允许多个并存、关闭工作区不杀进程（不照搬单任务 / 关工作区取消）。
- 预览媒体 v1 是有上限 blob（不照搬 See 的无上限流式播放）。
- 信任 v1 不覆盖 Git hooks（See 的语言服务器信任语境不同，Git 的 hook 需要另案）。
- 审阅 v1 不做多编辑器组 / 终端分屏；多窗口待确认。

## 6. 验证矩阵（实施时按改动面执行）

| 条目 | 必跑（每次） | 触发时追加 |
| --- | --- | --- |
| 7 / 8 / 11 / 15 | `bun run typecheck` + 对应纯函数 spec + 目标 `.git.spec.ts`（如涉及） | UI 探针（不写仓库） |
| 9 | 纯解析 spec + 真实 git spec + 写锁并发 spec | 用户点名全量 + `bun run gate:it`（写锁红线） |
| 10 | `probeConfig.spec.ts` + `useGitProbe.spec.ts` + `typecheck` | UI 探针；如动设置共享件则按公共层 |
| 4 / 13 / 14 / 19 | `typecheck` + 新增纯函数 spec + 目标 UI 探针 | `bun run build`（样式 / 产物检查）；19 需查生产产物无 DevPanel |
| 12 | `prReview.spec.ts` + 注入 runner 的 GhOps 测 | 手工真实 gh 验证（CI 不作依赖） |
| 16 | 更新状态机 / 纯函数 spec + `typecheck` | 用户点名全量 + `bun run build` + `bun run smoke:app`；安装版人工验证 |
| 17 | 参数解析验证 + `typecheck` | 用户点名全量 + `bun run build` + `bun run smoke:app` + 第二实例人工验证 |
| 共享组件 / i18n / 样式 | 桌面目标 spec + `typecheck` | 同步插件时：插件 `pnpm typecheck` + 目标 spec + `pnpm i18n:verify` + `pnpm audit:scss -- --changed`（`lint` / `build` 交人工）；并再征求同步同意 |
| 文档 / 只读审计 | 不跑门禁 | — |

## 7. 文档验收

- 本文档列出用户确认的第 2 期 6 项与第 3 期 7 项；18 明确列为待确认。
- 每项包含现状、方案、改动面、边界、验证 / 验收、归属与工作量。
- 引用的代码路径与当前仓库一致；不把已有能力（自动 fetch、逐块冲突解决）重复当新功能。
- 写锁、主进程、i18n / 样式、跨仓同步与验证分级均按 `AGENTS.md` 写明。
- 本文档不修改源码、配置或构建产物。
