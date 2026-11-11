/**
 * 渲染预算等待器
 *
 * 从 index.vue 抽出：只依赖定时器宿主接口，纯函数可在 Node 环境单测。
 */
import type { TimerHandle } from "@/utils/timerRegistry"

/** TimerRegistry 的最小子集，便于注入 mock / fake */
export interface BudgetTimerHost {
  setTimeout(cb: () => void, ms: number): TimerHandle
  clear(handle: TimerHandle | null): void
}

/**
 * 返回可取消的 Promise：预算到期时 resolve；work 先完成时调用 cancel 清掉定时器。
 * @param timers 定时器宿主（由调用方持有，随面板生命周期统一 clearAll）
 * @param ms 预算毫秒
 */
export function createBudgetWaiter(
  timers: BudgetTimerHost,
  ms: number,
): { promise: Promise<void>, cancel: () => void } {
  let handle: TimerHandle | null = null
  const promise = new Promise<void>((resolve) => {
    handle = timers.setTimeout(resolve, ms)
  })
  return {
    promise,
    cancel: () => {
      if (handle !== null) {
        timers.clear(handle)
        handle = null
      }
    },
  }
}
