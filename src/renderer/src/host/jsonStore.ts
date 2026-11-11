/**
 * JSON 槽存储（插件 PluginStorage 的落盘层）
 *
 * 一个 key 一个文件：`<dataRoot>/storage/<key>.json`。
 * - 原子写：先写 `.tmp` 再 rename，避免半截文件
 * - 同 key 串行：并发写同一个 key 时排队，防止后写覆盖先写
 */
import { getNodeModules } from "@/utils/nodeModules"
import { getStorageDir } from "./appPaths"

/** 同 key 写队列 */
const writeQueues = new Map<string, Promise<unknown>>()

/** 把任意 key 收敛为安全文件名 */
function sanitizeKey(key: string): string {
  return key.replace(/[^a-zA-Z0-9._-]/g, "_")
}

/** 解析槽文件绝对路径 */
function resolveFile(key: string): string | null {
  const node = getNodeModules()
  if (!node) return null
  return node.path.join(getStorageDir(), `${sanitizeKey(key)}.json`)
}

/** 读取 JSON 槽；不存在或解析失败返回 null */
export async function readJsonSlot<T>(key: string): Promise<T | null> {
  const node = getNodeModules()
  const file = resolveFile(key)
  if (!node || !file) return null
  try {
    const raw = await node.fs.promises.readFile(file, "utf8")
    if (!raw.trim()) return null
    return JSON.parse(raw) as T
  } catch {
    return null
  }
}

/** 写入 JSON 槽（原子写 + 同 key 串行） */
export function writeJsonSlot<T>(key: string, value: T): Promise<boolean> {
  const previous = writeQueues.get(key) ?? Promise.resolve()
  const task = previous
    .catch(() => undefined)
    .then(async () => {
      const node = getNodeModules()
      const file = resolveFile(key)
      if (!node || !file) return false
      const { fs, path } = node
      const tmp = `${file}.tmp`
      try {
        await fs.promises.mkdir(path.dirname(file), { recursive: true })
        await fs.promises.writeFile(tmp, JSON.stringify(value), "utf8")
        await fs.promises.rename(tmp, file)
        return true
      } catch (error) {
        console.error(`[storage] 写入失败 [${key}]:`, error)
        try {
          await fs.promises.rm(tmp, { force: true })
        } catch {
          // 清理临时文件失败不掩盖原始错误
        }
        return false
      }
    })
  writeQueues.set(key, task)
  void task.finally(() => {
    if (writeQueues.get(key) === task) writeQueues.delete(key)
  })
  return task
}

/** 删除 JSON 槽文件 */
export async function removeJsonSlot(key: string): Promise<boolean> {
  const node = getNodeModules()
  const file = resolveFile(key)
  if (!node || !file) return false
  try {
    await node.fs.promises.rm(file, { force: true })
    return true
  } catch (error) {
    console.error(`[storage] 删除失败 [${key}]:`, error)
    return false
  }
}