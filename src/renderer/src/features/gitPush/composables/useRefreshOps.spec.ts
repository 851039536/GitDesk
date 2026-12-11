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
import { beforeEach, describe, expect, it, vi } from "vitest"
import { showMessage } from "siyuan"
import { useRefreshOps } from "./useRefreshOps"

// 单平台刷新的成功 / 失败提示是用户可见契约（静默失败 = 「点了没反应」），这里拦下 showMessage 断言
vi.mock("siyuan", () => ({ showMessage: vi.fn() }))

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

/** 批量刷新专用装配：refreshRemote 的行为由用例注入（成功 / 抛错 / 挂起） */
function makeBatchOps(handler: (id: string) => Promise<void>) {
  const scheduler = {
    workingTrees: ref<Record<string, unknown>>({}),
    refreshRemote: (id: string) => handler(id),
    loadWorkingTree: async () => {},
  } as unknown as ProjectQueryScheduler
  const runBatch = (async (list: GitProject[], _label: string, fn: (p: GitProject) => Promise<void>) => {
    for (const p of list) await fn(p)
  }) as unknown as RunBatch
  return useRefreshOps({
    projects: ref([project("p1"), project("p2")]),
    runBatchWithProgress: runBatch,
    tf: (key: string) => key,
    scheduler,
    bumpCardRefresh: () => {},
    runLocalPipeline: (async () => undefined) as never,
  })
}

describe("handleRefreshRemotePlatform 单平台刷新", () => {
  beforeEach(() => {
    vi.mocked(showMessage).mockClear()
  })

  /** p1 同时配了 github（origin）与 gitee（mirror），用于验证按平台取远程名 */
  function platformProject(id: string): GitProject {
    return {
      ...project(id),
      githubRemote: "origin",
      giteeRemote: "mirror",
    } as GitProject
  }

  /** 手动闸门：让刷新停在「进行中」，用于断言 loading */
  function makeGate() {
    let release: () => void = () => {}
    const promise = new Promise<void>((resolve) => { release = resolve })
    return { promise, release: () => release() }
  }

  /** @param handler 覆盖 scheduler.refreshRemote 的行为（默认立即成功），用于模拟失败 / 挂起 */
  function makePlatformOps(
    handler?: (id: string, opts: { force?: boolean, remotes?: string[] }) => Promise<void>,
  ) {
    const calls: Array<{ id: string, opts?: { force?: boolean, remotes?: string[] } }> = []
    const scheduler = {
      workingTrees: ref<Record<string, unknown>>({}),
      refreshRemote: async (id: string, opts?: { force?: boolean, remotes?: string[] }) => {
        calls.push({ id, opts })
        if (handler) await handler(id, opts ?? {})
        return null
      },
      loadWorkingTree: async () => {},
    } as unknown as ProjectQueryScheduler
    const ops = useRefreshOps({
      projects: ref([platformProject("p1")]),
      runBatchWithProgress: (async () => undefined) as unknown as RunBatch,
      tf: (key: string) => key,
      scheduler,
      bumpCardRefresh: () => {},
      runLocalPipeline: (async () => undefined) as never,
    })
    return { ops, calls }
  }

  it("按平台解析远程名，只把该远程交给调度器（force 与整卡刷新同口径）", async () => {
    const { ops, calls } = makePlatformOps()

    await ops.handleRefreshRemotePlatform("p1", "github")
    await ops.handleRefreshRemotePlatform("p1", "gitee")

    expect(calls).toEqual([
      { id: "p1", opts: { force: true, remotes: ["origin"] } },
      { id: "p1", opts: { force: true, remotes: ["mirror"] } },
    ])
  })

  /**
   * 成功也要给提示：fetch 后 ahead/behind 没变化时徽章一动不动，
   * 没有提示用户只会以为「点了没反应」。
   */
  it("成功给一次 info 提示（状态没变化时也能确认刷新发生了）", async () => {
    const { ops } = makePlatformOps()

    await ops.handleRefreshRemotePlatform("p1", "github")

    expect(showMessage).toHaveBeenCalledWith("refreshRemotePlatformDone", 3000, "info")
  })

  it("失败把原因带进 error 提示，并清掉 loading", async () => {
    const { ops } = makePlatformOps(async () => { throw new Error("fatal: unable to access") })

    await ops.handleRefreshRemotePlatform("p1", "github")

    expect(showMessage).toHaveBeenCalledWith("refreshRemotePlatformFailed", 5000, "error")
    expect(ops.remotePlatformLoading.value["p1:github"]).toBeUndefined()
  })

  it("平台未配置远程时直接报错，不发请求", async () => {
    const { ops, calls } = makePlatformOps()

    await ops.handleRefreshRemotePlatform("p1", "cnb")

    expect(calls).toEqual([])
    expect(showMessage).toHaveBeenCalledWith("refreshRemotePlatformNoRemote", 5000, "error")
  })

  it("loading 只落在被点的平台上，结束后清空", async () => {
    const gate = makeGate()
    const { ops } = makePlatformOps(async () => { await gate.promise })

    const pending = ops.handleRefreshRemotePlatform("p1", "github")
    await Promise.resolve()
    expect(ops.remotePlatformLoading.value["p1:github"]).toBe(1)
    expect(ops.remotePlatformLoading.value["p1:gitee"]).toBeUndefined()
    // 整卡刷新的标志不受影响：两个入口互不抢占
    expect(ops.remoteStatusLoading.value.p1).toBeUndefined()

    gate.release()
    await pending
    expect(ops.remotePlatformLoading.value["p1:github"]).toBeUndefined()
  })

  it("未知项目不发请求、不留 loading", async () => {
    const { ops, calls } = makePlatformOps()

    await ops.handleRefreshRemotePlatform("nope", "github")

    expect(calls).toEqual([])
    expect(ops.remotePlatformLoading.value).toEqual({})
  })
})

describe("handleRefreshAllRemotes 批量刷新远程", () => {
  it("逐个项目各刷新一次，并返回总数 / 失败数", async () => {
    const refreshed: string[] = []
    const ops = makeBatchOps(async (id) => { refreshed.push(id) })

    const summary = await ops.handleRefreshAllRemotes([project("p1"), project("p2")])

    expect(refreshed).toEqual(["p1", "p2"])
    expect(summary).toEqual({ total: 2, failed: 0 })
    expect(ops.refreshingAllRemotes.value).toBe(false)
  })

  it("单项目失败只计数，不中断其余项目", async () => {
    const ops = makeBatchOps(async (id) => {
      if (id === "p1") throw new Error("仓库路径已失效")
    })

    const summary = await ops.handleRefreshAllRemotes([project("p1"), project("p2")])

    expect(summary).toEqual({ total: 2, failed: 1 })
  })

  it("运行中重复点击直接返回 null（防连点重复 fetch）", async () => {
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => { release = resolve })
    const ops = makeBatchOps(() => gate)

    const first = ops.handleRefreshAllRemotes([project("p1")])
    await Promise.resolve()
    expect(ops.refreshingAllRemotes.value).toBe(true)

    expect(await ops.handleRefreshAllRemotes([project("p1")])).toBeNull()

    release()
    expect(await first).toEqual({ total: 1, failed: 0 })
    expect(ops.refreshingAllRemotes.value).toBe(false)
  })

  it("没有目标项目时不发请求，直接返回 null", async () => {
    const refreshed: string[] = []
    const ops = makeBatchOps(async (id) => { refreshed.push(id) })

    expect(await ops.handleRefreshAllRemotes([])).toBeNull()
    expect(refreshed).toEqual([])
    expect(ops.refreshingAllRemotes.value).toBe(false)
  })
})
