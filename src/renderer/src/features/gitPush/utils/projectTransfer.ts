/**
 * 项目配置导出/导入纯函数
 *
 * 三个职责，全部无副作用、可单测：
 * 1. **解析**：把「插件 storageManager 导出文件 / 本应用导出文件 / 手写简化格式 / 裸项目数组」
 *    统一解析成已归一化的 `GitProject[]` + `ProjectCategory[]`。宽容读取、严格归一化。
 * 2. **判定**：按「规范化路径优先于 id」的规则给每行打状态（新增 / 有差异 / 无变化 / 不可用 / 文件内重复）。
 * 3. **合并**：分类 id 重映射、字段级覆盖（缺失即保留本地）、远程映射。
 *
 * 安全约定：所有对象都按**白名单字段重建**，绝不对来路不明的 JSON 做 `Object.assign`，
 * 并过滤 `__proto__` / `constructor` / `prototype`，避免原型污染。
 */
import type {
  CategoryRefResult,
  ImportPathIssue,
  ImportPathSource,
  ImportPreviewRow,
  ImportRowStatus,
  ImportStats,
  ParsedTransfer,
  ParseTransferResult,
  ProjectExportPayload,
  ProjectExportScope,
  ProjectExportSlots,
  ProjectFieldKey,
  TransferErrorCode,
  TransferWarning,
} from "../types/projectTransfer"
import type { CommitTemplate, GitProject, GitRemoteInfo, ProjectCategory } from "../types/storage"
import { PLATFORM_META } from "../types/meta"
import { PROJECT_CONFIG_VERSION, PROJECT_DIFF_FIELD_META, PROJECT_SLOT_KEYS } from "../types/projectTransfer"
import { UNGROUPED_ID } from "../types/storage"
import { PLATFORM_FLAG_BY_KEY } from "./platform"
import { normalizePathForDedup } from "./project"

/** 导入文件大小上限（16MB：一个 50 项目的配置包约 60KB，留足余量又不至于把内存吃满） */
export const MAX_IMPORT_BYTES = 16 * 1024 * 1024

/** 单项目标签 / 备选路径 / 备注的上限，防止恶意文件撑大存储 */
const MAX_TAGS = 50
const MAX_LOCAL_PATHS = 20
const MAX_NOTE_LENGTH = 2000
const MAX_DEVICE_LABEL_LENGTH = 60
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"])
/** 仓库链接只接受可打开的协议前缀（挡住 `javascript:` 之类的注入面） */
const URL_PREFIX_RE = /^(https?:\/\/|git@|ssh:\/\/|git:\/\/)/i
const COLOR_RE = /^#[0-9a-fA-F]{3,8}$/
const DEFAULT_CATEGORY_COLOR = "#4a9eff"
const FALLBACK_UNGROUPED: ProjectCategory = {
  id: UNGROUPED_ID,
  name: "未分组",
  color: "#888888",
  order: 0,
}

// ── 通用取值守卫 ──

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

function readText(source: Record<string, unknown>, key: string): string | undefined {
  const value = source[key]
  return typeof value === "string" ? value : undefined
}

/** 时间戳：非有限数字或 ≤0 时回退当前时间（导入时间不影响排序，但不能落 NaN） */
function readTimestamp(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? Math.floor(value)
    : Date.now()
}

/** 路径列表：规范化去重（Windows 大小写 / 斜杠差异视为同一路径），截断上限 */
function readPathList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return []
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== "string") {
      continue
    }
    const text = item.trim()
    const key = normalizePathForDedup(text)
    if (!text || !key || seen.has(key)) {
      continue
    }
    seen.add(key)
    out.push(text)
    if (out.length >= MAX_LOCAL_PATHS) {
      break
    }
  }
  return out
}

/** 标签列表：仅去空白与完全重复（标签区分大小写，不能套用路径规范化） */
function readTagList(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return []
  }
  const seen = new Set<string>()
  const out: string[] = []
  for (const item of value) {
    if (typeof item !== "string") {
      continue
    }
    const text = item.trim()
    if (!text || seen.has(text)) {
      continue
    }
    seen.add(text)
    out.push(text)
    if (out.length >= MAX_TAGS) {
      break
    }
  }
  return out
}

