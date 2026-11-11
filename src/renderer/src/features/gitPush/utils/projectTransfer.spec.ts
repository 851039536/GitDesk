// 项目配置导出/导入纯函数单测（解析宽容度、字段归一化、路径优先判定、分类合并、远程映射）
import type { GitProject, ProjectCategory } from "../types/storage"
import { describe, expect, it } from "vitest"
import { UNGROUPED_ID } from "../types/storage"
import {
  applyDetectedRemotes,
  applyResolvedPath,
  buildProjectExportPayload,
  classifyProjectRows,
  countDanglingCategoryRefs,
  diffProjectFields,
  isImportRowDefaultSelected,
  isImportRowSelectable,
  isValidProjectUrl,
  mergeProjectForImport,
  normalizeCategoryName,
  parseTransferText,
  projectSignature,
  resolveCategoryRefs,
  sanitizeCategory,
  sanitizeProject,
  summarizeImportRows,
} from "./projectTransfer"

function project(overrides: Partial<GitProject> = {}): GitProject {
  return {
    id: "p1",
    name: "Repo",
    path: "E:/code/repo",
    categoryId: UNGROUPED_ID,
    addedAt: 1_700_000_000_000,
    ...overrides,
  }
}

function payload(slots: Record<string, unknown>, extra: Record<string, unknown> = {}) {
  return JSON.stringify({ version: 1, exportedAt: 100, owners: ["gitPush"], slots, tables: {}, ...extra })
}

describe("parseTransferText", () => {
  it("读取标准 ModuleExportPayload 的四个槽位", () => {
    const text = payload({
      "git-push-projects": [project()],
      "git-push-categories": [{ id: "c1", name: "桌面端", color: "#123456", order: 1 }],
      "git-push-tags": ["a", "b"],
      "git-push-commit-templates": [{ id: "t1", name: "功能", pattern: "feat: " }],
    })
    const result = parseTransferText(text)
    expect(result.ok).toBe(true)
    if (!result.ok) { return }
    expect(result.data.projects).toHaveLength(1)
    expect(result.data.categories[0].name).toBe("桌面端")
    expect(result.data.tags).toEqual(["a", "b"])
    expect(result.data.templates[0].id).toBe("t1")
    expect(result.data.ignoredSlots).toBe(0)
    expect(result.data.exportedAt).toBe(100)
  })

  it("插件全量导出里的缓存槽与 SQLite 表被忽略并计数", () => {
    const text = payload({
      "git-push-projects": [project()],
      "git-push-categories": [],
      "git-push-analysis-cache": { huge: true },
      "plugin-settings": { aiApiKey: "x" },
    }, { tables: { gp_project_stats: [] } })
    const result = parseTransferText(text)
    expect(result.ok).toBe(true)
    if (!result.ok) { return }
    expect(result.data.ignoredSlots).toBe(2)
    expect(result.data.ignoredTables).toBe(1)
    expect(result.data.warnings.map((w) => w.code)).toContain("ignoredSlots")
  })

  it("tables 缺失不阻断（手写的精简文件也能导入）", () => {
    const text = JSON.stringify({ version: 1, slots: { "git-push-projects": [project()] } })
    const result = parseTransferText(text)
    expect(result.ok).toBe(true)
    if (!result.ok) { return }
    expect(result.data.ignoredTables).toBe(0)
  })

  it("接受裸项目数组", () => {
    const result = parseTransferText(JSON.stringify([project()]))
    expect(result.ok).toBe(true)
    if (!result.ok) { return }
    expect(result.data.projects).toHaveLength(1)
    expect(result.data.categories).toEqual([])
  })

  it("接受 {projects, categories} 简化形态", () => {
    const text = JSON.stringify({
      projects: [project()],
      categories: [{ id: "c1", name: "组" }],
      tags: ["x"],
      commitTemplates: [{ id: "t", name: "n", pattern: "p" }],
    })
    const result = parseTransferText(text)
    expect(result.ok).toBe(true)
    if (!result.ok) { return }
    expect(result.data.projects).toHaveLength(1)
    expect(result.data.categories[0].color).toBe("#4a9eff")
    expect(result.data.templates).toHaveLength(1)
  })

  it("缺 version 但槽位形状正确时放行并告警", () => {
    const text = JSON.stringify({ slots: { "git-push-projects": [project()] }, tables: {} })
    const result = parseTransferText(text)
    expect(result.ok).toBe(true)
    if (!result.ok) { return }
    expect(result.data.warnings.map((w) => w.code)).toContain("versionMissing")
  })

  it("拒绝更高版本", () => {
    const result = parseTransferText(JSON.stringify({ version: 2, slots: { "git-push-projects": [project()] }, tables: {} }))
    expect(result).toEqual({ ok: false, error: "unsupportedVersion" })
  })

  it("拒绝非法 JSON", () => {
    expect(parseTransferText("{")).toEqual({ ok: false, error: "invalidJson" })
  })

  it("slots 存在但没有项目数组时视为非法载荷", () => {
    const result = parseTransferText(payload({ "git-push-categories": [] }))
    expect(result).toEqual({ ok: false, error: "invalidPayload" })
  })

  it("空项目数组报 noProjects", () => {
    expect(parseTransferText(payload({ "git-push-projects": [] }))).toEqual({ ok: false, error: "noProjects" })
  })

  it("缺 path 的条目被丢弃并计数", () => {
    const result = parseTransferText(payload({ "git-push-projects": [project(), { name: "无路径" }] }))
    expect(result.ok).toBe(true)
    if (!result.ok) { return }
    expect(result.data.projects).toHaveLength(1)
    expect(result.data.warnings.find((w) => w.code === "droppedProjects")?.count).toBe(1)
  })
})

