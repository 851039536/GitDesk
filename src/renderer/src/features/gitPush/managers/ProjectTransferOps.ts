/**
 * 项目配置导出/导入的编排层
 *
 * 职责边界：
 * - 解析与合并规则全在 `utils/projectTransfer.ts`（纯函数、有单测）；
 * - 本类只做「读项目/分类/标签/模板 → 校验本机路径 → 并发检测远程 → 一次批量落盘」的编排；
 * - 文件读写与文件对话框**不在这里**（由 `composables/useProjectTransfer` 负责），
 *   这样管理器不依赖 Electron 宿主，也能在 Node 单测里用临时仓库跑。
 *
 * 关键约定：路径校验与 `git remote -v` 一律在**项目写锁之外**完成，
 * 锁内只做一次读改写 + 一次保存（见 `ProjectStore.importProjects`）。
 */
import type {
  ImportApplyResult,
  ImportPathIssue,
  ImportPathSource,
  ImportPlan,
  ImportPreviewRow,
  ImportProgress,
  PreviewTransferResult,
  ProjectExportPayload,
  ProjectExportScope,
} from "../types/projectTransfer"
import type { CommitTemplate, GitProject, GitRemoteInfo, ProjectCategory } from "../types/storage"
import {
  applyDetectedRemotes,
  applyResolvedPath,
  buildProjectExportPayload,
  classifyProjectRows,
  countDanglingCategoryRefs,
  isImportRowDefaultSelected,
  isImportRowSelectable,
  mergeProjectForImport,
  parseTransferText,
  resolveCategoryRefs,
  summarizeImportRows,
} from "../utils/projectTransfer"
import { normalizePathForDedup } from "../utils/project"
import { poolProcess } from "../utils/runtime"
import type { ProjectStore } from "./ProjectStore"
import { mintLocalId } from "./ProjectStore"

/** 路径校验与远程检测的并发上限（每次一个 git 子进程，过高会挤占主面板的探测池） */
const TRANSFER_CONCURRENCY = 6

/** 本类依赖的外部能力（由 GitPushManager 注入，便于单测替换） */
export interface ProjectTransferDeps {
  store: ProjectStore
  getProjects: () => Promise<GitProject[]>
  getCategories: () => Promise<ProjectCategory[]>
  getTags: () => Promise<string[]>
  getTemplates: () => Promise<CommitTemplate[]>
  /** 目录存在且确实是目录（同步判定，避免逐个 async 往返） */
  pathIsDirectory: (path: string) => boolean
  checkIsGitRepo: (path: string) => Promise<boolean>
  detectRemotes: (path: string) => Promise<GitRemoteInfo[]>
  /** 本机已有的推送账号 id（含系统账号），用于清理悬空绑定 */
  getProfileIds: () => Promise<Set<string>>
}

/** 单条导入项的路径校验结果 */
interface PathCheck {
  path: string
  source: ImportPathSource
  issue?: ImportPathIssue
}

export class ProjectTransferOps {
  private deps: ProjectTransferDeps

  constructor(deps: ProjectTransferDeps) {
    this.deps = deps
  }

  /** 构造导出载荷（与思源插件 storageManager 的 ModuleExportPayload v1 同形） */
  async buildExport(scope: ProjectExportScope, exportedAt = Date.now()): Promise<ProjectExportPayload> {
    const [projects, categories, tags, templates] = await Promise.all([
      this.deps.getProjects(),
      this.deps.getCategories(),
      this.deps.getTags(),
      this.deps.getTemplates(),
    ])
    return buildProjectExportPayload({
      projects,
      categories,
      tags,
      templates,
      scope,
      exportedAt,
    })
  }

  /**
   * 解析并预览导入：不改动任何存储，只产出「每行状态 + 待新建分类 + 附加数据」。
   * 路径校验需要跑 git，逐项目并发 6，进度回调给弹窗。
   */
  async previewImport(text: string, onProgress?: (progress: ImportProgress) => void): Promise<PreviewTransferResult> {
    const parsed = parseTransferText(text)
    if (!parsed.ok) {
      return { ok: false, error: parsed.error }
    }
    const [existingProjects, existingCategories] = await Promise.all([
      this.deps.getProjects(),
      this.deps.getCategories(),
    ])

    // 1) 路径校验：主路径 → 备选路径，首个「存在且是 git 仓库」的候选生效
    const checks = new Map<string, PathCheck>()
    let done = 0
    onProgress?.({ phase: "validate", current: 0, total: parsed.data.projects.length })
    await poolProcess(parsed.data.projects, TRANSFER_CONCURRENCY, async (project) => {
      checks.set(project.path, await this.checkPath(project))
      done++
      onProgress?.({ phase: "validate", current: done, total: parsed.data.projects.length })
    })

    // 2) 分类合并（同 id 复用 → 同名合并 → 新建）
    const categories = resolveCategoryRefs(parsed.data.categories, existingCategories, () => mintLocalId())
    const categoryNames: Record<string, string> = {}
    for (const category of existingCategories) {
      categoryNames[category.id] = category.name
    }
    for (const category of categories.newCategories) {
      categoryNames[category.id] = category.name
    }

    // 3) 备选路径命中时提升 path，再按「路径优先于 id」判定行状态
    const incoming = parsed.data.projects.map((project) => {
      const check = checks.get(project.path)
      if (!check) {
        return { project, pathSource: "none" as ImportPathSource, pathIssue: "missing" as ImportPathIssue }
      }
      return {
        project: check.issue ? project : applyResolvedPath(project, check.path, check.source),
        pathSource: check.source,
        pathIssue: check.issue,
      }
    })
    const rows = classifyProjectRows({
      incoming,
      existing: existingProjects,
      categoryRefMap: categories.map,
      categoryNames,
    })

    const dangling = countDanglingCategoryRefs(parsed.data.projects, categories.map)
    const plan: ImportPlan = {
      rows,
      stats: summarizeImportRows(rows),
      newCategories: categories.newCategories,
      tags: parsed.data.tags,
      templates: parsed.data.templates,
      ignoredSlots: parsed.data.ignoredSlots,
      ignoredTables: parsed.data.ignoredTables,
      danglingCategories: dangling,
      warnings: parsed.data.warnings,
    }
    return { ok: true, plan }
  }