/** 路径 → 设备名映射：只保留属于本项目的路径键，值必须是短文本 */
function readPathDevices(value: unknown, allowedPaths: string[]): Record<string, string> | undefined {
  if (!isRecord(value)) {
    return undefined
  }
  const allowed = new Set(allowedPaths.map((p) => normalizePathForDedup(p)))
  const out: Record<string, string> = {}
  for (const [rawKey, rawValue] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(rawKey) || typeof rawValue !== "string") {
      continue
    }
    const label = rawValue.trim()
    if (!label || label.length > MAX_DEVICE_LABEL_LENGTH) {
      continue
    }
    if (!allowed.has(normalizePathForDedup(rawKey))) {
      continue
    }
    out[rawKey] = label
  }
  return Object.keys(out).length > 0 ? out : undefined
}

function pathBaseName(path: string): string {
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts.length > 0 ? parts[parts.length - 1] : path
}

/** 仓库链接是否可安全打开（只放行 http/https/git@/ssh/git 前缀） */
export function isValidProjectUrl(url: string): boolean {
  return URL_PREFIX_RE.test(url.trim())
}

// ── 归一化 ──

/**
 * 把一条来路不明的项目数据归一化成 `GitProject`。
 * 缺 `path` 视为无意义条目直接丢弃；其余脏字段逐项降级，不猜用户意图
 * （例如 `starred: "true"` 一律丢弃而不是转成布尔）。
 */
export function sanitizeProject(raw: unknown): GitProject | null {
  if (!isRecord(raw)) {
    return null
  }
  const path = (readText(raw, "path") || "").trim()
  if (!path) {
    return null
  }
  const name = (readText(raw, "name") || "").trim() || pathBaseName(path)
  const localPaths = readPathList(raw.localPaths)
    .filter((p) => normalizePathForDedup(p) !== normalizePathForDedup(path))
  const project: GitProject = {
    id: (readText(raw, "id") || "").trim(),
    name,
    path,
    categoryId: (readText(raw, "categoryId") || "").trim() || UNGROUPED_ID,
    addedAt: readTimestamp(raw.addedAt),
  }

  for (const meta of PLATFORM_META) {
    const remoteName = (readText(raw, meta.remoteProp) || "").trim()
    if (remoteName) {
      project[meta.remoteProp] = remoteName
    }
    const url = (readText(raw, meta.urlProp) || "").trim()
    // 非法协议按「未填写」处理，绝不把不可打开的链接带进存储
    if (url && isValidProjectUrl(url)) {
      project[meta.urlProp] = url
    }
  }

  const tags = readTagList(raw.tags)
  if (tags.length > 0) {
    project.tags = tags
  }
  if (typeof raw.starred === "boolean") {
    project.starred = raw.starred
  }
  if (typeof raw.archived === "boolean") {
    project.archived = raw.archived
  }
  const lastActivity = readText(raw, "lastActivity")
  if (lastActivity && !Number.isNaN(Date.parse(lastActivity))) {
    project.lastActivity = lastActivity
  }
  const note = readText(raw, "note")
  if (note !== undefined) {
    const trimmed = note.trim()
    if (trimmed) {
      project.note = trimmed.slice(0, MAX_NOTE_LENGTH)
    }
  }
  if (localPaths.length > 0) {
    project.localPaths = localPaths
  }
  const pathDevices = readPathDevices(raw.pathDevices, [path, ...localPaths])
  if (pathDevices) {
    project.pathDevices = pathDevices
  }
  const pushProfileId = (readText(raw, "pushProfileId") || "").trim()
  if (pushProfileId) {
    project.pushProfileId = pushProfileId
  }
  return project
}