describe("sanitizeProject", () => {
  it("脏 addedAt 回退当前时间", () => {
    const before = Date.now()
    const result = sanitizeProject({ path: "E:/a", addedAt: "x" })
    expect(result?.addedAt).toBeGreaterThanOrEqual(before)
  })

  it("标签只保留字符串并去重", () => {
    expect(sanitizeProject({ path: "E:/a", tags: [1, " a ", "a", "b"] })?.tags).toEqual(["a", "b"])
  })

  it("非字符串 categoryId 归入未分组", () => {
    expect(sanitizeProject({ path: "E:/a", categoryId: 1 })?.categoryId).toBe(UNGROUPED_ID)
  })

  it("不可打开的协议链接被丢弃", () => {
    const result = sanitizeProject({ path: "E:/a", githubUrl: "javascript:alert(1)", giteeUrl: "https://gitee.com/a/b" })
    expect(result?.githubUrl).toBeUndefined()
    expect(result?.giteeUrl).toBe("https://gitee.com/a/b")
  })

  it("布尔字段不做字符串转换", () => {
    expect(sanitizeProject({ path: "E:/a", starred: "true" })?.starred).toBeUndefined()
    expect(sanitizeProject({ path: "E:/a", starred: true })?.starred).toBe(true)
  })

  it("pathDevices 只保留属于本项目的路径键", () => {
    const result = sanitizeProject({
      path: "E:/a",
      localPaths: ["D:/a"],
      pathDevices: { "E:/a": "台式机", "D:/a": "笔记本", "C:/other": "别处" },
    })
    expect(result?.pathDevices).toEqual({ "E:/a": "台式机", "D:/a": "笔记本" })
  })

  it("不把 __proto__ 写进结果对象", () => {
    const raw = JSON.parse(`{"path":"E:/a","__proto__":{"polluted":true}}`)
    const result = sanitizeProject(raw)
    expect(result).not.toBeNull()
    expect(({} as Record<string, unknown>).polluted).toBeUndefined()
    expect(Object.keys(result as object)).not.toContain("__proto__")
  })

  it("缺 path 返回 null", () => {
    expect(sanitizeProject({ name: "x" })).toBeNull()
    expect(sanitizeProject(null)).toBeNull()
  })

  it("缺 name 时用路径末段", () => {
    expect(sanitizeProject({ path: "E:/code/GitDesk" })?.name).toBe("GitDesk")
  })
})

describe("sanitizeCategory", () => {
  it("非法颜色回退默认值", () => {
    expect(sanitizeCategory({ id: "c", name: "组", color: "red" }, 0)?.color).toBe("#4a9eff")
  })

  it("缺 id 或 name 返回 null", () => {
    expect(sanitizeCategory({ name: "组" }, 0)).toBeNull()
    expect(sanitizeCategory({ id: "c" }, 0)).toBeNull()
  })

  it("缺 order 用下标", () => {
    expect(sanitizeCategory({ id: "c", name: "组" }, 7)?.order).toBe(7)
  })
})

