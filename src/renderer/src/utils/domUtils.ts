/**
 * 通用 DOM 操作工具函数
 *
 * 消除各功能模块中重复的剪贴板、下载、样式注入等 DOM 操作模式。
 */
import { getElectronModules } from "./nodeModules"

/**
 * 降级复制到剪贴板（当 navigator.clipboard 不可用时）
 * @returns 是否复制成功
 */
export function fallbackCopyToClipboard(text: string): boolean {
  const textarea = document.createElement("textarea")
  textarea.value = text
  textarea.style.cssText = "position:fixed;left:-9999px;opacity:0;"
  document.body.appendChild(textarea)
  textarea.select()
  try {
    // execCommand 在部分浏览器不抛异常而是返回 false 表示失败，须回传其结果
    return document.execCommand("copy")
  } catch {
    return false
  } finally {
    textarea.remove()
  }
}

/**
 * 复制文本到剪贴板（优先使用 Clipboard API，失败时降级）
 * @returns 是否复制成功
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
    return fallbackCopyToClipboard(text)
  } catch {
    return fallbackCopyToClipboard(text)
  }
}

/**
 * 触发浏览器文件下载
 * @param url 文件 URL（data: URL 或远程 URL；object URL 请用 triggerBlobDownload）
 * @param filename 下载文件名
 */
export function triggerDownload(url: string, filename: string): void {
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  // 仅移除锚点；URL 生命周期由调用方负责（object URL 的 revoke 交给 triggerBlobDownload）
  setTimeout(() => {
    a.remove()
  }, 100)
}

/**
 * 触发 Blob 文件下载
 * @param blob 文件 Blob 数据
 * @param filename 下载文件名
 */
export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  triggerDownload(url, filename)
  // 由创建者负责回收 object URL，避免越权 revoke 调用方传入的其他 URL
  setTimeout(() => {
    URL.revokeObjectURL(url)
  }, 100)
}

/**
 * 在系统浏览器打开 http(s) 链接（Electron 走 shell.openExternal，降级 window.open）。
 * 收敛各 feature 中重复的「shell.openExternal + window.open 兜底」写法。
 * @param url 仅接受 http/https，其余协议直接忽略
 */
export async function openExternalUrl(url: string): Promise<void> {
  if (!/^https?:\/\//i.test(url)) return
  const shell = getElectronModules()?.shell
  if (shell?.openExternal) {
    try {
      await shell.openExternal(url)
      return
    } catch {
      // 打开失败时降级到 window.open
    }
  }
  window.open(url, "_blank", "noopener,noreferrer")
}