/** 分类归一化：缺 id 或 name 的条目无法建立映射，直接丢弃 */
export function sanitizeCategory(raw: unknown, index: number): ProjectCategory | null {
  if (!isRecord(raw)) {
    return null
  }
  const id = (readText(raw, "id") || "").trim()
  const name = (readText(raw, "name") || "").trim()
  if (!id || !name) {
    return null
  }
  const color = (readText(raw, "color") || "").trim()
  const order = raw.order
  return {
    id,
    name,
    color: COLOR_RE.test(color) ? color : DEFAULT_CATEGORY_COLOR,
    order: typeof order === "number" && Number.isFinite(order) ? order : index,
  }
}

/** 提交模板归一化：id/name/pattern 三者缺一不可 */
function sanitizeTemplate(raw: unknown): CommitTemplate | null {
  if (!isRecord(raw)) {
    return null
  }
  const id = (readText(raw, "id") || "").trim()
  const name = (readText(raw, "name") || "").trim()
  const pattern = readText(raw, "pattern")
  if (!id || !name || pattern === undefined) {
    return null
  }
  const template: CommitTemplate = { id, name, pattern }
  if (typeof raw.builtin === "boolean") {
    template.builtin = raw.builtin
  }
  return template
}

// ── 解析 ──

/**
 * 解析导入文本。
 *
 * 宽容顺序：`slots` 形态（插件 / 本应用导出）→ 顶层 `projects` 形态（手写）→ 裸数组。
 * 只拒绝三种情况：JSON 非法、`version` 是数字但不等于 1、既无 `slots.git-push-projects` 也无 `projects`。
 * 其余一律尽力读取，读不到的槽位计入 `ignoredSlots` 供 UI 提示。
 */
export function parseTransferText(text: string): ParseTransferResult {
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, error: "invalidJson" }
  }

  const warnings: TransferWarning[] = []
  let projectsRaw: unknown[]
  let categoriesRaw: unknown[] = []
  let tagsRaw: unknown[] = []
  let templatesRaw: unknown[] = []
  let ignoredSlots = 0
  let ignoredTables = 0
  let exportedAt = 0

  if (Array.isArray(parsed)) {
    projectsRaw = parsed
  } else if (isRecord(parsed)) {
    const version = parsed.version
    if (typeof version === "number" && version !== PROJECT_CONFIG_VERSION) {
      return { ok: false, error: "unsupportedVersion" }
    }
    if (version === undefined) {
      warnings.push({ code: "versionMissing", count: 1 })
    }
    const rawExportedAt = parsed.exportedAt
    exportedAt = typeof rawExportedAt === "number" && Number.isFinite(rawExportedAt) ? rawExportedAt : 0

    const slots = isRecord(parsed.slots) ? parsed.slots : null
    if (slots) {
      const projectsSlot = slots["git-push-projects"]
      if (!Array.isArray(projectsSlot)) {
        return { ok: false, error: "invalidPayload" }
      }
      projectsRaw = projectsSlot
      categoriesRaw = Array.isArray(slots["git-push-categories"]) ? slots["git-push-categories"] as unknown[] : []
      tagsRaw = Array.isArray(slots["git-push-tags"]) ? slots["git-push-tags"] as unknown[] : []
      templatesRaw = Array.isArray(slots["git-push-commit-templates"]) ? slots["git-push-commit-templates"] as unknown[] : []
      ignoredSlots = Object.keys(slots).filter((key) => !(PROJECT_SLOT_KEYS as readonly string[]).includes(key)).length
      // tables 缺失不视为错误：手写的精简文件同样应能导入；存在则只统计不消费
      ignoredTables = isRecord(parsed.tables) ? Object.keys(parsed.tables).length : 0
    } else if (Array.isArray(parsed.projects)) {
      projectsRaw = parsed.projects
      categoriesRaw = Array.isArray(parsed.categories) ? parsed.categories as unknown[] : []
      tagsRaw = Array.isArray(parsed.tags) ? parsed.tags as unknown[] : []
      const templates = parsed.commitTemplates ?? parsed.templates
      templatesRaw = Array.isArray(templates) ? templates as unknown[] : []
      ignoredTables = isRecord(parsed.tables) ? Object.keys(parsed.tables).length : 0
    } else {
      return { ok: false, error: "invalidPayload" }
    }
  } else {
    return { ok: false, error: "invalidPayload" }
  }

  if (projectsRaw.length === 0) {
    return { ok: false, error: "noProjects" }
  }

  const projects: GitProject[] = []
  for (const raw of projectsRaw) {
    const project = sanitizeProject(raw)
    if (project) {
      projects.push(project)
    }
  }
  const dropped = projectsRaw.length - projects.length
  if (dropped > 0) {
    warnings.push({ code: "droppedProjects", count: dropped })
  }
  if (projects.length === 0) {
    return { ok: false, error: "noProjects" }
  }

  const categories: ProjectCategory[] = []
  categoriesRaw.forEach((raw, index) => {
    const category = sanitizeCategory(raw, index)
    if (category) {
      categories.push(category)
    }
  })
  const templates: CommitTemplate[] = []
  for (const raw of templatesRaw) {
    const template = sanitizeTemplate(raw)
    if (template) {
      templates.push(template)
    }
  }
  if (ignoredSlots > 0) {
    warnings.push({ code: "ignoredSlots", count: ignoredSlots })
  }
  if (ignoredTables > 0) {
    warnings.push({ code: "ignoredTables", count: ignoredTables })
  }

  const data: ParsedTransfer = {
    projects,
    categories,
    tags: readTagList(tagsRaw),
    templates,
    ignoredSlots,
    ignoredTables,
    exportedAt,
    warnings,
  }
  return { ok: true, data }
}

