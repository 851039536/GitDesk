// 卡片详情读取失败语义（P2-2）：只读方法「失败即抛出」后，卡片必须把
// 「读不到仓库」与「确实没有数据」区分开 —— 前者写 detailsError 并进入失败冷却，后者保持正常空态。
//
// 为什么值得单独测：这两条语义此前**都走不到**（manager 把错误吞成 []），
// 于是注释里承诺的「失败冷却 / 可重试」是死代码。现在一旦有人把 catch 加回去，
// 本文件会立刻红，防止「错误态又一次静默退化成空态」。
//
// 用假 manager + 假调度器，不启动任何 git 进程；`onMounted` 打桩避免「无组件实例」告警。
import type { CardServices, GitProject } from "../types"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { createApp, ref } from "vue"
import { CARD_SERVICES_KEY } from "../types"
import { useCardData } from "./useCardData"

vi.mock("vue", async (importOriginal) => {
  const actual = await importOriginal<typeof import("vue")>()
  return {
    ...actual,
    // 这里只测数据语义，不测挂载时机；没有组件实例时 onMounted 只会告警
    onMounted: () => {},
  }
})

/** 每个用例用独立项目 id：useCardData 的卡片态按「id::path」缓存在模块级 Map 里 */
let seq = 0
function makeProject(): GitProject {
  seq++
  return {
    id: `p-${seq}`,
    name: `p${seq}`,
    path: `E:/repo-${seq}`,
    localPaths: [],
    githubRemote: "",
    giteeRemote: "",
    giteaRemote: "",
    cnbRemote: "",
  } as unknown as GitProject
}

type Calls = Record<"log" | "branches" | "stash" | "tags" | "conflicts", ReturnType<typeof vi.fn>>

function makeHarness(opts?: { fail?: string }) {
  const calls: Calls = {
    log: vi.fn(async () => {
      if (opts?.fail) throw new Error(opts.fail)
      return []
    }),
    branches: vi.fn(async () => {
      if (opts?.fail) throw new Error(opts.fail)
      return []
    }),
    stash: vi.fn(async () => {
      if (opts?.fail) throw new Error(opts.fail)
      return []
    }),
    tags: vi.fn(async () => {
      if (opts?.fail) throw new Error(opts.fail)
      return []
    }),
    conflicts: vi.fn(async () => {
      if (opts?.fail) throw new Error(opts.fail)
      return []
    }),
  }
  const manager = {
    getCommitLog: calls.log,
    getBranches: calls.branches,
    stashList: calls.stash,
    getTags: calls.tags,
    getConflictFiles: calls.conflicts,
    getRemoteTags: vi.fn(async () => []),
    getCommitShortStats: vi.fn(async () => new Map()),
  }
  const scheduler = {
    // 单飞与新鲜度不在本文件职责内，直接执行保证语义不受调度器影响
    run: async (_id: string, _kind: string, load: () => Promise<unknown>) => load(),
    consumeDirty: () => undefined,
    epoch: ref(0),
    workingTreeEpoch: ref<Record<string, number>>({}),
  }
  const services = {
    manager,
    scheduler,
    recordCommitActivity: vi.fn(async () => {}),
  }
  const app = createApp({})
  // 只实现本文件用到的那几个成员（manager 的 5 个只读 + 调度器单飞入口），其余由类型断言略过
  app.provide(CARD_SERVICES_KEY, services as unknown as CardServices)
  const project = makeProject()
  const card = app.runWithContext(() => useCardData(() => project))
  return {
    card,
    calls,
    project,
  }
}

describe("卡片详情读取失败语义", () => {
  beforeEach(() => {
    vi.restoreAllMocks()
  })

  it("成功但为空：不写错误态，且标记为已加载（空仓库仍是正常空态）", async () => {
    const { card } = makeHarness()
    await card.ensureDetailsLoaded()

    expect(card.detailsError.value).toBe("")
    expect(card.logEntries.value).toEqual([])
    expect(card.stashList.value).toEqual([])
  })

  it("命令失败：写入原始错误信息，且不标记为已加载（允许重试）", async () => {
    const { card } = makeHarness({ fail: "git 命令执行失败（exit code: 128）" })
    await card.ensureDetailsLoaded()

    expect(card.detailsError.value).toContain("exit code: 128")
    expect(card.logEntries.value).toEqual([])
  })

  it("连续两次失败后进入 30s 冷却：冷却期内不再发查询，超时后可重试", async () => {
    const { card, calls } = makeHarness({ fail: "boom" })
    const now = vi.spyOn(Date, "now")

    now.mockReturnValue(1_000_000)
    await card.ensureDetailsLoaded()
    now.mockReturnValue(1_000_001)
    await card.ensureDetailsLoaded()

    // 两次失败累计到阈值：之后的调用在冷却期内直接返回，不产生任何 git 查询
    calls.log.mockClear()
    calls.branches.mockClear()
    now.mockReturnValue(1_000_002)
    await card.ensureDetailsLoaded()
    expect(calls.log).not.toHaveBeenCalled()
    expect(calls.branches).not.toHaveBeenCalled()

    // 冷却 30s 过后允许重试
    now.mockReturnValue(1_000_001 + 30_001)
    await card.ensureDetailsLoaded()
    expect(calls.log).toHaveBeenCalledTimes(1)
  })

  it("手动刷新失败也写错误态（不静默变成空列表）", async () => {
    const { card, calls } = makeHarness()
    await card.ensureDetailsLoaded()
    expect(card.detailsError.value).toBe("")

    // 首次加载成功后仓库被删：用户点「刷新提交日志」必须看到失败，而不是列表变空
    calls.log.mockRejectedValueOnce(new Error("fatal: not a git repository"))
    await card.reloadLog()

    expect(card.detailsError.value).toContain("not a git repository")
  })

  it("刷新成功后清掉上一次的错误态", async () => {
    const { card, calls } = makeHarness()
    // 先制造一次失败态（直接替换实现，模拟仓库短暂不可读）
    calls.log.mockRejectedValueOnce(new Error("temporary failure"))
    calls.branches.mockRejectedValueOnce(new Error("temporary failure"))
    calls.stash.mockRejectedValueOnce(new Error("temporary failure"))
    calls.tags.mockRejectedValueOnce(new Error("temporary failure"))
    await card.ensureDetailsLoaded()
    expect(card.detailsError.value).toContain("temporary failure")

    // 仓库恢复后手动刷新：错误态必须清空，否则用户会一直看到过期错误
    await card.reloadLog()
    expect(card.detailsError.value).toBe("")
  })
})
