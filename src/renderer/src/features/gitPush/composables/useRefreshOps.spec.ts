// 「整体刷新」的重入语义单测（P1-5）
//
// 背景：`handleRefresh` 原本用一个 `ref<string | null>` 做**全局**重入守卫：
//   项目 A 在刷时点项目 B 的刷新按钮 → 静默什么都不发生（无排队、无提示、无指示）。
// 现在的契约是「按项目去重」：同一项目连点只跑一次（避免重复 fetch），不同项目可以并行。
//
// 这里的依赖全部是注入的，故不需要真实 git / 组件上下文：只验证「是否真的发起了刷新」。
import type { GitProject, ProjectQueryScheduler } from "../types"
import type { RunBatch } from "./useBatchProgress"
import { ref } from "vue"
import { describe, expect, it } from "vitest"
import { useRefreshOps } from "./useRefreshOps"

function project(id: string): GitProject {
  return { id, name: id, path: `E:/repos/${id}`, categoryId: "__ungrouped__", addedAt: 1000 }
}

/** 收集每次「远程刷新」的调用，并用可控闸门模拟耗时 */
function makeOps() {
  const started: string[] = []
  let release: () => void = () => {}
  const gate = new Promise<void>((resolve) => { release = resolve })
  const scheduler = {
    workingTrees: ref<Record<string, unknown>>({}),
    refreshRemote: async (id: string) => {
      started.push(id)
      await gate
    },
    loadWorkingTree: async () => {},
  } as unknown as ProjectQueryScheduler
  // 与生产同形：逐个 await fn(p)，让多个项目的刷新真正重叠
  const runBatch = (async (list: GitProject[], _label: string, fn: (p: GitProject) => Promise<void>) => {
    for (const p of list) await fn(p)
  }) as unknown as RunBatch
  const ops = useRefreshOps({
    projects: ref([project("p1"), project("p2")]),
    runBatchWithProgress: runBatch,
    tf: (key: string) => key,
    scheduler,
    bumpCardRefresh: () => {},
    // handleRefresh 不走本地流水线，这里只需一个不抛错的占位实现
    runLocalPipeline: (async () => undefined) as never,
  })
  return { ops, started, release: () => release() }
}

describe("handleRefresh 重入语义", () => {
  it("两个不同项目可以同时刷新（不再互相吞请求）", async () => {
    const { ops, started, release } = makeOps()

    const a = ops.handleRefresh("p1")
    const b = ops.handleRefresh("p2")
    // 两笔都必须真正发起（旧实现第二笔被全局守卫直接 return）
    await Promise.resolve()
    expect(started).toEqual(["p1", "p2"])
    expect(ops.refreshingIds.value.has("p1")).toBe(true)
    expect(ops.refreshingIds.value.has("p2")).toBe(true)

    release()
    await Promise.all([a, b])
    expect(ops.refreshingIds.value.size).toBe(0)
  })

  it("同一项目连点只跑一次（避免重复 fetch）", async () => {
    const { ops, started, release } = makeOps()

    const first = ops.handleRefresh("p1")
    const second = ops.handleRefresh("p1")
    await Promise.resolve()
    expect(started).toEqual(["p1"])

    release()
    await Promise.all([first, second])
    expect(ops.refreshingIds.value.size).toBe(0)
  })

  it("未知项目不发起刷新", async () => {
    const { ops, started } = makeOps()
    await ops.handleRefresh("nope")
    expect(started).toEqual([])
    expect(ops.refreshingIds.value.size).toBe(0)
  })
})