// ── 导出 ──

/** 导出前剔除不该出门的字段：`pushProfileId` 指向敏感槽位（令牌），插件默认不导出，带出去必然悬空 */
function stripProjectForExport(project: GitProject): GitProject {
  const copy: GitProject = { ...project }
  delete copy.pushProfileId
  return copy
}

function withUngrouped(categories: ProjectCategory[]): ProjectCategory[] {
  const list = categories.map((category) => ({ ...category }))
  if (!list.some((category) => category.id === UNGROUPED_ID)) {
    list.unshift({ ...FALLBACK_UNGROUPED })
  }
  return list
}

/**
 * 构造与插件 `ModuleExportPayload` v1 同形的导出载荷。
 * slots 用白名单**重建**（不是过滤用户对象），保证插件侧 `parseModulePayload` 一定放行。
 */
export function buildProjectExportPayload(input: {
  projects: GitProject[]
  categories: ProjectCategory[]
  tags?: string[]
  templates?: CommitTemplate[]
  scope?: ProjectExportScope
  exportedAt?: number
}): ProjectExportPayload {
  const scope = input.scope ?? { includeTags: true, includeTemplates: true }
  const slots: ProjectExportSlots = {
    "git-push-projects": input.projects.map(stripProjectForExport),
    "git-push-categories": withUngrouped(input.categories),
  }
  // 未勾选的槽位整个键都不写：插件侧按「出现的 slot 才覆盖」，省略等于不动对方数据
  if (scope.includeTags) {
    slots["git-push-tags"] = [...(input.tags ?? [])]
  }
  if (scope.includeTemplates) {
    slots["git-push-commit-templates"] = (input.templates ?? []).map((template) => ({ ...template }))
  }
  return {
    version: PROJECT_CONFIG_VERSION,
    exportedAt: input.exportedAt ?? Date.now(),
    owners: ["gitPush"],
    slots,
    tables: {},
    schemas: {},
  }
}

// ── 差异比较 ──

/** URL 归一化：去空白、去尾斜杠、去 `.git` 后缀（`https://a/b.git` 与 `https://a/b/` 视为相同） */
function normalizeUrlText(url: string | undefined): string {
  return (url || "").trim().replace(/\/+$/, "").replace(/\.git$/i, "")
}

