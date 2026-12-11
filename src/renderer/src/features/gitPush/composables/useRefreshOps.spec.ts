// 刷新操作集群单测：批量刷新远程的汇总口径 + 单平台刷新的提示契约。
//
// 这里的依赖全部是注入的，故不需要真实 git / 组件上下文：只验证「是否真的发起了刷新」。
import type { GitProject, ProjectQueryScheduler } from "../types"
import { ref } from "vue"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { showMessage } from "siyuan"
import { useRefreshOps } from "./useRefreshOps"

// 单平台刷新的成功 / 失败提示是用户可见契约（静默失败 = 「点了没反应」），这里拦下 showMessage 断言
vi.mock("siyuan", () => ({ showMessage: vi.fn() }))

function project(id: string): GitProject {
  return { id, name: id, path: `E:/repos/${id}`, categoryId: "__ungrouped__", addedAt: 1000 }
}

/** 批量刷新专用装配：refreshRemote 的行为由用例注入（成功 / 抛错 / 挂起），并记录调用参数 */
function makeBatchOps(handler: (id: string) => Promise<{ failures: number } | null>, watchEnabled = true) {
  const calls: Array<{ id: string, opts?: { timeoutMs?: number, skipRemoteDetection?: boolean } }> = []
  const scheduler = {
    workingTrees: ref<Record<string, unknown>>({}),
    refreshRemote: (id: string, opts?: { timeoutMs?: number, skipRemoteDetection?: boolean }) => {
      calls.push({ id, opts })
      return handler(id)
    },
    loadWorkingTree: async () => {},
  } as unknown as ProjectQueryScheduler
  const ops = useRefreshOps({
    projects: ref([project("p1"), project("p2")]),
    getConcurrency: () => 2,
    isWatchEnabled: () => watchEnabled,
    tf: (key: string) => key,
    scheduler,
    runLocalPipeline: (async () => undefined) as never,
  })
  return { ops, calls }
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
    handler?: (id: string, opts: { force?: boolean, remotes?: string[], timeoutMs?: number }) => Promise<void>,
  ) {
    const calls: Array<{ id: string, opts?: { force?: boolean, remotes?: string[], timeoutMs?: number } }> = []
    const scheduler = {
      workingTrees: ref<Record<string, unknown>>({}),
      refreshRemote: async (id: string, opts?: { force?: boolean, remotes?: string[], timeoutMs?: number }) => {
        calls.push({ id, opts })
        if (handler) await handler(id, opts ?? {})
        return null
      },
      loadWorkingTree: async () => {},
    } as unknown as ProjectQueryScheduler
    const ops = useRefreshOps({
      projects: ref([platformProject("p1")]),
      tf: (key: string) => key,
      scheduler,
      runLocalPipeline: (async () => undefined) as never,
    })
    return { ops, calls }
  }

  it("按平台解析远程名，只把该远程交给调度器（force + 120s 超时）", async () => {
    const { ops, calls } = makePlatformOps()

    await ops.handleRefreshRemotePlatform("p1", "github")
    await ops.handleRefreshRemotePlatform("p1", "gitee")

    expect(calls).toEqual([
      { id: "p1", opts: { force: true, remotes: ["origin"], timeoutMs: 120000 } },
      { id: "p1", opts: { force: true, remotes: ["mirror"], timeoutMs: 120000 } },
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
  it("逐个项目各刷新一次，跳过远程配置重探，并返回总数 / 失败数", async () => {
    const refreshed: string[] = []
    const { ops, calls } = makeBatchOps(async (id) => {
      refreshed.push(id)
      return { failures: 0 }
    })

    const summary = await ops.handleRefreshAllRemotes([project("p1"), project("p2")])

    expect(refreshed).toEqual(["p1", "p2"])
    // 批量刷新不再逐项目跑 git remote -v（只省本地进程，无远程名的项目调度器仍会自动探测）
    expect(calls).toEqual([
      { id: "p1", opts: { timeoutMs: 30000, skipRemoteDetection: true } },
      { id: "p2", opts: { timeoutMs: 30000, skipRemoteDetection: true } },
    ])
    expect(summary).toEqual({ total: 2, failed: 0 })
    expect(ops.refreshingAllRemotes.value).toBe(false)
    // 工具栏进度：结束后 done 等于本轮总数（下一轮开始时重置）
    expect(ops.refreshingAllRemotesDone.value).toBe(2)
  })

  it("文件监听关闭时不做配置探测（批量是唯一能发现新远程的机会）", async () => {
    const { ops, calls } = makeBatchOps(async () => ({ failures: 0 }), false)

    await ops.handleRefreshAllRemotes([project("p1")])

    expect(calls).toEqual([
      { id: "p1", opts: { timeoutMs: 30000, skipRemoteDetection: false } },
    ])
  })

  it("按调度器带回的失败远程数汇总（fetch 失败不再被当成成功）", async () => {
    const { ops } = makeBatchOps(async (id) => ({ failures: id === "p1" ? 2 : 0 }))

    const summary = await ops.handleRefreshAllRemotes([project("p1"), project("p2")])

    expect(summary).toEqual({ total: 2, failed: 1 })
  })

  it("单项目抛错（路径失效等）只计数，不中断其余项目", async () => {
    const { ops } = makeBatchOps(async (id) => {
      if (id === "p1") throw new Error("仓库路径已失效")
      return { failures: 0 }
    })

    const summary = await ops.handleRefreshAllRemotes([project("p1"), project("p2")])

    expect(summary).toEqual({ total: 2, failed: 1 })
  })

  it("运行中重复点击直接返回 null（防连点重复 fetch）", async () => {
    let release: () => void = () => {}
    const gate = new Promise<{ failures: number }>((resolve) => { release = () => resolve({ failures: 0 }) })
    const { ops } = makeBatchOps(() => gate)

    const first = ops.handleRefreshAllRemotes([project("p1")])
    await Promise.resolve()
    expect(ops.refreshingAllRemotes.value).toBe(true)

    expect(await ops.handleRefreshAllRemotes([project("p1")])).toBeNull()

    release()
    expect(await first).toEqual({ total: 1, failed: 0 })
    expect(ops.refreshingAllRemotes.value).toBe(false)
  })

  it("没有目标项目时不发请求，直接返回 null", async () => {
    const { ops, calls } = makeBatchOps(async () => ({ failures: 0 }))

    expect(await ops.handleRefreshAllRemotes([])).toBeNull()
    expect(calls).toEqual([])
    expect(ops.refreshingAllRemotes.value).toBe(false)
  })
})

describe("handleRefreshRemoteStatus 失败提示", () => {
  beforeEach(() => {
    vi.mocked(showMessage).mockClear()
  })

  /** 真跑流水线回调（默认 stub 不执行 fn，无法覆盖 fetch 路径） */
  function makeStatusOps(handler: () => Promise<void>) {
    const scheduler = {
      workingTrees: ref<Record<string, unknown>>({}),
      refreshRemote: () => handler(),
      loadWorkingTree: async () => {},
    } as unknown as ProjectQueryScheduler
    return useRefreshOps({
      projects: ref([project("p1")]),
      tf: (key: string) => key,
      scheduler,
      runLocalPipeline: (async (
        _id: string,
        _op: string,
        _label: string,
        _plan: unknown,
        fn: (stepper: { step: () => void, detail: () => void, skip: () => void }) => Promise<unknown>,
      ) => fn({ step: () => {}, detail: () => {}, skip: () => {} })) as never,
    })
  }

  it("刷新抛错时给一次 error toast（lane 之外的可视反馈）", async () => {
    const ops = makeStatusOps(async () => { throw new Error("fatal: unable to access") })

    await ops.handleRefreshRemoteStatus("p1")

    expect(showMessage).toHaveBeenCalledWith("fatal: unable to access", 5000, "error")
    expect(ops.remoteStatusLoading.value.p1).toBeUndefined()
  })

  it("成功不发 toast（卡片内已有流水线进度）", async () => {
    const ops = makeStatusOps(async () => {})

    await ops.handleRefreshRemoteStatus("p1")

    expect(showMessage).not.toHaveBeenCalled()
  })
})
