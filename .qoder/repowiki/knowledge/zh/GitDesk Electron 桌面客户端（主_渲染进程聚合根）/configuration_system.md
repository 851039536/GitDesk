## 1. 整体方案

GitDesk 是一个 Electron 桌面应用，其运行时配置由三层组成：

- **持久化用户设置**：`<dataRoot>/settings.json`，通过 `src/renderer/src/host/settings.ts` 的 `AppSettings` 类型管理，敏感字段（`aiApiKey`、`aiApiKeys`）使用 Web Crypto API (AES-GCM + PBKDF2) 加密落盘。
- **插件/扩展数据**：`<dataRoot>/storage/<key>.json`，通过 `src/renderer/src/host/jsonStore.ts` 提供键值槽式存储，每个 key 一个文件。
- **进程级运行开关**：主进程通过 `process.env.GITDESK_*` 环境变量与命令行参数控制开发/门禁/集成测试等模式。
- **Git 子命令默认配置**：`GitExecutor.applyDefaultConfig` 统一为所有 git 调用注入 `-c core.quotepath=false`，避免非 ASCII 路径被八进制转义。

没有外部配置框架（如 dotenv、config、electron-store），全部基于 Node.js fs 原生实现。

## 2. 关键文件

| 路径 | 职责 |
|---|---|
| `src/main/paths.ts` | 解析数据根目录（安装版 vs 便携版），缓存 `AppPaths`（`dataRoot/storage/settingsFile/dbFile/indexDir/binDir/backupDir/logsDir`） |
| `src/shared/constants.ts` | 共享常量：`APP_NAME`、`PORTABLE_DATA_DIR_NAME=GitDeskData`、`PORTABLE_DIR_ENV=PORTABLE_EXECUTABLE_DIR`、`DB_FILE_NAME=gitdesk.db`、`INDEX_DIR_NAME=git-push-index`、IPC 通道名 |
| `src/renderer/src/host/settings.ts` | `AppSettings` 类型定义、默认值、`loadSettings/saveSettings/getSettings/applyTheme` |
| `src/renderer/src/utils/settingsCrypto.ts` | AES-GCM + PBKDF2 加解密，格式 `enc:base64IV.base64Ciphertext`，内置盐 `siyuan-plugin-settings-crypto-v1` |
| `src/renderer/src/host/jsonStore.ts` | JSON 槽存储：`readJsonSlot/writeJsonSlot/removeJsonSlot`，同 key 串行写队列 + `.tmp` + rename 原子写 |
| `src/main/index.ts` | 主进程入口，解析 `GITDESK_SMOKE/GITDESK_IT/GITDESK_UI_PROBE/GITDESK_ZOOM/GITDESK_UI_PROBE_SHOW` 等环境变量 |
| `src/renderer/src/features/gitPush/managers/GitExecutor.ts` | Git 子进程执行器，集中注入 `core.quotepath=false` 默认配置 |
| `src/renderer/src/features/gitPush/composables/useCommitAnalysis.ts` | 提交分析 composable：固定抓取条数为 `"all"`，移除 `setCommitCount`/`COMMIT_COUNT_OPTIONS`；旧缓存若 `commitCount !== "all"` 则不恢复提交域，强制全量重跑 |
| `src/renderer/src/features/gitPush/managers/GitExecutor.quotepath.git.spec.ts` | 验证 quotepath 配置的集成测试 |

## 3. 架构与约定

### 3.1 数据目录布局

`resolveDataRoot()` 优先检查 `PORTABLE_EXECUTABLE_DIR` 环境变量（由 electron-builder 注入），若存在则把数据目录放在 exe 同级 `GitDeskData/`，否则走 `app.getPath("userData")`（Windows 下为 `%APPDATA%\GitDesk`）。`ensureAppDirs()` 在启动时幂等创建 `dataRoot/storage/indexDir/binDir/backupDir/logsDir`。

### 3.2 settings.json 结构

```ts
interface AppSettings {
  theme: "system" | "light" | "dark"
  gitPath: string          // 留空表示走 PATH
  javaPath: string         // 留空表示自动探测
  aiApiProvider: string    // 默认 "tongyi"
  aiApiKey: string         // 加密存储
  aiApiKeys: Record<string, string>   // 按 provider 分组的密钥表，逐个加密
  aiModel: string          // 默认 "qwen-plus"
  aiCustomModel: string
  aiCustomEndpoint: string
  aiEnableThinking: boolean
}
```

加载顺序：内存 cache → 磁盘 `settings.json` → `DEFAULT_SETTINGS`；合并时 `aiApiKeys` 单独做 `{...default.aiApiKeys, ...saved.aiApiKeys}` 覆盖。解密后写入内存，内存中始终保持明文。

保存时先对 `SECRET_FIELDS = ["aiApiKey"]` 以及 `aiApiKeys` 中每个值调用 `encryptSetting`，再序列化到 `<file>.tmp`，最后 `rename` 原子替换。

### 3.3 加密策略