/** 参与差异比较的字段值快照（全部做过归一化，顺序无关字段先排序） */
function fieldSnapshot(project: GitProject): Record<ProjectFieldKey, string> {
  return {
    name: project.name.trim(),
    categoryId: project.categoryId,
    tags: [...(project.tags ?? [])].map((tag) => tag.trim()).filter(Boolean).sort().join("\u0001"),
    starred: project.starred ? "1" : "0",
    archived: project.archived ? "1" : "0",
    note: (project.note ?? "").trim(),
    localPaths: [...(project.localPaths ?? [])].map((path) => normalizePathForDedup(path)).sort().join("\u0001"),
    githubUrl: normalizeUrlText(project.githubUrl),
    giteeUrl: normalizeUrlText(project.giteeUrl),
    giteaUrl: normalizeUrlText(project.giteaUrl),
    cnbUrl: normalizeUrlText(project.cnbUrl),
  }
}

/**
 * 项目签名（判断「已存在且无变化」用）。
 * 刻意不含 `lastActivity` 与 4 个 `*Remote`：前者每次提交都变、后者由本地 git 重算，
 * 把它们算进签名会让几乎所有行都变成「有差异」，导入变成噪音。
 */
export function projectSignature(project: GitProject): string {
  const snapshot = fieldSnapshot(project)
  return [
    normalizePathForDedup(project.path),
    ...PROJECT_DIFF_FIELD_META.map((meta) => snapshot[meta.key]),
  ].join("\u0002")
}

/** 逐字段比较（返回中文标签由 UI 按 `labelKey` 查文案） */
export function diffProjectFields(incoming: GitProject, local: GitProject): ProjectFieldKey[] {
  const a = fieldSnapshot(incoming)
  const b = fieldSnapshot(local)
  return PROJECT_DIFF_FIELD_META
    .filter((meta) => a[meta.key] !== b[meta.key])
    .map((meta) => meta.key)
}

// ── 分类合并 ──

/** 分类名比较键（大小写 / 首尾空白不敏感，用于「同名即同一分类」） */
export function normalizeCategoryName(name: string): string {
  return name.trim().toLowerCase()
}

/**
 * 文件内分类 → 本地分类 id 映射。
 * 顺序：未分组恒映射到本地未分组 → 同 id 直接复用（不覆盖本地名字/颜色）→ 同名合并 → 新建。
 * `mintId` 由调用方注入（生产用 ProjectStore 的 id 生成器，测试用自增计数器）。
 */
export function resolveCategoryRefs(
  incoming: ProjectCategory[],
  existing: ProjectCategory[],
  mintId: () => string,
): CategoryRefResult {
  const map: Record<string, string> = { [UNGROUPED_ID]: UNGROUPED_ID }
  const newCategories: ProjectCategory[] = []
  const existingIds = new Set(existing.map((category) => category.id))
  const nameToId = new Map(existing.map((category) => [normalizeCategoryName(category.name), category.id]))
  let nextOrder = existing.reduce((max, category) => Math.max(max, category.order || 0), 0) + 1

  for (const category of incoming) {
    if (!category.id || category.id === UNGROUPED_ID) {
      continue
    }
    if (existingIds.has(category.id)) {
      map[category.id] = category.id
      continue
    }
    const nameKey = normalizeCategoryName(category.name)
    const hit = nameToId.get(nameKey)
    if (hit) {
      map[category.id] = hit
      continue
    }
    const id = mintId()
    map[category.id] = id
    newCategories.push({ id, name: category.name, color: category.color, order: nextOrder++ })
    nameToId.set(nameKey, id)
  }
  return { map, newCategories }
}

/** 统计引用了「既不在文件里也不在本地」的分类的项目数（这些项目落到未分组） */
export function countDanglingCategoryRefs(projects: GitProject[], categoryRefMap: Record<string, string>): number {
  let count = 0
  for (const project of projects) {
    if (project.categoryId !== UNGROUPED_ID && !categoryRefMap[project.categoryId]) {
      count++
    }
  }
  return count
}

// ── 行判定 ──

/** 已完成路径校验的导入项（`project.path` 已是本机实际可用路径） */
export interface ValidatedIncoming {
  project: GitProject
  pathSource: ImportPathSource
  pathIssue?: ImportPathIssue
}