describe("buildProjectExportPayload", () => {
  it("形状与插件 ModuleExportPayload 一致", () => {
    const result = buildProjectExportPayload({
      projects: [project()],
      categories: [],
      tags: ["a"],
      templates: [{ id: "t", name: "n", pattern: "p" }],
      exportedAt: 123,
    })
    expect(result.version).toBe(1)
    expect(result.owners).toEqual(["gitPush"])
    expect(result.tables).toEqual({})
    expect(result.schemas).toEqual({})
    expect(result.exportedAt).toBe(123)
    expect(Object.keys(result.slots).sort()).toEqual([
      "git-push-categories",
      "git-push-commit-templates",
      "git-push-projects",
      "git-push-tags",
    ])
  })

  it("不导出 pushProfileId（账号槽位敏感，带出去必然悬空）", () => {
    const result = buildProjectExportPayload({ projects: [project({ pushProfileId: "abc" })], categories: [] })
    expect(result.slots["git-push-projects"][0].pushProfileId).toBeUndefined()
  })

  it("分类缺未分组时自动补齐", () => {
    const result = buildProjectExportPayload({ projects: [], categories: [] })
    expect(result.slots["git-push-categories"][0].id).toBe(UNGROUPED_ID)
  })

  it("未勾选标签/模板时整个键都不写（插件侧即不覆盖）", () => {
    const result = buildProjectExportPayload({
      projects: [],
      categories: [],
      tags: ["a"],
      templates: [],
      scope: { includeTags: false, includeTemplates: false },
    })
    expect("git-push-tags" in result.slots).toBe(false)
    expect("git-push-commit-templates" in result.slots).toBe(false)
  })
})

describe("projectSignature / diffProjectFields", () => {
  it("标签与备选路径的顺序不影响签名", () => {
    const a = project({ tags: ["a", "b"], localPaths: ["D:/a", "E:/b"] })
    const b = project({ tags: ["b", "a"], localPaths: ["e:/B/", "d:/a"] })
    expect(projectSignature(a)).toBe(projectSignature(b))
  })

  it("备注不同即视为有差异", () => {
    expect(diffProjectFields(project({ note: "新" }), project({ note: "旧" }))).toEqual(["note"])
  })

  it("远程名与最后活动时间不参与比较（由本地重算）", () => {
    const a = project({ githubRemote: "origin", lastActivity: "2026-01-01T00:00:00.000Z" })
    const b = project({ githubRemote: "github", lastActivity: "2025-01-01T00:00:00.000Z" })
    expect(diffProjectFields(a, b)).toEqual([])
  })
})

describe("classifyProjectRows", () => {
  const names = { [UNGROUPED_ID]: "未分组" }

  it("本地没有的路径判新增", () => {
    const rows = classifyProjectRows({
      incoming: [{ project: project(), pathSource: "primary" }],
      existing: [],
      categoryRefMap: {},
      categoryNames: names,
    })
    expect(rows[0].status).toBe("new")
    expect(isImportRowDefaultSelected(rows[0])).toBe(true)
  })

  it("同路径同内容判无变化且不可勾选", () => {
    const rows = classifyProjectRows({
      incoming: [{ project: project(), pathSource: "primary" }],
      existing: [project()],
      categoryRefMap: {},
      categoryNames: names,
    })
    expect(rows[0].status).toBe("same")
    expect(rows[0].existingId).toBe("p1")
    expect(isImportRowSelectable(rows[0])).toBe(false)
  })

  it("同路径但备注不同判有差异，默认不勾选", () => {
    const rows = classifyProjectRows({
      incoming: [{ project: project({ note: "新" }), pathSource: "primary" }],
      existing: [project({ note: "旧" })],
      categoryRefMap: {},
      categoryNames: names,
    })
    expect(rows[0].status).toBe("changed")
    expect(rows[0].diffFields).toEqual(["note"])
    expect(isImportRowDefaultSelected(rows[0])).toBe(false)
    expect(isImportRowSelectable(rows[0])).toBe(true)
  })

  it("同 id 不同路径判新增且必须重铸 id", () => {
    const rows = classifyProjectRows({
      incoming: [{ project: project({ id: "p1", path: "E:/other" }), pathSource: "primary" }],
      existing: [project()],
      categoryRefMap: {},
      categoryNames: names,
    })
    expect(rows[0].status).toBe("new")
    expect(rows[0].needsRemint).toBe(true)
  })

  it("同路径不同 id 沿用本地 id", () => {
    const rows = classifyProjectRows({
      incoming: [{ project: project({ id: "imported", note: "新" }), pathSource: "primary" }],
      existing: [project({ id: "local" })],
      categoryRefMap: {},
      categoryNames: names,
    })
    expect(rows[0].status).toBe("changed")
    expect(rows[0].existingId).toBe("local")
  })

  it("文件内重复路径的第二条判重复且不可勾选", () => {
    const rows = classifyProjectRows({
      incoming: [
        { project: project(), pathSource: "primary" },
        { project: project({ id: "p2" }), pathSource: "primary" },
      ],
      existing: [],
      categoryRefMap: {},
      categoryNames: names,
    })
    expect(rows[0].status).toBe("new")
    expect(rows[1].status).toBe("duplicate")
    expect(isImportRowSelectable(rows[1])).toBe(false)
  })

  it("路径不可用判 invalid，可勾选但默认不勾", () => {
    const rows = classifyProjectRows({
      incoming: [{ project: project(), pathSource: "none", pathIssue: "notRepo" }],
      existing: [],
      categoryRefMap: {},
      categoryNames: names,
    })
    expect(rows[0].status).toBe("invalid")
    expect(rows[0].pathIssue).toBe("notRepo")
    expect(rows[0].resolvedPath).toBe("")
    expect(isImportRowSelectable(rows[0])).toBe(true)
    expect(isImportRowDefaultSelected(rows[0])).toBe(false)
  })

  it("分类 id 被重映射，找不到时归入未分组", () => {
    const rows = classifyProjectRows({
      incoming: [
        { project: project({ categoryId: "c1" }), pathSource: "primary" },
        { project: project({ id: "p2", path: "E:/b", categoryId: "gone" }), pathSource: "primary" },
      ],
      existing: [],
      categoryRefMap: { c1: "local-c1" },
      categoryNames: { "local-c1": "桌面端", [UNGROUPED_ID]: "未分组" },
    })
    expect(rows[0].targetCategoryId).toBe("local-c1")
    expect(rows[0].targetCategoryName).toBe("桌面端")
    expect(rows[1].targetCategoryId).toBe(UNGROUPED_ID)
  })
})

