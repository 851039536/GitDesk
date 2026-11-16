## 1. 使用的系统/方法

- **包管理器**: pnpm（根目录存在 `pnpm-lock.yaml` 与 `pnpm-workspace.yaml`）。
- **包清单**: 单工作区，所有依赖集中在根 `package.json` 的 `dependencies` / `devDependencies` 中。
- **构建工具链**: electron-vite + vite + electron-builder；TypeScript 通过 `tsconfig.node.json` / `tsconfig.web.json` 双配置分别对主进程和渲染进程做类型检查。
- **私有镜像**: `.npmrc` 将默认 registry、Electron 二进制以及 electron-builder 二进制全部指向 npmmirror.com。
- **无 vendoring**：未发现 `vendor/`、`node_modules` 提交或源码级第三方库复制。

## 2. 关键文件

| 文件 | 作用 |
|---|---|
| `package.json` | 声明运行时依赖与开发依赖，定义 dev/start/build/smoke/gate:it 等脚本 |
| `.npmrc` | npm/pnpm registry、electron_mirror、electron_builder_binaries_mirror 三处镜像 |
| `pnpm-workspace.yaml` | pnpm workspace 顶层配置，控制 allowBuilds |
| `pnpm-lock.yaml` | pnpm 锁定文件（未展开） |
| `tsconfig.node.json` / `tsconfig.web.json` | 分别约束主进程与渲染进程的依赖使用范围 |
| `vitest.config.ts` / `vitest.setup.ts` | 测试运行期依赖隔离 |

## 3. 架构与约定

- **单一 package.json 聚合**：Electron 主进程 (`src/main`)、preload (`src/preload`)、渲染进程 (`src/renderer`) 共享同一份依赖列表，没有子包或子 workspaces。
- **依赖分组**：运行时库（vue、chart.js、marked、dompurify、highlight.js、@iconify/*、vue-chartjs）放在 `dependencies`；构建/类型/测试工具（electron、electron-builder、electron-vite、vite、typescript、vitest、vue-tsc、sass、@types/node）放在 `devDependencies`。
- **版本策略**：全部使用 `^` 语义化版本前缀，表示允许向上兼容更新；由 `pnpm-lock.yaml` 固化具体解析结果。
- **Electron 二进制镜像**：`.npmrc` 同时设置 `registry`、`electron_mirror`、`electron_builder_binaries_mirror`，保证 Electron 主进程二进制与打包器原生模块均从 npmmirror 下载。
- **pnp 构建开关**：`pnpm-workspace.yaml` 中 `allowBuilds` 显式禁用 `@parcel/watcher` 与 `electron-winstaller` 的 native build，但放行 `electron` 与 `esbuild`——这直接影响依赖安装阶段哪些包会触发原生编译。
- **TypeScript 边界**：`tsconfig.node.json` 仅让 Node 端代码访问 `@types/node` 等 Node API；`tsconfig.web.json` 限制渲染端不引用 Node 内置模块。这间接约束了主/渲染两侧可引入的依赖集合。

## 4. 约定与约束

- **观察到的约定**（非强制规则）：
  - 新增依赖统一写入根 `package.json`，按运行时/开发职责分属 `dependencies` 或 `devDependencies`。
  - 版本号统一以 `^` 开头，不写死精确版本。
  - 所有镜像地址集中维护在 `.npmrc`，不在仓库其他位置重复配置。
  - pnpm workspace 仅作为 allowBuilds 白名单使用，未拆分子项目。
- **实际执行的约束**：
  - `pnpm-lock.yaml` 的存在意味着依赖版本由 pnpm 锁定，应随变更一同提交（由 git 仓库本身保证）。
  - `electron-builder.yml` + `scripts/build-icon-subset.cjs` 等构建脚本在 CI 或本地构建时依赖 `electron-builder` 的原生二进制，这些二进制路径由 `.npmrc` 中的 `electron_builder_binaries_mirror` 决定；若镜像不可用，构建会失败。
  - `pnpm-workspace.yaml` 的 `allowBuilds` 对 `@parcel/watcher` 与 `electron-winstaller` 设为 `false`，这两个包在安装/构建阶段不会尝试编译原生扩展——这是 pnpm 自身强加的约束。