// useBatchPush 回归测试：目标筛选、串行顺序、失败隔离、取消语义
import type { GitProject, PushStatusInfo } from "../types"
import {
  describe,
  expect,
  it,
  vi,
} from "vitest"
import { ref } from "vue"
import { useBatchPush } from "./useBatchPush"

function project(id: string): GitProject {
  return { id } as GitProject
}

function status(needsPush: boolean): PushStatusInfo {
  return { branch: "main", remotes: {}, needsPush }
}

const okResult: Record<string, any> = {
  success: true,
  allSkipped: false,
  github: { ok: true, stdout: "", stderr: "", skipped: false },
}
const failResult: Record<string, any> = {
  success: false,
  allSkipped: false,
  github: { ok: false, stdout: "", stderr: "boom", skipped: false },
}

function setup(ids: string[], needsPushIds: string[]) {
  const visible = ids.map(project)
  const pushStatuses = ref<Record<string, PushStatusInfo>>(
    Object.fromEntries(ids.map((id) => [id, status(needsPushIds.includes(id))])),
  )
  const pushToAll = vi.fn(async (_id: string): Promise<Record<string, any>> => okResult)
  const cancelPush = vi.fn()
  const batch = useBatchPush({
    visibleProjects: () => visible,
    pushStatuses,
    isPushing: () => false,
    pushToAll,
    cancelPush,
  })
  return { batch, pushToAll, cancelPush }
}

describe("useBatchPush", () => {
  it("只推送待推送项目，按可见列表顺序串行执行并汇总", async () => {
    const { batch, pushToAll } = setup(["a", "b", "c"], ["a", "c"])

    const summary = await batch.run()

    expect(pushToAll.mock.calls.map((call) => call[0])).toEqual(["a", "c"])
    expect(summary).toEqual({ ok: 2, failed: 0, canceled: 0, skipped: 0 })
    expect(batch.total.value).toBe(2)
    expect(batch.done.value).toBe(2)
    expect(batch.running.value).toBe(false)
  })

  it("单项目失败不中断后续项目，并计入失败数", async () => {
    const { batch, pushToAll } = setup(["a", "b"], ["a", "b"])
    pushToAll.mockImplementationOnce(async () => okResult)
    pushToAll.mockImplementationOnce(async () => failResult)

    const summary = await batch.run()

    expect(pushToAll).toHaveBeenCalledTimes(2)
    expect(summary).toEqual({ ok: 1, failed: 1, canceled: 0, skipped: 0 })
  })

  it("取消时终止当前项目、剩余项目不再发起", async () => {
    const { batch, pushToAll, cancelPush } = setup(["a", "b"], ["a", "b"])
    let resolveFirst!: (value: Record<string, any>) => void
    pushToAll.mockImplementationOnce(() => new Promise((resolve) => { resolveFirst = resolve }))

    const running = batch.run()
    batch.cancel()
    expect(cancelPush).toHaveBeenCalledWith("a")

    resolveFirst({ success: false, allSkipped: false, github: { ok: false, canceled: true, skipped: false } })
    const summary = await running

    expect(pushToAll).toHaveBeenCalledTimes(1)
    expect(summary).toEqual({ ok: 0, failed: 0, canceled: 2, skipped: 0 })
  })

  it("无待推送目标时返回 null 且不发起任何推送", async () => {
    const { batch, pushToAll } = setup(["a"], [])

    const summary = await batch.run()

    expect(summary).toBeNull()
    expect(pushToAll).not.toHaveBeenCalled()
  })
})
