/**
 * 项目配置导出/导入的领域类型
 *
 * 导出物刻意与思源插件 `features/storageManager` 的 `ModuleExportPayload` **v1 同形**：
 * 插件侧 `parseModulePayload` 会校验 `version === 1`、`slots`/`tables` 必须是普通对象，
 * 且 **`slots` 里每个 key 都必须在其 JSON_SLOTS 注册表内**，否则整份文件被拒。
 * 因此这里只允许写 4 个已注册的 gitPush 槽位（见 PROJECT_SLOT_KEYS），
 * 这样 GitDesk 导出的文件能被插件「数据管理 → 导入」直接读取，反之亦然。
 *
 * 注意：本模块**只放类型与纯常量**，不得 import 任何运行时模块
 * （`types/index.ts` 桶会重导出 GitPushManager，Node 单测环境加载会挂）。
 */
import type { CommitTemplate, GitProject, ProjectCategory } from "./storage"

/** 导出载荷版本（插件 `parseModulePayload` 只认这一个值，必须是数字） */
export const PROJECT_CONFIG_VERSION = 1

/**
 * 允许出现在导出 `slots` 里的键（白名单）。
 * 键名必须与插件 `config/storage/jsonSlots.ts` 注册的 key 完全一致；
 * 导出侧永远按白名单**构造**对象，绝不回吐用户传入的原始 payload。
 */
export const PROJECT_SLOT_KEYS = [
  "git-push-projects",
  "git-push-categories",
  "git-push-tags",
  "git-push-commit-templates",
] as const

export type ProjectSlotKey = (typeof PROJECT_SLOT_KEYS)[number]

/** 导出载荷的 slots 部分（tags / templates 为可选项：不带则该槽不被覆盖） */
export interface ProjectExportSlots {
  "git-push-projects": GitProject[]
  "git-push-categories": ProjectCategory[]
  "git-push-tags"?: string[]
  "git-push-commit-templates"?: CommitTemplate[]
}

/** 与插件 ModuleExportPayload v1 同形的导出载荷（桌面端无插件侧 SQLite 表，tables 恒空） */
export interface ProjectExportPayload {
  version: typeof PROJECT_CONFIG_VERSION
  exportedAt: number
  owners: ["gitPush"]
  slots: ProjectExportSlots
  tables: Record<string, never>
  schemas: Record<string, never>
}

/** 导出范围开关（项目与分类恒导出；标签 / 提交模板可选） */
export interface ProjectExportScope {
  includeTags: boolean
  includeTemplates: boolean
}

/** 参与差异比较的字段（顺序即 UI 展示顺序） */
export const PROJECT_DIFF_FIELD_META = [
  { key: "name", labelKey: "transferFieldName" },
  { key: "categoryId", labelKey: "transferFieldCategory" },
  { key: "tags", labelKey: "transferFieldTags" },
  { key: "starred", labelKey: "transferFieldStarred" },
  { key: "archived", labelKey: "transferFieldArchived" },
  { key: "note", labelKey: "transferFieldNote" },
  { key: "localPaths", labelKey: "transferFieldLocalPaths" },
  { key: "githubUrl", labelKey: "transferFieldGithubUrl" },
  { key: "giteeUrl", labelKey: "transferFieldGiteeUrl" },
  { key: "giteaUrl", labelKey: "transferFieldGiteaUrl" },
  { key: "cnbUrl", labelKey: "transferFieldCnbUrl" },
] as const

export type ProjectFieldKey = (typeof PROJECT_DIFF_FIELD_META)[number]["key"]

/** 导入前的行状态（按「规范化路径优先于 id」判定） */
export type ImportRowStatus = "new" | "changed" | "same" | "invalid" | "duplicate"

/** 本机路径不可用的原因 */
export type ImportPathIssue = "missing" | "notRepo"

/** 路径来源（备选路径命中时导入会把 path 提升为该路径） */
export type ImportPathSource = "primary" | "alternate" | "none"

