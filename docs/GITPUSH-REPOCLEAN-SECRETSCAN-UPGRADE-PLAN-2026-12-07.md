# 仓库清理 / 敏感分析升级方案（git-filter-repo + gitleaks 规则移植）

> 日期：2026-12-07
> 状态：**待评审**（本文档只列方案，尚未实施）
> 范围：桌面端 `features/gitPush` 的仓库清理（BFG）与敏感信息扫描
> 结论：清理引擎可替换，按「双引擎兼容」落地；敏感分析移植 gitleaks 规则库，不引入二进制

## 1. 审查结论

现状：历史清理用 BFG（Java 11+，jar 运行时从 Maven 镜像下载）；敏感扫描是自研 17 条行级 + 4 条文件级正则，扫 git 历史新增行。

| 维度 | 结论 | 依据 |
| --- | --- | --- |
| 清理引擎 | **可替换，做双引擎**：有 Python ≥3.6 时用 `git-filter-repo`，否则回退 BFG | filter-repo 2.47.0：MIT、单文件、Python≥3.6、git≥2.22，Git 官方推荐替代 filter-branch；覆盖 BFG 全部用法，另有 `--strip-blobs-with-ids`、`--path-regex`、commit-map；BFG 为 GPL-3.0 且更新极慢 |
| 敏感分析 | **移植 gitleaks 规则库，不接二进制** | gitleaks v8.30.1 的规则 TOML 为 MIT（222 条：130 熵、221 关键词、13 组 allowlist、5 条 path），可经 jsDelivr 取回随包内置；本机 GitHub 不可达，二进制无法稳定分发 |
| 同时兼容 | **成立**：mirror / 备份 / gc / 回写 / 强推框架全部复用，只把「参数构建 + 子进程」做成两层可插拔；计划模型只加可选字段，旧偏好 / 预设 / 缓存不变 | 两引擎都跑在临时 `mirror.git` 上，回写仍走现有 `update-ref --stdin` CAS 事务 |
| 不采用 | gitleaks 二进制 sidecar、trufflehog、detect-secrets、ggshield | trufflehog 为 AGPL 且 live 校验会把命中密钥发往第三方 API；detect-secrets 无 commit 视图；ggshield 必须联网 + 账号；gitleaks 二进制在本环境无法稳定获取 |

结论一句话：**清理侧值得换，但用「可回退的双引擎」而不是硬切换；敏感侧值得换的是规则库与降噪算法，不是外部程序。**

## 2. 边界与硬约束

- **同一轮清理只用一种引擎**，不在执行中途切换；两引擎不要对同一仓库连续重写（commit-map / 旧哈希映射会失效）。
- **HEAD 语义不同**：BFG 默认保护最新提交，filter-repo 会连 HEAD 一起重写（`reset --hard` 会真实删除工作区文件）。所有「清不掉 / 会删文件」的文案必须按引擎区分。
- BFG 保留为回退路径，不删除既有 Java / jar 检测与下载链路。
- 本次只影响桌面端；共享纯逻辑改动按 AGENTS 走「先对账、先询问、再同步插件侧」。
- 不改变现有敏感扫描的明文安全约束：`raw` 不出扫描器、明文替换规则不落盘 / 不渲染。

## 3. 已验证的硬事实

