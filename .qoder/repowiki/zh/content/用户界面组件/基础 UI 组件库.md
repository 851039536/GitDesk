# 基础 UI 组件库

<cite>
**本文引用的文件**   
- [Button.vue](file://src/renderer/src/components/Button.vue)
- [Input.vue](file://src/renderer/src/components/Input.vue)
- [Dialog.vue](file://src/renderer/src/components/Dialog.vue)
- [Select.vue](file://src/renderer/src/components/Select.vue)
- [Card.vue](file://src/renderer/src/components/Card.vue)
- [FormField.vue](file://src/renderer/src/components/FormField.vue)
- [IconWrapper.vue](file://src/renderer/src/components/IconWrapper.vue)
- [useDialogDrag.ts](file://src/renderer/src/components/overlay/useDialogDrag.ts)
- [useOverlay.ts](file://src/renderer/src/components/overlay/useOverlay.ts)
- [overlay/types.ts](file://src/renderer/src/components/overlay/types.ts)
- [navigation.ts](file://src/renderer/src/components/select/navigation.ts)
- [useSelectNavigation.ts](file://src/renderer/src/components/select/useSelectNavigation.ts)
- [useSelectKeyboard.ts](file://src/renderer/src/components/select/useSelectKeyboard.ts)
- [utils.ts](file://src/renderer/src/components/select/utils.ts)
- [theme.ts](file://src/renderer/src/components/kit/theme.ts)
- [_mixins.scss](file://src/renderer/src/components/styles/_mixins.scss)
- [index.scss](file://src/renderer/src/components/styles/index.scss)
- [Button.scss](file://src/renderer/src/components/styles/Button.scss)
- [Input.scss](file://src/renderer/src/components/styles/Input.scss)
- [Dialog.scss](file://src/renderer/src/components/styles/Dialog.scss)
- [Select.scss](file://src/renderer/src/components/styles/Select.scss)
- [Card.scss](file://src/renderer/src/components/styles/Card.scss)
</cite>

## 目录

1. [简介](#简介)
2. [项目结构](#项目结构)
3. [核心组件总览](#核心组件总览)
4. [架构总览](#架构总览)
5. [详细组件分析](#详细组件分析)
6. [主题与样式系统](#主题与样式系统)
7. [可访问性与无障碍](#可访问性与无障碍)
8. [组合模式与扩展方式](#组合模式与扩展方式)
9. [依赖关系分析](#依赖关系分析)
10. [性能与设计权衡](#性能与设计权衡)
11. [常见问题排查](#常见问题排查)
12. [结论](#结论)

## 简介

GitDesk 的基础 UI 组件库位于渲染进程 `src/renderer/src/components`，是一套基于 Vue 3 `<script setup>` 的桌面端表单、布局与反馈组件集合。文档聚焦以下五个核心基础组件：

| 组件 | 主要职责 | 关键能力 |
|---|---|---|
| Button | 按钮、操作入口 | 变体、尺寸、图标、加载、块级、圆形、描边、文本外观 |
| Input | 单行输入、多行文本域 | 前缀/后缀图标、密码显示、字数统计、自动高度、清除、无边框 |
| Dialog | 对话框、模态弹窗 | 受控显示、标题/内容/页脚三段、遮罩、拖拽、九档位置 |
| Select | 下拉选择 | 单选、分组、筛选、可清空、键盘导航、combobox/listbox 语义 |
| Card | 卡片容器 | 标题/副标题、封面、主体、底部、变体、点击、加载、四档尺寸 |

这些组件遵循统一设计原则：

- **受控为主**：通过 `modelValue` / `visible` 等 props 驱动状态，事件回写变更。
- **语义化类名**：采用 BEM 风格 `si-xxx`，便于主题覆盖。
- **四层尺寸体系**：xsmall、small、medium、large，字号阶梯为 10/12/14/16。
- **主题变量优先**：颜色使用 CSS 自定义属性 `--b3-theme-*`，并提供默认主题注入。
- **可访问性内建**：ARIA 角色、标签、键盘交互、焦点管理由组件负责。
- **样式隔离**：组件模板通过 scoped SCSS 引入共享样式，避免全局污染。

## 项目结构

基础 UI 组件按“组件 + 子模块”组织：

```mermaid
graph TB
  subgraph "基础组件"
    Button["Button.vue"]
    Input["Input.vue"]
    Dialog["Dialog.vue"]
    Select["Select.vue"]
    Card["Card.vue"]
  end

  subgraph "共享子模块"
    Overlay["overlay/*"]
    SelectMod["select/*"]
    Kit["kit/*"]
  end

  subgraph "样式层"
    Mixins["_mixins.scss"]
    Styles["styles/*.scss"]
  end

  Button --> Kit
  Input --> Kit
  Dialog --> Overlay
  Select --> SelectMod
  Card --> Kit

  Styles --> Mixins
  Button --> Styles
  Input --> Styles
  Dialog --> Styles
  Select --> Styles
  Card --> Styles
```

**图表来源**

- [Button.vue:1-183](file://src/renderer/src/components/Button.vue#L1-L183)
- [Input.vue:1-447](file://src/renderer/src/components/Input.vue#L1-L447)
- [Dialog.vue:1-270](file://src/renderer/src/components/Dialog.vue#L1-L270)
- [Select.vue:1-494](file://src/renderer/src/components/Select.vue#L1-L494)
- [Card.vue:1-192](file://src/renderer/src/components/Card.vue#L1-L192)
- [_mixins.scss:1-97](file://src/renderer/src/components/styles/_mixins.scss#L1-L97)

**章节来源**

- [Button.vue:1-183](file://src/renderer/src/components/Button.vue#L1-L183)
- [Input.vue:1-447](file://src/renderer/src/components/Input.vue#L1-L447)
- [Dialog.vue:1-270](file://src/renderer/src/components/Dialog.vue#L1-L270)
- [Select.vue:1-494](file://src/renderer/src/components/Select.vue#L1-L494)
- [Card.vue:1-192](file://src/renderer/src/components/Card.vue#L1-L192)

## 核心组件总览

### 公共 API 约定

| 维度 | 约定 |
|---|---|
| 数据绑定 | 多数输入型组件使用 `v-model`，底层对应 `modelValue` 与 `update:modelValue` |
| 事件命名 | 小写动词式，如 `click`、`change`、`input`、`focus`、`blur`、`clear` |
| 插槽命名 | 默认插槽用于主内容；具名插槽如 `header`、`footer`、`option`、`selected` |
| 尺寸 | 统一使用 xsmall、small、medium、large |
| 禁用/加载 | 提供 `disabled`、`loading` 等状态控制 |
| 可访问性 | 暴露 ARIA 相关 props，如 `ariaLabel`、`aria-labelledby` |
| 样式覆盖 | 通过组件根类名、修饰类名和 `contentClass`/`captionClass` 等钩子扩展 |

### 组件能力矩阵

| 组件 | Props 数量级 | Events | Slots | 主要样式类 |
|---|---:|---|---|---|
| Button | 约 15 | click | default、icon（通过 IconWrapper） | `si-button` |
| Input | 约 25 | update:modelValue、input、change、focus、blur、clear、keydown | 无直接插槽，但包裹 FormField | `si-input` |
| Dialog | 约 14 | update:visible、show、hide、after-hide | container、header、closebutton、closeicon、footer | `si-dialog` |
| Select | 约 17 | update:modelValue、change、visible-change、clear | selected、option | `si-select` |
| Card | 约 16 | click | header、title、subtitle、cover、content、footer、header-extra | `si-card` |

**章节来源**

- [Button.vue:1-183](file://src/renderer/src/components/Button.vue#L1-L183)
- [Input.vue:1-447](file://src/renderer/src/components/Input.vue#L1-L447)
- [Dialog.vue:1-270](file://src/renderer/src/components/Dialog.vue#L1-L270)
- [Select.vue:1-494](file://src/renderer/src/components/Select.vue#L1-L494)
- [Card.vue:1-192](file://src/renderer/src/components/Card.vue#L1-L192)

## 架构总览

基础 UI 组件采用分层结构：

```mermaid
graph LR
  App["业务页面"] --> Components["基础组件"]
  Components --> SharedComps["FormField / IconWrapper"]
  Components --> Composables["overlay / select 组合式函数"]
  Components --> Theme["kit/theme.ts"]
  Components --> SCSS["styles/*.scss"]
  SCSS --> Mixins["_mixins.scss"]
  SCSS --> Vars["kit/variables.scss"]
```

- **组件层**：Button、Input、Dialog、Select、Card 等对外暴露 API。
- **共享子组件层**：FormField 提供表单上下文，IconWrapper 提供图标。
- **组合式函数层**：Dialog 使用 overlay 工具，Select 使用键盘与导航工具。
- **主题层**：theme.ts 提供默认 CSS 变量，SCSS 通过 `_mixins.scss` 复用交互反馈。

**图表来源**

- [Dialog.vue:1-270](file://src/renderer/src/components/Dialog.vue#L1-L270)
- [Select.vue:1-494](file://src/renderer/src/components/Select.vue#L1-L494)
- [theme.ts:1-179](file://src/renderer/src/components/kit/theme.ts#L1-L179)
- [_mixins.scss:1-97](file://src/renderer/src/components/styles/_mixins.scss#L1-L97)

## 详细组件分析

### Button 组件

#### 设计目标

Button 是其他组件（如 Dialog 关闭按钮）的内部依赖，承担应用的主要操作入口。它同时承担视觉语义（primary、success、danger 等）与行为语义（loading、disabled）。

#### Props 接口

| 属性 | 类型 | 默认值 | 说明 |
|---|---|---:|---|
| variant | string | `"primary"` | 按钮变体：primary、secondary、success、info、warning、danger、ghost |
| severity | string | undefined | 颜色轴，覆盖 variant 推导出的颜色族 |
| size | string | `"small"` | xsmall、small、medium、large |
| icon | string | undefined | 图标名称 |
| iconSize | number | undefined | 图标尺寸；不传时按 size 档位取默认值 |
| disabled | boolean | false | 禁用 |
| loading | boolean | false | 加载；会阻止 click 并隐藏图标/文字 |
| iconPosition | string | `"left"` | left、right、top、bottom |
| block | boolean | false | 块级按钮 |
| outlined | boolean | false | 描边外观 |
| text | boolean | false | 纯文本外观 |
| dense | boolean | false | 紧凑修饰，仅与 xsmall 协同生效 |
| rounded | boolean | false | 圆形外观 |
| type | string | `"button"` | button、submit、reset |
| title | string | undefined | 鼠标悬停提示；纯图标按钮时作为可访问名称 |
| ariaLabel | string | undefined | 可访问名称，优先级高于 title |

#### Events

| 事件 | 参数 | 说明 |
|---|---|---|
| click | MouseEvent | 非 disabled 且非 loading 时触发 |

#### Slots

| 插槽 | 说明 |
|---|---|
| default | 按钮文案；未传入且有 icon 时视为纯图标按钮 |

#### 样式与类名

根元素类名包含：

- `si-button`
- `si-button--{variant}`
- `si-button--{size}`
- `si-button--disabled`
- `si-button--loading`
- `si-button--icon-only`
- `si-button--block`
- `si-button--rounded`
- `si-button--outlined`
- `si-button--text`
- `si-button--dense`
- `si-button--icon-right`
- `si-button--icon-top`
- `si-button--icon-bottom`
- `si-button--severity-{severity}`

#### 实现要点

- 通过 `useSlots` 判断是否纯图标按钮。
- 纯图标按钮且缺少 title/ariaLabel 时，开发环境下输出警告。
- loading 状态下使用绝对定位 spinner，并通过 visibility 隐藏原有图标和文字，避免布局抖动。
- 通过 `defineExpose` 暴露 focus、blur。

```mermaid
flowchart TD
  Start(["点击按钮"]) --> CheckState{"是否禁用或加载中"}
  CheckState -->|是| Ignore["忽略点击"]
  CheckState -->|否| Emit["派发 click 事件"]
  Emit --> End(["结束"])
```

**图表来源**

- [Button.vue:120-145](file://src/renderer/src/components/Button.vue#L120-L145)

**章节来源**

- [Button.vue:1-183](file://src/renderer/src/components/Button.vue#L1-L183)
- [Button.scss:1-326](file://src/renderer/src/components/styles/Button.scss#L1-L326)

### Input 组件

#### 设计目标

Input 封装原生 input 与 textarea，提供表单字段常见能力：前缀/后缀图标、密码可见切换、字数统计、自动高度、清除、错误态、无边框模式等。

#### Props 接口

| 属性 | 类型 | 默认值 | 说明 |
|---|---|---:|---|
| modelValue | string \| number \| null | null | 双向绑定值 |
| type | string | `"text"` | text、password、email、number、tel、url、search、textarea |
| size | string | `"small"` | xsmall、small、medium、large |
| placeholder | string | `""` | 占位文本 |
| disabled | boolean | false | 禁用 |
| readonly | boolean | false | 只读 |
| label | string | undefined | 表单标签 |
| required | boolean | false | 必填 |
| hint | string | undefined | 提示文本 |
| error | string | undefined | 错误信息 |
| prefixIcon | string | undefined | 前缀图标 |
| suffixIcon | string | undefined | 后缀图标 |
| iconSize | number | 16 | 图标尺寸 |
| maxlength | number | undefined | 最大长度 |
| minlength | number | undefined | 最小长度 |
| autocomplete | string | `"off"` | 自动完成 |
| pattern | string | undefined | 正则校验模式 |
| clearable | boolean | false | 可清除 |
| borderless | boolean | false | 无边框外观 |
| showPassword | boolean | false | 密码可见切换 |
| showCount | boolean | false | 显示字数统计 |
| showCountWithoutMax | boolean | false | 即使没有 maxlength 也显示计数 |
| autofocus | boolean | false | 自动聚焦 |
| name | string | undefined | 表单字段名 |
| form | string | undefined | 所属表单 |
| rows | number | 3 | 多行行数 |
| cols | number | undefined | 多行列数 |
| autosize | boolean | false | 自动高度 |
| minRows | number | 1 | 自动高度最小行数 |
| maxRows | number | 10 | 自动高度最大行数 |
| resize | string | `"vertical"` | none、both、horizontal、vertical |
| showResizeHandle | boolean | false | 显示手动调整手柄 |
| wrap | string | `"soft"` | hard、soft、off |
| spellcheck | boolean | true | 拼写检查 |
| inputmode | string | `"text"` | 输入法模式 |

#### Events

| 事件 | 参数 | 说明 |
|---|---|---|
| update:modelValue | value | 双向绑定更新 |
| input | value, Event | 输入事件 |
| change | value, Event | 变更事件 |
| focus | FocusEvent | 聚焦 |
| blur | FocusEvent | 失焦 |
| clear | 无 | 点击清除按钮 |
| keydown | KeyboardEvent | 按键事件 |

#### Slots

Input 本身没有直接插槽，但内部使用 FormField 包裹，因此可继承其 label、required、hint、error、size、count 等展示能力。

#### 样式与类名

根类名包含：

- `si-input`
- `si-input--{size}`
- `si-input--disabled`
- `si-input--readonly`
- `si-input--error`
- `si-input--borderless`
- `si-input--textarea`
- `si-input--with-prefix`
- `si-input--with-suffix`

#### 实现要点

- 根据 `type === "textarea"` 切换 input 与 textarea。
- password 模式下通过计算属性动态切换 input 的 type。
- autosize 模式下在 nextTick 中调整 textarea 高度，并在超过最大行数时启用滚动。
- 手动 resize 通过 mousemove/mouseup 监听实现。
- 通过 `defineExpose` 暴露 focus、blur、select、setRangeText、adjustHeight 等方法。

```mermaid
flowchart TD
  Start(["用户输入"]) --> UpdateValue["更新 modelValue"]
  UpdateValue --> EmitInput["派发 input 事件"]
  EmitInput --> IsTextarea{"是否为 textarea 且开启自动高度"}
  IsTextarea -->|是| Adjust["nextTick 后调整高度"]
  IsTextarea -->|否| End(["结束"])
  Adjust --> End
```

**图表来源**

- [Input.vue:265-315](file://src/renderer/src/components/Input.vue#L265-L315)

**章节来源**

- [Input.vue:1-447](file://src/renderer/src/components/Input.vue#L1-L447)
- [Input.scss:1-315](file://src/renderer/src/components/styles/Input.scss#L1-L315)

### Dialog 组件

#### 设计目标

Dialog 提供受控显示的模态或非模态对话框，支持标题栏、内容区、页脚三段结构，以及可选拖拽、九档位置和过渡动画。

#### Props 接口

| 属性 | 类型 | 默认值 | 说明 |
|---|---|---:|---|
| visible | boolean | 必填 | 受控显示 |
| header | string | `""` | 标题文本 |
| footer | string | `""` | 页脚文本 |
| modal | boolean | true | 是否模态 |
| closable | boolean | true | 是否显示右上角关闭按钮 |
| dismissableMask | boolean | false | 点击遮罩关闭 |
| closeOnEscape | boolean | true | Esc 关闭 |
| showHeader | boolean | true | 是否渲染标题栏 |
| draggable | boolean | false | 是否允许标题栏拖拽 |
| position | string | `"center"` | center、四边、四角 |
| size | string | `"small"` | xsmall、small、medium、large |
| closeLabel | string | DEFAULT_CLOSE_LABEL | 关闭按钮无障碍名称 |
| ariaLabel | string | undefined | 无标题时的无障碍名称 |

#### Events

| 事件 | 参数 | 说明 |
|---|---|---|
| update:visible | boolean | 请求关闭时回写 false |
| show | 无 | 进入过渡开始 |
| hide | 无 | 离开过渡开始 |
| after-hide | 无 | 离开过渡完成 |

#### Slots

| 插槽 | 作用域 | 说明 |
|---|---|---|
| container | closeCallback | 整块替换弹窗容器 |
| header | class、headerId | 替换标题区域 |
| closebutton | closeCallback | 替换关闭按钮 |
| closeicon | 无 | 自定义关闭图标 |
| footer | 无 | 替换页脚 |

#### 样式与类名

- 遮罩类：`si-dialog-mask`、`si-dialog-mask--plain`、`si-dialog-mask--{position}`
- 弹窗类：`si-dialog`、`si-dialog--{size}`、`si-dialog--dragging`
- 子元素：`si-dialog__header`、`si-dialog__content`、`si-dialog__footer`

#### 实现要点

- 使用 `inheritAttrs: false` 避免 attrs 穿透到遮罩层，导致调用方样式无法命中弹窗面板。
- 通过 useOverlay 处理遮罩点击、Esc 关闭、初始焦点。
- 通过 useDialogDrag 处理可选拖拽，重开时复位位移。
- 通过 Transition 派发 show/hide/after-hide。

```mermaid
sequenceDiagram
  participant Caller as "调用方"
  participant Dialog as "Dialog 组件"
  participant Overlay as "useOverlay"
  participant Drag as "useDialogDrag"

  Caller->>Dialog: 设置 visible=true
  Dialog->>Dialog: 初始化 headerId
  Dialog->>Drag: 获取拖拽回调
  Dialog->>Overlay: 注册遮罩关闭逻辑
  Overlay-->>Dialog: 触发 handleClose
  Dialog->>Caller: emit("update:visible", false)
```

**图表来源**

- [Dialog.vue:1-270](file://src/renderer/src/components/Dialog.vue#L1-L270)
- [useDialogDrag.ts](file://src/renderer/src/components/overlay/useDialogDrag.ts)
- [useOverlay.ts](file://src/renderer/src/components/overlay/useOverlay.ts)

**章节来源**

- [Dialog.vue:1-270](file://src/renderer/src/components/Dialog.vue#L1-L270)
- [Dialog.scss:1-144](file://src/renderer/src/components/styles/Dialog.scss#L1-L144)
- [overlay/types.ts](file://src/renderer/src/components/overlay/types.ts)

### Select 组件

#### 设计目标

Select 实现带 combobox + listbox 语义的下拉选择，支持单选、分组、筛选、可清空、四档尺寸，以及完整键盘导航。

#### Props 接口

| 属性 | 类型 | 默认值 | 说明 |
|---|---|---:|---|
| options | OptionType[] | 必填 | 选项列表，支持分组 |
| modelValue | string \| number \| boolean \| null | undefined | 当前选中值 |
| placeholder | string | `"请选择"` | 占位文本 |
| disabled | boolean | false | 禁用 |
| size | string | `"small"` | xsmall、small、medium、large |
| label | string | undefined | 表单标签 |
| required | boolean | false | 必填 |
| hint | string | undefined | 提示文本 |
| filterable | boolean | false | 是否可筛选 |
| filterPlaceholder | string | `"搜索..."` | 筛选框占位 |
| emptyText | string | `"暂无数据"` | 空状态文本 |
| placement | string | `"auto"` | top、bottom、auto |
| maxHeight | string \| number | 200 | 下拉最大高度 |
| iconSize | number | 14 | 图标大小 |
| clearable | boolean | false | 可清除 |
| ariaLabel | string | undefined | 无障碍名称 |
| ariaLabelledby | string | undefined | 无障碍名称来源元素 id |
| clearLabel | string | `"清除"` | 清除按钮无障碍名称 |

#### Events

| 事件 | 参数 | 说明 |
|---|---|---|
| update:modelValue | value | 选中值更新 |
| change | value, option | 选中项变更，附带完整 option |
| visible-change | boolean | 下拉面板显示状态变化 |
| clear | 无 | 清除选中 |

#### Slots

| 插槽 | 作用域 | 说明 |
|---|---|---|
| selected | option | 已选项富内容，默认回退为 label |
| option | option | 单个选项富内容 |

#### 样式与类名

- `si-select`
- `si-select--{size}`
- `si-select--disabled`
- `si-select--labeled`
- `si-select__trigger`
- `si-select__value`
- `si-select__placeholder`
- `si-select__clear`
- `si-select__arrow`
- `si-select__dropdown`
- `si-select__options`
- `si-select__option`
- `si-select__group`

#### 实现要点

- 通过 navigation.ts 的类型守卫识别分组选项。
- 通过 useSelectNavigation 维护扁平选项索引、激活项、DOM 引用。
- 通过 useSelectKeyboard 处理方向键、Enter、Space、Esc、Tab。
- auto 模式下根据视口空间决定下拉在上还是在下。
- 通过 defineExpose 暴露 focus、blur、open、close。

```mermaid
sequenceDiagram
  participant User as "用户"
  participant Trigger as "触发器"
  participant List as "选项列表"
  participant State as "选择状态"

  User->>Trigger: 点击或键盘打开
  Trigger->>State: isOpen=true
  State->>List: 渲染 filteredOptions
  User->>List: 点击选项
  List->>State: emit(update:modelValue, value)
  List->>List: 关闭下拉
```

**图表来源**

- [Select.vue:1-494](file://src/renderer/src/components/Select.vue#L1-L494)
- [useSelectNavigation.ts](file://src/renderer/src/components/select/useSelectNavigation.ts)
- [useSelectKeyboard.ts](file://src/renderer/src/components/select/useSelectKeyboard.ts)

**章节来源**

- [Select.vue:1-494](file://src/renderer/src/components/Select.vue#L1-L494)
- [Select.scss:1-292](file://src/renderer/src/components/styles/Select.scss#L1-L292)
- [navigation.ts](file://src/renderer/src/components/select/navigation.ts)
- [utils.ts](file://src/renderer/src/components/select/utils.ts)

### Card 组件

#### 设计目标

Card 提供结构化卡片容器，支持标题、副标题、封面、主体、底部、变体、点击、激活、禁用、加载、圆角、尺寸和宽高控制。

#### Props 接口

| 属性 | 类型 | 默认值 | 说明 |
|---|---|---:|---|
| title | string | undefined | 标题 |
| subtitle | string | undefined | 副标题 |
| cover | string | undefined | 封面图片地址 |
| coverAlt | string | undefined | 封面 alt |
| coverFit | string | `"cover"` | contain、cover、fill |
| variant | string | `"bordered"` | bordered、elevated、flat、outlined |
| size | string | `"small"` | xsmall、small、medium、large |
| clickable | boolean | false | 是否可点击 |
| active | boolean | false | 激活态 |
| disabled | boolean | false | 禁用 |
| loading | boolean | false | 加载态 |
| rounded | boolean | true | 圆角 |
| bodyNoPadding | boolean | false | 主体无内边距 |
| contentClass | string | undefined | 主体附加类名 |
| captionClass | string | undefined | 标题区附加类名 |
| width | string \| number | undefined | 宽度 |
| height | string \| number | undefined | 高度 |

#### Events

| 事件 | 参数 | 说明 |
|---|---|---|
| click | MouseEvent | 可点击且非禁用、非加载时触发 |

#### Slots

| 插槽 | 说明 |
|---|---|
| header | 整体替换头部 |
| title | 标题内容 |
| subtitle | 副标题内容 |
| cover | 封面内容 |
| content | 正文内容，未传时回退默认插槽 |
| footer | 底部内容 |
| header-extra | 头部右侧额外内容 |

#### 样式与类名

- `si-card`
- `si-card--{variant}`
- `si-card--{size}`
- `si-card--clickable`
- `si-card--active`
- `si-card--disabled`
- `si-card--loading`
- `si-card--rounded`
- `si-card--has-cover`

#### 实现要点

- 通过 `useAttrs` 排除 class/style，避免与内部 computed style 冲突。
- 封面图支持 cover 适配类。
- loading 态通过覆盖层和 spinner 表示。
- handleClick 会检查 clickable、disabled、loading 三重条件。

**章节来源**

- [Card.vue:1-192](file://src/renderer/src/components/Card.vue#L1-L192)
- [Card.scss:1-271](file://src/renderer/src/components/styles/Card.scss#L1-L271)

## 主题与样式系统

### CSS 自定义属性主题

组件库使用 `--b3-theme-*` 系列 CSS 自定义属性定义主题色、背景、前景、边框、错误、成功、警告、信息等语义色。所有组件样式都使用 `var(--b3-theme-*, fallback)` 形式，确保宿主未提供变量时有降级值。

默认主题由 `kit/theme.ts` 注入：

- 检测宿主是否已提供 `--b3-theme-primary` 或根元素带有 `b3-theme-*` 类。
- 若宿主未提供，则通过 `@layer` 注入明暗两套变量。
- 支持 `data-theme="dark"` 和 `.dark` 类触发暗色。
- 支持传入 overrides 覆盖变量。
- 模块级副作用保证首次导入即应用默认主题。

```mermaid
flowchart TD
  Import["导入组件"] --> ThemeModule["kit/theme.ts 执行"]
  ThemeModule --> HostCheck{"宿主是否提供主题变量"}
  HostCheck -->|是| Skip["跳过注入"]
  HostCheck -->|否| Inject["注入默认主题 CSS"]
  Inject --> Layer["@layer siyuan-kit-theme"]
  Layer --> Light["亮色变量"]
  Layer --> Dark["暗色变量"]
```

**图表来源**

- [theme.ts:1-179](file://src/renderer/src/components/kit/theme.ts#L1-L179)

**章节来源**

- [theme.ts:1-179](file://src/renderer/src/components/kit/theme.ts#L1-L179)

### SCSS 混合器与 Token

`_mixins.scss` 提供组件库内部复用的样式能力：

| 混合器/Token | 用途 |
|---|---|
| `$opacity-disabled` | 禁用透明度 |
| `$opacity-muted` | 弱化透明度 |
| `$z-local-overlay` | 本地浮层 z-index |
| `$z-select-dropdown` | 下拉菜单 z-index |
| `$gap-xs` | 6px 局部间距 |
| `$spacing-2_5` | 10px 局部间距 |
| `interactive-raised` | 边框变色 + 亮度反馈，可选 1px 上浮 |
| `interactive-soft` | 透明底按钮 hover/active 弱底色 |
| `btn-color-family` | 输出 `--btn-color`、`--btn-on-color`、`--btn-soft`、`--btn-soft-strong` |
| `focus-ring` | Codex 边框优先 focus 环 |
| `si-spin` | 公共旋转动画 |
| `btn-spinner` | 按钮 spinner 定位与动画 |

### 组件样式组织

每个组件的 SCSS 文件：

- 通过 `@use './_mixins.scss' as m` 引用混合器。
- 通过 `@use '../kit/variables.scss' as *` 引用全局 token。
- 使用 BEM 命名：`.si-component`、`.si-component__element`、`.si-component--modifier`。
- 尺寸变体通过类名派生，而非 JS 动态计算像素。

**章节来源**

- [_mixins.scss:1-97](file://src/renderer/src/components/styles/_mixins.scss#L1-L97)
- [index.scss:1-6](file://src/renderer/src/components/styles/index.scss#L1-L6)
- [Button.scss:1-326](file://src/renderer/src/components/styles/Button.scss#L1-L326)
- [Input.scss:1-315](file://src/renderer/src/components/styles/Input.scss#L1-L315)
- [Dialog.scss:1-144](file://src/renderer/src/components/styles/Dialog.scss#L1-L144)
- [Select.scss:1-292](file://src/renderer/src/components/styles/Select.scss#L1-L292)
- [Card.scss:1-271](file://src/renderer/src/components/styles/Card.scss#L1-L271)

## 可访问性与无障碍

### Button

- 原生 `<button>` 元素，自带键盘可聚焦。
- `disabled || loading` 时禁用点击。
- 纯图标按钮优先使用 `aria-label`，其次使用 `title`。
- 开发模式下检测纯图标按钮缺少可访问名称时输出警告。

### Input

- 原生 input/textarea 元素，保留原生无障碍语义。
- 通过 FormField 包装，支持 label、required、hint、error 展示。
- 清除按钮和显示密码按钮为交互元素，具有明确点击反馈。

### Dialog

- 根元素设置 `role="dialog"`。
- 模态时设置 `aria-modal`。
- 有标题时通过 `aria-labelledby` 关联标题 ID。
- 无标题时可使用 `aria-label`。
- 支持 Tab 顺序：footer → header → content → 容器。
- 支持 Esc 关闭。
- 遮罩在非模态下设置 `pointer-events: none`，避免误阻断。

### Select

- 触发器使用 `role="combobox"`，`aria-haspopup="listbox"`。
- 列表使用 `role="listbox"`，选项使用 `role="option"`。
- 通过 `aria-expanded`、`aria-controls`、`aria-activedescendant` 联动。
- 分组使用 `role="group"` 和 `aria-labelledby`。
- 禁用选项设置 `aria-disabled`。
- 清除按钮设置 `role="button"`，但 `tabindex="-1"`，仅虚拟光标可达。
- 键盘支持方向键、Enter、Space、Esc、Tab。

**章节来源**

- [Button.vue:1-183](file://src/renderer/src/components/Button.vue#L1-L183)
- [Input.vue:1-447](file://src/renderer/src/components/Input.vue#L1-L447)
- [Dialog.vue:1-270](file://src/renderer/src/components/Dialog.vue#L1-L270)
- [Select.vue:1-494](file://src/renderer/src/components/Select.vue#L1-L494)

## 组合模式与扩展方式

### 使用 FormField 组合表单控件

Input、Select 等输入组件通过 FormField 包裹，统一展示 label、required、hint、error、size、字数统计。业务页面可直接复用该模式，例如：

- 将任意输入控件放入 FormField。
- 通过 FormField 的 error 字段传递校验失败消息。
- 通过 showCount 显示字数统计。

### 使用 Dialog 组合确认流程

Dialog 内部复用 Button 作为关闭按钮，因此可以组合出：

- 表单提交确认
- 危险操作二次确认
- 设置面板
- 详情查看窗口

最佳实践：

- 使用 `v-model:visible` 控制显隐。
- 在 footer 插槽放置确认/取消按钮。
- 使用 header 插槽自定义标题结构。
- 需要拖拽时启用 draggable。

### 使用 Select 组合复杂选项

Select 支持分组选项和自定义 option 插槽，适合：

- 分类选择
- 带来源标记的选择
- 带图片的选择
- 多级分组选择

### 使用 Card 组合信息卡片

Card 支持 header、title、subtitle、cover、content、footer、header-extra，适合：

- 数据概览卡片
- 任务卡片
- 报告摘要
- 配置项卡片

### 扩展样式

推荐扩展方式：

1. 使用组件提供的修饰类，如 `si-button--outlined`、`si-card--elevated`。
2. 使用 `contentClass`、`captionClass` 等钩子添加附加类。
3. 通过 CSS 自定义属性覆盖主题色。
4. 避免直接重写组件内部类名，优先使用修饰类。

**章节来源**

- [Input.vue:1-447](file://src/renderer/src/components/Input.vue#L1-L447)
- [Dialog.vue:1-270](file://src/renderer/src/components/Dialog.vue#L1-L270)
- [Select.vue:1-494](file://src/renderer/src/components/Select.vue#L1-L494)
- [Card.vue:1-192](file://src/renderer/src/components/Card.vue#L1-L192)

## 依赖关系分析

### 组件依赖图

```mermaid
graph LR
  Button["Button.vue"] --> IconWrapper["IconWrapper.vue"]
  Button --> Theme["kit/theme.ts"]
  Button --> ButtonSCSS["Button.scss"]

  Input["Input.vue"] --> FormField["FormField.vue"]
  Input --> IconWrapper
  Input --> Theme
  Input --> InputSCSS["Input.scss"]

  Dialog["Dialog.vue"] --> Button
  Dialog --> UseDialogDrag["useDialogDrag.ts"]
  Dialog --> UseOverlay["useOverlay.ts"]
  Dialog --> Theme
  Dialog --> DialogSCSS["Dialog.scss"]

  Select["Select.vue"] --> FormField
  Select --> IconWrapper
  Select --> Navigation["navigation.ts"]
  Select --> UseSelectNavigation["useSelectNavigation.ts"]
  Select --> UseSelectKeyboard["useSelectKeyboard.ts"]
  Select --> Utils["utils.ts"]
  Select --> Theme
  Select --> SelectSCSS["Select.scss"]

  Card["Card.vue"] --> Theme
  Card --> CardSCSS["Card.scss"]
```

**图表来源**

- [Button.vue:1-183](file://src/renderer/src/components/Button.vue#L1-L183)
- [Input.vue:1-447](file://src/renderer/src/components/Input.vue#L1-L447)
- [Dialog.vue:1-270](file://src/renderer/src/components/Dialog.vue#L1-L270)
- [Select.vue:1-494](file://src/renderer/src/components/Select.vue#L1-L494)
- [Card.vue:1-192](file://src/renderer/src/components/Card.vue#L1-L192)

### 耦合度评估

- Button 是最低层 UI 原子，仅依赖 IconWrapper 和主题。
- Input 依赖 FormField 和 IconWrapper，耦合适中。
- Dialog 依赖 Button、overlay 工具，属于布局型复合组件。
- Select 依赖较多工具模块，属于交互密集型组件。
- Card 依赖较少，属于结构型容器组件。

**章节来源**

- [Button.vue:1-183](file://src/renderer/src/components/Button.vue#L1-L183)
- [Input.vue:1-447](file://src/renderer/src/components/Input.vue#L1-L447)
- [Dialog.vue:1-270](file://src/renderer/src/components/Dialog.vue#L1-L270)
- [Select.vue:1-494](file://src/renderer/src/components/Select.vue#L1-L494)
- [Card.vue:1-192](file://src/renderer/src/components/Card.vue#L1-L192)

## 性能与设计权衡

### 渲染性能

- Button、Card 结构简单，主要开销在类名计算。
- Input 的 autosize 使用 nextTick 延迟调整高度，避免每次输入同步重排。
- Dialog 使用 Transition，进出场动画为 0.12s，避免过度动画。
- Select 的下拉面板通过 v-if 控制渲染，仅在打开时创建 DOM。

### 样式性能

- 所有组件使用 scoped SCSS，避免全局样式泄漏。
- 主题变量通过 CSS 自定义属性，运行时切换成本低。
- 交互反馈使用 brightness、filter、transform，GPU 加速友好。
- 避免大量 box-shadow，改用边框策略减少合成成本。

### 设计权衡

- Dialog 默认 modal 为 true，与官方不同，避免非模态下遮罩不可见却拦截点击的问题。
- Dialog 默认 draggable 为 false，降低意外拖拽风险。
- Button 的 dense 仅与 xsmall 协同，避免随意紧凑导致可读性下降。
- Select 的 clearable 按钮 tabindex=-1，保持 Tab 序列简洁。

[本节为通用性能讨论，不直接分析具体代码片段]

## 常见问题排查

### Button 点击无响应

可能原因：

- disabled 为 true。
- loading 为 true。
- 父容器 pointer-events 被禁用。

排查建议：

- 检查 props 状态。
- 检查按钮是否处于 loading 态。
- 检查父级样式是否影响事件冒泡。

### Input 自动高度不生效

可能原因：

- autosize 未启用。
- textarea 尚未挂载。
- minRows/maxRows 限制导致高度不变。

排查建议：

- 确认 type 为 textarea。
- 确认 autosize 为 true。
- 检查 adjustHeight 是否在 nextTick 后执行。

### Dialog 遮罩点击无效

可能原因：

- dismissableMask 为 false。
- modal 为 false。
- 自定义 container 插槽移除了遮罩逻辑。

排查建议：

- 确认 modal 为 true。
- 确认 dismissableMask 为 true。
- 如果替换了 container 插槽，需自行实现遮罩关闭逻辑。

### Select 键盘导航异常

可能原因：

- 选项列表未正确设置 role、aria-selected。
- activeIndex 未与 DOM 引用同步。
- 筛选后未重置激活项。

排查建议：

- 检查 useSelectNavigation 返回的 flatItems。
- 检查 handleFilterInput 是否重置 activeIndex。
- 检查选项是否正确绑定 id 和 ref。

**章节来源**

- [Button.vue:120-183](file://src/renderer/src/components/Button.vue#L120-L183)
- [Input.vue:265-447](file://src/renderer/src/components/Input.vue#L265-L447)
- [Dialog.vue:1-270](file://src/renderer/src/components/Dialog.vue#L1-L270)
- [Select.vue:201-494](file://src/renderer/src/components/Select.vue#L201-L494)

## 结论

GitDesk 基础 UI 组件库以 Button、Input、Dialog、Select、Card 为核心，形成从原子控件到布局容器的完整基础层。其设计强调：

- 清晰的 props/events/slots 契约。
- 统一的尺寸、颜色、交互语义。
- 基于 CSS 自定义属性的主题系统。
- 内置的可访问性和键盘交互。
- 通过 FormField、overlay、select 工具模块解耦复杂逻辑。

对于使用者而言，推荐优先使用组件提供的 props 和修饰类进行定制，必要时通过主题变量覆盖品牌色，避免直接侵入组件内部样式。对于扩展者而言，应遵循现有组件的职责边界：基础交互放在 Button，表单上下文交给 FormField，复杂弹出层复用 overlay 工具，复杂下拉逻辑复用 select 工具模块。

[本节为总结性内容，不直接分析具体文件]