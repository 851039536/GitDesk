/**
 * 应用数据目录（渲染进程侧）
 *
 * 路径由主进程解析后经 IPC 下发，启动时初始化一次；之后全应用同步读取，
 * 以便 SQLite 建库、JSON 槽落盘等场景可以直接拿绝对路径。
 */
import type { AppPaths } from "@shared/types"

let cachedPaths: AppPaths | null = null

/** 初始化（main.ts 在挂载应用前调用一次） */
export async function loadAppPaths(): Promise<AppPaths> {
  if (!cachedPaths) cachedPaths = await window.desktop.getPaths()
  return cachedPaths
}

/** 取已初始化的完整路径布局 */
export function getAppPaths(): AppPaths {
  if (!cachedPaths) throw new Error("应用路径尚未初始化：请先 await loadAppPaths()")
  return cachedPaths
}

/** 数据根目录 */
export function getDataRoot(): string {
  return getAppPaths().dataRoot
}

/** JSON 槽目录 */
export function getStorageDir(): string {
  return getAppPaths().storageDir
}

/** SQLite 库文件 */
export function getDbFile(): string {
  return getAppPaths().dbFile
}

/** 提交索引目录 */
export function getIndexDir(): string {
  return getAppPaths().indexDir
}

/** 外部二进制目录（bfg.jar 等） */
export function getBinDir(): string {
  return getAppPaths().binDir
}

/** 历史清理备份根目录 */
export function getBackupDir(): string {
  return getAppPaths().backupDir
}