- filter-repo：`--replace-text` 支持 literal / `regex:` / `glob:` / `==>`，默认替换 `***REMOVED***`，与现有 `buildReplaceRule` 输出同源；`--paths-from-file` 支持 `literal:` / `glob:` / `regex:` 行并可配 `--invert-paths`；`--strip-blobs-bigger-than`、`--strip-blobs-with-ids`、`--prune-empty {always,auto,never}`、`--force` 可用；默认会移除 origin、自动 reflog expire + gc，并写 `.git/filter-repo/commit-map`。
- gitleaks 规则语法：Node 24 已支持作用域修饰组 `(?i:…)`、`(?-i:…)`、`(?s:…)`（本机实测通过）；**裸 `(?i)` 在 JS 非法**。分布：行首 `(?i)` 114 条、内嵌裸 `(?i)` 20 条、`(?-i:` 12、`(?i:` 8、`(?s:` 4、`\z` 5 处、POSIX `[[:alnum:]]` 1 处、无 `\p{}` / 回引用 / 环视；`pkcs12-file` 是唯一无 regex 的 path-only 规则；规则无 severity、无 tags 字段。
- 本机：Python 3.7.9 可用（满足 ≥3.6），无 Go、无 gitleaks / trufflehog；jsDelivr 可访问（已取到 gitleaks.toml，97KB）；`smol-toml@1.9.1`、`@iarna/toml@2.2.5` 可安装（仅构建期使用）。
- 打包：`electron-builder.yml` 仅含 `out/**/*` 与 `package.json`，asar 开启；`tsconfig.web.json` 已引 `vite/client`，`?raw` 可类型化；路径统一走 `@host/appPaths`（`getBinDir()`）。

## 4. 实施阶段（每阶段可独立验证 / 回滚）

### P0：vendor 资产 + 构建期代码生成

新增：

- `src/renderer/src/features/gitPush/vendor/gitleaks/gitleaks.toml`（v8.30.1 原文）、`LICENSE`（MIT + 来源 / 版本 / SHA 注释）
- `src/renderer/src/features/gitPush/vendor/git-filter-repo/git-filter-repo.py`（2.47.0 单文件）、`LICENSE`
- `scripts/build-vendor.mjs`；`package.json` 加 `"vendor:build"` 与 devDependency `smol-toml`
- 生成物（禁止手改）：`utils/gitleaksRules.gen.ts`、`utils/vendorAssets.gen.ts`

生成物形态：

- `GITLEAKS_RULES: { id, description, regex?: string, flags: string, secretGroup?, entropy?, keywords: string[], path?: string, pathFlags?, allowlist? }[]` + `GITLEAKS_META { sourceVersion, tomlSha256, count }`
- `VENDOR_ASSETS.filterRepo { version, sha256, bytes, pythonMin: [3, 6] }`
- 只导出字符串 / 元数据，不在生成文件里写 RegExp 字面量。

codegen 必做变换（任一步失败即 `process.exit(1)`）：

1. 行首裸 `(?i)` → 去掉并置 `i` 标志；内嵌裸 `(?i)` → 转成 `(?i:剩余内容)`（按括号深度在所属组末尾补 `)`），保留 `(?-i:` / `(?i:` / `(?s:` 原样。
2. `\z` → `$`；`[[:alnum:]]` → `[A-Za-z0-9]`。
3. 断言无 `\p{`、回引用、环视；逐条 `new RegExp(regex, flags)` 编译校验。
4. 统计并固化：222 条 = 221 条 regex 规则 + 1 条 path-only（`pkcs12-file`）。

测试：`utils/gitleaksRules.gen.spec.ts`（条数 / SHA / 全编译 / 5 条抽样正样本）、`utils/vendorAssets.spec.ts`（`?raw` 脚本 SHA 与常量一致，防止改脚本不重生成）。

### P1：gitleaks 规则并入现有扫描引擎

改动：

- 新增 `utils/gitleaksCompile.ts`（纯函数，模块加载时编译一次）、`utils/secretRuleSeverity.ts`（id → severity / category / 中文 label 的映射；缺省 high，熵类 medium，私钥 / 云厂商令牌 critical）
- `utils/secretRules.ts`：规则表统一为「内置 17+4 + 编译后的 gitleaks」；`SecretRule` 增可选 `source` / `label`
- `types/meta.ts`：`SecretFinding` 增可选 `source?` / `description?`（不破坏现有 spec）
- `SensitiveScanSection.vue` + 对应 scss：一行来源标记（`内置` / `gitleaks`），新增「启用 gitleaks 规则库」勾选（默认开，持久化到 `repoCleanPrefs.useGitleaksRules`）
- `i18n/zh_CN.json`：来源、开关、规则组文案（只有中文；不渲染 gitleaks 英文 description）

实现要点：

