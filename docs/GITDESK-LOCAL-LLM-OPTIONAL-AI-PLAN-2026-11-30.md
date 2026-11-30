# 本地内置小模型与 AI 配置可选化方案（2026-11-30）

> 状态：仅方案，未实施。本文只确定边界与落点，代码一行未改。
> 目标一句话：让「生成提交信息」等 AI 能力在**不填任何 API Key** 时也有可用输出，
> 内置引擎作为默认可选路径，云端 API 退化为可选项（而不是前置条件）。

## 一、动机与现状

### 1.1 现状：所有 AI 能力都卡在 apiKey 上

| AI 入口 | 位置 | 无 Key 行为 |
| --- | --- | --- |
| 生成提交信息 | `CommitMsgGenerator.generateCommitMessage` | 启发式单行 + `fallback: "no-key"` |
| 深度生成提交信息 | `generateCommitMessageDeep` | 同上 |
| 修正提交信息 | `generateCommitFix` | `fixCommitMessageHeuristically` |
| 深度修正提交信息 | `deepAnalyzeCommitFix` | 同上 |
| 生成 stash 描述 | `generateStashDescription` | 文件名拼接描述 |
| 推送失败 AI 分析 | `AiErrorAnalysisDialog.vue` | 直接提示「未配置密钥」，功能不可用 |

关键代码事实：

- `utils/aiApi.ts:45-62`：provider 表驱动（tongyi / deepseek / xiaomi / custom），全部走 HTTP。
- `utils/aiApi.ts:773` `getApiConfigFromPlugin`：从 `host/settings.ts` 的 `ai*` 字段组装配置，
  字段名刻意沿用插件设置，桌面端 `host/settings.ts:16-43` 与插件同名。
- `types/ai.ts:7`：`AiProvider = "tongyi" | "deepseek" | "xiaomi" | "custom"`，无本地形态。
- 调用链只有 3 个出口：`callAI`（非流式）、`callAIStream` / `callAISmart`（流式）。
  提交类入口全部走 `callAI`，错误分析走 `callAISmart`。
- 启发式降级已存在且带原因分类（`no-key` / `no-diff` / `api-error` / `invalid-format`），
  说明「无 Key 也要有输出」在产品上已被接受，只是输出质量差。

### 1.2 目标

1. 新增「本地引擎」作为第 4 类 AI 来源，纯离线、零配置可用。
2. 云端 API 变为可选：设置里可完全跳过分区或留空。
3. 降级链明确：`本地引擎 → 云端 API（若配置）→ 启发式`。
4. 不破坏现有行为：未启用本地引擎 / 未下载模型时，行为与今天完全一致。

## 二、方案对比

| 方案 | 形态 | 安装包体积 | 离线 | 质量 | 成本 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| A 权重内置 | 模型打进 NSIS/portable | +0.4~1.2GB | ✅ | 中 | 中 | ❌ portable 直接做废 |
| B 首启按需下载 | 只内置运行时，模型下载到 `dataRoot/models` | +10~30MB | 下载后 ✅ | 中 | 中 | ✅ **推荐** |
| C 不引入模型 | 只加厚启发式 | 0 | ✅ | 低 | 低 | 可作兜底，不满足目标 |

推荐 **B + 启发式保底**：本地引擎默认关闭，首次在设置里点「下载并启用」后生效；
下载失败 / 未下载时静默回落启发式，不阻塞任何提交流程。

## 三、推荐方案设计

### 3.1 运行形态：node-llama-cpp + GGUF

- 依赖：`node-llama-cpp`（N-API 原生模块，ABI 跨 Node/Electron 稳定），
  预编译 win-x64 CPU 版本，可选 Vulkan/CUDA 加速（二期）。
- 运行位置：渲染进程直连。与 git 子进程、`node:sqlite` 同一套前提
  （`nodeIntegration: true` + 本地页面 + CSP），不需要新增 IPC 通道。
  原生模块通过 `window.nodeRequire` 以**绝对路径**加载（app.asar 内路径），
  具体方式实施时验证。
- 备选：`Transformers.js`（ONNX + WASM）——无原生编译、体积小，但 CPU 推理更慢、
  中文指令跟随弱，仅在 node-llama-cpp 打包受阻时再评估。
- 已知约束（实施时必验）：`electron-builder.yml` 目前只打包 `out/**/*` + `package.json`
  且 `asar: true`，接入原生模块需要
  1. electron-vite 渲染侧把 `node-llama-cpp` 标记为 external；
  2. `files` 增加 `node_modules/node-llama-cpp/**`（及其平台子包）；
  3. `asarUnpack` 放开 `*.node` 与随附 `.dll`；
  4. 便携版（`unpackDirName: GitDesk`）下路径解析仍走 `@host/appPaths`。

### 3.2 模型候选

