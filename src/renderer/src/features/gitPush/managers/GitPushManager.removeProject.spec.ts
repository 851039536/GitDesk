// `GitPushManager.removeProject` 的派生数据清理单测（P1-1）
//
// 背景：删除项目原本只清了项目列表、撤销日志、脚本会话、推送状态与两类内存缓存，
// 按项目 id 建立的派生数据（提交索引段 / 行数统计行 / 报告缓存）全部留在磁盘上：
// 索引段只有攒满上限才被动淘汰，行数行要等下一次完整分析，报告缓存则一直占着最大的一块。
//
// 本文件只覆盖「不需要真实 git / SQLite」的两条可观察路径：
//   1. 报告缓存命中被删项目时整条清空（否则留着上一份完整报告）；
//   2. 报告缓存属于其他项目时不动它（避免误伤）。
// 索引与行数统计的清理分别下沉到 CommitIndex.invalidate（已有 spec）与
// LineStatsStore.pruneProjects（SQLite，无单测基线），此处不重复造桩。
import type { Plugin } from "siyuan"
import type { GitProject, ReportCacheEntry } from "../types/storage"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { GitPushManager } from "../GitPushManager"
import { UNGROUPED_ID } from "../types/storage"

// Node 单测环境没有 appPaths，getIndex / getLineStatsStore 必然走「不可用 → 告警 → 返回 null」
// 的兜底分支。这两条用例只断言存储结果，故屏蔽告警，避免真正的失败被这一片噪音淹没。
let warnSpy: ReturnType<typeof vi.spyOn>
beforeEach(() => {
  warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {})
})
afterEach(() => {
  warnSpy.mockRestore()
})

/** 最小可用的 Plugin 存储后端：把 saveData 落进内存 Map */
function makePlugin(seed: Record<string, unknown> = {}) {
  const data = new Map<string, unknown>(Object.entries(seed))
  const plugin = {
    loadData: async (key: string) => (data.has(key) ? structuredClone(data.get(key)) : null),
    saveData: async (key: string, value: unknown) => {
      data.set(key, structuredClone(value))
      return true
    },
  }
  return { plugin: plugin as unknown as Plugin, data }
}

function project(id: string, path: string): GitProject {
  return { id, name: id, path, categoryId: UNGROUPED_ID, addedAt: 1000 }
}

function reportCache(projectId: string): ReportCacheEntry {
  return {
    projectId,
    range: "6m",
    generatedAt: "2026-11-26T00:00:00.000Z",
    // 报告体量在这个用例里无关紧要，只要判断「有没有被清掉」
    report: { generatedAt: "2026-11-26T00:00:00.000Z" } as unknown as ReportCacheEntry["report"],
  }
}

describe("GitPushManager.removeProject 派生数据清理", () => {
  it("报告缓存命中被删项目：整条清空", async () => {
    const { plugin, data } = makePlugin({
      "git-push-projects": [project("p1", "E:/repos/p1"), project("p2", "E:/repos/p2")],
      "git-push-report-cache": reportCache("p1"),
    })
    const manager = new GitPushManager(plugin)

    await manager.removeProject("p1")

    expect((await manager.getProjects()).map((p) => p.id)).toEqual(["p2"])
    const cache = data.get("git-push-report-cache") as ReportCacheEntry
    expect(cache.projectId).toBe("")
    expect(cache.report).toBeNull()

    manager.destroy()
  })

  it("报告缓存属于其他项目：原样保留", async () => {
    const { plugin, data } = makePlugin({
      "git-push-projects": [project("p1", "E:/repos/p1"), project("p2", "E:/repos/p2")],
      "git-push-report-cache": reportCache("p2"),
    })
    const manager = new GitPushManager(plugin)

    await manager.removeProject("p1")

    const cache = data.get("git-push-report-cache") as ReportCacheEntry
    expect(cache.projectId).toBe("p2")
    expect(cache.report).not.toBeNull()

    manager.destroy()
  })
})
