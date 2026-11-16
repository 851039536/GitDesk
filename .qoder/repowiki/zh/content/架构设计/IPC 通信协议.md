# IPC 通信协议

<cite>
**本文引用的文件**   
- [src/main/ipc.ts](file://src/main/ipc.ts)
- [src/preload/index.ts](file://src/preload/index.ts)
- [src/shared/constants.ts](file://src/shared/constants.ts)
- [src/shared/types.ts](file://src/shared/types.ts)
- [src/renderer/src/host/node.ts](file://src/renderer/src/host/node.ts)
</cite>

## 目录
1. [简介](#简介)
2. [项目结构](#项目结构)
3. [核心组件](#核心组件)
4. [架构总览](#架构总览)
5. [IPC 通道详细 API](#ipc-通道详细-api)
6. [DesktopBridge 接口与类型定义](#desktopbridge-接口与类型定义)
7. [安全验证机制](#安全验证机制)
8. [异步消息与 Promise 包装模式](#异步消息与-promise-包装模式)
9. [设计决策：为什么部分能力通过 IPC，部分直接访问 Node](#设计决策为什么部分能力通过-ipc部分直接访问-node)
10. [依赖关系分析](#依赖关系分析)
11. [性能考虑](#性能考虑)
12. [调试技巧](#调试技巧)
13. [常见问题与排障](#常见问题与排障)
14. [结论](#结论)

## 简介
本文档面向 GitDesk 的渲染进程开发者，完整说明主进程、预加载脚本与渲染进程之间的 IPC 通信协议。内容涵盖所有 IPC 通道的请求格式、响应数据、错误处理行为，以及 `DesktopBridge` 接口的使用方法、类型定义和安全策略。文档还解释了为何某些系统能力通过受控 IPC 暴露，而另一些能力在关闭上下文隔离时仍可直接通过 `nodeIntegration` 访问。

## 项目结构
GitDesk 的 IPC 相关代码集中在四个位置：
- 共享常量：统一维护 IPC 通道名称。
- 共享类型：定义主进程、预加载和渲染进程共同使用的 TypeScript 类型。
- 主进程：注册并实现 IPC 处理器，调用 Electron 原生模块。
- 预加载脚本：把主进程能力桥接到渲染进程全局对象。
- 渲染进程宿主工具：提供间接访问 Node 内建模块的能力。

```mermaid
graph TB
    Renderer["渲染进程"] --> Preload["预加载脚本<br/>注入 desktop 与 nodeRequire"]
    Preload --> SharedTypes["共享类型<br/>AppPaths / AppInfo / DesktopBridge 等"]
    Preload --> SharedConstants["共享常量<br/>IPC 通道名"]
    Preload --> MainIPC["主进程 IPC 处理器"]
    MainIPC --> ElectronShell["shell.openExternal / openPath"]
    MainIPC --> ElectronDialog["dialog.showOpenDialog / showSaveDialog"]
    MainIPC --> ElectronApp["app.quit / app.getName"]
    Renderer --> HostNode["宿主 Node 访问层<br/>requireNode"]
```

**图表来源**
- [src/shared/constants.ts:16-31](file://src/shared/constants.ts#L16-L31)
- [src/shared/types.ts:1-69](file://src/shared/types.ts#L1-L69)
- [src/preload/index.ts:1-27](file://src/preload/index.ts#L1-L27)
- [src/main/ipc.ts:1-83](file://src/main/ipc.ts#L1-L83)
- [src/renderer/src/host/node.ts:1-24](file://src/renderer/src/host/node.ts#L1-L24)

**章节来源**
- [src/shared/constants.ts:1-31](file://src/shared/constants.ts#L1-L31)
- [src/shared/types.ts:1-69](file://src/shared/types.ts#L1-L69)
- [src/preload/index.ts:1-27](file://src/preload/index.ts#L1-L27)
- [src/main/ipc.ts:1-83](file://src/main/ipc.ts#L1-L83)
- [src/renderer/src/host/node.ts:1-24](file://src/renderer/src/host/node.ts#L1-L24)

## 核心组件
- **IPC 常量模块**：集中声明所有 IPC 通道字符串，避免渲染进程和主进程硬编码不同命名。
- **共享类型模块**：定义应用路径、应用信息、对话框参数、桥接接口等类型，保证三端类型一致。
- **主进程 IPC 处理器**：负责校验输入、调用 Electron API、返回结果或执行副作用操作。
- **预加载桥接层**：将 `ipcRenderer.invoke` 和 `ipcRenderer.send` 封装为普通函数，挂到全局 `desktop`。
- **渲染进程 Node 访问层**：绕过 Vite 静态分析，通过 `globalThis.nodeRequire` 获取 Node 内建模块。

**章节来源**
- [src/shared/constants.ts:16-31](file://src/shared/constants.ts#L16-L31)
- [src/shared/types.ts:1-69](file://src/shared/types.ts#L1-L69)
- [src/main/ipc.ts:1-83](file://src/main/ipc.ts#L1-L83)
- [src/preload/index.ts:1-27](file://src/preload/index.ts#L1-L27)
- [src/renderer/src/host/node.ts:1-24](file://src/renderer/src/host/node.ts#L1-L24)

## 架构总览
IPC 通信遵循“渲染进程只通过预加载脚本暴露的有限 API 访问系统能力”的原则。具体流程如下：

```mermaid
sequenceDiagram
    participant R as "渲染进程"
    participant P as "预加载脚本"
    participant M as "主进程"
    participant E as "Electron 原生模块"

    R->>P: 调用 desktop.pickFiles(options)
    P->>M: ipcRenderer.invoke("dialog:pick-files", options)
    M->>E: dialog.showOpenDialog(...)
    E-->>M: 用户选择的文件或取消结果
    M-->>P: 返回文件路径数组或 null
    P-->>R: Promise<string[] | null>
```

**图表来源**
- [src/preload/index.ts:12-20](file://src/preload/index.ts#L12-L20)
- [src/main/ipc.ts:28-40](file://src/main/ipc.ts#L28-L40)
- [src/shared/constants.ts:24-26](file://src/shared/constants.ts#L24-L26)

**章节来源**
- [src/preload/index.ts:1-27](file://src/preload/index.ts#L1-L27)
- [src/main/ipc.ts:1-83](file://src/main/ipc.ts#L1-L83)

## IPC 通道详细 API

### 通用约定
- **通道命名空间**：所有通道以 `app:`、`dialog:`、`shell:` 前缀区分功能域。
- **返回值**：需要结果的通道使用 `ipcMain.handle`，渲染端通过 `ipcRenderer.invoke` 获得 Promise。
- **单向通知**：不需要返回值的通道使用 `ipcMain.on`，渲染端通过 `ipcRenderer.send` 发送。
- **空值语义**：用户取消选择时，多数对话框通道返回 `null`；失败时可能返回布尔值或错误字符串。
- **参数校验**：主进程对 URL、路径等敏感参数进行基础类型和长度校验。

| 通道名 | 方向 | 参数 | 返回值 | 主要用途 |
|---|---|---|---|---|
| `app:get-paths` | 请求/响应 | 无 | `AppPaths` | 获取应用数据目录布局 |
| `app:get-info` | 请求/响应 | 无 | `AppInfo` | 获取应用版本、平台等运行时信息 |
| `app:quit` | 单向 | 无 | 无 | 退出应用 |
| `dialog:pick-directory` | 请求/响应 | `PickDirectoryOptions` | `string \| null` | 选择目录 |
| `dialog:pick-files` | 请求/响应 | `PickFilesOptions` | `string[] \| null` | 选择文件 |
| `dialog:pick-save-path` | 请求/响应 | `PickSaveOptions` | `string \| null` | 保存文件路径 |
| `shell:open-external` | 请求/响应 | `string url` | `boolean` | 打开外部链接 |
| `shell:open-path` | 请求/响应 | `string target` | `string` | 打开本地路径 |
| `shell:show-item-in-folder` | 单向 | `string target` | 无 | 在文件夹中显示文件 |

#### `getPaths`
- **通道**：`app:get-paths`
- **请求**：无参数。
- **响应**：`AppPaths`，包含数据根目录、存储目录、设置文件路径、数据库文件路径、索引目录、二进制目录、备份目录、日志目录及便携版标志。
- **错误处理**：当前实现不抛出异常；若路径解析失败，应由调用方根据字段是否为空判断。

#### `getInfo`
- **通道**：`app:get-info`
- **请求**：无参数。
- **响应**：`AppInfo`，包含应用名、版本号、Electron 版本、Chrome 版本、Node 版本、平台和便携版标志。
- **错误处理**：当前实现不抛出异常；如果运行环境缺少某个版本信息，对应字段可能为空。

#### `quit`
- **通道**：`app:quit`
- **请求**：无参数。
- **响应**：无。
- **行为**：调用 `app.quit()` 结束应用。

#### `pickDirectory`
- **通道**：`dialog:pick-directory`
- **请求**：可选的 `PickDirectoryOptions`，包括标题和默认路径。
- **响应**：成功时返回单个目录路径字符串；用户取消或无选择时返回 `null`。
- **错误处理**：未捕获对话框内部错误；调用方应检查返回值是否为 `null`。

#### `pickFiles`
- **通道**：`dialog:pick-files`
- **请求**：可选的 `PickFilesOptions`，包括标题、过滤器和多选开关。
- **响应**：成功时返回文件路径数组；用户取消或无选择时返回 `null`。
- **多选逻辑**：当 `multi` 不为 `false` 时启用多选；否则仅允许单选。

#### `pickSavePath`
- **通道**：`dialog:pick-save-path`
- **请求**：可选的 `PickSaveOptions`，包括标题、默认路径和文件类型过滤器。
- **响应**：成功时返回保存路径字符串；用户取消或无路径时返回 `null`。

#### `openExternal`
- **通道**：`shell:open-external`
- **请求**：URL 字符串。
- **响应**：成功打开时返回 `true`；参数无效、协议不在白名单或解析失败时返回 `false`。
- **安全规则**：仅允许 `http:`、`https:`、`mailto:` 三种协议。

#### `openPath`
- **通道**：`shell:open-path`
- **请求**：本地路径字符串。
- **响应**：返回 Electron shell 打开结果；路径为空时返回错误提示字符串。
- **错误处理**：非字符串或空字符串会被视为无效路径。

#### `showItemInFolder`
- **通道**：`shell:show-item-in-folder`
- **请求**：目标路径字符串。
- **响应**：无。
- **行为**：仅在路径为非空字符串时调用 shell 显示项。

**章节来源**
- [src/main/ipc.ts:17-83](file://src/main/ipc.ts#L17-L83)
- [src/shared/constants.ts:20-31](file://src/shared/constants.ts#L20-L31)

## DesktopBridge 接口与类型定义

### 类型定义概览
共享类型定义了 IPC 两端一致的数据契约：

| 类型 | 含义 |
|---|---|
| `AppPaths` | 应用数据目录布局，用于定位数据根目录、配置文件、数据库、索引和日志等 |
| `PickDirectoryOptions` | 目录选择对话框的参数 |
| `PickFilesOptions` | 文件选择对话框的参数 |
| `PickSaveOptions` | 保存文件对话框的参数 |
| `AppInfo` | 应用与运行时版本信息 |
| `DesktopBridge` | 预加载脚本暴露给渲染进程的桥接接口 |

```mermaid
classDiagram
    class AppPaths {
        +string dataRoot
        +string storageDir
        +string settingsFile
        +string dbFile
        +string indexDir
        +string binDir
        +string backupDir
        +string logsDir
        +boolean portable
    }

    class PickDirectoryOptions {
        +string title
        +string defaultPath
    }

    class PickFilesOptions {
        +string title
        +object filters
        +boolean multi
    }

    class PickSaveOptions {
        +string title
        +string defaultPath
        +object filters
    }

    class AppInfo {
        +string name
        +string version
        +string electron
        +string chrome
        +string node
        +string platform
        +boolean portable
    }

    class DesktopBridge {
        +Promise~AppPaths~ getPaths()
        +Promise~AppInfo~ getInfo()
        +void quit()
        +Promise~string|null~ pickDirectory(options)
        +Promise~string[]|null~ pickFiles(options)
        +Promise~string|null~ pickSavePath(options)
        +Promise~boolean~ openExternal(url)
        +Promise~string~ openPath(target)
        +void showItemInFolder(target)
    }

    DesktopBridge --> AppPaths : "返回"
    DesktopBridge --> AppInfo : "返回"
    DesktopBridge --> PickDirectoryOptions : "接收"
    DesktopBridge --> PickFilesOptions : "接收"
    DesktopBridge --> PickSaveOptions : "接收"
```

**图表来源**
- [src/shared/types.ts:1-69](file://src/shared/types.ts#L1-L69)

### DesktopBridge 方法说明
- `getPaths()`：返回 Promise，解析后得到应用数据目录布局。
- `getInfo()`：返回 Promise，解析后得到应用与运行时信息。
- `quit()`：无返回值，触发应用退出。
- `pickDirectory(options)`：返回 Promise，解析后得到目录路径或 `null`。
- `pickFiles(options)`：返回 Promise，解析后得到文件路径数组或 `null`。
- `pickSavePath(options)`：返回 Promise，解析后得到保存路径或 `null`。
- `openExternal(url)`：返回 Promise，解析后得到是否成功打开外链。
- `openPath(target)`：返回 Promise，解析后得到 shell 打开结果。
- `showItemInFolder(target)`：无返回值，仅触发 shell 显示操作。

**章节来源**
- [src/shared/types.ts:44-69](file://src/shared/types.ts#L44-L69)
- [src/preload/index.ts:12-20](file://src/preload/index.ts#L12-L20)

## 安全验证机制

### URL 白名单
`openExternal` 通道对传入 URL 进行两层保护：
1. 类型和长度校验：非字符串或空字符串直接拒绝。
2. URL 解析与协议白名单：只有 `http:`、`https:`、`mailto:` 被允许交给系统浏览器。

```mermaid
flowchart TD
    Start(["收到 openExternal 请求"]) --> CheckType["检查 URL 是否为非空字符串"]
    CheckType --> Invalid{"有效吗"}
    Invalid -->|否| ReturnFalse["返回 false"]
    Invalid -->|是| ParseUrl["尝试解析 URL"]
    ParseUrl --> ParseError{"解析成功吗"}
    ParseError -->|否| ReturnFalse
    ParseError -->|是| CheckProtocol["检查协议是否在白名单"]
    CheckProtocol --> Allowed{"允许吗"}
    Allowed -->|否| ReturnFalse
    Allowed -->|是| OpenExternal["调用 shell.openExternal"]
    OpenExternal --> ReturnTrue["返回 true"]
```

**图表来源**
- [src/main/ipc.ts:42-52](file://src/main/ipc.ts#L42-L52)

### 路径参数校验
- `openPath`：要求目标是非空字符串；否则返回错误提示字符串。
- `showItemInFolder`：仅在目标为非空字符串时才调用 shell。
- 对话框参数：由 Electron 自身负责校验；GitDesk 将其透传到 `dialog.showOpenDialog` 或 `dialog.showSaveDialog`。

**章节来源**
- [src/main/ipc.ts:54-63](file://src/main/ipc.ts#L54-L63)
- [src/main/ipc.ts:65-83](file://src/main/ipc.ts#L65-L83)

## 异步消息与 Promise 包装模式

### 双向异步通道
渲染进程通过 `ipcRenderer.invoke` 发送请求并等待响应。主进程通过 `ipcMain.handle` 注册处理器，返回 Promise 或普通值。

- `getPaths`、`getInfo`、`pickDirectory`、`pickFiles`、`pickSavePath`、`openExternal`、`openPath` 均使用 `handle`。
- 预加载脚本把这些调用包装成普通函数，使渲染进程可以直接 `await`。

### 单向通知通道
- `quit` 和 `showItemInFolder` 不需要返回值，因此使用 `ipcMain.on` 与 `ipcRenderer.send`。
- 这类通道适合状态变更、清理动作或 UI 反馈类操作。

```mermaid
sequenceDiagram
    participant R as "渲染进程"
    participant P as "预加载脚本"
    participant M as "主进程"

    R->>P: await desktop.getInfo()
    P->>M: ipcRenderer.invoke("app:get-info")
    M-->>P: 返回 AppInfo
    P-->>R: Promise<AppInfo>
```

**图表来源**
- [src/preload/index.ts:12-18](file://src/preload/index.ts#L12-L18)
- [src/main/ipc.ts:19-26](file://src/main/ipc.ts#L19-L26)

**章节来源**
- [src/preload/index.ts:1-27](file://src/preload/index.ts#L1-L27)
- [src/main/ipc.ts:17-83](file://src/main/ipc.ts#L17-L83)

## 设计决策：为什么部分能力通过 IPC，部分直接访问 Node

### 通过 IPC 暴露的能力
- 路径解析：主进程更了解应用安装方式和便携版模式，能安全返回正确的数据目录。
- 原生对话框：涉及用户交互和文件系统选择，应由主进程统一管理。
- 外部链接和路径打开：涉及操作系统 shell，需要协议白名单和路径校验。
- 应用退出：属于全局生命周期操作，不应由任意渲染页面随意触发。

### 直接通过 Node 访问的能力
预加载脚本关闭了上下文隔离，并将 `nodeRequire` 注入全局对象。这样渲染进程可以间接调用 Node 内建模块。这样做的原因包括：
- 与思源运行插件环境保持一致。
- 避免 Vite 在浏览器目标下把静态 `require` 替换成浏览器外部垫片。
- 让需要底层能力的业务模块仍能按已有方式工作。

```mermaid
graph LR
    Bridge["DesktopBridge<br/>受限系统能力"] --> IPC["IPC 通道"]
    DirectNode["Node 内建模块"] --> RequireNode["间接 require"]
    RequireNode --> GlobalRequire["globalThis.nodeRequire"]
```

**图表来源**
- [src/preload/index.ts:1-27](file://src/preload/index.ts#L1-L27)
- [src/renderer/src/host/node.ts:1-24](file://src/renderer/src/host/node.ts#L1-L24)

**章节来源**
- [src/main/ipc.ts:1-16](file://src/main/ipc.ts#L1-L16)
- [src/preload/index.ts:1-27](file://src/preload/index.ts#L1-L27)
- [src/renderer/src/host/node.ts:1-24](file://src/renderer/src/host/node.ts#L1-L24)

## 依赖关系分析

```mermaid
graph TB
    Constants["共享常量<br/>IPC 通道名"] --> MainIPC["主进程 IPC 处理器"]
    Types["共享类型<br/>AppPaths / AppInfo / DesktopBridge"] --> MainIPC
    Types --> Preload["预加载脚本"]
    Preload --> Renderer["渲染进程"]
    MainIPC --> ElectronAPI["Electron API<br/>app / dialog / ipcMain / shell"]
```

**图表来源**
- [src/shared/constants.ts:16-31](file://src/shared/constants.ts#L16-L31)
- [src/shared/types.ts:1-69](file://src/shared/types.ts#L1-L69)
- [src/main/ipc.ts:1-83](file://src/main/ipc.ts#L1-L83)
- [src/preload/index.ts:1-27](file://src/preload/index.ts#L1-L27)

**章节来源**
- [src/shared/constants.ts:1-31](file://src/shared/constants.ts#L1-L31)
- [src/shared/types.ts:1-69](file://src/shared/types.ts#L1-L69)
- [src/main/ipc.ts:1-83](file://src/main/ipc.ts#L1-L83)
- [src/preload/index.ts:1-27](file://src/preload/index.ts#L1-L27)

## 性能考虑
- IPC 调用开销较小，但频繁调用仍应避免。对于一次性初始化数据，建议优先使用 `getPaths` 和 `getInfo`。
- 对话框选择由 Electron 原生实现，渲染进程无需参与复杂计算。
- 外链打开和路径打开是系统级操作，不宜在高频率循环中调用。
- 如果需要在渲染进程中多次读取相同路径或配置，应在渲染层缓存结果，而不是每次调用 IPC。

[本节为通用指导，不直接分析具体源码]

## 调试技巧
- **打印通道名**：确认渲染进程发送的是共享常量中的通道名，避免手写字符串导致不一致。
- **检查返回值**：对话框通道可能返回 `null`，调用方必须区分“用户取消”和“成功”。
- **外链调试**：先构造合法 URL，再调用 `openExternal`，观察返回值是否为 `true`。
- **路径调试**：对 `openPath` 和 `showItemInFolder` 传入绝对路径，避免相对路径在不同工作目录下产生歧义。
- **Node 模块调试**：如果 `requireNode` 报错，检查预加载脚本是否正常注入 `globalThis.nodeRequire`。
- **主进程日志**：在主进程处理器中加入关键参数日志，便于排查路径、协议和选项问题。

**章节来源**
- [src/main/ipc.ts:42-83](file://src/main/ipc.ts#L42-L83)
- [src/renderer/src/host/node.ts:10-24](file://src/renderer/src/host/node.ts#L10-L24)

## 常见问题与排障

| 现象 | 可能原因 | 解决方案 |
|---|---|---|
| 调用 `openExternal` 始终返回 `false` | URL 不是字符串、为空、无法解析或协议不在白名单 | 先校验 URL 是否为合法字符串，再确认协议为 `http:`、`https:` 或 `mailto:` |
| 对话框返回 `null` | 用户取消或未选择任何文件 | 调用方检查返回值，不要当作空数组或空字符串处理 |
| `openPath` 返回错误字符串 | 目标路径为空或非字符串 | 调用前先确保路径存在且非空 |
| `showItemInFolder` 无反应 | 目标路径为空或非字符串 | 传入有效的绝对路径 |
| `getPaths` 或 `getInfo` 字段缺失 | 运行环境不完整或便携版路径解析异常 | 检查应用启动方式，并在调用方对关键字段做空值保护 |
| `requireNode` 抛出不可用错误 | 预加载脚本未注入 `nodeRequire` | 检查预加载脚本是否正确加载，并确保 `globalThis.nodeRequire` 存在 |

**章节来源**
- [src/main/ipc.ts:42-83](file://src/main/ipc.ts#L42-L83)
- [src/renderer/src/host/node.ts:10-24](file://src/renderer/src/host/node.ts#L10-L24)

## 结论
GitDesk 的 IPC 通信采用“最小能力暴露”的设计：渲染进程只能通过 `DesktopBridge` 访问必要的系统能力，所有敏感操作都在主进程中进行校验和处理。共享常量保证通道名一致，共享类型保证数据结构一致，预加载脚本简化调用方式，主进程处理器承担安全边界职责。对于需要底层 Node 能力的场景，项目通过间接 `require` 方式保持与既有插件环境的兼容性。开发时应优先使用类型安全的 IPC 通道，并对 `null`、协议白名单和路径有效性做明确处理。