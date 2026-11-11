import { describe, expect, it } from "vitest"
import {
  buildStatisticsTabItems,
  isStatisticsView,
  readStatisticsTab,
  STATISTICS_VIEWS,
} from "./statisticsTabs"
import type { PanelView } from "../types"

describe("统计中心分区", () => {
  it("只把三个统计视图判定为统计中心", () => {
    expect(isStatisticsView("stats")).toBe(true)
    expect(isStatisticsView("analysis")).toBe(true)
    expect(isStatisticsView("report")).toBe(true)
    expect(isStatisticsView("list")).toBe(false)
    expect(isStatisticsView("repoclean")).toBe(false)
    expect(STATISTICS_VIEWS).toHaveLength(3)
  })

  it("v-model 读值在非统计视图回落项目状态", () => {
    expect(readStatisticsTab("analysis")).toBe("analysis")
    expect(readStatisticsTab("list" as PanelView)).toBe("stats")
    expect(readStatisticsTab("repoclean" as PanelView)).toBe("stats")
  })

  it("Tab 项按文案表渲染，缺键回落空串", () => {
    const items = buildStatisticsTabItems({
      statsStatusTab: "项目状态",
      analysisView: "提交分析",
      reportView: "代码报告",
    })
    expect(items.map((i) => i.id)).toEqual(["stats", "analysis", "report"])
    expect(items.map((i) => i.label)).toEqual(["项目状态", "提交分析", "代码报告"])
    expect(buildStatisticsTabItems({}).every((i) => i.label === "")).toBe(true)
  })
})
