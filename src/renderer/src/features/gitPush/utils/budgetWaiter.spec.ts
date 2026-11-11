import { describe, expect, it, vi } from "vitest"
import { createBudgetWaiter, type BudgetTimerHost } from "./budgetWaiter"
import { TimerRegistry } from "@/utils/timerRegistry"
import type { TimerHandle } from "@/utils/timerRegistry"

describe("createBudgetWaiter", () => {
  it("预算到期后 resolve", async () => {
    vi.useFakeTimers()
    const timers = new TimerRegistry()
    const waiter = createBudgetWaiter(timers, 100)
    vi.advanceTimersByTime(100)
    await expect(waiter.promise).resolves.toBeUndefined()
    vi.useRealTimers()
  })

  it("cancel 清除句柄且重复调用幂等", () => {
    const host: BudgetTimerHost = {
      setTimeout: vi.fn(() => 7 as TimerHandle),
      clear: vi.fn(),
    }
    const waiter = createBudgetWaiter(host, 50)
    waiter.cancel()
    waiter.cancel()
    expect(host.clear).toHaveBeenCalledTimes(1)
    expect(host.clear).toHaveBeenCalledWith(7)
  })

  it("预算毫秒透传给定定时器宿主", () => {
    const host: BudgetTimerHost = {
      setTimeout: vi.fn(() => 1 as TimerHandle),
      clear: vi.fn(),
    }
    createBudgetWaiter(host, 800)
    expect(host.setTimeout).toHaveBeenCalledWith(expect.any(Function), 800)
  })
})
