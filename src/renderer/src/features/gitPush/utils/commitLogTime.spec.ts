import { describe, expect, it, vi } from "vitest"
import { sliceByDays } from "./commitLogTime"
import type { NumstatCommit } from "../reportMetrics"

const commit = (date: string) => ({ date }) as unknown as NumstatCommit

describe("sliceByDays", () => {
  it("0 天不过滤，直接返回原数组引用", () => {
    const list = [commit("2020-01-01"), commit("2026-01-01")]
    expect(sliceByDays(list, 0)).toBe(list)
    expect(sliceByDays(list, -1)).toBe(list)
  })

  it("按相对天数过滤，窗口外的提交被剔除", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-11-11T12:00:00Z"))
    const list = [
      commit("2026-11-10T12:00:00Z"),
      commit("2026-11-08T12:00:00Z"),
      commit("2020-01-01T00:00:00Z"),
    ]
    expect(sliceByDays(list, 7)).toEqual([list[0], list[1]])
    vi.useRealTimers()
  })

  it("无法解析的日期保守保留", () => {
    expect(sliceByDays([commit("not-a-date")], 1)).toHaveLength(1)
  })
})