describe("resolveCategoryRefs", () => {
  const existing: ProjectCategory[] = [{ id: UNGROUPED_ID, name: "未分组", color: "#888888", order: 0 }]

  it("同 id 直接复用，不覆盖本地名称", () => {
    const result = resolveCategoryRefs([{ id: UNGROUPED_ID, name: "别的", color: "#fff", order: 0 }], existing, () => "x")
    expect(result.newCategories).toHaveLength(0)
    expect(result.map[UNGROUPED_ID]).toBe(UNGROUPED_ID)
  })

  it("同名（大小写/空白差异）合并到本地分类", () => {
    const local: ProjectCategory[] = [...existing, { id: "local-a", name: "桌面端", color: "#111111", order: 1 }]
    const result = resolveCategoryRefs([{ id: "in-a", name: " 桌面端 ", color: "#222222", order: 9 }], local, () => "x")
    expect(result.map["in-a"]).toBe("local-a")
    expect(result.newCategories).toHaveLength(0)
  })

  it("新分类分配 id 且 order 续接", () => {
    const local: ProjectCategory[] = [...existing, { id: "local-a", name: "A", color: "#111111", order: 3 }]
    let seq = 0
    const result = resolveCategoryRefs([{ id: "in-b", name: "B", color: "#333333", order: 0 }], local, () => `new-${++seq}`)
    expect(result.map["in-b"]).toBe("new-1")
    expect(result.newCategories[0].order).toBe(4)
  })

  it("文件内两个同名分类只新建一个", () => {
    let seq = 0
    const result = resolveCategoryRefs(
      [
        { id: "in-1", name: "同名", color: "#111111", order: 0 },
        { id: "in-2", name: "同名", color: "#222222", order: 1 },
      ],
      existing,
      () => `new-${++seq}`,
    )
    expect(result.newCategories).toHaveLength(1)
    expect(result.map["in-1"]).toBe(result.map["in-2"])
  })

  it("normalizeCategoryName 忽略大小写与空白", () => {
    expect(normalizeCategoryName("  DeskTop ")).toBe("desktop")
  })

  it("统计引用不到分类的项目数", () => {
    const projects = [project({ categoryId: "c1" }), project({ id: "p2", categoryId: "gone" }), project({ id: "p3" })]
    expect(countDanglingCategoryRefs(projects, { c1: "local" })).toBe(1)
  })
})

describe("applyResolvedPath", () => {
  it("备选路径命中时提升为 path，旧主路径下沉到 localPaths", () => {
    const result = applyResolvedPath(project({ path: "Z:/gone", localPaths: ["D:/repo"] }), "D:/repo", "alternate")
    expect(result.path).toBe("D:/repo")
    expect(result.localPaths).toEqual(["Z:/gone"])
  })

  it("主路径命中时原样返回", () => {
    const result = applyResolvedPath(project(), "E:/code/repo", "primary")
    expect(result.path).toBe("E:/code/repo")
    expect(result.localPaths).toBeUndefined()
  })
})