- 保持流式：先用既有 `LINE_PREFILTER_RE`，再跑「全部 keywords 合并成的一个预筛正则」；命中行只跑关键词索引里的候选规则（`Map<keyword, rule[]>` + 无关键词列表），禁止每行遍历 222 条。
- `matchSecretLine(line)` 签名加可选 `path`（`matchSecretLine(line, path?)`），供 path 约束与文件级规则使用；path-only 规则 `pkcs12-file` 走文件级匹配。
- allowlist 按 gitleaks 语义：`regexes` + `regexTarget: match | line | secret`、`paths`（复用抽出的 glob → RegExp）、`stopwords`（取值小写包含）。
- 降噪复用：placeholder、`isCodeLikeValue`、`REDACTION_MARKER_RE`、fixture 路径降级；跨来源去重：同明文优先保留内置规则命中，其余按既有 specific-over-generic 逻辑。
- 5 条 path 规则默认 `action: manual`；basename 可安全表达（`blobDeleteGlob`）时才给 `deleteFileGlob`。

测试：扩展 `secretRules.spec.ts`（索引只跑候选、跨来源去重、allowlist、正 / 负样本各 5）、`secretScan.spec.ts`（`buildSecretCleanup` 对 gitleaks 命中同样输出 replace 规则）、`SecretScanOps.git.spec.ts` 加一条 gitleaks 独有规则 E2E。

### P2：filter-repo 运行时（先独立可跑）

新增：

- `utils/pythonProbe.ts`：`parsePythonVersion` / `parsePythonMajor`；候选顺序 `bfgPrefs.pythonPath` → `python3` → `python` → `py -3`；**必须解析出版本串才算 ok**（防 Windows Store stub 空输出）。
- `managers/FilterRepoOps.ts`：结构对齐 `BfgOps`。
  - `detectPython()`：`execFile` + 5s 超时 + `windowsHide`，记录 `{ path, launcherArgs }`。
  - `detectGitVersion()`：`git --version` ≥ 2.22。
  - `ensureScript()`：`?raw` 内联脚本 → 写 `<binDir>/git-filter-repo-2.47.0.py`，落位前校验 sha256，不符重写（与 jar 缓存同语义）。
  - `run({ python, scriptPath, mirrorPath, args }, onOutput, signal)`：`spawn(python, [...launcherArgs, scriptPath, ...args], { cwd: mirrorPath })`，600s 超时，stdout / stderr 保留 8KB 尾巴，`\r` 行尾复用 `utils/lineSplitter`，非 0 退出带尾部报错；`cancelActive()` 并接入 `GitPushManager.destroy`。
- `utils/filterRepoOutput.ts`：仅做尾部与致命行提取，不伪造 BFG 告警类型。

测试：`pythonProbe.spec.ts`（3.11 / 2.7 / 空 / 乱码 / Store stub）、`FilterRepoOps.spec.ts`（材料化幂等与 sha 不符重写）、`filterRepo.git.spec.ts`（`it.skipIf` 无 Python 时跳过）。

### P3：引擎抽象接入五步框架 + UI

改动：

- 新增 `utils/cleanEnginePlan.ts`（纯函数）：`resolveCleanEngine(pref, availability)` 与 `buildEngineRewrite(engine, plan, tmpDir)`（返回 args + 需写临时文件的内容）。
- `managers/RepoCleanOps.ts`：`preflight()` 扩展（并行探测 java / jar / python / git / 脚本，只在选定引擎上做强校验）；步骤 3 改为调用 `BfgOps.runBfg` 或 `FilterRepoOps.run`；`buildBfgArgs` 逻辑迁入 `cleanEnginePlan`；`assertMirrorConnectivity` 同样覆盖 filter-repo 告警路径。
- `utils/repoClean.ts`：`CLEAN_ENGINE_KINDS`、`cleanStepLabelKey(step, engine)`；步骤 key 不变。
- `types/meta.ts` / `types/storage.ts`：`BfgCleanPlan` 加 `stripBlobIds?: string[]`、`deletePaths?: string[]`；`BfgPreflight` 加 `engine?`、`engineSource?`、`pythonOk?`、`pythonVersion?`、`pythonMajor?`、`pythonPath?`、`scriptOk?`、`gitVersionOk?`；`RepoCleanPrefs.engine?: "auto" | "bfg" | "filterRepo"`（默认 auto）、`useGitleaksRules?: boolean`（默认 true）；`BfgPrefs.pythonPath?: string`。
- `RepoCleanToolbar.vue`：新增「清理引擎」紧凑 Select（自动 / 内置 BFG / git-filter-repo）+ 当前可用性提示；`CleanWizardDialog.vue` 检查项按引擎渲染（java + jar 或 python + git + 脚本），步骤 3 标签引擎化，HEAD 文案按引擎区分。

