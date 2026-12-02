/**
 * 预加载脚本
 *
 * contextIsolation 关闭，因此这里直接把桥接对象挂到全局：
 * - `desktop`：主进程能力（路径 / 原生对话框 / shell）
 * - `nodeRequire`：给搬运过来的 utils/nodeModules 用，保证打包后仍能拿到 node: 内建模块
 */
import { ipcRenderer } from "electron"
import { IPC } from "../shared/constants"
import type { DesktopBridge, PickDirectoryOptions, PickFilesOptions, PickSaveOptions } from "../shared/types"

const bridge: DesktopBridge = {
  getPaths: () => ipcRenderer.invoke(IPC.getPaths),
  pickDirectory: (options?: PickDirectoryOptions) => ipcRenderer.invoke(IPC.pickDirectory, options),
  pickFiles: (options?: PickFilesOptions) => ipcRenderer.invoke(IPC.pickFiles, options),
  pickSavePath: (options?: PickSaveOptions) => ipcRenderer.invoke(IPC.pickSavePath, options),
  openPath: (target: string) => ipcRenderer.invoke(IPC.openPath, target),
}

// nodeIntegration 下页面本就有 require，这里再显式固化一次：
// 渲染产物是 ESM，模块作用域解析 `require` 依赖全局对象上的这个引用
;(globalThis as unknown as Record<string, unknown>).nodeRequire = require
;(globalThis as unknown as Record<string, unknown>).desktop = bridge