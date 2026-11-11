/**
 * `siyuan` 模块垫片
 *
 * vite 别名把 `siyuan` 指到本文件，因此业务代码里 44 处
 * `import { showMessage } from "siyuan"` 一行都不用改。
 */
import { showMessage as showNotify, type NotifyType } from "./notify"

/** 思源的提示类型（空串等价于 info） */
export type TMessageType = NotifyType | ""

/**
 * 最小 Plugin 接口：只声明搬运代码实际用到的成员。
 * 真实实现在 host/pluginFacade.ts。
 */
export interface Plugin {
  name: string
  i18n: Record<string, unknown> | Record<string, Record<string, unknown>>
  settings?: Record<string, unknown>
  loadData: <T = unknown>(key: string) => Promise<T | null>
  saveData: (key: string, data: unknown) => Promise<void>
  removeData?: (key: string) => Promise<void>
  app?: unknown
  dataDir?: string
  addTab?: (options: unknown) => unknown
}

/** 前端形态：桌面版固定返回 desktop */
export function getFrontend(): "desktop" | "mobile" | "browser-desktop" | "browser-mobile" {
  return "desktop"
}

/** 迁移期占位（消费方见 GitPushManager 的窗口承载，GitDesk 中已移除） */
export function openTab(_options: unknown): void {}

/** 迁移期占位（移动端独立窗口在 GitDesk 中不存在） */
export function openWindow(_options: unknown): void {}

/** 迁移期占位 */
export function addTab(_options: unknown): void {}

/**
 * 全局提示
 * @param message 文案
 * @param timeout 毫秒，0 表示不自动关闭
 * @param type 语义类型
 */
export function showMessage(message: string, timeout = 3000, type: TMessageType = "info"): void {
  showNotify(message, timeout, (type || "info") as NotifyType)
}