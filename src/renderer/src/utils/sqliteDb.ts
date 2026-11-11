/**
 * SQLite 统一入口（兼容层）
 *
 * 业务代码从 `@/utils/sqliteDb` 导入 `openWithRetry` / `featureTables` / `PluginDatabase`，
 * 这里原样转出宿主适配实现，搬运过来的 managers 无需改 import。
 */
export {
  featureTables,
  getSqlite,
  isSqliteAvailable,
  openWithRetry,
  PluginDatabase,
  removeDatabaseFiles,
} from "@host/sqlite"
export type { OpenWithRetryOptions, SqliteDatabaseSync } from "@host/sqlite"