/**
 * 给每行打状态。
 *
 * 判定顺序（**路径是身份，id 不是**）：
 * 1. 同一文件里重复出现的路径 → `duplicate`（后续行禁用）
 * 2. 命中本地某个项目的任一已知路径 → `changed` / `same`（沿用本地 id）
 * 3. 本机路径不可用 → `invalid`
 * 4. id 与本地项目撞车但路径不同 → `new` + 必须重铸 id
 * 5. 其余 → `new`
 */
export function classifyProjectRows(args: {
  incoming: ValidatedIncoming[]
  existing: GitProject[]
  categoryRefMap: Record<string, string>
  categoryNames: Record<string, string>
}): ImportPreviewRow[] {
  const localByPath = new Map<string, GitProject>()
  for (const project of args.existing) {
    for (const path of [project.path, ...(project.localPaths ?? [])]) {
      const key = normalizePathForDedup(path)
      if (key && !localByPath.has(key)) {
        localByPath.set(key, project)
      }
    }
  }
  const localIds = new Set(args.existing.map((project) => project.id))
  const seenPaths = new Set<string>()
  const rows: ImportPreviewRow[] = []

  args.incoming.forEach((item, index) => {
    const project = item.project
    const key = normalizePathForDedup(project.path) || `#${index}`
    const targetCategoryId = args.categoryRefMap[project.categoryId] || UNGROUPED_ID
    const targetCategoryName = args.categoryNames[targetCategoryId] || ""
    const base = {
      key,
      project: { ...project, categoryId: targetCategoryId },
      diffFields: [] as ProjectFieldKey[],
      resolvedPath: item.pathIssue ? "" : project.path,
      pathSource: item.pathIssue ? ("none" as ImportPathSource) : item.pathSource,
      pathIssue: item.pathIssue,
      needsRemint: false,
      targetCategoryId,
      targetCategoryName,
    }

    if (seenPaths.has(key)) {
      rows.push({ ...base, status: "duplicate" })
      return
    }
    seenPaths.add(key)

    const local = localByPath.get(key)
    if (local) {
      const diffFields = diffProjectFields(base.project, local)
      const status: ImportRowStatus = diffFields.length > 0 ? "changed" : "same"
      rows.push({ ...base, status, existingId: local.id, diffFields })
      return
    }
    if (item.pathIssue) {
      rows.push({ ...base, status: "invalid" })
      return
    }
    rows.push({ ...base, status: "new", needsRemint: !!project.id && localIds.has(project.id) })
  })

  return rows
}

/** 行是否可被用户勾选（「无变化」与「文件内重复」没有可执行动作） */
export function isImportRowSelectable(row: ImportPreviewRow): boolean {
  return row.status === "new" || row.status === "changed" || row.status === "invalid"
}

/** 默认勾选：只默认导入「路径可用的新增项」；覆盖与占位导入都要求用户显式确认 */
export function isImportRowDefaultSelected(row: ImportPreviewRow): boolean {
  return row.status === "new" && !row.pathIssue
}

export function summarizeImportRows(rows: ImportPreviewRow[]): ImportStats {
  const stats: ImportStats = { total: rows.length, new: 0, changed: 0, same: 0, invalid: 0, duplicate: 0 }
  for (const row of rows) {
    stats[row.status]++
  }
  return stats
}

// ── 合并 ──

/** 备选路径命中时把 `path` 提升为该路径，旧主路径下沉到 `localPaths`（跨设备迁移的关键一步） */
export function applyResolvedPath(project: GitProject, resolvedPath: string, source: ImportPathSource): GitProject {
  if (source !== "alternate" || !resolvedPath) {
    return { ...project }
  }
  const target = normalizePathForDedup(resolvedPath)
  const others = [project.path, ...(project.localPaths ?? [])]
    .filter((path) => normalizePathForDedup(path) !== target)
  const seen = new Set<string>()
  const localPaths: string[] = []
  for (const path of others) {
    const key = normalizePathForDedup(path)
    if (!key || seen.has(key)) {
      continue
    }
    seen.add(key)
    localPaths.push(path)
  }
  return {
    ...project,
    path: resolvedPath,
    localPaths: localPaths.length > 0 ? localPaths : undefined,
  }
}

