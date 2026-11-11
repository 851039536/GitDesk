/**
 * SQLite 访问层（宿主适配）
 *
 * 只保留原 `sqliteDb` 的通用部分：单库连接、事务、user_version、一致性快照。
 * 删掉了所有为「思源同步会 rename 库文件」而存在的机制（空闲释放句柄、
 * installSqliteSyncGuard、同步窗口等待）—— GitDesk 独立运行，没有同步引擎。
 *
 * 库文件固定在 `<dataRoot>/gitdesk.db`，表名沿用 `gp_*` 前缀。
 */
import { getNodeFsPathOs } from "@/utils/nodeModules"
import { getDbFile } from "./appPaths"
import { requireNode } from "./node"

/** 最小语句接口（仅声明本项目用到的方法） */
interface SqliteStatement {
  all: (...params: unknown[]) => unknown[]
  get: (...params: unknown[]) => unknown
  run: (...params: unknown[]) => { changes: number | bigint, lastInsertRowid: number | bigint }
}

/** 最小 DatabaseSync 接口 */
export interface SqliteDatabaseSync {
  close: () => void
  exec: (sql: string) => void
  prepare: (sql: string) => SqliteStatement
}

interface SqliteModule {
  DatabaseSync: new (path: string, options?: { readOnly?: boolean }) => SqliteDatabaseSync
  /** ⚠️ node:sqlite 的在线备份是异步的：必须 await，否则读到 0 字节文件 */
  backup: (sourceDb: SqliteDatabaseSync, destPath: string) => Promise<void>
}

/** 延迟加载 node:sqlite；不可用时返回 null */
export function getSqlite(): SqliteModule | null {
  try {
    const mod = requireNode<Partial<SqliteModule>>("node:sqlite")
    if (typeof mod.DatabaseSync !== "function") return null
    return mod as SqliteModule
  } catch {
    return null
  }
}

/** SQLite 是否可用 */
export function isSqliteAvailable(): boolean {
  return getSqlite() !== null
}

/** 打开连接并应用统一 PRAGMA */
function createHandle(sqlite: SqliteModule, dbPath: string): SqliteDatabaseSync {
  const db = new sqlite.DatabaseSync(dbPath)
  try {
    db.exec("PRAGMA journal_mode=WAL")
    db.exec("PRAGMA foreign_keys=ON")
    db.exec("PRAGMA busy_timeout=5000")
    return db
  } catch (error) {
    try {
      db.close()
    } catch {
      // 关闭失败不掩盖原始异常
    }
    throw error
  }
}

/** 数据库会话：一个实例对应一个常驻连接 */
export class PluginDatabase {
  private readonly sqlite: SqliteModule
  private readonly handle: SqliteDatabaseSync
  private readonly dbPath: string
  private closed = false

  constructor(sqlite: SqliteModule, handle: SqliteDatabaseSync, dbPath: string) {
    this.sqlite = sqlite
    this.handle = handle
    this.dbPath = dbPath
  }

  /** 库文件绝对路径 */
  getPath(): string {
    return this.dbPath
  }

  private acquire(): SqliteDatabaseSync {
    if (this.closed) throw new Error("[sqlite] 数据库已关闭")
    return this.handle
  }

  /** 执行不返回结果的 SQL */
  exec(sql: string): void {
    this.acquire().exec(sql)
  }

  /** 查询多行 */
  all<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T[] {
    return this.acquire().prepare(sql).all(...params) as T[]
  }

  /** 查询单行 */
  get<T = Record<string, unknown>>(sql: string, ...params: unknown[]): T | undefined {
    return this.acquire().prepare(sql).get(...params) as T | undefined
  }

  /** 执行写入，返回受影响行数 */
  run(sql: string, ...params: unknown[]): number {
    const result = this.acquire().prepare(sql).run(...params)
    return Number(result.changes)
  }