| 模型 | 量化 | 体积量级 | 许可 | 适配判断 |
| --- | --- | --- | --- | --- |
| Qwen3-0.6B | Q4_K_M | ~0.5GB | Apache-2.0 | **默认候选**：中文稳、速度快、可商用 |
| Qwen2.5-Coder-1.5B-Instruct | Q4_K_M | ~1.1GB | Apache-2.0 | 理解 diff 更强，启用「深度生成」时再选 |
| Qwen3-1.7B | Q4_K_M | ~1.2GB | Apache-2.0 | 表达更自然，CPU 延迟明显上升 |
| Gemma-3-270m-it（备选） | QAT Q4 | ~0.2GB | Gemma 条款 | 质量低、中文弱，仅作极低配兜底 |

体积与速度为量级估计，**实施第一步必须实测**（见 §五 阶段 0）。
许可只涉及分发权重与下载链接说明，不做二次分发时风险最低（方案 B 只发链接）。

### 3.3 接入点：callAI 增加 local 分支（最小共享改动）

`aiApi.ts` 是桌面与思源插件的共享文件（AGENTS.md 血缘条款），因此改动要最小：

```ts
// aiApi.ts 内新增（约 10 行）
type LocalAiHandler = (prompt: string, config: AiApiConfig, options?: AiCallOptions) => Promise<string>
let localAiHandler: LocalAiHandler | null = null
export function registerLocalAiHandler(h: LocalAiHandler | null): void { localAiHandler = h }

// callAI 内最前面：
if (config.provider === "local") {
  if (!localAiHandler) throw new Error("本地引擎未启用")
  return localAiHandler(prompt, config, options)
}
```

- 桌面端 `bootstrap.ts` 启动时注册 `host/localLlm.ts` 的实现；插件侧从不注册，
  行为完全不变（仍是「无 Key → 降级」）。
- `CommitMsgGenerator` 的 5 个入口**零改动**：提示词、温度、maxTokens、规范化与
  启发式降级全部复用，只换传输层。
- `getApiConfigFromPlugin` 零改动：`aiApiProvider` 直接存 `"local"`，
  `apiKey` 为空即代表本地，无需额外判定。
- 备选（不推荐）：在桌面独有模块里包一层 `callAIRouted` 并改 `CommitMsgGenerator` 调用——
  会把共享业务文件拉开分叉，收益不值得。

需要同步确认的共享文件：`utils/aiApi.ts`（新增分支）、`types/ai.ts`（`AiProvider` 增加
`"local"`；若担心插件类型分叉，可用 `string` 放宽 + 注释，实施时二选一）。
`CommitMsgGenerator.ts` 不动；`providers.ts` 不动（见 3.4）。

### 3.4 设置与 UI（桌面独有，不影响插件）

- `host/settings.ts` 新增可选字段（`DEFAULT_SETTINGS` 给默认值，旧 settings.json 向后兼容）：
  - `aiLocalEnabled: boolean`（默认 `false`）
  - `aiLocalModel: string`（GGUF 文件名或 id，默认 `"qwen3-0.6b-q4"`）
  - 下载状态不落 settings，运行时扫描 `dataRoot/models/` 判定就绪。
- `AiSettingsSection.vue`（已是桌面独有分叉）：
  - 供应商下拉追加「本地小模型（离线）」项——在组件内本地拼接，不改共享 `providers.ts`。
  - 选中本地时隐藏 Key / 端点字段，替换为「引擎卡」：模型就绪状态、
    「下载（带进度）」「删除模型」「存放路径」、显存/内存占用提示。
  - 下拉旁给一句说明：本地引擎适合日常提交信息；深度生成 / 错误分析建议用云端。
- i18n：新文案进 `zh_CN.json` 的 `gitPush` 分组；只桌面渲染，插件缺键无影响。
  按血缘口径，新增键若要同步插件需单独确认（默认不同步）。

### 3.5 下载与校验

- 目标目录：`getAppPaths().dataRoot/models/`（便携版自然落在 exe 同级 `GitDeskData`）。
- 流程：`fetch`（CSP 已允许 `connect-src https:`，`src/main/index.ts:23`）→ 写 `.part` →
  sha256 校验 → 原子 rename；失败保留 `.part` 支持续传（Range 请求，可选）。
- 来源：官方 HF/GitHub Releases 直链 + 可配置镜像（国内网络，参考 `github-clone-blocked-use-codeload` 经验）；
  镜像地址只存常量，不做用户可编辑的任意 URL，避免变成 SSRF 入口。
- 就绪判定：文件存在 + 大小匹配 + 校验值命中缓存；校验失败自动删除并提示重新下载。

### 3.6 上下文预算与延迟控制

- 本地模式复用现有 `diffContextBudget`，但按引擎再压一档：
  只送 `--stat` 文件清单 + 前 N 个文件的有界 diff，总量控制在 1.5k~2k token；
  超出时优先保留有实质改动（非纯空白/锁文件）的文件。
