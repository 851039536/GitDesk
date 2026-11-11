/**
 * 主进程与渲染进程共享的常量
 */

/** 应用名（用于窗口标题、日志前缀） */
export const APP_NAME = "GitDesk"

/** 便携版数据目录名（放在 exe 同级） */
export const PORTABLE_DATA_DIR_NAME = "GitDeskData"

/** electron-builder 便携版注入的环境变量，值为 exe 所在目录 */
export const PORTABLE_DIR_ENV = "PORTABLE_EXECUTABLE_DIR"

/** 本地数据库文件名 */
export const DB_FILE_NAME = "gitdesk.db"

/** 提交索引目录名 */
export const INDEX_DIR_NAME = "git-push-index"

/** 各 IPC 通道名 */
export const IPC = {
  getPaths: "app:get-paths",
  getInfo: "app:get-info",
  quit: "app:quit",
  pickDirectory: "dialog:pick-directory",
  pickFiles: "dialog:pick-files",
  pickSavePath: "dialog:pick-save-path",
  openExternal: "shell:open-external",
  openPath: "shell:open-path",
  showItemInFolder: "shell:show-item-in-folder",
} as const