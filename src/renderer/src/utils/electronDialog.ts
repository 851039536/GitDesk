/**
 * 原生对话框与外壳操作（宿主适配）
 *
 * 原实现依赖 @electron/remote；GitDesk 没有该模块，统一改走 preload 暴露的
 * `window.desktop`（IPC 到主进程 dialog / shell）。导出签名与调用方保持一致。
 */
import { getNodeModules } from "@/utils/nodeModules"

/** 保存对话框的文件类型过滤 */
export interface SaveDialogFilter {
  name: string
  extensions: string[]
}

/** 选择目录（取消返回 null） */
export async function pickDirectory(title: string): Promise<string | null> {
  try {
    return await window.desktop.pickDirectory({ title })
  } catch (error) {
    console.error("[dialog] 选择目录失败:", error)
    return null
  }
}

/** 选择文件（取消返回 null；`multi=false` 时单选，用于「导入配置文件」这类单文件场景） */
export async function pickFiles(
  title: string,
  filters?: SaveDialogFilter[],
  multi = true,
): Promise<string[] | null> {
  try {
    return await window.desktop.pickFiles({ title, filters, multi })
  } catch (error) {
    console.error("[dialog] 选择文件失败:", error)
    return null
  }
}

/** 选择保存路径（取消返回 null） */
export async function pickSavePath(
  title: string,
  defaultFileName: string,
  filters?: SaveDialogFilter[],
): Promise<string | null> {
  try {
    return await window.desktop.pickSavePath({ title, defaultPath: defaultFileName, filters })
  } catch (error) {
    console.error("[dialog] 选择保存路径失败:", error)
    return null
  }
}

/**
 * 用系统默认程序打开路径（文件用默认应用、目录用文件管理器）。
 * 先校验存在性，避免把「路径不存在」误报成别的失败原因。
 */
export async function openPathInShell(targetPath: string): Promise<boolean> {
  const node = getNodeModules()
  if (node) {
    try {
      await node.fs.promises.access(targetPath)
    } catch {
      return false
    }
  }
  try {
    // shell.openPath 约定：成功返回空串，失败返回错误描述
    const error = await window.desktop.openPath(targetPath)
    return !error
  } catch (error) {
    console.error("[shell] 打开路径失败:", error)
    return false
  }
}

/** 在文件管理器中打开指定文件夹 */
export function openFolderInExplorer(folderPath: string): Promise<boolean> {
  return openPathInShell(folderPath)
}