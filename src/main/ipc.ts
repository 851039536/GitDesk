/**
 * 主进程 IPC 注册
 *
 * 只暴露渲染进程确实需要、且主进程更安全的少数能力：
 * 路径解析、原生对话框、外链/目录打开。其余 Node 能力由渲染进程经
 * nodeIntegration 直接使用，与思源运行插件时的环境一致。
 */
import { app, dialog, ipcMain, shell } from "electron"
import { IPC } from "../shared/constants"
import type { AppInfo, PickDirectoryOptions, PickFilesOptions, PickSaveOptions } from "../shared/types"
import { getAppPaths } from "./paths"

/** 外链白名单：只允许这三种协议交给系统浏览器 */
const ALLOWED_PROTOCOLS = new Set(["http:", "https:", "mailto:"])

/** 注册全部 IPC 通道（只注册一次） */
export function registerIpcHandlers(): void {
  ipcMain.handle(IPC.getPaths, () => getAppPaths())

  ipcMain.handle(IPC.getInfo, (): AppInfo => {
    const paths = getAppPaths()
    return {
      name: app.getName(),
      version: app.getVersion(),
      electron: process.versions.electron,
      chrome: process.versions.chrome,
      node: process.versions.node,
      platform: process.platform,
      portable: paths.portable,
    }
  })

  ipcMain.on(IPC.quit, () => app.quit())

  ipcMain.handle(IPC.pickDirectory, async (_event, options?: PickDirectoryOptions) => {
    const result = await dialog.showOpenDialog({
      title: options?.title,
      defaultPath: options?.defaultPath,
      properties: ["openDirectory", "createDirectory"],
    })
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths[0]
  })

  ipcMain.handle(IPC.pickFiles, async (_event, options?: PickFilesOptions) => {
    const result = await dialog.showOpenDialog({
      title: options?.title,
      filters: options?.filters,
      properties: options?.multi === false ? ["openFile"] : ["openFile", "multiSelections"],
    })
    return result.canceled || result.filePaths.length === 0 ? null : result.filePaths
  })

  ipcMain.handle(IPC.pickSavePath, async (_event, options?: PickSaveOptions) => {
    const result = await dialog.showSaveDialog({
      title: options?.title,
      defaultPath: options?.defaultPath,
      filters: options?.filters,
    })
    return result.canceled || !result.filePath ? null : result.filePath
  })

  ipcMain.handle(IPC.openExternal, async (_event, url: string) => {
    if (typeof url !== "string" || url.length === 0) return false
    let parsed: URL
    try {
      parsed = new URL(url)
    } catch {
      return false
    }
    if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) return false
    await shell.openExternal(url)
    return true
  })

  ipcMain.handle(IPC.openPath, async (_event, target: string) => {
    if (typeof target !== "string" || target.length === 0) return "路径无效"
    return shell.openPath(target)
  })

  ipcMain.on(IPC.showItemInFolder, (_event, target: string) => {
    if (typeof target === "string" && target.length > 0) shell.showItemInFolder(target)
  })
}