- 超时：沿用 `AI_REQUEST_TIMEOUT_MS`（60s），但本地另设首 token 超时与总时长上限，
  超时直接降级启发式，不阻塞提交按钮。
- 延迟量级（需实测）：0.6B Q4 单次 2k 提示 + 200 token 输出，CPU 约 3~10s；
  1.5B 约 10~30s。因此**深度生成默认不给本地**，由设置提示引导云端。

### 3.7 降级链

```
provider === "local" && 引擎就绪  → 本地推理
provider === "local" && 未就绪    → 若有云端 Key 且用户开启「失败回落云端」则云端，否则启发式
provider !== "local" && 无 Key    → 启发式（现状）
provider !== "local" && 有 Key    → 云端（失败后启发式，现状）
```

「失败回落云端」做成设置开关（默认开），避免本地模型超时把用户卡住；
回落路径必须保留 `fallback.detail` 供用户自查。

## 四、任务分解

| 阶段 | 内容 | 验收 |
| --- | --- | --- |
| 0 实测 | node-llama-cpp 在 Electron 45 + 渲染进程加载；win-x64 CPU 速度与内存实测；便携版路径 | 能加载 0.6B 并生成一条提交信息；记录 TTFT 与总耗时 |
| 1 引擎层 | `host/localLlm.ts`：加载/推理/卸载/状态查询；`utils/aiApi.ts` 注册钩子 | 单测：未注册抛错；注册后 callAI 走本地（用假 handler） |
| 2 设置与下载 | 设置字段、引擎卡 UI、下载/校验/删除 | 手工：下载→就绪→生成；断网→启发式；损坏文件→重下 |
| 3 接入提交链路 | `CommitMsgGenerator` 5 入口验证零改动；降级链与 detail 提示 | 提交信息 / 深度 / 修正 / stash 描述各跑一次 |
| 4 收口 | `pnpm typecheck` / `test` / `smoke:app` / `gate:it` / `build:win`；体积对比 | 所有门禁通过；安装包增量 < 50MB；便捷包不内置权重 |

错误分析（`AiErrorAnalysisDialog`）的本地流式支持列为二期，MVP 明确标注
「本地引擎暂不支持，请配置云端」。

## 五、风险清单

| 风险 | 说明 | 缓解 |
| --- | --- | --- |
| 原生模块打包 | asar / 便携版 / 预编译二进制下载失败（GitHub 直连受限） | 阶段 0 先验证；镜像与 `pnpm` 镜像源经验可复用；失败则退 Transformers.js |
| 模型质量 | 0.6B 生成的提交信息可能泛泛（「更新相关文件」） | 提示词复用现有强约束；接受启发式为下限；设置里引导大模型 |
| CPU 延迟 | 1.5B 在低配机上 30s+ | 默认 0.6B；上下文压缩；超时降级；不做本地深度生成 |
| 内存占用 | 模型常驻 ~1GB | 空闲 60s 卸载；设置里显示占用 |
| 包体与门禁 | smoke/gate 不得依赖模型 | 门禁路径完全不触碰本地引擎 |
| 双仓分叉 | `aiApi.ts` 加分支后两侧不再逐字节一致 | 按 AGENTS 血缘流程：先对账、再询问、经同意才同步 |

## 六、跨仓影响（默认不同步插件，需逐次确认）

- 共享文件拟改动：`utils/aiApi.ts`（+local 分支与注册函数）、`types/ai.ts`（provider 类型）。
- 桌面独有：`host/localLlm.ts`、`host/settings.ts` 新字段、`AiSettingsSection.vue` 引擎卡、
  下载模块。
- 插件侧即使拿到 `aiApi.ts` 改动也不注册 handler，行为不变；但按血缘条款仍须先问后做，
  且客户端不支持本地时设置页不应出现本地选项（providers.ts 保持不动即可）。

## 七、待确认

1. 模型默认选型：Qwen3-0.6B（推荐）还是直接上 Qwen2.5-Coder-1.5B（质量高、慢）？
2. 下载源：官方直链 + 镜像，还是提供「从本地文件导入 GGUF」作为国内兜底？（推荐两者都留）
3. 本地引擎是否也覆盖「深度生成提交信息」？（推荐 MVP 不覆盖）
4. 失败是否自动回落云端？（推荐默认开，可关）
5. 路线图编号：建议作为新能力 **F22 本地小模型（AI 可选化）** 追加到
   `docs/GITDESK-FEATURE-ROADMAP-2026-11-23.md` §3.4，是否入路线图待点名。

## 八、本轮不做

- 不内置任何模型权重到安装包。
- 不做本地模型的工具调用 / 多轮对话 / 流式 UI（二期再评估）。
- 不改插件侧任何文件；不调整现有云端 provider 行为与提示词。
