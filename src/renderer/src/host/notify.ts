/**
 * 全局消息提示队列
 *
 * 替代思源的 `showMessage`：业务代码继续调 showMessage(msg, timeout, type)，
 * 由 HostToaster 以共享 Toast 组件渲染。
 *
 * 支持一个可选的操作按钮（F0.5 的「撤销」入口）与去重键：
 * - `action`：Toast 上的单个按钮，点击执行回调并关闭该条；
 * - `key`：同键新提示替换旧提示。撤销入口必须带 key —— 连续操作后旧按钮绑定的
 *   已是被覆盖前的状态，留着只会点错。
 *
 * 生命周期口径：提示挂在全局队列上，切卡片 / 失焦都不打断（与具体卡片无关）；
 * 10 秒窗口按真实时间计时，只有鼠标悬停在提示上才暂停（由 Toast 组件负责）。
 */
import { ref } from "vue"

export type NotifyType = "info" | "success" | "warning" | "error"

/** 单条提示上的操作按钮 */
export interface NotifyAction {
  /** 按钮文案 */
  label: string
  /** 点击回调；抛错由 Toast 侧告警并照常关闭提示 */
  onClick: () => void
}

export interface NotifyItem {
  id: number
  message: string
  type: NotifyType
  /** 毫秒；0 表示不自动关闭 */
  timeout: number
  /** 可选操作按钮（如「撤销」） */
  action?: NotifyAction
  /** 去重键：同键只保留最新一条 */
  key?: string
}

/** `showMessage` 的附加选项（保持原有三参调用不变） */
export interface ShowMessageOptions {
  action?: NotifyAction
  /** 去重键：推入前先移除同键旧提示 */
  key?: string
}

/** 撤销入口的展示时长：路线图 F0.5 约定操作完成后 10 秒内可撤销 */
export const UNDO_TOAST_TIMEOUT_MS = 10_000

let sequence = 0

/** 当前队列（HostToaster 消费） */
export const notifyItems = ref<NotifyItem[]>([])

/** 推入一条提示 */
export function showMessage(
  message: string,
  timeout = 3000,
  type: NotifyType = "info",
  options?: ShowMessageOptions,
): void {
  if (!message) return
  const key = options?.key
  // 同键先剔除旧条目，再追加新条目（保持队列其余提示不动）
  const base = key ? notifyItems.value.filter(item => item.key !== key) : notifyItems.value
  const id = ++sequence
  notifyItems.value = [...base, {
    id,
    message,
    type,
    timeout: timeout > 0 ? timeout : 0,
    action: options?.action,
    key,
  }]
}

/**
 * 展示带「撤销」按钮的提示。
 *
 * 10 秒后自动消失；连续同类操作只保留最新一条（同一 key 覆盖），
 * 避免旧按钮指向已被新操作覆盖的历史状态。
 * 按钮文案由调用方给（走 i18n）；缺省值是桌面端唯一语言 zh 的兜底。
 */
export function showUndoMessage(message: string, onUndo: () => void, key = "undo", label = "撤销"): void {
  showMessage(message, UNDO_TOAST_TIMEOUT_MS, "info", {
    key,
    action: { label, onClick: onUndo },
  })
}

/** 移除指定提示 */
export function dismissMessage(id: number): void {
  notifyItems.value = notifyItems.value.filter(item => item.id !== id)
}

/** 清空全部提示 */
export function clearMessages(): void {
  notifyItems.value = []
}
