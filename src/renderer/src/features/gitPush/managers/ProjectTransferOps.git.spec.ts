// 项目配置导入的 git 集成用例：真实仓库 + 真实 `git remote -v`，
// 断言「预览判定 → 落盘 → 远程名/分类/路径提升」在真机上成立，而不是只在假数据里成立。
import type { GitProject } from "../types/storage"
import type { GitExecutor } from "./GitExecutor"
import { execFileSync } from "node:child_process"
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
} from "vitest"
import { ProjectStore } from "./ProjectStore"
import { ProjectTransferOps, defaultSelectedKeys } from "./ProjectTransferOps"

/**
 * 屏蔽开发机 git 配置：不隔离的话 commit.gpgsign / core.autocrlf / 别名都会让结果随机器而变。
 * 这里只跑 `init` / `remote` / `rev-parse`，但沿用同一套隔离口径，避免以后扩用例时踩坑。
 */
const ISOLATED_ENV: NodeJS.ProcessEnv = (() => {
  const dir = mkdtempSync(join(tmpdir(), "gp-transfer-cfg-"))
  const globalCfg = join(dir, "gitconfig")
  const systemCfg = join(dir, "gitsystemconfig")
  writeFileSync(globalCfg, "")
  writeFileSync(systemCfg, "")
  return {
    ...process.env,
    GIT_CONFIG_GLOBAL: globalCfg,
    GIT_CONFIG_SYSTEM: systemCfg,
    GIT_CONFIG_NOSYSTEM: "1",
    TZ: "UTC",
    LC_ALL: "C",
    LANG: "C",
  }
})()

function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    env: ISOLATED_ENV,
  })
}

/** 最小 GitExecutor 桩：只实现 `execGit`，让 ProjectStore.detectRemotes 走真实解析逻辑 */
const executorStub = {
  execGit: async (cwd: string, args: string[]) => git(cwd, args),
} as unknown as GitExecutor