  /** 在事务中执行（异常自动回滚，不要嵌套） */
  withTransaction<T>(fn: () => T): T {
    const db = this.acquire()
    db.exec("BEGIN")
    try {
      const result = fn()
      db.exec("COMMIT")
      return result
    } catch (error) {
      try {
        db.exec("ROLLBACK")
      } catch {
        // 回滚失败不掩盖原始异常
      }
      throw error
    }
  }

  /** 读取结构版本号 */
  getUserVersion(): number {
    const row = this.acquire().prepare("PRAGMA user_version").get() as { user_version?: number } | undefined
    return Number(row?.user_version ?? 0)
  }

  /** 写入结构版本号（值来自代码常量，非外部输入） */
  setUserVersion(version: number): void {
    this.acquire().exec(`PRAGMA user_version=${Math.max(0, Math.floor(version))}`)
  }

  /** 产出单文件一致性快照（备份必须走这里，不能直接复制 .db） */
  async snapshotTo(destPath: string): Promise<void> {
    try {
      await this.sqlite.backup(this.acquire(), destPath)
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      throw new Error(`[sqlite] 生成快照失败 [${destPath}]: ${reason}`)
    }
  }

  /** 把 WAL 并回主库并截断（仅在确定无并发写时使用） */
  checkpoint(): void {
    this.acquire().exec("PRAGMA wal_checkpoint(TRUNCATE)")
  }

  /** 永久关闭（幂等） */
  close(): void {
    if (this.closed) return
    this.closed = true
    try {
      this.handle.close()
    } catch (error) {
      console.error("[sqlite] 关闭数据库失败:", error)
    }
  }
}

/** 打开库并执行建表回调；失败返回 null */
export interface OpenWithRetryOptions {
  logTag: string
  maxAttempts?: number
  baseDelayMs?: number
}

/**
 * 打开数据库并建表。
 *
 * 与原实现的差异：路径来自应用数据目录，不存在「工作区尚未就绪」，
 * 因此只保留极少量重试（文件被杀毒软件短暂占用等瞬时错误）。
 */
export async function openWithRetry(
  _plugin: unknown,
  migrateFn: (db: PluginDatabase) => void,
  options: OpenWithRetryOptions,
): Promise<PluginDatabase | null> {
  const { logTag, maxAttempts = 3, baseDelayMs = 300 } = options
  const sqlite = getSqlite()
  if (!sqlite) {
    console.error(`${logTag} 当前环境不支持 node:sqlite，该功能不可用。`)
    return null
  }
  const node = getNodeFsPathOs()
  if (!node) {
    console.error(`${logTag} 当前环境无 Node 文件系统能力，该功能不可用。`)
    return null
  }

  const dbPath = getDbFile()
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      node.fs.mkdirSync(node.path.dirname(dbPath), { recursive: true })
      const db = new PluginDatabase(sqlite, createHandle(sqlite, dbPath), dbPath)
      try {
        migrateFn(db)
      } catch (error) {
        console.error(`${logTag} 数据库初始化（建表/播种）失败:`, error)
        db.close()
        return null
      }
      console.info(`${logTag} SQLite 已启用: ${db.getPath()}`)
      return db
    } catch (error) {
      if (attempt < maxAttempts) {
        await new Promise<void>((resolve) => setTimeout(resolve, baseDelayMs * attempt))
        continue
      }
      console.error(`${logTag} 数据库打开失败:`, error)
    }
  }
  return null
}

/**
 * 功能表命名空间：`<prefix>_<entity>`。
 * 与原实现保持一致，消费方（如 LineStatsStore 的 `gp_project_stats`）无需改动。
 */
export function featureTables<P extends string, E extends string>(
  prefix: P,
  entities: readonly E[],
): Record<E, string> {
  const out = {} as Record<E, string>
  for (const entity of entities) {
    out[entity] = `${prefix}_${entity}`
  }
  return out
}

/** 删除主库 + wal + shm */
export function removeDatabaseFiles(dbPath: string): void {
  const node = getNodeFsPathOs()
  if (!node) return
  for (const suffix of ["", "-wal", "-shm"]) {
    try {
      node.fs.rmSync(dbPath + suffix, { force: true })
    } catch {
      // 文件可能被占用，忽略
    }
  }
}