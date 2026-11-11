/**
 * 主进程 / 预加载 / 渲染进程共享的类型
 */

/** 应用数据目录布局（由主进程解析后经 IPC 下发给渲染进程） */
export interface AppPaths {
  /** 数据根目录：安装版为 %APPDATA%\GitDesk，便携版为 <exe目录>\GitDeskData */
  dataRoot: string
  /** JSON 槽目录 */
  storageDir: string
  /** 设置文件路径 */
  settingsFile: string
  /** SQLite 库文件路径 */
  dbFile: string
  /** 提交索引目录 */
  indexDir: string
  /** 外部二进制（bfg.jar 等）存放目录 */
  binDir: string
  /** 历史清理备份目录 */
  backupDir: string
  /** 日志目录 */
  logsDir: string
  /** 是否以便携版方式运行 */
  portable: boolean
}

/** 目录选择对话框参数 */
export interface PickDirectoryOptions {
  title?: string
  defaultPath?: string
}

/** 保存文件对话框参数 */
export interface PickSaveOptions {
  title?: string
  defaultPath?: string
  filters?: Array<{ name: string, extensions: string[] }>
}

/** 文件选择对话框参数 */
export interface PickFilesOptions {
  title?: string
  filters?: Array<{ name: string, extensions: string[] }>
  multi?: boolean
}

/** 应用与运行时版本信息 */
export interface AppInfo {
  name: string
  version: string
  electron: string
  chrome: string
  node: string
  platform: string
  portable: boolean
}

/** 预加载脚本暴露给渲染进程的桥接接口 */
export interface DesktopBridge {
  getPaths: () => Promise<AppPaths>
  getInfo: () => Promise<AppInfo>
  quit: () => void
  pickDirectory: (options?: PickDirectoryOptions) => Promise<string | null>
  pickFiles: (options?: PickFilesOptions) => Promise<string[] | null>
  pickSavePath: (options?: PickSaveOptions) => Promise<string | null>
  openExternal: (url: string) => Promise<boolean>
  openPath: (target: string) => Promise<string>
  showItemInFolder: (target: string) => void
}