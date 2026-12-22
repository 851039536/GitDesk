// ProjectStore.importProjects 单测（假 storage：验证单次落盘、id 重铸、分类先写、附加数据合并）
import type { CommitTemplate, GitProject, GitPushStorage, ProjectCategory } from "../types/storage"
import type { GitExecutor } from "./GitExecutor"
import { describe, expect, it } from "vitest"
import { UNGROUPED_ID } from "../types/storage"
import { ProjectStore } from "./ProjectStore"

interface SlotBox<T> {
  value: T
  saves: number
}

/** 最小假 TypedStorage：只实现 ProjectStore 用到的三个方法，并记录保存顺序 */
function makeSlot<T>(initial: T, calls: string[], label: string, saveOk = true) {
  const box: SlotBox<T> = { value: initial, saves: 0 }
  const slot = {
    loadOrDefault: async () => box.value,
    loadStrict: async () => box.value,
    load: async () => box.value,
    save: async (next: T) => {
      box.saves++
      calls.push(label)
      // TypedStorage.save 新契约：失败抛错（替身须同步，否则测的是旧 boolean 契约）
      if (!saveOk) throw new Error("disk full")
      box.value = next
    },
  }
  return { box, slot }
}

function makeStore(init: {
  projects?: GitProject[]
  categories?: ProjectCategory[]
  tags?: string[]
  templates?: CommitTemplate[]
  projectsSaveOk?: boolean
}) {
  const calls: string[] = []
  const projects = makeSlot(init.projects ?? [], calls, "projects", init.projectsSaveOk !== false)
  const categories = makeSlot(
    init.categories ?? [{ id: UNGROUPED_ID, name: "未分组", color: "#888888", order: 0 }],
    calls,
    "categories",
  )
  const tags = makeSlot(init.tags ?? [], calls, "tags")
  const templates = makeSlot(init.templates ?? [], calls, "templates")
  const storage = {
    projects: projects.slot,
    categories: categories.slot,
    tags: tags.slot,
    commitTemplates: templates.slot,
  } as unknown as GitPushStorage
  const store = new ProjectStore(storage, {} as GitExecutor)
  return { store, calls, projects, categories, tags, templates }
}

function project(overrides: Partial<GitProject> = {}): GitProject {
  return {
    id: "p1",
    name: "Repo",
    path: "E:/code/repo",
    categoryId: UNGROUPED_ID,
    addedAt: 1000,
    ...overrides,
  }
}

describe("ProjectStore.importProjects", () => {
  it("多次新增与覆盖只落盘一次项目文件", async () => {
    const { store, projects } = makeStore({
      projects: [project({ id: "local", path: "E:/local", addedAt: 500 })],
    })
    const result = await store.importProjects({
      adds: [
        project({ id: "a1", path: "E:/a1" }),
        project({ id: "a2", path: "E:/a2" }),
        project({ id: "a3", path: "E:/a3" }),
      ],
      overwrites: [{ id: "local", project: project({ id: "ignored", path: "E:/local", name: "改名" }) }],
    })
    expect(projects.box.saves).toBe(1)
    expect(result.added).toBe(3)
    expect(result.updated).toBe(1)
    expect(projects.box.value).toHaveLength(4)
  })

  it("id 冲撞时重铸并计数", async () => {
    const { store } = makeStore({ projects: [project({ id: "dup", path: "E:/local" })] })
    const result = await store.importProjects({
      adds: [project({ id: "dup", path: "E:/other" })],
      overwrites: [],
    })
    expect(result.reminted).toBe(1)
    const ids = result.projects.map((item) => item.id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it("组内重复 id 也会被重铸", async () => {
    const { store } = makeStore({})
    const result = await store.importProjects({
      adds: [project({ id: "same", path: "E:/a" }), project({ id: "same", path: "E:/b" })],
      overwrites: [],
    })
    expect(result.added).toBe(2)
    expect(result.reminted).toBe(1)
    expect(new Set(result.projects.map((item) => item.id)).size).toBe(2)
  })

  it("覆盖保留本地 id 与 addedAt", async () => {
    const { store } = makeStore({ projects: [project({ id: "local", addedAt: 500 })] })
    await store.importProjects({
      adds: [],
      overwrites: [{ id: "local", project: project({ id: "imported", addedAt: 9999, name: "新名" }) }],
    })
    const saved = await store.getProjects()
    expect(saved[0].id).toBe("local")
    expect(saved[0].addedAt).toBe(500)
    expect(saved[0].name).toBe("新名")
  })

  it("覆盖目标已被删除时降级为新增", async () => {
    const { store } = makeStore({})
    const result = await store.importProjects({
      adds: [],
      overwrites: [{ id: "gone", project: project({ id: "gone", path: "E:/x" }) }],
    })
    expect(result.added).toBe(1)
    expect(result.updated).toBe(0)
  })

  it("分类先于项目写入", async () => {
    const { store, calls } = makeStore({})
    await store.importProjects({
      adds: [project()],
      overwrites: [],
      newCategories: [{ id: "c1", name: "桌面端", color: "#123456", order: 1 }],
    })
    expect(calls.indexOf("categories")).toBeLessThan(calls.indexOf("projects"))
  })

  it("已存在的分类 id 不重复写入", async () => {
    const { store, categories } = makeStore({
      categories: [{ id: "c1", name: "原有", color: "#111111", order: 0 }],
    })
    await store.importProjects({
      adds: [],
      overwrites: [],
      newCategories: [{ id: "c1", name: "新的", color: "#222222", order: 1 }],
    })
    expect(categories.box.value).toHaveLength(1)
    expect(categories.box.value[0].name).toBe("原有")
  })

  it("导入标签与本地取并集并排序", async () => {
    const { store, tags } = makeStore({
      projects: [project({ tags: ["b"] })],
      tags: ["b"],
    })
    await store.importProjects({ adds: [], overwrites: [], extraTags: ["a", "b"] })
    expect(tags.box.value).toEqual(["a", "b"])
  })

  it("提交模板按 id 合并（导入侧优先）", async () => {
    const { store, templates } = makeStore({
      templates: [
        { id: "t1", name: "旧名", pattern: "old: " },
        { id: "t2", name: "保留", pattern: "keep: " },
      ],
    })
    await store.importProjects({
      adds: [],
      overwrites: [],
      templates: [{ id: "t1", name: "新名", pattern: "new: " }, { id: "t3", name: "新增", pattern: "add: " }],
    })
    const byId = new Map(templates.box.value.map((template) => [template.id, template]))
    expect(byId.get("t1")?.name).toBe("新名")
    expect(byId.get("t2")?.name).toBe("保留")
    expect(byId.get("t3")?.name).toBe("新增")
    expect(templates.box.value).toHaveLength(3)
  })

  it("项目保存失败时抛错（不静默丢数据）", async () => {
    const { store } = makeStore({ projectsSaveOk: false })
    await expect(store.importProjects({ adds: [project()], overwrites: [] })).rejects.toThrow("disk full")
  })

  it("写后缓存失效，再次读取拿到新列表", async () => {
    const { store } = makeStore({})
    await store.getProjects()
    await store.importProjects({ adds: [project()], overwrites: [] })
    expect(await store.getProjects()).toHaveLength(1)
  })
})
