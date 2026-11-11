/**
 * 应用数据目录解析
 *
 * 安装版使用 %APPDATA%\GitDesk；便携版必须让数据跟随 exe，
 * 因此优先读 electron-builder 注入的 PORTABLE_EXECUTABLE_DIR。
 */
import { mkdirSync } from "node:fs"
import { join } from "node:path"
import { app } from "electron"
import {
  DB_FILE_NAME,
  INDEX_DIR_NAME,
  PORTABLE_DATA_DIR_NAME,
  PORTABLE_DIR_ENV,
} from "../shared/constants"
import type { AppPaths } from "../shared/types"

let cachedPaths: AppPaths | null = null

/**
 * 解析数据根目录。
 * 必须在 app.whenReady() 之前调用一次，同时用于 app.setPath("userData")，
 * 否则 Chromium 缓存仍会写进 %APPDATA%。
 */
export function resolveDataRoot(): { dataRoot: string, portable: boolean } {
  const portableDir = process.env[PORTABLE_DIR_ENV]
  if (portableDir) {
    return { dataRoot: join(portableDir, PORTABLE_DATA_DIR_NAME), portable: true }
  }
  return { dataRoot: app.getPath("userData"), portable: false }
}

/** 获取完整的数据目录布局（进程内缓存） */
export function getAppPaths(): AppPaths {
  if (cachedPaths) return cachedPaths
  const { dataRoot, portable } = resolveDataRoot()
  cachedPaths = {
    dataRoot,
    storageDir: join(dataRoot, "storage"),
    settingsFile: join(dataRoot, "settings.json"),
    dbFile: join(dataRoot, DB_FILE_NAME),
    indexDir: join(dataRoot, INDEX_DIR_NAME),
    binDir: join(dataRoot, "bin"),
    backupDir: join(dataRoot, "backups"),
    logsDir: join(dataRoot, "logs"),
    portable,
  }
  return cachedPaths
}

/** 确保各数据子目录存在（幂等，only 建目录不写数据） */
export function ensureAppDirs(): AppPaths {
  const paths = getAppPaths()
  for (const dir of [paths.dataRoot, paths.storageDir, paths.indexDir, paths.binDir, paths.backupDir, paths.logsDir]) {
    mkdirSync(dir, { recursive: true })
  }
  return paths
}