// useRepoLinkAudit 行为回归
//
// 锁住两件历史缺陷：
//   A. 项目指纹含 *Url：改手动链接后 runAuditIfChanged 必须重审；
//   B. 检测失败（detectRemotesStrict 抛错）必须产出 error 行，而不是伪装成无远程。
import type { GitProject } from "../types/storage"
import type { GitPushManager } from "../types"
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"
import { effectScope, ref } from "vue"
import { useRepoLinkAudit } from "./useRepoLinkAudit"

// composable 在 effectScope 中执行时没有组件实例，onUnmounted 会打 Vue warn；
// 测试只关心审计行为，这里静音该已知告警。
let warnSpy: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
})
afterEach(() => {
  warnSpy.mockRestore()
})

function makeProject(patch: Partial<GitProject> = {}): GitProject {
  return {
    id: "p1",
    name: "p1",
    path: "E:/repos/p1",
    categoryId: "c1",
    addedAt: 0,
    ...patch,
  } as GitProject
}

function githubRemote() {
  return [{
    name: "origin",
    url: "https://github.com/me/repo.git",
    isGithub: true,
    isGitee: false,
    isCnb: false,
    isGitea: false,
  }]
}

describe("useRepoLinkAudit", () => {
  it("指纹未变不重审；改 *Url 后重审并产出 mismatch", async () => {
    const calls: string[] = []
    const manager = {
      detectRemotesStrict: async (path: string) => {
        calls.push(path)
        return githubRemote()
      },
    } as unknown as GitPushManager

    const projects = ref<GitProject[]>([makeProject({
      githubRemote: "origin",
      githubUrl: "https://github.com/me/repo",
    })])

    const scope = effectScope()
    const audit = scope.run(() => useRepoLinkAudit(manager, projects, { enabled: () => true }))!
    try {
      await audit.runAuditIfChanged()
      expect(calls).toHaveLength(1)
      expect(audit.auditRows.value.p1.hasIssue).toBe(false)

      // 指纹未变：不应再发 git
      await audit.runAuditIfChanged()
      expect(calls).toHaveLength(1)
    } finally {
      scope.stop()
    }

    // 链接变化后再补审：必须重新检测并得到 mismatch
    projects.value = [makeProject({
      githubRemote: "origin",
      githubUrl: "https://github.com/other/repo",
    })]
    await audit.runAuditIfChanged()
    expect(calls).toHaveLength(2)
    expect(audit.auditRows.value.p1.cells.find((c) => c.key === "github")?.state).toBe("mismatch")
  })

  it("检测失败产出 error 行（不再伪装成无远程）", async () => {
    const manager = {
      detectRemotesStrict: async () => {
        throw new Error("fatal: not a git repository")
      },
    } as unknown as GitPushManager
    const projects = ref<GitProject[]>([makeProject({ githubUrl: "https://github.com/me/repo" })])

    const scope = effectScope()
    const audit = scope.run(() => useRepoLinkAudit(manager, projects, { enabled: () => true }))!
    try {
      await audit.runAudit({ force: true })
      const row = audit.auditRows.value.p1
      expect(row.error).toBe(true)
      expect(row.hasIssue).toBe(true)
      expect(row.cells.every((c) => c.state === "none")).toBe(true)
    } finally {
      scope.stop()
    }
  })
})
