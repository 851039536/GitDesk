# GitDesk

Windows 桌面版 Git 客户端：项目映射、变更审阅、提交与推送、提交统计与代码报告、仓库清理（BFG）与敏感信息扫描。
功能复刻自思源插件 `gitPush` 模块，独立运行，不依赖思源。

## 环境要求

- Windows 10/11 x64
- Node.js ≥ 22（开发）
- 系统已安装 `git`（运行期必需，可在设置里指定路径）
- Java 仅在「仓库清理（BFG）」功能需要

## 常用命令

```bash
pnpm install

pnpm dev          # 开发模式（热更新）
pnpm typecheck    # 类型检查（tsc + vue-tsc）
pnpm test         # 单元测试（纯函数 + 真实 git 用例）
pnpm build        # 仅构建三段产物到 out/
pnpm build:win    # 构建并打包 setup + portable 到 release/
```

## 自动化门禁

两个门禁都是无窗口运行，退出码可直接作 CI 判据：

```bash
pnpm smoke:app            # 启动自检：路径桥接 + 面板真实渲染
pnpm gate:it              # 集成门禁：临时仓库跑 加项目→暂存→diff→提交→历史→Stash→切分支→行数统计→索引
```

对打包产物同样有效：

```bash
./release/win-unpacked/GitDesk.exe --smoke
./release/win-unpacked/GitDesk.exe --it
```

## 数据目录

| 形态 | 位置 |
| --- | --- |
| 安装版 | `%APPDATA%\GitDesk` |
| 便携版 | `<exe 所在目录>\GitDeskData` |

目录布局：

```
GitDesk/
  storage/<key>.json        # 项目、分类、偏好、行数统计缓存等 JSON 槽
  settings.json             # AI 配置、主题、git/java 路径（AI Key 加密存储）
  git-push-index/           # 提交索引（NDJSON）
  bin/                      # bfg.jar 等外部二进制
  backups/                  # BFG 历史清理的 bundle 备份
  logs/
```

旧版本留下的 `gitdesk.db` 不再打开，也不会自动删除；它只含可重算的行数统计缓存，
升级后首次分析会重建到 `storage/git-push-line-stats-store.json`，确认不需要回退后可以手动删除。

## 打包说明

`release/` 下产出：

- `GitDesk-<version>-setup.exe`：NSIS 安装包，可选安装目录
- `GitDesk-<version>-portable.exe`：单文件便携版，数据跟随 exe

安装包未做代码签名，首次运行会出现 Windows SmartScreen 提示，选择「更多信息 → 仍要运行」即可。

## 与思源插件版的差异

- 不再有 Dock / 页签 / 浮动窗口形态：应用本身就是独立窗口
- 数据目录从思源 petal 目录迁到应用自有目录
- 行数统计缓存与插件一致使用 JSON 槽，不再使用 SQLite
- AI 配置改为应用内 `settings.json`（不再读取插件设置）