计划 → 引擎映射：

| 计划字段 | BFG | filter-repo |
| --- | --- | --- |
| `stripBiggerThanMb` | `--strip-blobs-bigger-than NM` | 同参数 |
| `deleteFileGlobs` | `--delete-files {a,b}` | `paths.txt` 写 `regex:^(.*/)?<glob>$`，配 `--paths-from-file` + `--invert-paths`（**区分大小写**，保持 BFG 语义） |
| `deleteFolderGlobs` | `--delete-folders {d}` | 同上写 `regex:^(.*/)?<glob>(/.*)?$` |
| `replaceRules` | `--replace-text <tmp>/replace-rules.txt` | 同文件同参数 |
| `stripBlobIds` | 不会出现（BFG 载荷只产出 glob） | `--strip-blobs-with-ids <tmp>/strip-blobs.txt`（仅 40 hex） |
| `deletePaths` | 回退 basename glob | `paths.txt` 写 `literal:<path>` |

filter-repo 固定参数：`--force`、`--prune-empty never`（避免分支因变空被删，保持与 BFG 的 refs 语义一致）；**只有存在路径规则时才传 `--paths-from-file` / `--invert-paths`**（空选择 + invert 会删全仓库，必须有守卫）。glob → regex 复用现有 `RepoCleanOps.ts:36 globToRegExp`（抽到 `utils/globMatch.ts` 供计划与 allowlist 共用）。

HEAD 语义处理：

| 点 | BFG | filter-repo |
| --- | --- | --- |
| `findPlanResidueInHead` | 命中 = 正常提示（保护 HEAD） | 命中 = 异常（应已清干净），文案改为「复查异常」 |
| `secretSummary.inHeadCount` | 「本轮清不掉，需先删除再提交」 | 「本轮会一并重写，工作区文件将被删除」 |
| 步骤 3 标签 | `bfgStepBfg` | 新增 `bfgStepFilterRepo` |
| 回写 | `reset --hard` 内容理论上不变 | 会真实删除文件；保留回写前 `wtDuringClean` 复核 + 结果页提示 |

测试：`cleanEnginePlan.spec.ts`（全字段映射、glob 转义、空计划守卫、非法 blob id）、`RepoCleanOps.git.spec.ts` 引擎解析矩阵（auto 无 Python → BFG；auto 有 Python → filterRepo；手选 filterRepo 但不可用 → 预检拦截）、`filterRepo.git.spec.ts` 完整 `cleanRepo` E2E（备份存在、refs 改写、临时 refs 清空、HEAD 变化、体积下降）。

### P4：精确清理联动（敏感命中 → 引擎）

改动：

- `utils/secretScan.ts`：`buildSecretCleanup` 增可选 `{ engine, resolveBlobId }`，返回加 `stripBlobIds`、`deletePaths`；BFG 仍只产出 glob。
- 新增 `managers/SecretResolveOps.ts`：`resolveBlobIds(projectPath, findings)` → `git rev-parse <commit>:<path>`，校验 40 hex 且 `cat-file -t` 为 blob。
- `RepoCleanPanel/index.vue` `addSecretFindings`：按当前引擎组装，filter-repo 路径异步解析 blob id。
- `CleanWizardDialog.vue`：`preset` 加 `secretStripBlobIds?`，`startClean` 并入 plan。

约束：

- `action=deleteFile` 的命中只进删除载荷，不再生成 replace；同路径删除优先于 replace。
- blob 解析失败 → 降级 `deletePaths`（全历史删该路径）→ 再失败降级 manual。
- 明文安全不变：`raw` 不出扫描器；`replaceRules` 仍只在 `startClean` 合并；`stripBlobIds` 只含 40 hex。

