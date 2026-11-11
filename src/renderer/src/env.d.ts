/**
 * 全局类型声明
 */

import type { DesktopBridge } from "../../shared/types"

declare global {
  interface Window {
    /** 主进程桥接，由 preload 注入 */
    desktop: DesktopBridge
    /** Node require，由 preload 注入（nodeIntegration 下页面本身也有） */
    nodeRequire: (id: string) => unknown
  }
}

export {}