describe("mergeProjectForImport", () => {
  it("本地不存在时原样返回导入值", () => {
    const incoming = project({ id: "in", name: "导入" })
    expect(mergeProjectForImport(incoming, null)).toEqual(incoming)
  })

  it("保留本地 id / addedAt / path", () => {
    const local = project({ id: "local", addedAt: 1000, path: "E:/local" })
    const merged = mergeProjectForImport(project({ id: "in", addedAt: 2000, path: "E:/in", name: "新名" }), local)
    expect(merged.id).toBe("local")
    expect(merged.addedAt).toBe(1000)
    expect(merged.path).toBe("E:/local")
    expect(merged.name).toBe("新名")
  })

  it("导入侧缺失的字段保留本地值（pushProfileId 不会被清空）", () => {
    const local = project({ pushProfileId: "profile-1", note: "本地备注" })
    const merged = mergeProjectForImport(project({ note: undefined, pushProfileId: undefined }), local)
    expect(merged.pushProfileId).toBe("profile-1")
    expect(merged.note).toBe("本地备注")
  })

  it("备选路径取并集", () => {
    const local = project({ localPaths: ["D:/a"] })
    const merged = mergeProjectForImport(project({ localPaths: ["D:/a", "D:/b"] }), local)
    expect(merged.localPaths).toEqual(["D:/a", "D:/b"])
  })

  it("lastActivity 取较新值", () => {
    const local = project({ lastActivity: "2025-01-01T00:00:00.000Z" })
    const merged = mergeProjectForImport(project({ lastActivity: "2026-01-01T00:00:00.000Z" }), local)
    expect(merged.lastActivity).toBe("2026-01-01T00:00:00.000Z")
    const older = mergeProjectForImport(project({ lastActivity: "2024-01-01T00:00:00.000Z" }), local)
    expect(older.lastActivity).toBe("2025-01-01T00:00:00.000Z")
  })

  it("pathDevices 按键合并，导入侧优先", () => {
    const local = project({ pathDevices: { "E:/code/repo": "旧名" } })
    const merged = mergeProjectForImport(project({ pathDevices: { "E:/code/repo": "新名" } }), local)
    expect(merged.pathDevices).toEqual({ "E:/code/repo": "新名" })
  })
})

describe("applyDetectedRemotes", () => {
  it("空远程清空四个远程名但保留手填链接", () => {
    const result = applyDetectedRemotes(
      project({ githubRemote: "origin", giteeRemote: "gitee", githubUrl: "https://github.com/a/b" }),
      [],
    )
    expect(result.githubRemote).toBeUndefined()
    expect(result.giteeRemote).toBeUndefined()
    expect(result.githubUrl).toBe("https://github.com/a/b")
  })

  it("按平台标志写入远程名", () => {
    const result = applyDetectedRemotes(project(), [
      { name: "origin", url: "https://github.com/a/b.git", isGithub: true, isGitee: false, isGitea: false, isCnb: false },
      { name: "cnb", url: "https://cnb.cool/a/b", isGithub: false, isGitee: false, isGitea: false, isCnb: true },
    ])
    expect(result.githubRemote).toBe("origin")
    expect(result.cnbRemote).toBe("cnb")
    expect(result.giteeRemote).toBeUndefined()
  })
})

describe("summarizeImportRows", () => {
  it("按状态计数", () => {
    const rows = classifyProjectRows({
      incoming: [
        { project: project(), pathSource: "primary" },
        { project: project({ id: "p2", path: "E:/b", note: "新" }), pathSource: "primary" },
        { project: project({ id: "p3", path: "E:/c" }), pathSource: "none", pathIssue: "missing" },
      ],
      existing: [project({ id: "p2", path: "E:/b", note: "旧" })],
      categoryRefMap: {},
      categoryNames: {},
    })
    const stats = summarizeImportRows(rows)
    expect(stats.total).toBe(3)
    expect(stats.new).toBe(1)
    expect(stats.changed).toBe(1)
    expect(stats.invalid).toBe(1)
  })
})

describe("isValidProjectUrl", () => {
  it("放行常见可打开协议", () => {
    expect(isValidProjectUrl("https://github.com/a/b")).toBe(true)
    expect(isValidProjectUrl("git@github.com:a/b.git")).toBe(true)
    expect(isValidProjectUrl("ssh://git@host/a")).toBe(true)
  })

  it("拒绝脚本协议与空串", () => {
    expect(isValidProjectUrl("javascript:alert(1)")).toBe(false)
    expect(isValidProjectUrl("")).toBe(false)
  })
})
