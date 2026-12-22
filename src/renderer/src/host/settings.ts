/**
 * 应用设置
 *
 * 与插件时代的差异：不再有「插件设置面板 + 加密配置」两层，改为单一 settings.json。
 * 为了让 `utils/aiApi.getApiConfigFromPlugin` 零改动，字段名刻意沿用插件设置
 * （aiApiProvider / aiApiKeys / aiModel / aiCustomModel / aiCustomEndpoint / aiEnableThinking）。
 *
 * 敏感字段（AI Key）落盘前用 settingsCrypto 加密，内存中始终保持明文。
 */
import { decryptSettingStrict, encryptSettingStrict } from "@/utils/settingsCrypto"
import { getNodeModules } from "@/utils/nodeModules"
import { getAppPaths } from "./appPaths"

export type ThemeMode = "system" | "light" | "dark"

export interface AppSettings {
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

function cloneDefaults(): AppSettings {
  return {
    ...DEFAULT_SETTINGS,
    aiApiKeys: { ...DEFAULT_SETTINGS.aiApiKeys },
  }
}

let cache: AppSettings = cloneDefaults()
/** 是否已从磁盘读到一份可继续修改的设置；读取失败后不允许保存默认缓存 */
let loadedFromDisk = false
/** 单文件保存队列：补丁在轮到自己时再合并，不能拿发起保存时的旧快照覆盖前一次结果 */
let saveQueue: Promise<void> = Promise.resolve()

/** 同步读取当前设置（AI 调用在同步路径上取配置） */
export function getSettings(): AppSettings {
  return cache
}

/** 从 settings.json 载入（无文件时使用默认值） */
export async function loadSettings(): Promise<AppSettings> {
  // 已有保存排队时先等它落定再读，避免读完旧文件又把刚提交的新设置在内存里覆盖回去。
  await saveQueue.catch(() => undefined)
  return readSettingsFromDisk()
}

async function readSettingsFromDisk(): Promise<AppSettings> {
  const node = getNodeModules()
  if (!node) return cache
  const file = getAppPaths().settingsFile
  try {
    const raw = await node.fs.promises.readFile(file, "utf8")
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("设置文件顶层不是对象")
    }
    const saved = parsed as Partial<AppSettings>
    const rawKeys: unknown = saved.aiApiKeys
    if (rawKeys !== undefined && (!rawKeys || typeof rawKeys !== "object" || Array.isArray(rawKeys))) {
      throw new Error("AI 密钥配置不是对象")
    }
    const merged: AppSettings = { ...cloneDefaults(), ...saved }
    merged.aiApiKeys = { ...(rawKeys as Record<string, string> | undefined) }

    for (const field of SECRET_FIELDS) {
      if (typeof merged[field] !== "string") throw new Error(`${field} 不是字符串`)
      merged[field] = await decryptSettingStrict(merged[field] || "")
    }
    const decryptedKeys: Record<string, string> = {}
    for (const [provider, value] of Object.entries(merged.aiApiKeys)) {
      if (typeof value !== "string") throw new Error("AI 密钥不是字符串")
      decryptedKeys[provider] = await decryptSettingStrict(value || "")
    }
    merged.aiApiKeys = decryptedKeys

    cache = merged
    loadedFromDisk = true
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code
    if (code === "ENOENT") {
      cache = cloneDefaults()
      loadedFromDisk = true
      return cache
    }
    loadedFromDisk = false
    console.error("[settings] 读取失败:", error)
    throw new Error("[settings] 读取设置失败，原文件未改动", { cause: error })
  }
  return cache
}

/** 合并并持久化设置（敏感字段严格加密）；失败时不提交内存设置 */
export function saveSettings(patch: Partial<AppSettings>): Promise<boolean> {
  const run = saveQueue.catch(() => undefined).then(() => persistSettings(patch))
  saveQueue = run.then(() => undefined, () => undefined)
  return run
}

async function persistSettings(patch: Partial<AppSettings>): Promise<boolean> {
  const node = getNodeModules()
  if (!node) return false
  const { fs, path } = node
  const file = getAppPaths().settingsFile

  const tmp = `${file}.tmp`
  try {
    // 首次保存前也必须先证明读得动旧文件，不能拿默认缓存覆盖损坏或暂时读不到的数据。
    if (!loadedFromDisk) await readSettingsFromDisk()
    const next: AppSettings = {
      ...cache,
      ...patch,
      aiApiKeys: { ...cache.aiApiKeys, ...(patch.aiApiKeys ?? {}) },
    }

    const onDisk: Record<string, unknown> = { ...next }
    for (const field of SECRET_FIELDS) {
      onDisk[field] = await encryptSettingStrict(next[field] || "")
    }
    const encryptedKeys: Record<string, string> = {}
    for (const [provider, value] of Object.entries(next.aiApiKeys)) {
      encryptedKeys[provider] = await encryptSettingStrict(value || "")
    }
    onDisk.aiApiKeys = encryptedKeys

    await fs.promises.mkdir(path.dirname(file), { recursive: true })
    await fs.promises.writeFile(tmp, JSON.stringify(onDisk, null, 2), "utf8")
    await fs.promises.rename(tmp, file)
    // 只有正式文件已经替换成功，后续读取与保存才能看到这次补丁。
    cache = next
    return true
  } catch (error) {
    console.error("[settings] 保存失败:", error)
    try {
      await fs.promises.rm(tmp, { force: true })
    } catch {
      // 清理临时文件失败不掩盖原始保存错误
    }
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
