# 卡片 UI 组合式函数

<cite>
**本文引用的文件**   
- [useCardData.ts](file://src/renderer/src/features/gitPush/composables/useCardData.ts)
- [useCardLayout.ts](file://src/renderer/src/features/gitPush/composables/useCardLayout.ts)
- [useCardActions.ts](file://src/renderer/src/features/gitPush/composables/useCardActions.ts)
- [useCardAccordion.ts](file://src/renderer/src/features/gitPush/composables/useCardAccordion.ts)
- [useCardCompact.ts](file://src/renderer/src/features/gitPush/composables/useCardCompact.ts)
- [useCardMenu.ts](file://src/renderer/src/features/gitPush/composables/useCardMenu.ts)
- [useCardServices.ts](file://src/renderer/src/features/gitPush/composables/useCardServices.ts)
- [cardServices.ts](file://src/renderer/src/features/gitPush/types/cardServices.ts)
- [Card.vue](file://src/renderer/src/components/Card.vue)
</cite>

## 目录
1. [引言](#引言)
2. [项目结构](#项目结构)
3. [核心组件](#核心组件)
4. [架构总览](#架构总览)
5. [详细组件分析](#详细组件分析)
6. [依赖关系分析](#依赖关系分析)
7. [性能考量](#性能考量)
8. [故障排查指南](#故障排查指南)
9. [结论](#结论)
10. [附录：开发示例与扩展方法](#附录开发示例与扩展方法)

## 引言
本文面向 GitDesk 渲染进程中 gitPush 功能区的卡片 UI 组合式函数，目标是帮助开发者理解以下能力的设计模式与实现原理：
- 卡片数据的响应式管理与模块级缓存。
- 布局算法与持久化（详细模式、手风琴模式）。
- 用户交互处理（删除确认、复制远程仓库链接）。
- 折叠展开逻辑与会话记忆。
- 紧凑模式切换及偏好持久化。
- 卡片内联菜单行为、焦点归还和全局点击关闭。
- 卡片服务聚合与按项目派生状态。
- 卡片组件的状态管理模式、事件冒泡处理和性能优化策略。
- 与 Vue 组件生命周期的集成方式。
- 可复用的开发示例与自定义扩展方法。

这些组合式函数共同构成一个“数据自包含 + 服务注入 + 上下文共享”的卡片体系：每个卡片负责自身 Git 数据加载与缓存，同时通过依赖注入消费父层提供的操作门面、查询调度器和共享状态；列表容器提供布局与菜单上下文，使多个卡片在同一个视图中协作。

## 项目结构
gitPush 卡片相关代码主要分布在 `src/renderer/src/features/gitPush` 下：
- `composables/`：卡片组合式函数。
- `types/`：卡片服务契约、类型定义。
- `components/`：具体业务卡片与视图（由组合式函数驱动）。
- `utils/`：工具函数（路径解析、日志限制、差异缓存键等）。
- `managers/`：Git 操作门面与调度器（被组合式函数间接使用）。

```mermaid
graph TB
  subgraph "gitPush 渲染层"
    A["index.vue<br/>编排层"]
    B["ListView / ProjectCard<br/>卡片视图"]
    C["useCardData.ts<br/>卡片数据与缓存"]
    D["useCardLayout.ts<br/>布局偏好"]
    E["useCardAccordion.ts<br/>手风琴上下文"]
    F["useCardCompact.ts<br/>紧凑模式"]
    G["useCardMenu.ts<br/>内联菜单上下文"]
    H["useCardServices.ts<br/>服务聚合"]
    I["cardServices.ts<br/>注入契约"]
    J["Card.vue<br/>基础卡片容器"]
  end

  A --> B
  A --> D
  A --> E
  A --> F
  A --> G
  A --> H
  B --> C
  B --> H
  B --> E
  B --> G
  H --> I
  B --> J
```

**图示来源** 
- [index.vue:1-100](file://src/renderer/src/features/gitPush/index.vue#L1-L100)
- [useCardLayout.ts:1-29](file://src/renderer/src/features/gitPush/composables/useCardLayout.ts#L1-L29)
- [useCardAccordion.ts:1-62](file://src/renderer/src/features/gitPush/composables/useCardAccordion.ts#L1-L62)
- [useCardCompact.ts:1-28](file://src/renderer/src/features/gitPush/composables/useCardCompact.ts#L1-L28)
- [useCardMenu.ts:1-96](file://src/renderer/src/features/gitPush/composables/useCardMenu.ts#L1-L96)
- [useCardServices.ts:1-90](file://src/renderer/src/features/gitPush/composables/useCardServices.ts#L1-L90)
- [cardServices.ts:1-157](file://src/renderer/src/features/gitPush/types/cardServices.ts#L1-L157)
- [Card.vue:1-192](file://src/renderer/src/components/Card.vue#L1-L192)

**章节来源**
- [useCardLayout.ts:1-29](file://src/renderer/src/features/gitPush/composables/useCardLayout.ts#L1-L29)
- [useCardAccordion.ts:1-62](file://src/renderer/src/features/gitPush/composables/useCardAccordion.ts#L1-L62)
- [useCardCompact.ts:1-28](file://src/renderer/src/features/gitPush/composables/useCardCompact.ts#L1-L28)
- [useCardMenu.ts:1-96](file://src/renderer/src/features/gitPush/composables/useCardMenu.ts#L1-L96)
- [useCardServices.ts:1-90](file://src/renderer/src/features/gitPush/composables/useCardServices.ts#L1-L90)
- [cardServices.ts:1-157](file://src/renderer/src/features/gitPush/types/cardServices.ts#L1-L157)
- [Card.vue:1-192](file://src/renderer/src/components/Card.vue#L1-L192)

## 核心组件
本节从职责角度总结各组合式函数的定位：

| 组合式函数 | 主要职责 | 关键设计点 |
|---|---|---|
| `useCardData` | 卡片自持数据、一次性查询标志、模块级 LRU 缓存、调度器单飞、差异缓存。 | 按“项目 id + 主路径”缓存状态；LRU 淘汰空壳优先；请求序号防陈旧响应；差异树版本控制。 |
| `useCardLayout` | 详细模式与手风琴模式的持久化布局状态。 | 启动加载、变更即保存，默认详细模式。 |
| `useCardActions` | 卡片本地动作：IDE 删除二次确认态、复制远程仓库链接并提示。 | 无副作用轻量交互，基于外部消息与剪贴板工具。 |
| `useCardAccordion` | 提供手风琴上下文：一次只展开一张；会话级记忆；独立使用时回退为始终展开。 | Provide/Inject 模式；会话变量跨列表实例恢复；计算属性决定展开态。 |
| `useCardCompact` | 紧凑密度偏好：隐藏 Markdown、标签、备注、活动时间等次要信息。 | 启动加载、变更即保存，默认非紧凑。 |
| `useCardMenu` | 卡片内联下拉菜单：互斥打开、Esc 关闭、点击外部关闭、焦点归还。 | 监听生命周期最小挂载；阻止重复添加监听器；通过 CSS 选择器判断菜单区域。 |
| `useCardServices` | 统一注入 CardServices，并按项目 id 派生单个项目的状态、计数、输出与加载标志。 | 消除中间 props/emits；引用计数型 loading；computed 切片 Record。 |
| `Card` | 通用卡片容器：标题、副标题、封面、主体、底部、加载遮罩、尺寸与变体。 | 插槽优先、样式类组合、点击事件条件触发。 |

**章节来源**
- [useCardData.ts:1-200](file://src/renderer/src/features/gitPush/composables/useCardData.ts#L1-L200)
- [useCardLayout.ts:1-29](file://src/renderer/src/features/gitPush/composables/useCardLayout.ts#L1-L29)
- [useCardActions.ts:1-23](file://src/renderer/src/features/gitPush/composables/useCardActions.ts#L1-L23)
- [useCardAccordion.ts:1-62](file://src/renderer/src/features/gitPush/composables/useCardAccordion.ts#L1-L62)
- [useCardCompact.ts:1-28](file://src/renderer/src/features/gitPush/composables/useCardCompact.ts#L1-L28)
- [useCardMenu.ts:1-96](file://src/renderer/src/features/gitPush/composables/useCardMenu.ts#L1-L96)
- [useCardServices.ts:1-90](file://src/renderer/src/features/gitPush/composables/useCardServices.ts#L1-L90)
- [Card.vue:1-192](file://src/renderer/src/components/Card.vue#L1-L192)

## 架构总览
卡片 UI 的组合式函数遵循“注入契约 + 上下文共享 + 状态自包含”的架构：

```mermaid
classDiagram
  class CardServices {
    +manager
    +scheduler
    +recordCommitActivity()
    +shared
    +records
    +derived
    +ops
  }

  class useCardData {
    +acquireState()
    +runQuery()
    +loadBranches()
  }

  class useCardServices {
    +services
    +pushStatus
    +workingTree
    +changesCount
    +committing
    +stashLoading
    +pullOutputs
    +pushOutputs
    +commitOutput
    +generatingMsg
    +gitOpLoading
    +tagPushLoading
    +genStashDescLoading
    +generatedStashMsg
    +fetching
    +remoteStatusLoading
    +refreshingWorkingTree
    +isRefreshing
  }

  class useCardLayout {
    +cardLayout
    +loadCardLayout()
  }

  class useCardAccordion {
    +layout()
    +expandedId
    +expand()
    +toggle()
  }

  class useCardCompact {
    +cardCompact
    +loadCardCompact()
  }

  class useCardMenu {
    +openMenu
    +toggleMenu()
  }

  class Card {
    +title
    +subtitle
    +cover
    +variant
    +size
    +clickable
    +loading
  }

  useCardData --> CardServices : "注入 manager/scheduler"
  useCardServices --> CardServices : "注入 records/shared/ops"
  useCardAccordion --> useCardLayout : "读取 layout()"
  useCardMenu --> Card : "影响菜单显示区域"
  useCardData --> Card : "驱动详情内容"
```

**图示来源**
- [cardServices.ts:1-157](file://src/renderer/src/features/gitPush/types/cardServices.ts#L1-L157)
- [useCardServices.ts:1-90](file://src/renderer/src/features/gitPush/composables/useCardServices.ts#L1-L90)
- [useCardLayout.ts:1-29](file://src/renderer/src/features/gitPush/composables/useCardLayout.ts#L1-L29)
- [useCardAccordion.ts:1-62](file://src/renderer/src/features/gitPush/composables/useCardAccordion.ts#L1-L62)
- [useCardMenu.ts:1-96](file://src/renderer/src/features/gitPush/composables/useCardMenu.ts#L1-L96)
- [Card.vue:1-192](file://src/renderer/src/components/Card.vue#L1-L192)

## 详细组件分析

### useCardData：卡片数据与 LRU 缓存
`useCardData` 是卡片的数据中枢。它维护一个模块级的 `cardStates` Map，以“项目 id + 主路径”作为键，缓存分支、提交日志、暂存项、标签、冲突文件、差异文本、Markdown 文件、加载状态与失败冷却时间。每次访问会更新 LRU 顺序；超出上限后优先淘汰尚未加载详情的“空壳”条目，保证真实已加载的卡片状态尽量保留。

关键流程如下：

```mermaid
flowchart TD
  Start(["调用 useCardData"]) --> Acquire["获取或创建卡片状态"]
  Acquire --> CacheHit{"命中缓存?"}
  CacheHit -->|是| UpdateProject["更新 project 访问器"]
  CacheHit -->|否| CreateState["createState 初始化响应式字段"]
  CreateState --> Prune["pruneStates 按上限淘汰"]
  UpdateProject --> RunQuery["runQuery 封装调度器单飞"]
  CreateState --> RunQuery
  RunQuery --> LoadBranches["loadBranches 等加载分支/日志/暂存/标签/冲突/差异"]
  LoadBranches --> DiffCache["diffInflight/diffMeta/diffTreeVersion 管理差异缓存"]
  DiffCache --> End(["返回卡片数据对象"])
```

**图示来源**
- [useCardData.ts:1-200](file://src/renderer/src/features/gitPush/composables/useCardData.ts#L1-L200)

要点说明：
- **LRU 缓存上限**：常量 `CARD_STATE_LIMIT` 用于控制缓存大小；注释明确指出该值必须大于一屏挂载的卡片数，否则会出现频繁重拉 Git 数据的问题。
- **空壳优先淘汰**：`pruneStates` 先遍历未加载详情的条目，再按插入序淘汰，避免把真正加载过的老条目过早挤掉。
- **刷新保护**：`logRequestSeq`、`logStatsRequestSeq` 作为请求序号守卫，丢弃陈旧响应；`detailsCooldownUntil` 控制失败后的冷却时间。
- **差异缓存**：`diffInflight` 用于同一批差异请求的去重；`diffMeta` 记录版本；`diffTreeVersion` 控制差异树失效。
- **调度器单飞**：`runQuery` 将 branches/stash/tags/remoteTags/conflicts 等查询交给 `scheduler.run`，支持强制重载。

**章节来源**
- [useCardData.ts:1-200](file://src/renderer/src/features/gitPush/composables/useCardData.ts#L1-L200)

### useCardLayout：布局偏好与持久化
`useCardLayout` 提供 `cardLayout` 响应式状态，初始值为详细模式，并通过 `TypedStorage` 持久化。变更时自动保存，异常捕获忽略保存失败。

```mermaid
stateDiagram-v2
  [*] --> Detailed : "默认值"
  Detailed --> Accordion : "用户切换布局"
  Accordion --> Detailed : "用户切换布局"
  Detailed --> Saved : "watch 保存"
  Accordion --> Saved : "watch 保存"
```

**图示来源**
- [useCardLayout.ts:1-29](file://src/renderer/src/features/gitPush/composables/useCardLayout.ts#L1-L29)

**章节来源**
- [useCardLayout.ts:1-29](file://src/renderer/src/features/gitPush/composables/useCardLayout.ts#L1-L29)

### useCardActions：本地交互动作
`useCardActions` 提供两个简单但常用的卡片交互：
- `confirmingDelName`：按 IDE 名称标识的删除二次确认态。
- `handleCopyUrl`：复制远程仓库链接，成功后显示“链接已复制”提示。

该组合式函数没有复杂状态机，属于纯交互辅助，适合嵌入卡片操作栏或右键菜单。

**章节来源**
- [useCardActions.ts:1-23](file://src/renderer/src/features/gitPush/composables/useCardActions.ts#L1-L23)

### useCardAccordion：手风琴上下文
`provideCardAccordion` 暴露 `layout`、`expandedId`、`expand`、`toggle`；`useCardAccordion` 消费上下文，计算当前是否处于手风琴模式以及当前卡片是否展开。

关键行为：
- 会话级 `sessionExpandedId` 保存上一次展开的项目 id，列表容器卸载后重挂载仍恢复。
- 如果未注入上下文，则回退为始终展开，保证独立使用的 ProjectCard 不会被隐藏。
- `toggle` 对当前展开项做开关，`expand` 直接设置展开项。

```mermaid
sequenceDiagram
  participant List as "ListView"
  participant Provider as "provideCardAccordion"
  participant CardA as "卡片A"
  participant CardB as "卡片B"

  List->>Provider: 初始化 expandedId
  CardA->>Provider: toggle(projectIdA)
  Provider-->>CardA: isExpanded=true
  CardB->>Provider: toggle(projectIdB)
  Provider-->>CardB: isExpanded=true
  Note over Provider: 手风琴模式下一次只展开一张
```

**图示来源**
- [useCardAccordion.ts:1-62](file://src/renderer/src/features/gitPush/composables/useCardAccordion.ts#L1-L62)

**章节来源**
- [useCardAccordion.ts:1-62](file://src/renderer/src/features/gitPush/composables/useCardAccordion.ts#L1-L62)

### useCardCompact：紧凑模式
`useCardCompact` 与 `useCardLayout` 类似，但控制的是卡片密度：开启后隐藏 Markdown 徽章、标签、备注、活动时间等次要信息行，只保留名称、路径、分支与页签。同样采用启动加载、变更即保存的模式。

**章节来源**
- [useCardCompact.ts:1-28](file://src/renderer/src/features/gitPush/composables/useCardCompact.ts#L1-L28)

### useCardMenu：内联菜单上下文
`useCardMenu` 管理一个名为 `openMenu` 的响应式字段，取值来自有限集合 `pull/push/ide/refresh/platform`。其重点在于：
- 同时只允许一个菜单展开；再次点击同一菜单则关闭。
- 打开时记录触发按钮；Esc 关闭后归还焦点。
- 点击 `.gp-menu-wrap` 外部时关闭菜单。
- 只在菜单打开时挂载全局 click/keydown 监听，关闭时移除，避免多卡片常驻监听。
- 用标志位防止菜单间切换时重复添加监听器。

```mermaid
sequenceDiagram
  participant Header as "CardHeader"
  participant Menu as "useCardMenu"
  participant Document as "document"

  Header->>Menu: toggleMenu("pull")
  Menu->>Document: addEventListener(click, closeOnOutside)
  Menu->>Document: addEventListener(keydown, closeOnEscape)
  Document-->>Menu: click outside
  Menu->>Menu: openMenu=null
  Menu->>Document: removeEventListener(...)
  Note over Menu: 焦点归还未键盘关闭场景需区分处理
```

**图示来源**
- [useCardMenu.ts:1-96](file://src/renderer/src/features/gitPush/composables/useCardMenu.ts#L1-L96)

**章节来源**
- [useCardMenu.ts:1-96](file://src/renderer/src/features/gitPush/composables/useCardMenu.ts#L1-L96)

### useCardServices：服务聚合与按项目派生
`useCardServices` 注入 `CARD_SERVICES_KEY`，并从 `records` 中按当前项目 id 派生出单个项目的状态。它将原本分散的 props/emits 转化为统一的 computed 字段，包括：
- 推送状态、工作区信息。
- 待提交变更数：暂存 + 未暂存 + 未跟踪。
- 提交中、stash 加载中、拉取/推送输出、提交输出。
- 提交信息生成状态、Git 操作加载中、标签推送加载中、stash 描述生成状态、外部生成的 stash 文案。
- 拉取中、远程状态加载中、刷新工作区中、是否当前“全部刷新”的目标项目。

```mermaid
classDiagram
  class Records {
    +pushStatuses
    +workingTrees
    +committing
    +stashLoading
    +pullOutputs
    +pushOutputs
    +commitOutputs
    +generatingMsgs
    +gitOpLoading
    +tagPushLoading
    +genStashDescLoading
    +generatedStashMsg
    +fetching
    +remoteStatusLoading
    +refreshingWorkingTree
    +refreshing
  }

  class useCardServices {
    +services
    +pushStatus
    +workingTree
    +changesCount
    +committing
    +stashLoading
    +pullOutputs
    +pushOutputs
    +commitOutput
    +generatingMsg
    +gitOpLoading
    +tagPushLoading
    +genStashDescLoading
    +generatedStashMsg
    +fetching
    +remoteStatusLoading
    +refreshingWorkingTree
    +isRefreshing
  }

  useCardServices --> Records : "按项目 id 派生"
```

**图示来源**
- [useCardServices.ts:1-90](file://src/renderer/src/features/gitPush/composables/useCardServices.ts#L1-L90)
- [cardServices.ts:1-157](file://src/renderer/src/features/gitPush/types/cardServices.ts#L1-L157)

**章节来源**
- [useCardServices.ts:1-90](file://src/renderer/src/features/gitPush/composables/useCardServices.ts#L1-L90)
- [cardServices.ts:1-157](file://src/renderer/src/features/gitPush/types/cardServices.ts#L1-L157)

### Card.vue：基础卡片容器
`Card.vue` 是一个通用的基础卡片容器，不是 gitPush 卡片业务逻辑本身，但它定义了标题、副标题、封面、主体、底部、加载遮罩、尺寸与变体，并为上层业务卡片提供复用基础。

关键点：
- 插槽优先级：具名 `content` 优先，未传时回落默认插槽。
- 样式类组合：根据 variant、size、clickable、active、disabled、loading、rounded、has-cover 等生成类名。
- 点击事件：仅在 clickable 且未 disabled 且未 loading 时触发。
- 宽度/高度：支持字符串或数字形式传入。

```mermaid
flowchart TD
  Props["接收 title/subtitle/cover/variant/size/clickable/loading 等属性"] --> Classes["计算 cardClasses"]
  Styles["计算 cardStyle"] --> Render["渲染 header/body/footer/cover/loading"]
  Click["handleClick"] --> Emit["emit('click', event)"]
```

**图示来源**
- [Card.vue:1-192](file://src/renderer/src/components/Card.vue#L1-L192)

**章节来源**
- [Card.vue:1-192](file://src/renderer/src/components/Card.vue#L1-L192)

## 依赖关系分析
卡片组合式函数之间的依赖关系可以概括为：

```mermaid
graph LR
  Services["cardServices.ts<br/>CardServices 契约"] --> UseServices["useCardServices.ts"]
  Services --> UseData["useCardData.ts"]
  Layout["useCardLayout.ts"] --> Accordion["useCardAccordion.ts"]
  Accordion --> Cards["卡片视图"]
  Compact["useCardCompact.ts"] --> Cards
  Menu["useCardMenu.ts"] --> Cards
  UseServices --> Cards
  UseData --> Cards
  BaseCard["Card.vue"] --> Cards
```

- `cardServices.ts` 定义注入契约，是所有卡片服务的权威类型来源。
- `useCardServices.ts` 消费契约，按项目派生状态。
- `useCardData.ts` 消费 `manager` 与 `scheduler`，负责卡片自持数据。
- `useCardLayout.ts` 提供布局偏好，`useCardAccordion.ts` 在此基础上提供手风琴上下文。
- `useCardCompact.ts` 与 `useCardMenu.ts` 分别提供密度与菜单上下文。
- `Card.vue` 是通用容器，被业务卡片复用。

**图示来源**
- [cardServices.ts:1-157](file://src/renderer/src/features/gitPush/types/cardServices.ts#L1-L157)
- [useCardServices.ts:1-90](file://src/renderer/src/features/gitPush/composables/useCardServices.ts#L1-L90)
- [useCardData.ts:1-200](file://src/renderer/src/features/gitPush/composables/useCardData.ts#L1-L200)
- [useCardLayout.ts:1-29](file://src/renderer/src/features/gitPush/composables/useCardLayout.ts#L1-L29)
- [useCardAccordion.ts:1-62](file://src/renderer/src/features/gitPush/composables/useCardAccordion.ts#L1-L62)
- [useCardCompact.ts:1-28](file://src/renderer/src/features/gitPush/composables/useCardCompact.ts#L1-L28)
- [useCardMenu.ts:1-96](file://src/renderer/src/features/gitPush/composables/useCardMenu.ts#L1-L96)
- [Card.vue:1-192](file://src/renderer/src/components/Card.vue#L1-L192)

**章节来源**
- [cardServices.ts:1-157](file://src/renderer/src/features/gitPush/types/cardServices.ts#L1-L157)
- [useCardServices.ts:1-90](file://src/renderer/src/features/gitPush/composables/useCardServices.ts#L1-L90)
- [useCardData.ts:1-200](file://src/renderer/src/features/gitPush/composables/useCardData.ts#L1-L200)
- [useCardLayout.ts:1-29](file://src/renderer/src/features/gitPush/composables/useCardLayout.ts#L1-L29)
- [useCardAccordion.ts:1-62](file://src/renderer/src/features/gitPush/composables/useCardAccordion.ts#L1-L62)
- [useCardCompact.ts:1-28](file://src/renderer/src/features/gitPush/composables/useCardCompact.ts#L1-L28)
- [useCardMenu.ts:1-96](file://src/renderer/src/features/gitPush/composables/useCardMenu.ts#L1-L96)
- [Card.vue:1-192](file://src/renderer/src/components/Card.vue#L1-L192)

## 性能考量
结合实现细节，卡片 UI 的性能优化策略包括：

| 优化点 | 实现位置 | 说明 |
|---|---|---|
| 模块级卡片状态缓存 | `useCardData.ts` | 按项目 id + 主路径缓存，避免切分类后重复加载 Git 数据。 |
| LRU 空壳优先淘汰 | `useCardData.ts` | 优先淘汰 `detailsLoaded=false` 的空壳，减少真实已加载状态丢失。 |
| 请求序号守卫 | `useCardData.ts` | 丢弃陈旧响应，避免并发刷新导致状态错乱。 |
| 差异去重与版本控制 | `useCardData.ts` | `diffInflight`、`diffMeta`、`diffTreeVersion` 减少重复差异计算。 |
| 调度器单飞 | `useCardData.ts` | `scheduler.run` 保证同名查询在同一项目中合并。 |
| 菜单监听按需挂载 | `useCardMenu.ts` | 只在菜单打开时添加全局 click/keydown 监听，关闭时移除。 |
| 引用计数型 loading | `cardServices.ts`、`useCardServices.ts` | 并发操作不会因较早完成者提前清除 loading。 |
| 持久化偏好 | `useCardLayout.ts`、`useCardCompact.ts` | 用户偏好启动加载、变更保存，减少运行时决策开销。 |
| 基础卡片点击防护 | `Card.vue` | clickable + !disabled + !loading 才 emit click，避免无效事件。 |

[本节为一般性性能讨论，不直接分析特定代码片段，因此不附加“章节来源”。]

## 故障排查指南
常见问题与对应解决思路：

1. **切换分类后大量重复拉取 Git 数据**
   - 检查 `CARD_STATE_LIMIT` 是否过小，是否小于实际一屏挂载卡片数。
   - 检查是否误删了 `project` 访问器，导致缓存 key 变化。
   - 参考：[useCardData.ts:1-200](file://src/renderer/src/features/gitPush/composables/useCardData.ts#L1-L200)

2. **手风琴模式无法收起其他卡片**
   - 确认 ListView 是否正确调用 `provideCardAccordion`。
   - 检查 `expandedId` 是否被其他逻辑覆盖。
   - 参考：[useCardAccordion.ts:1-62](file://src/renderer/src/features/gitPush/composables/useCardAccordion.ts#L1-L62)

3. **内联菜单无法用 Esc 关闭**
   - 检查是否手动覆盖了全局 keydown 监听。
   - 检查菜单容器是否具备 `.gp-menu-wrap` 类。
   - 参考：[useCardMenu.ts:1-96](file://src/renderer/src/features/gitPush/composables/useCardMenu.ts#L1-L96)

4. **菜单焦点丢失**
   - 检查是否由非键盘操作关闭菜单；此时不应归还焦点。
   - 检查 `lastTrigger` 是否在关闭后清空。
   - 参考：[useCardMenu.ts:1-96](file://src/renderer/src/features/gitPush/composables/useCardMenu.ts#L1-L96)

5. **某个卡片的推送/拉取输出不消失**
   - 检查 `clearRemoteOutput` 是否在项目运行中被调用。
   - 检查 `useCardServices` 中 `pushOutputs`/`pullOutputs` 派生是否正确。
   - 参考：[useCardServices.ts:1-90](file://src/renderer/src/features/gitPush/composables/useCardServices.ts#L1-L90)

6. **紧凑模式未生效**
   - 检查 `useCardCompact` 是否正确注入 storage。
   - 检查模板是否根据 `cardCompact` 隐藏次要信息。
   - 参考：[useCardCompact.ts:1-28](file://src/renderer/src/features/gitPush/composables/useCardCompact.ts#L1-L28)

**章节来源**
- [useCardData.ts:1-200](file://src/renderer/src/features/gitPush/composables/useCardData.ts#L1-L200)
- [useCardAccordion.ts:1-62](file://src/renderer/src/features/gitPush/composables/useCardAccordion.ts#L1-L62)
- [useCardMenu.ts:1-96](file://src/renderer/src/features/gitPush/composables/useCardMenu.ts#L1-L96)
- [useCardServices.ts:1-90](file://src/renderer/src/features/gitPush/composables/useCardServices.ts#L1-L90)
- [useCardCompact.ts:1-28](file://src/renderer/src/features/gitPush/composables/useCardCompact.ts#L1-L28)

## 结论
GitDesk 卡片 UI 组合式函数通过清晰的分层职责实现了高内聚、低耦合的卡片体系：
- `useCardData` 负责数据自包含、缓存、调度与差异优化。
- `useCardLayout` 与 `useCardCompact` 负责用户偏好与持久化。
- `useCardAccordion` 提供列表级协作上下文。
- `useCardMenu` 提供菜单互斥、焦点与生命周期管理。
- `useCardServices` 将父层服务聚合为按项目派生的响应式状态。
- `Card.vue` 提供通用容器，支撑上层业务卡片复用。

这种设计既保证了大仓库、多项目场景下的性能，又保持了扩展性与可测试性。

[本节为总结性内容，不直接分析特定文件，因此不附加“章节来源”。]

## 附录：开发示例与扩展方法

### 开发示例：创建一个新卡片组合式
假设你要新增一个“仓库健康评分”卡片区块，建议按以下步骤：

1. **定义数据与状态**
   - 在卡片自持数据中使用 `useCardData` 的 `runQuery` 语义，避免重复请求。
   - 如果需要与父层共享状态，通过 `useCardServices` 派生。

2. **接入布局与密度**
   - 使用 `useCardAccordion` 判断是否应该展开。
   - 使用 `useCardCompact` 决定是否隐藏次要信息。

3. **接入菜单与交互**
   - 如果卡片有下拉菜单，使用 `useCardMenu` 的 `toggleMenu`。
   - 如果需要复制链接或简单提示，参考 `useCardActions`。

4. **渲染到基础卡片**
   - 使用 `Card.vue` 作为容器，填充标题、副标题、封面与主体插槽。

```mermaid
sequenceDiagram
  participant NewCard as "新卡片区块"
  participant Data as "useCardData"
  participant Services as "useCardServices"
  participant Accordion as "useCardAccordion"
  participant Menu as "useCardMenu"
  participant Base as "Card.vue"

  NewCard->>Data: runQuery("healthScore", loadHealthScore)
  NewCard->>Services: changesCount / pushStatus
  NewCard->>Accordion: isExpanded
  NewCard->>Menu: toggleMenu("platform")
  NewCard->>Base: 渲染标题/主体/底部
```

**图示来源**
- [useCardData.ts:1-200](file://src/renderer/src/features/gitPush/composables/useCardData.ts#L1-L200)
- [useCardServices.ts:1-90](file://src/renderer/src/features/gitPush/composables/useCardServices.ts#L1-L90)
- [useCardAccordion.ts:1-62](file://src/renderer/src/features/gitPush/composables/useCardAccordion.ts#L1-L62)
- [useCardMenu.ts:1-96](file://src/renderer/src/features/gitPush/composables/useCardMenu.ts#L1-L96)
- [Card.vue:1-192](file://src/renderer/src/components/Card.vue#L1-L192)

### 扩展方法清单
- **扩展卡片服务契约**：在 `cardServices.ts` 的 `CardServices`、`CardRecordData`、`CardDerivedFns`、`CardOps` 中新增字段或方法，并在父层 provide。
- **扩展卡片菜单类型**：在 `useCardMenu.ts` 的 `CardMenuName` 中添加新菜单名。
- **扩展布局模式**：在 `useCardLayout.ts` 与 `useCardAccordion.ts` 中增加新的布局枚举与行为。
- **扩展紧凑模式字段**：在模板层根据 `useCardCompact` 隐藏更多次要信息。
- **扩展卡片缓存策略**：调整 `CARD_STATE_LIMIT`、`TAG_COMMIT_MAP_LIMIT` 或 `pruneStates` 策略，注意保持空壳优先淘汰原则。

**章节来源**
- [cardServices.ts:1-157](file://src/renderer/src/features/gitPush/types/cardServices.ts#L1-L157)
- [useCardMenu.ts:1-96](file://src/renderer/src/features/gitPush/composables/useCardMenu.ts#L1-L96)
- [useCardLayout.ts:1-29](file://src/renderer/src/features/gitPush/composables/useCardLayout.ts#L1-L29)
- [useCardAccordion.ts:1-62](file://src/renderer/src/features/gitPush/composables/useCardAccordion.ts#L1-L62)
- [useCardCompact.ts:1-28](file://src/renderer/src/features/gitPush/composables/useCardCompact.ts#L1-L28)
- [useCardData.ts:1-200](file://src/renderer/src/features/gitPush/composables/useCardData.ts#L1-L200)