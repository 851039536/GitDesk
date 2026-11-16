## 1. 构建工具链

项目以 **electron-vite**（v6）为编排中心，统一驱动主进程、preload 与渲染进程三套 Vite 构建管线；最终产物通过 **electron-builder**（v26）生成 Windows NSIS 安装包与便携版。测试使用 **vitest**（v5），类型检查拆分为 Node 端 `tsc` 与 Web 端 `vue-tsc`。

关键脚本定义于 `package.json`：
- `dev` / `start` / `build` — electron-vite 开发预览与生产构建
- `build:win` — 先执行 `electron-vite build`，再调用 `electron-builder --win`
- `typecheck:node` / `typecheck:web` / `typecheck` — 串行运行两份 tsconfig 的类型检查
- `test` / `test:watch` — vitest run / watch
- `icons:build` — 扫描源码中 mdi/ph 图标字面量，生成子集 JSON
- `smoke` / `smoke:app` / `gate:it` — 冒烟门禁与集成测试入口

依赖锁定由 pnpm 管理（`pnpm-lock.yaml` + `pnpm-workspace.yaml`）。根目录无 Makefile / Dockerfile / CI YAML。

## 2. 核心配置

### electron.vite.config.ts
- main 与 preload 目标启用 `externalizeDepsPlugin()`，将 native 模块（如 node:sqlite）保留为运行时外部依赖，不内联进 bundle。
- renderer 目标使用 `@vitejs/plugin-vue`，并设置四类别名：
  - `siyuan` → `host/siyuanShim.ts`（使从 SiYuan 搬运的业务代码无需改 import）
  - `@host` → `src/renderer/src/host`
  - `@shared` → `src/shared`（跨主/渲染进程的共享 TS 代码）
  - `@` → `src/renderer/src`
- 构建输出目录约定为 `out/<main|preload|renderer>/`，`package.json.main` 指向 `./out/main/index.js`。

### electron-builder.yml
- `appId: com.gitdesk.app`，`productName: GitDesk`，版本取自 `package.json.version`（当前 0.1.0）。
- 产物目录 `release/`，资源目录 `build/`（含 icon.png）。
- `files: ["out/**/*", "package.json"]` + `asar: true`，表明渲染产物已由 electron-vite 完整打包，运行时不再需要 node_modules。
- Windows 双目标：
  - NSIS 安装包：`GitDesk-${version}-setup.${ext}`，关闭一键安装、允许提权与自定义安装路径、创建桌面与开始菜单快捷方式。
  - Portable 便携版：`GitDesk-${version}-portable.${ext}`，解压目录名 `GitDesk`；数据目录由主进程读取 `PORTABLE_EXECUTABLE_DIR`，落在 exe 同级的 `GitDeskData`。

### tsconfig 拆分
- `tsconfig.json`（根）、`tsconfig.node.json`（Node/Electron 主进程）、`tsconfig.web.json`（Vite 渲染进程）三份独立配置，分别对应 Node API 与浏览器 API 的差异化类型检查。

### vitest.config.ts
- 别名与 `electron.vite.config.ts` 保持一致，避免测试中出现两套路径规则。
- `include: ["src/renderer/src/**/*.spec.ts"]`，仅收集 `.spec.ts` 文件。
- `environment: "node"`，测试在 Node 环境运行。
- `testTimeout: 45000`，注释说明真实 git 用例会 spawn 多个 git 进程，Windows 上需 45s 容错但仍能发现真正挂起。

## 3. 构建脚本

### scripts/smoke.cjs — P0 冒烟门禁
在隐藏窗口中以 `nodeIntegration: true, contextIsolation: false, sandbox: false` 执行注入的 JavaScript，验证三项运行时能力：
1. `node:sqlite` 可创建内存库并查询
2. `git --version` 子进程可被执行且返回 `git version` 前缀
3. `fs.watch` 能在 2 秒内收到临时目录变更事件
任一失败则退出码 1；总超时 30 秒。该脚本是“换壳方案的前置可行性验证”，并非单元测试。

### scripts/build-icon-subset.cjs — Iconify 图标子集生成
递归扫描 `src/` 下 `.ts/.vue/.scss/.json`，正则匹配 `mdi:` / `ph:` 图标字面量，从 `@iconify-json/mdi` 与 `@iconify-json/ph` 的整包 icons.json 中挑出被引用的图标及其父别名，写入 `src/renderer/src/components/kit/iconData.json`。文档明确说明新增/修改图标后需运行 `pnpm icons:build`，不要手改生成的 JSON。

## 4. 架构与约定

- **多目标构建**：electron-vite 同时产出 main、preload、renderer 三个独立的 Vite bundle，electron-builder 仅负责把 `out/` 产物 + `package.json` 打入 asar 并生成 Windows 安装包。
- **依赖外置策略**：主进程与 preload 使用 `externalizeDepsPlugin()`，让 native 模块（node:sqlite 等）以原生方式加载；渲染端依赖由 Vite 打包进 bundle。
- **宿主桥接隔离**：通过 `siyuan` 别名把业务代码与 Electron 宿主能力解耦，render 层只消费 shim，便于未来替换宿主实现。
- **产物命名**：版本号来自 `package.json.version`，NSIS 与 portable 产物均模板化 `${version}`，保证安装包与便携版版本一致。
- **测试边界**：`vitest` 用于纯 JS/TS 单元测试（含 `.spec.ts` 文件）；`scripts/smoke.cjs` 作为启动期冒烟门禁，`--it` 参数触发集成测试场景（见 `src/main/it-scenario.ts`）。

## 5. 约束与规则

- **Windows 专属打包**：`electron-builder.yml` 的 `win.target` 仅声明 `nsis` 与 `portable` 且 `arch: x64`，非 Windows 平台不会产出安装包。
- **单架构发布**：x64 是唯一受支持的 CPU 架构。
- **图标数据不可手动编辑**：`scripts/build-icon-subset.cjs` 注释要求“新增/修改图标后运行 `pnpm icons:build` 重新生成，不要手改 iconData.json”。
- **冒烟门禁必须通过**：`scripts/smoke.cjs` 对 sqlite/git/fs.watch 三项能力任一失败即 `app.exit(1)`，可作为 CI gate 使用。
- **渲染产物不依赖运行时 node_modules**：`electron-builder.yml` 的 `files` 仅包含 `out/**/*` 和 `package.json`，配合 `asar: true`，意味着 electron-vite 已把所有前端依赖打包进 bundle。
- **测试路径别名必须与构建保持一致**：`vitest.config.ts` 的别名复制自 `electron.vite.config.ts`，注释明确要求避免测试里出现两套路径规则。

## 6. 缺失项

仓库未发现 CI 配置文件（如 GitHub Actions `.github/workflows/*.yml`、Jenkinsfile、Dockerfile、Makefile），因此自动化流水线不在本仓库范围内；现有 npm scripts 提供了可直接在本地或任意 CI 环境运行的构建与测试命令。