/** 导入预览的一行 */
export interface ImportPreviewRow {
  /** 稳定键：规范化路径；无路径时退化为 `#序号` */
  key: string
  /** 文件里的项目（已归一化；categoryId 已重映射；path 已按本机解析结果提升） */
  project: GitProject
  status: ImportRowStatus
  /** 命中本地项目时的 id（changed / same 使用；new 为 undefined） */
  existingId?: string
  /** 与本地不一致的字段（changed 非空；其余为空） */
  diffFields: ProjectFieldKey[]
  /** 本机实际命中的路径（invalid 时为空串） */
  resolvedPath: string
  pathSource: ImportPathSource
  pathIssue?: ImportPathIssue
  /** id 与本地某个项目撞车但路径不同：导入时必须重铸 id */
  needsRemint: boolean
  /** 目标分类 id（已重映射；找不到时为 UNGROUPED_ID） */
  targetCategoryId: string
  /** 目标分类名（新分类标注「新建」由 UI 依据 newCategoryIds 判断） */
  targetCategoryName: string
}

/** 导入统计 */
export interface ImportStats {
  total: number
  new: number
  changed: number
  same: number
  invalid: number
  duplicate: number
}

/** 分类合并结果 */
export interface CategoryRefResult {
  /** 文件内分类 id → 本地分类 id */
  map: Record<string, string>
  /** 需要新建的分类（id 已分配，order 已续接） */
  newCategories: ProjectCategory[]
}

/** 导入计划（预览结果 + 需要一并落盘的附加数据） */
export interface ImportPlan {
  rows: ImportPreviewRow[]
  stats: ImportStats
  newCategories: ProjectCategory[]
  /** 导入文件里的全局标签（与本地取并集） */
  tags: string[]
  /** 导入文件里的提交模板（按 id 合并） */
  templates: CommitTemplate[]
  /** 文件里被忽略的非项目槽位数量（插件全量导出会带一堆缓存槽） */
  ignoredSlots: number
  /** 文件里被忽略的 SQLite 表数量（桌面端不消费） */
  ignoredTables: number
  /** 引用了「文件与本地都没有」的分类的项目数（这些项目会归入未分组） */
  danglingCategories: number
  /** 解析阶段的非阻断告警（「已忽略 N 个非项目配置项」等，供弹窗展示） */
  warnings: TransferWarning[]
}

/** 导入落盘结果 */
export interface ImportApplyResult {
  added: number
  updated: number
  /** 因 id 冲突被重新分配标识的数量 */
  reminted: number
  /** 用户未勾选而跳过的行数 */
  skipped: number
}

/** 导入进度（弹窗用于展示「校验仓库 x/y」「检测远程 x/y」） */
export interface ImportProgress {
  phase: "validate" | "remotes"
  current: number
  total: number
}

/** 解析/读取失败的原因码 */
export type TransferErrorCode =
  | "invalidJson"
  | "invalidPayload"
  | "unsupportedVersion"
  | "noProjects"
  | "fileTooLarge"
  | "fileUnreadable"
  | "desktopOnly"

/** 解析阶段的非阻断告警 */
export interface TransferWarning {
  code: "versionMissing" | "ignoredSlots" | "ignoredTables" | "droppedProjects" | "danglingCategory" | "danglingProfile"
  count: number
}

/** 解析成功后的中间结果 */
export interface ParsedTransfer {
  projects: GitProject[]
  categories: ProjectCategory[]
  tags: string[]
  templates: CommitTemplate[]
  ignoredSlots: number
  ignoredTables: number
  exportedAt: number
  warnings: TransferWarning[]
}

/** 解析结果（判别联合：调用方据 ok 分支处理，永不抛异常） */
export type ParseTransferResult =
  | { ok: true, data: ParsedTransfer }
  | { ok: false, error: TransferErrorCode }

/** 预览结果（文件读到了但内容不可用时不抛异常，用 error 分支让弹窗展示原因） */
export type PreviewTransferResult =
  | { ok: true, plan: ImportPlan }
  | { ok: false, error: TransferErrorCode }
