/**
 * 全局消息提示队列
 *
 * 替代思源的 `showMessage`：业务代码继续调 showMessage(msg, timeout, type)，
 * 由 HostToaster 以共享 Toast 组件渲染。
 */
import { ref } from "vue"

export type NotifyType = "info" | "success" | "warning" | "error"

export interface NotifyItem {
  id: number
  message: string
  type: NotifyType
  /** 毫秒；0 表示不自动关闭 */
  timeout: number
}

let sequence = 0

/** 当前队列（HostToaster 消费） */
export const notifyItems = ref<NotifyItem[]>([])

/** 推入一条提示 */
export function showMessage(message: string, timeout = 3000, type: NotifyType = "info"): void {
  if (!message) return
  const id = ++sequence
  notifyItems.value = [...notifyItems.value, { id, message, type, timeout: timeout > 0 ? timeout : 0 }]
}

/** 移除指定提示 */
export function dismissMessage(id: number): void {
  notifyItems.value = notifyItems.value.filter(item => item.id !== id)
}

/** 清空全部提示 */
export function clearMessages(): void {
  notifyItems.value = []
}