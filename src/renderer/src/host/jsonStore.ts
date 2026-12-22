/**
 * JSON 槽存储（插件 PluginStorage 的落盘层）
 *
 * 一个 key 一个文件：`<dataRoot>/storage/<key>.json`。
 * - 原子写：先写 `.tmp` 再 rename，避免半截文件
 * - 同文件写删串行：写入与删除按调用顺序落定，防止排队的旧写把已删文件恢复出来
 * - 读取如实报错：只有文件不存在算没有值，损坏或无权读取不能冒充“从未保存”
 */
import { getNodeModules } from "@/utils/nodeModules"
import { getStorageDir } from "./appPaths"

/** 同文件的写删队列；键用解析后的文件路径，避免两个原始键清洗成同一个文件名后并发 */
const fileQueues = new Map<string, Promise<void>>()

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

/** 读取 JSON 槽；只有文件不存在返回 null，读取或解析失败向上抛 */
export async function readJsonSlot<T>(key: string): Promise<T | null> {
  const node = getNodeModules()
  const file = resolveFile(key)
  if (!node || !file) {
    throw new Error(`读取本地存储失败：${key}（缺少本地文件能力）`)
  }
  try {
    const raw = await node.fs.promises.readFile(file, "utf8")
    if (!raw.trim()) throw new Error("文件内容为空")
    return JSON.parse(raw) as T
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT") return null
    console.error(`[storage] 读取失败 [${key}]:`, error)
    throw new Error(`读取本地存储失败：${key}`, { cause: error })
  }
}

/**
 * 把操作接到同一文件的队尾。
 * 前一项失败不能卡住后一项，但当前项自己的拒绝必须原样交给调用方。
 */
function enqueue<T>(file: string | null, task: () => Promise<T>): Promise<T> {
  if (!file) return task()
  const queueKey = file
  const previous = fileQueues.get(queueKey) ?? Promise.resolve()
  const run = previous.catch(() => undefined).then(task)
  const tail = run.then(() => undefined, () => undefined)
  fileQueues.set(queueKey, tail)
  void tail.then(() => {
    if (fileQueues.get(queueKey) === tail) fileQueues.delete(queueKey)
  })
  return run
}

/** 写入 JSON 槽（原子写 + 同文件写删串行）；失败向上抛 */
export function writeJsonSlot<T>(key: string, value: T): Promise<void> {
  const file = resolveFile(key)
  return enqueue(file, async () => {
    const node = getNodeModules()
    if (!node || !file) {
      throw new Error(`写入本地存储失败：${key}（缺少本地文件能力）`)
    }
    const { fs, path } = node
    const tmp = `${file}.tmp`
    try {
      await fs.promises.mkdir(path.dirname(file), { recursive: true })
      await fs.promises.writeFile(tmp, JSON.stringify(value), "utf8")
      await fs.promises.rename(tmp, file)
    } catch (error) {
      console.error(`[storage] 写入失败 [${key}]:`, error)
      try {
        await fs.promises.rm(tmp, { force: true })
      } catch {
        // 清理临时文件失败不掩盖原始错误
      }
      throw new Error(`写入本地存储失败：${key}`, { cause: error })
    }
  })
}

/** 删除 JSON 槽文件（排在它之前的写之后）；失败向上抛 */
export function removeJsonSlot(key: string): Promise<void> {
  const file = resolveFile(key)
  return enqueue(file, async () => {
    const node = getNodeModules()
    if (!node || !file) {
      throw new Error(`删除本地存储失败：${key}（缺少本地文件能力）`)
    }
    try {
      await node.fs.promises.rm(file, { force: true })
    } catch (error) {
      console.error(`[storage] 删除失败 [${key}]:`, error)
      throw new Error(`删除本地存储失败：${key}`, { cause: error })
    }
  })
}