/**
 * 字段级合并（`local` 为空表示全新项目，原样返回导入值）。
 *
 * 规则：**只有导入侧存在该字段时才覆盖**，缺失即保留本地值。
 * 这样「导出时被剔除的 pushProfileId」「旧文件里没有的新字段」都不会把本地配置清空。
 * `path` / `id` / `addedAt` 恒以本地为准（路径才是身份，添加时间不该被导入打乱）。
 */
export function mergeProjectForImport(incoming: GitProject, local: GitProject | null): GitProject {
  if (!local) {
    return { ...incoming }
  }
  const merged: GitProject = {
    ...local,
    id: local.id,
    addedAt: local.addedAt,
    path: local.path,
    name: incoming.name || local.name,
    categoryId: incoming.categoryId || local.categoryId,
  }
  if (incoming.tags !== undefined) {
    merged.tags = [...incoming.tags]
  }
  if (incoming.starred !== undefined) {
    merged.starred = incoming.starred
  }
  if (incoming.archived !== undefined) {
    merged.archived = incoming.archived
  }
  if (incoming.note !== undefined) {
    merged.note = incoming.note
  }
  if (incoming.pushProfileId !== undefined) {
    merged.pushProfileId = incoming.pushProfileId
  }
  for (const meta of PLATFORM_META) {
    const url = incoming[meta.urlProp]
    if (url !== undefined) {
      merged[meta.urlProp] = url
    }
  }

  const pathKeys = new Set([normalizePathForDedup(merged.path)])
  const localPaths: string[] = []
  for (const path of [...(local.localPaths ?? []), ...(incoming.localPaths ?? [])]) {
    const key = normalizePathForDedup(path)
    if (!key || pathKeys.has(key)) {
      continue
    }
    pathKeys.add(key)
    localPaths.push(path)
  }
  merged.localPaths = localPaths.length > 0 ? localPaths : undefined

  const devices = { ...(local.pathDevices ?? {}), ...(incoming.pathDevices ?? {}) }
  merged.pathDevices = Object.keys(devices).length > 0 ? devices : undefined

  const localTime = Date.parse(local.lastActivity ?? "")
  const incomingTime = Date.parse(incoming.lastActivity ?? "")
  if (!Number.isNaN(incomingTime) && (Number.isNaN(localTime) || incomingTime > localTime)) {
    merged.lastActivity = incoming.lastActivity
  }
  return merged
}

/**
 * 把本地 git 实测到的远程写进项目：先清空 4 个 `*Remote` 再按平台命中首个。
 * 语义与 `ProjectStore.applyRemotesToProject` 保持一致（只动远程名，**绝不触碰手填的 `*Url`**）；
 * 检测失败传空数组即可得到「远程名全清」，宁可空也不留来自另一台机器的陈旧远程名。
 */
export function applyDetectedRemotes(project: GitProject, remotes: GitRemoteInfo[]): GitProject {
  const next: GitProject = { ...project }
  for (const meta of PLATFORM_META) {
    next[meta.remoteProp] = undefined
  }
  for (const meta of PLATFORM_META) {
    const remote = remotes.find((item) => item[PLATFORM_FLAG_BY_KEY[meta.key]])
    if (remote) {
      next[meta.remoteProp] = remote.name
    }
  }
  return next
}

/** 解析错误码 → 文案键（UI 直接 `i18n[key]`） */
export const TRANSFER_ERROR_LABEL_KEY: Record<TransferErrorCode, string> = {
  invalidJson: "transferErrInvalidJson",
  invalidPayload: "transferErrInvalidPayload",
  unsupportedVersion: "transferErrVersion",
  noProjects: "transferErrNoProjects",
  fileTooLarge: "transferErrTooLarge",
  fileUnreadable: "transferErrUnreadable",
  desktopOnly: "transferErrDesktopOnly",
}
