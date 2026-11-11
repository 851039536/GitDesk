/**
 * 应用设置
 *
 * 与插件时代的差异：不再有「插件设置面板 + 加密配置」两层，改为单一 settings.json。
 * 为了让 `utils/aiApi.getApiConfigFromPlugin` 零改动，字段名刻意沿用插件设置
 * （aiApiProvider / aiApiKeys / aiModel / aiCustomModel / aiCustomEndpoint / aiEnableThinking）。
 *
 * 敏感字段（AI Key）落盘前用 settingsCrypto 加密，内存中始终保持明文。
 */
import { decryptSetting, encryptSetting } from "@/utils/settingsCrypto"
import { getNodeModules } from "@/utils/nodeModules"
import { getAppPaths } from "./appPaths"
import type { AppLocale } from "./i18n"

export type ThemeMode = "system" | "light" | "dark"

export interface AppSettings {
  locale: AppLocale
  theme: ThemeMode
  /** git 可执行文件路径；留空表示走 PATH */
  gitPath: string
  /** java 可执行文件路径；留空表示自动探测 */
  javaPath: string
  aiApiProvider: string
  aiApiKey: string
  aiApiKeys: Record<string, string>
  aiModel: string
  aiCustomModel: string
  aiCustomEndpoint: string
  aiEnableThinking: boolean
}

/** 默认设置（与设置面板展示的初始状态一致） */
export const DEFAULT_SETTINGS: AppSettings = {
  locale: "zh_CN",
  theme: "system",
  gitPath: "",
  javaPath: "",
  aiApiProvider: "tongyi",
  aiApiKey: "",
  aiApiKeys: {},
  aiModel: "qwen-plus",
  aiCustomModel: "",
  aiCustomEndpoint: "",
  aiEnableThinking: false,
}

/** 落盘时需加密的字段 */
const SECRET_FIELDS = ["aiApiKey"] as const

let cache: AppSettings = { ...DEFAULT_SETTINGS }

/** 同步读取当前设置（AI 调用在同步路径上取配置） */
export function getSettings(): AppSettings {
  return cache
}

/** 从 settings.json 载入（无文件时使用默认值） */
export async function loadSettings(): Promise<AppSettings> {
  const node = getNodeModules()
  if (!node) return cache
  const file = getAppPaths().settingsFile
  try {
    const raw = await node.fs.promises.readFile(file, "utf8")
    const saved = JSON.parse(raw) as Partial<AppSettings>
    const merged: AppSettings = { ...DEFAULT_SETTINGS, ...saved }
    merged.aiApiKeys = { ...DEFAULT_SETTINGS.aiApiKeys, ...(saved.aiApiKeys ?? {}) }

    for (const field of SECRET_FIELDS) {
      merged[field] = await decryptSetting(merged[field] || "")
    }
    const decryptedKeys: Record<string, string> = {}
    for (const [provider, value] of Object.entries(merged.aiApiKeys)) {
      decryptedKeys[provider] = await decryptSetting(value || "")
    }
    merged.aiApiKeys = decryptedKeys

    cache = merged
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code
    if (code !== "ENOENT") console.error("[settings] 读取失败，使用默认值:", error)
  }
  return cache
}

/** 合并并持久化设置（敏感字段加密后写入） */
export async function saveSettings(patch: Partial<AppSettings>): Promise<boolean> {
  cache = {
    ...cache,
    ...patch,
    aiApiKeys: { ...cache.aiApiKeys, ...(patch.aiApiKeys ?? {}) },
  }

  const node = getNodeModules()
  if (!node) return false
  const { fs, path } = node
  const file = getAppPaths().settingsFile

  const onDisk: Record<string, unknown> = { ...cache }
  for (const field of SECRET_FIELDS) {
    onDisk[field] = await encryptSetting(cache[field] || "")
  }
  const encryptedKeys: Record<string, string> = {}
  for (const [provider, value] of Object.entries(cache.aiApiKeys)) {
    encryptedKeys[provider] = await encryptSetting(value || "")
  }
  onDisk.aiApiKeys = encryptedKeys

  const tmp = `${file}.tmp`
  try {
    await fs.promises.mkdir(path.dirname(file), { recursive: true })
    await fs.promises.writeFile(tmp, JSON.stringify(onDisk, null, 2), "utf8")
    await fs.promises.rename(tmp, file)
    return true
  } catch (error) {
    console.error("[settings] 保存失败:", error)
    return false
  }
}

/** 应用主题到文档根（system 交还给媒体查询） */
export function applyTheme(theme: ThemeMode = cache.theme): void {
  const root = document.documentElement
  if (theme === "dark" || theme === "light") {
    root.dataset.theme = theme
  } else {
    delete root.dataset.theme
  }
}