测试：扩展 `secretScan.spec.ts`（双引擎载荷、冲突规则）、新增 `secretResolve.git.spec.ts`（HEAD / 历史 blob id、非法路径）。

## 5. 验证

| 改动面 | 命令 |
| --- | --- |
| `types/`、`utils/`、`scripts/`、`package.json`（公共层） | `pnpm typecheck` + `pnpm test` 全量 |
| `managers/RepoCleanOps.ts`（写锁 / 历史重写，近红线） | 全量 + `pnpm gate:it` |
| `?raw` 资产、打包体积 | `pnpm build` + `pnpm smoke:app`；`pnpm build:win` 后对 `release/win-unpacked` 跑 `--smoke` |
| `.vue`、i18n | `pnpm typecheck` + `npx vitest run src/renderer/src/features/gitPush` |

手工验收（临时仓库 + 本地裸远程）：

1. 引擎选择：无 / 有 Python 时的 auto 解析、手选不可用引擎的拦截文案。
2. filter-repo 清理：备份 bundle 生成、历史中目标文件消失、HEAD 中目标文件消失、工作区被 reset、强推与收尾后远端覆盖为同步。
3. BFG 回归：同一计划在 BFG 下结果与升级前一致（HEAD 残留提示、glob 删除、replace-text）。
4. 敏感扫描：gitleaks 独有规则命中、allowlist 生效、来源标记、勾选加入后按引擎生成 glob 或 blob id。
5. 关闭 gitleaks 开关 / 切回 BFG 两条回退路径均可用。

用户真机验证点：引擎下拉是否可见且默认「自动」、检查页只出现所选引擎的检查项、结果页 HEAD 提示措辞、清理后工作区文件删除是否符合预期。

## 6. 风险与回滚

1. Python 缺失 / Store stub：auto 回退 BFG；以版本串非空判定，不看 exit code。
2. filter-repo 参数组合（`--invert-paths` + blob 过滤）：由 E2E 先验证；不允许则同一 mirror 串行两趟。
3. filter-repo 默认行为（删 origin、自动 gc、prune-empty）：mirror 场景无 `refs/remotes`；固定 `--prune-empty never`；回写仍用 CAS 事务，失败整批不生效。
4. HEAD 被重写导致文件消失：双重复核（preflight dirty + 回写前工作区复核）+ 结果页显式提示。
5. 正则移植：`(?i)` / `\z` / POSIX 已枚举并在 codegen 期编译校验，风险前移到构建。
6. 规则误报 / 性能：关键词索引 + 合并预筛 + 单行候选集；`useGitleaksRules` 开关兜底。
7. 杀软 / 临时目录：复用 mirror 连通性校验；失败时引用未动、bundle 仍在。

回滚：引擎选择切回「内置 BFG」、关闭 gitleaks 开关即回到旧行为；新增字段全为可选，无存储迁移。

## 7. 跨仓同步（AGENTS 强制）

本次只改桌面端。涉及共享纯逻辑 `features/gitPush/utils/secretRules.ts`、`utils/secretScan.ts`、`utils/repoClean.ts`、`types/meta.ts`，与思源插件同源；`styles/` 不改规则，对账应为 0 个不一致文件。按「跨仓库改动先问后做」，实现完成后需单独列出改动文件与性质，征求是否同步插件侧（插件侧只能交人工 `pnpm build`）。

## 8. 待确认事项

1. 引擎默认值：`auto`（有 Python 即用 filter-repo）是否会让已装 Python 的老用户「静默换引擎」？若担心，可首版默认 `bfg`，把 `auto` 作为可选。
2. 是否在设置里开放「自定义 Python 路径」（对应 `BfgPrefs.pythonPath`），还是只允许改 JSON。
3. gitleaks 规则默认开启是否合适（首版默认开 + 开关兜底，或默认关 + 引导开启）。
4. 是否需要把 filter-repo 的 `commit-map` 用于结果页「旧哈希 → 新哈希」展示（本期可不做）。