  /**
   * 落盘用户勾选的行。
   *
   * 每行：路径提升 → 与本地同名项目逐字段合并 → 用**本地 git 实测**的远程覆盖远程名
   * → 清理悬空推送账号 → 汇总成 adds / overwrites 一次写入。
   */
  async applyImport(args: {
    plan: ImportPlan
    selectedKeys: string[]
    onProgress?: (progress: ImportProgress) => void
  }): Promise<ImportApplyResult> {
    const { plan, onProgress } = args
    const selectedKeys = new Set(args.selectedKeys)
    const selected = plan.rows.filter((row) => selectedKeys.has(row.key) && isImportRowSelectable(row))
    const skipped = plan.rows.length - selected.length
    if (selected.length === 0) {
      return { added: 0, updated: 0, reminted: 0, skipped }
    }

    const [existingProjects, profileIds] = await Promise.all([
      this.deps.getProjects(),
      this.deps.getProfileIds(),
    ])
    const localById = new Map(existingProjects.map((project) => [project.id, project]))

    // 远程检测在写锁外并发执行：N 个 git remote -v 串行会把项目写操作堵死
    const remotes = new Map<string, GitRemoteInfo[]>()
    let done = 0
    onProgress?.({ phase: "remotes", current: 0, total: selected.length })
    await poolProcess(selected, TRANSFER_CONCURRENCY, async (row) => {
      const target = row.resolvedPath
      remotes.set(row.key, target ? await this.deps.detectRemotes(target) : [])
      done++
      onProgress?.({ phase: "remotes", current: done, total: selected.length })
    })

    const adds: GitProject[] = []
    const overwrites: Array<{ id: string, project: GitProject }> = []
    for (const row of selected) {
      const local = row.existingId ? localById.get(row.existingId) ?? null : null
      const merged = mergeProjectForImport(row.project, local)
      const withRemotes = applyDetectedRemotes(merged, remotes.get(row.key) ?? [])
      // 悬空账号引用改为「跟随全局默认」：置空比留一个本机不存在的 id 更干净
      if (withRemotes.pushProfileId && !profileIds.has(withRemotes.pushProfileId)) {
        delete withRemotes.pushProfileId
      }
      if (local) {
        overwrites.push({ id: local.id, project: withRemotes })
      } else {
        adds.push(withRemotes)
      }
    }

    const written = await this.deps.store.importProjects({
      adds,
      overwrites,
      newCategories: plan.newCategories,
      extraTags: plan.tags,
      templates: plan.templates,
    })
    return {
      added: written.added,
      updated: written.updated,
      reminted: written.reminted,
      skipped,
    }
  }

  /** 单项目路径校验：候选顺序为 path → localPaths，首个命中即用 */
  private async checkPath(project: GitProject): Promise<PathCheck> {
    const seen = new Set<string>()
    const candidates: string[] = []
    for (const path of [project.path, ...(project.localPaths ?? [])]) {
      const key = normalizePathForDedup(path)
      if (!key || seen.has(key)) {
        continue
      }
      seen.add(key)
      candidates.push(path)
    }
    let sawDirectory = false
    for (let index = 0; index < candidates.length; index++) {
      const candidate = candidates[index]
      if (!this.deps.pathIsDirectory(candidate)) {
        continue
      }
      sawDirectory = true
      if (await this.deps.checkIsGitRepo(candidate)) {
        return { path: candidate, source: index === 0 ? "primary" : "alternate" }
      }
    }
    return {
      path: project.path,
      source: "none",
      issue: sawDirectory ? "notRepo" : "missing",
    }
  }
}

/** 供 UI 复用的默认勾选计算（避免组件里重复写一遍规则） */
export function defaultSelectedKeys(rows: ImportPreviewRow[]): string[] {
  return rows.filter((row) => isImportRowDefaultSelected(row)).map((row) => row.key)
}