async function isGitRepo(path: string): Promise<boolean> {
  try {
    return git(path, ["rev-parse", "--is-inside-work-tree"]).trim() === "true"
  } catch {
    return false
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

interface SlotBox<T> {
  value: T
}

function makeSlot<T>(initial: T, failSave = false) {
  const box: SlotBox<T> = { value: initial }
  const slot = {
    loadOrDefault: async () => box.value,
    loadStrict: async () => box.value,
    load: async () => box.value,
    save: async (next: T) => {
      if (failSave) {
        return false
      }
      box.value = next
      return true
    },
  }
  return { box, slot }
}

interface OpsFixture {
  ops: ProjectTransferOps
  store: ProjectStore
}

function makeOps(initial: { projects?: GitProject[] } = {}): OpsFixture {
  const projects = makeSlot<GitProject[]>(initial.projects ?? [])
  const categories = makeSlot([
    { id: "__ungrouped__", name: "未分组", color: "#888888", order: 0 },
  ])
  const tags = makeSlot<string[]>([])
  const templates = makeSlot<never[]>([])
  const storage = {
    projects: projects.slot,
    categories: categories.slot,
    tags: tags.slot,
    commitTemplates: templates.slot,
  } as never
  const store = new ProjectStore(storage, executorStub)
  const ops = new ProjectTransferOps({
    store,
    getProjects: () => store.getProjects(),
    getCategories: () => store.getCategories(),
    getTags: () => store.getAllTags(),
    getTemplates: async () => [],
    pathIsDirectory: isDirectory,
    checkIsGitRepo: isGitRepo,
    detectRemotes: (path) => store.detectRemotes(path),
    getProfileIds: async () => new Set(["", "__system__"]),
  })
  return { ops, store }
}

function transferFile(projects: unknown[], categories: unknown[] = []): string {
  return JSON.stringify({
    version: 1,
    exportedAt: 1_760_000_000_000,
    owners: ["gitPush"],
    slots: {
      "git-push-projects": projects,
      "git-push-categories": categories,
    },
    tables: {},
    schemas: {},
  })
}

describe("ProjectTransferOps（真实 git）", () => {
  let root = ""
  let repoA = ""
  let plainDir = ""
  let missingDir = ""

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "gp-transfer-"))
    repoA = join(root, "repoA")
    plainDir = join(root, "plain")
    missingDir = join(root, "missing")
    mkdirSync(repoA)
    mkdirSync(plainDir)
    git(repoA, ["init", "-q"])
    git(repoA, ["remote", "add", "origin", "https://github.com/me/repoA.git"])
    git(repoA, ["remote", "add", "gitee", "https://gitee.com/me/repoA.git"])
  })

  afterAll(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it("按路径可用性给出 新增 / 非仓库 / 路径缺失", async () => {
    const { ops } = makeOps()
    const result = await ops.previewImport(transferFile([
      { id: "a", name: "A", path: repoA, categoryId: "__ungrouped__", addedAt: 1 },
      { id: "b", name: "B", path: plainDir, categoryId: "__ungrouped__", addedAt: 1 },
      { id: "c", name: "C", path: missingDir, categoryId: "__ungrouped__", addedAt: 1 },
    ]))
    expect(result.ok).toBe(true)
    if (!result.ok) { return }
    const byName = new Map(result.plan.rows.map((row) => [row.project.name, row]))
    expect(byName.get("A")?.status).toBe("new")
    expect(byName.get("B")?.status).toBe("invalid")
    expect(byName.get("B")?.pathIssue).toBe("notRepo")
    expect(byName.get("C")?.status).toBe("invalid")
    expect(byName.get("C")?.pathIssue).toBe("missing")
    expect(defaultSelectedKeys(result.plan.rows)).toEqual([byName.get("A")?.key])
  })

  it("导入后远程名来自本地 git，手填仓库链接原样保留", async () => {
    const { ops, store } = makeOps()
    const text = transferFile([{
      id: "a",
      name: "A",
      path: repoA,
      categoryId: "__ungrouped__",
      addedAt: 1,
      githubUrl: "https://github.com/me/repoA",
      note: "本地备注",
    }])
    const preview = await ops.previewImport(text)
    expect(preview.ok).toBe(true)
    if (!preview.ok) { return }
    const applied = await ops.applyImport({ plan: preview.plan, selectedKeys: defaultSelectedKeys(preview.plan.rows) })
    expect(applied.added).toBe(1)

    const saved = await store.getProjects()
    expect(saved).toHaveLength(1)
    expect(saved[0].githubRemote).toBe("origin")
    expect(saved[0].giteeRemote).toBe("gitee")
    expect(saved[0].githubUrl).toBe("https://github.com/me/repoA")
    expect(saved[0].note).toBe("本地备注")
  })

  it("同一份文件再次预览全部为「无变化」，项目数不变", async () => {
    const { ops, store } = makeOps()
    const text = transferFile([{
      id: "a", name: "A", path: repoA, categoryId: "__ungrouped__", addedAt: 1,
    }])
    const first = await ops.previewImport(text)
    expect(first.ok).toBe(true)
    if (!first.ok) { return }
    await ops.applyImport({ plan: first.plan, selectedKeys: defaultSelectedKeys(first.plan.rows) })

    const second = await ops.previewImport(text)
    expect(second.ok).toBe(true)
    if (!second.ok) { return }
    expect(second.plan.rows[0].status).toBe("same")
    expect(defaultSelectedKeys(second.plan.rows)).toEqual([])
    expect(await store.getProjects()).toHaveLength(1)
  })

  it("分类按名字合并，不会重复新建", async () => {
    const { ops, store } = makeOps()
    const text = transferFile(
      [{ id: "a", name: "A", path: repoA, categoryId: "c1", addedAt: 1 }],
      [{ id: "c1", name: "桌面端", color: "#123456", order: 1 }],
    )
    const first = await ops.previewImport(text)
    expect(first.ok).toBe(true)
    if (!first.ok) { return }
    expect(first.plan.newCategories).toHaveLength(1)
    await ops.applyImport({ plan: first.plan, selectedKeys: defaultSelectedKeys(first.plan.rows) })

    const categories = await store.getCategories()
    expect(categories.map((category) => category.name)).toContain("桌面端")
    expect((await store.getProjects())[0].categoryId).toBe(categories.find((c) => c.name === "桌面端")?.id)

    const second = await ops.previewImport(text)
    expect(second.ok).toBe(true)
    if (!second.ok) { return }
    expect(second.plan.newCategories).toHaveLength(0)
    expect(second.plan.rows[0].status).toBe("same")
  })

  it("只合并不删除：本地独有项目在导入后依然存在", async () => {
    const localOnly: GitProject = {
      id: "local-only",
      name: "本地项目",
      path: join(root, "localOnly"),
      categoryId: "__ungrouped__",
      addedAt: 5,
    }
    const { ops, store } = makeOps({ projects: [localOnly] })
    const text = transferFile([{ id: "a", name: "A", path: repoA, categoryId: "__ungrouped__", addedAt: 1 }])
    const preview = await ops.previewImport(text)
    expect(preview.ok).toBe(true)
    if (!preview.ok) { return }
    await ops.applyImport({ plan: preview.plan, selectedKeys: defaultSelectedKeys(preview.plan.rows) })

    const names = (await store.getProjects()).map((project) => project.name).sort()
    expect(names).toEqual(["A", "本地项目"])
  })

  it("主路径缺失时用备选路径导入，并把旧主路径下沉到 localPaths", async () => {
    const { ops, store } = makeOps()
    const text = transferFile([{
      id: "a",
      name: "A",
      path: missingDir,
      localPaths: [repoA],
      pathDevices: { [repoA]: "本机" },
      categoryId: "__ungrouped__",
      addedAt: 1,
    }])
    const preview = await ops.previewImport(text)
    expect(preview.ok).toBe(true)
    if (!preview.ok) { return }
    expect(preview.plan.rows[0].pathSource).toBe("alternate")
    expect(preview.plan.rows[0].resolvedPath).toBe(repoA)

    await ops.applyImport({ plan: preview.plan, selectedKeys: defaultSelectedKeys(preview.plan.rows) })
    const saved = (await store.getProjects())[0]
    expect(saved.path).toBe(repoA)
    expect(saved.localPaths).toContain(missingDir)
    expect(saved.githubRemote).toBe("origin")
  })

  it("勾选为空的集合时不写入任何数据", async () => {
    const { ops, store } = makeOps()
    const text = transferFile([{ id: "a", name: "A", path: repoA, categoryId: "__ungrouped__", addedAt: 1 }])
    const preview = await ops.previewImport(text)
    expect(preview.ok).toBe(true)
    if (!preview.ok) { return }
    const result = await ops.applyImport({ plan: preview.plan, selectedKeys: [] })
    expect(result).toEqual({ added: 0, updated: 0, reminted: 0, skipped: 1 })
    expect(await store.getProjects()).toHaveLength(0)
  })
})
