// 全局提示队列单测：默认值 / 操作按钮透传 / 同键覆盖 / 撤销助手 10 秒口径
import { beforeEach, describe, expect, it, vi } from "vitest"
import {
  UNDO_TOAST_TIMEOUT_MS,
  clearMessages,
  dismissMessage,
  notifyItems,
  showMessage,
  showUndoMessage,
} from "./notify"

beforeEach(() => {
  clearMessages()
})

describe("showMessage", () => {
  it("默认 info / 3 秒，空文案不推入", () => {
    showMessage("已刷新")
    showMessage("")
    expect(notifyItems.value).toHaveLength(1)
    expect(notifyItems.value[0]).toMatchObject({ message: "已刷新", type: "info", timeout: 3000 })
  })

  it("timeout <= 0 归一为 0（不自动关闭）", () => {
    showMessage("常驻", -1)
    expect(notifyItems.value[0].timeout).toBe(0)
  })

  it("透传操作按钮", () => {
    const onClick = vi.fn()
    showMessage("已删除", 5000, "warning", { action: { label: "撤销删除", onClick } })
    expect(notifyItems.value[0].action?.label).toBe("撤销删除")
    notifyItems.value[0].action?.onClick()
    expect(onClick).toHaveBeenCalledOnce()
  })

  it("同 key 覆盖旧提示，其余提示保持不变", () => {
    showMessage("普通提示")
    showMessage("第一次操作", 3000, "info", { key: "undo" })
    showMessage("第二次操作", 3000, "info", { key: "undo" })
    expect(notifyItems.value.map(item => item.message)).toEqual(["普通提示", "第二次操作"])
    expect(notifyItems.value[1].key).toBe("undo")
  })

  it("dismiss / clear 生效", () => {
    showMessage("a")
    showMessage("b")
    dismissMessage(notifyItems.value[0].id)
    expect(notifyItems.value.map(item => item.message)).toEqual(["b"])
    clearMessages()
    expect(notifyItems.value).toEqual([])
  })
})

describe("showUndoMessage", () => {
  it("固定 10 秒、按钮文案「撤销」、点击执行回调", () => {
    const undo = vi.fn()
    showUndoMessage("已提交 abc123", undo)
    const item = notifyItems.value[0]
    expect(item.timeout).toBe(UNDO_TOAST_TIMEOUT_MS)
    expect(item.action?.label).toBe("撤销")
    expect(item.key).toBe("undo")
    item.action?.onClick()
    expect(undo).toHaveBeenCalledOnce()
  })

  it("连续两次操作只保留最新一条撤销入口", () => {
    const first = vi.fn()
    const second = vi.fn()
    showUndoMessage("第一次操作", first)
    showUndoMessage("第二次操作", second)
    expect(notifyItems.value).toHaveLength(1)
    expect(notifyItems.value[0].message).toBe("第二次操作")
    notifyItems.value[0].action?.onClick()
    expect(first).not.toHaveBeenCalled()
    expect(second).toHaveBeenCalledOnce()
  })

  it("不同 key 的撤销提示可以同时存在", () => {
    showUndoMessage("提交", vi.fn(), "undo-commit")
    showUndoMessage("删除分支", vi.fn(), "undo-branch")
    expect(notifyItems.value).toHaveLength(2)
  })
})