- 算法：PBKDF2(100000 次迭代) 派生 AES-GCM 密钥，盐为 `siyuan-plugin-settings-crypto-v1`，密钥材料为 `siyuan-plugin-settings-key-v1`。
- 密文格式：`enc:<base64 IV>.<base64 ciphertext>`，无前缀的值被视为旧明文以兼容历史数据。
- 密钥派生结果缓存在内存中，避免重复计算。
- `encryptSetting` 失败时静默回退明文（便于日常保存体验），`encryptSettingStrict` 失败抛异常（用于凭证类数据的强约束）。

### 3.4 JSON 槽存储

每个 key 对应 `<dataRoot>/storage/<sanitize(key)>.json`，文件名只允许 `[a-zA-Z0-9._-]`。并发写入同一 key 通过 `Map<string, Promise>` 队列串行化，避免后写覆盖先写。写失败时尝试清理 `.tmp` 残留。

### 3.5 GitExecutor 默认配置注入

`GitExecutor.applyDefaultConfig(args)` 在所有 git 调用前插入 `-c core.quotepath=false`，确保非 ASCII 路径输出裸 UTF-8 而非八进制转义。该配置是单次调用级别，不修改任何配置文件，对写命令（commit/add）同样安全。调用方可通过显式传入 `-c core.quotepath=true` 覆盖默认值（git 取最后一个 -c）。

### 3.6 进程级模式开关

主进程集中读取以下环境变量/命令行参数：

| 变量/参数 | 作用 |
|---|---|
| `GITDESK_SMOKE=1` / `--smoke` | 冒烟自检模式，不显示窗口，轮询渲染进程 `window.__gitdeskSelfCheck` |
| `GITDESK_IT=1` / `--it` | 集成测试模式，用临时仓库跑核心 Git 链路 |
| `GITDESK_UI_PROBE=1` / `--ui-probe` | UI 探针模式，自动打开示例弹窗 |
| `GITDESK_ZOOM` | 整页缩放系数，默认 `1.1` |
| `GITDESK_UI_PROBE_SHOW=1` | 让 UI 探针窗口可见 |
| `ELECTRON_RENDERER_URL` | 开发态 dev server URL |

所有 headless 模式组合成 `HEADLESS_MODE`，影响窗口显示与错误日志输出行为。

### 3.7 useCommitAnalysis 配置口径固化

`useCommitAnalysis` 已移除 `setCommitCount` 与 `COMMIT_COUNT_OPTIONS`，将抓取条数固定为 `"all"`（`COMMIT_COUNT_FIXED`），仅保留数字分支作为旧缓存兼容兜底：

- 初始化即 `commitCount = COMMIT_COUNT_FIXED`。
- `loadCachedAnalysis()` 中无论缓存内容如何都重置 `commitCount.value = COMMIT_COUNT_FIXED`。
- 若旧缓存 `cache.commitCount !== "all"`，标记 `cappedLegacy = true`，跳过提交域（entries/failedCount/analyzedAt/analyzed）的恢复，但行数排行（projectLineRanking）仍照常恢复——因为行数统计与抓取条数无关。
- `ensureAnalysis()` 检测到未分析或条目为空时触发 `runAnalysis()`，从而用全量口径强制重跑，保证 KPI/趋势/热力图不被截断缓存污染。

## 4. 约定与约束

- **单一持久化配置源**：`settings.ts` 注释明确“不再有插件设置面板 + 加密配置两层，改为单一 settings.json”，所有设置变更都经过 `saveSettings` 合并并持久化。
- **敏感字段白名单**：`SECRET_FIELDS` 是加密字段的唯一声明点，新增敏感字段需在此处注册，否则不会加密也不会解密。
- **向后兼容**：`decryptSetting` 遇到无前缀值直接返回原文，使未加密的旧 `settings.json` 可正常读取。
- **原子写**：`settings.json` 和每个 JSON 槽文件均采用 `.tmp` + `rename` 写入，避免半截文件损坏。
- **便携版约束**：`paths.ts` 要求 `PORTABLE_EXECUTABLE_DIR` 必须在 `app.whenReady()` 之前被 electron-builder 注入，且 `resolveDataRoot()` 需在 `app.setPath("userData", dataRoot)` 之前调用一次，否则 Chromium 缓存仍会写入 `%APPDATA%`。
- **内存安全说明**：`settingsCrypto.ts` 文档明确这是“应用层加密”——内置密钥材料，仅防偶然的文件浏览泄露，无法防御源码反汇编；更高级保护需配合 `keytar` 或系统凭据管理器。
- **主题模式**：`theme === "system"` 时删除 `document.documentElement.dataset.theme`，交还给 CSS `prefers-color-scheme` 媒体查询处理。
- **IPC 通道命名**：所有 IPC 通道名集中在 `shared/constants.ts` 的 `IPC` 对象中，避免硬编码字符串散落各处。
- **Git 路径编码统一**：`core.quotepath=false` 的注入逻辑收敛到 `GitExecutor.applyDefaultConfig`，原先散落在 CommitMsgGenerator/ReportOps/SmartPullOps/WorktreeOps 等 34 个调用点的配置已移除，新增调用点天然获得正确的中文路径处理。
- **提交分析缓存不可复用性**：当存量缓存的 `commitCount` 不是 `"all"` 时，提交域必须丢弃并重跑，不允许通过部分缓存绕过全量扫描。