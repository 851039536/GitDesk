/**
 * 主进程入口
 *
 * 单实例 + 单窗口。渲染进程需要 Node 能力（git 子进程、fs.watch、node:sqlite），
 * 因此开启 nodeIntegration 并关闭 contextIsolation —— 这是对「只加载本地内容」前提的
 * 有意取舍，配套的安全兜底见 createMainWindow 里的导航/弹窗拦截。
 */
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import { BrowserWindow, Menu, app, nativeTheme, session, shell } from "electron"
import { APP_NAME } from "../shared/constants"
import { registerIpcHandlers } from "./ipc"
import { IT_SCENARIO } from "./it-scenario"
import { ensureAppDirs, resolveDataRoot } from "./paths"

/** 生产环境的 CSP：禁用远程脚本，允许内联样式（Vue scoped 样式运行时注入）与 https 外连（AI 请求） */
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self' https:",
  "media-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join("; ")

// 便携版：数据目录必须跟随 exe，且要在 ready 之前改掉 userData
const { dataRoot } = resolveDataRoot()
app.setPath("userData", dataRoot)

let mainWindow: BrowserWindow | null = null

/** 自动化自检模式：窗口不显示，读取渲染进程自检结果后直接退出 */
const SMOKE_MODE = process.env.GITDESK_SMOKE === "1" || process.argv.includes("--smoke")
/** 集成门禁模式：窗口不显示，用临时仓库跑核心 Git 链路 */
const IT_MODE = process.env.GITDESK_IT === "1" || process.argv.includes("--it")
/** UI 探针模式：自动打开示例弹窗并回传 computed style（诊断空白/透明） */
const UI_PROBE_MODE = process.env.GITDESK_UI_PROBE === "1" || process.argv.includes("--ui-probe")
/** 门禁模式都不需要显示窗口 */
const HEADLESS_MODE = SMOKE_MODE || IT_MODE || UI_PROBE_MODE

/**
 * 整页缩放系数。
 *
 * 面板正文是 12px / 紧凑行高的一套密度，100% 下在 1360 宽的窗口里偏小，
 * 高分屏上更明显。整页缩放比逐个调 SCSS 字号稳妥：文字、图标、间距、图表
 * 一起等比放大，不会因为漏改某个组件而错位。
 *
 * 1.1 = 内容放大 10%，代价是可视区少掉约 10% 的行数（窗口尺寸不变的前提下）。
 * 调这个值不用改代码：GITDESK_ZOOM=1.15 pnpm dev 即可试。
 */
const ZOOM_FACTOR = Number(process.env.GITDESK_ZOOM) || 1.1

/** 窗口最小尺寸按 100% 缩放标定，放大后可用 CSS 像素会等比缩水，这里乘回去保住原下限 */
const MIN_WIDTH = Math.round(960 * ZOOM_FACTOR)
const MIN_HEIGHT = Math.round(620 * ZOOM_FACTOR)

/**
 * 移除 Electron 默认应用菜单（文件 / 编辑 / 视图 / 窗口 / 帮助）。
 *
 * 应用自带完整 UI，默认菜单里的项（新建窗口、页面缩放、切换全屏…）几乎都用不上，
 * 留着只白占一行标题栏。Windows 下传 null 会连菜单栏一起不渲染。
 * 副作用是菜单加速键一并失效——F12 / Ctrl+Shift+I 原挂在「切换开发者工具」上，
 * 所以开发态另补快捷键（见 registerDevShortcuts），打包后不再注册。
 */
function installApplicationMenu(): void {
  Menu.setApplicationMenu(null)
}

/** 开发态快捷键：菜单移除后 F12 / Ctrl+Shift+I / Ctrl+R 需要自己接回来 */
function registerDevShortcuts(window: BrowserWindow): void {
  if (app.isPackaged) return
  window.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return
    const key = input.key.toLowerCase()
    if (key === "f12" || (input.control && input.shift && key === "i")) {
      event.preventDefault()
      window.webContents.toggleDevTools()
      return
    }
    if (input.control && !input.shift && key === "r") {
      event.preventDefault()
      window.webContents.reload()
    }
  })
}

/** 创建主窗口 */
function createMainWindow(): BrowserWindow {
  const window = new BrowserWindow({
    width: 1360,
    height: 900,
    minWidth: MIN_WIDTH,
    minHeight: MIN_HEIGHT,
    show: false,
    title: APP_NAME,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#1e1e1e" : "#ffffff",
    webPreferences: {
      preload: join(__dirname, "../preload/index.js"),
      // 在首次绘制前生效，避免窗口先按 100% 渲染再跳一下
      zoomFactor: ZOOM_FACTOR,
      nodeIntegration: true,
      contextIsolation: false,
      sandbox: false,
      webviewTag: false,
      spellcheck: false,
    },
  })

  window.once("ready-to-show", () => {
    // 探针默认隐藏窗口；设 GITDESK_UI_PROBE_SHOW=1 可让窗口真正显示，
    // 用于区分「锚点渲染问题」与「隐藏窗口不跑 rAF/过渡」的假象
    const showAnyway = UI_PROBE_MODE && process.env.GITDESK_UI_PROBE_SHOW === "1"
    if (!HEADLESS_MODE || showAnyway) window.show()
  })

  // 门禁模式下把渲染进程的错误日志透出到终端，否则失败只剩一个 ok:false
  if (HEADLESS_MODE) {
    window.webContents.on("console-message" as never, (...args: unknown[]) => {
      const first = args[0] as { level?: string | number, message?: string } | undefined
      const legacyLevel = args[1] as number | undefined
      const legacyMessage = args[2] as string | undefined
      const level = first && typeof first === "object" ? first.level : legacyLevel
      const message = first && typeof first === "object" ? first.message : legacyMessage
      const isError = level === "error" || level === 3
      if (isError) console.error("[renderer]", message)
    })
  }

  // 只允许停留在本地页面：任何页内跳转或新窗口一律拦截，外链交给系统浏览器
  window.webContents.on("will-navigate", (event, url) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl && url.startsWith(devUrl)) return
    if (url.startsWith(pathToFileURL(join(__dirname, "../renderer")).href)) return
    event.preventDefault()
    if (/^https?:/i.test(url)) void shell.openExternal(url)
  })
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) void shell.openExternal(url)
    return { action: "deny" }
  })

  window.on("closed", () => {
    mainWindow = null
  })

  registerDevShortcuts(window)

  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) {
    void window.loadURL(devUrl)
  } else if (UI_PROBE_MODE) {
    void window.loadFile(join(__dirname, "../renderer/index.html"), { query: { ui: "probe" } })
  } else {
    void window.loadFile(join(__dirname, "../renderer/index.html"))
  }
  return window
}

/**
 * 自检门禁：轮询渲染进程写在 window.__gitdeskSelfCheck 的结果。
 * 覆盖「preload 桥接 + Node 能力 + 打包后 require 可用性」整条链路。
 */
async function runSmokeGate(window: BrowserWindow): Promise<void> {
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    const raw = await window.webContents
      .executeJavaScript("window.__gitdeskSelfCheck ? JSON.stringify(window.__gitdeskSelfCheck) : null")
      .catch(() => null)
    if (typeof raw === "string" && raw.length > 0) {
      const summary = JSON.parse(raw) as { ok?: boolean }
      console.log("[smoke] 渲染进程自检")
      console.log(JSON.stringify(summary, null, 2))
      app.exit(summary.ok ? 0 : 1)
      return
    }
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  console.error("[smoke] 30 秒内未拿到自检结果")
  app.exit(1)
}

/** 集成门禁：等 manager 就绪后在渲染进程跑真实仓库链路，汇总结果后退出 */
async function runIntegrationGate(window: BrowserWindow): Promise<void> {
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    const ready = await window.webContents
      .executeJavaScript("Boolean(window.__gitDeskManager)")
      .catch(() => false)
    if (ready) break
    await new Promise(resolve => setTimeout(resolve, 500))
  }

  try {
    const result = await window.webContents.executeJavaScript(IT_SCENARIO, true)
    console.log("[it] 核心链路")
    console.log(JSON.stringify(result, null, 2))
    app.exit(result?.ok ? 0 : 1)
  } catch (error) {
    console.error("[it] 执行异常:", error)
    app.exit(1)
  }
}

/** UI 探针：等渲染进程回传关键节点样式后打印退出 */
async function runUiProbeGate(window: BrowserWindow): Promise<void> {
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    const raw = await window.webContents
      .executeJavaScript("window.__uiProbe ? JSON.stringify(window.__uiProbe) : null")
      .catch(() => null)
    if (typeof raw === "string" && raw.length > 0) {
      console.log("[uiprobe]")
      console.log(JSON.stringify(JSON.parse(raw), null, 2))
      app.exit(0)
      return
    }
    await new Promise(resolve => setTimeout(resolve, 300))
  }
  console.error("[uiprobe] 30 秒内未拿到探针结果")
  app.exit(1)
}

/** 打包后注入 CSP（开发环境交给 Vite dev server，避免 HMR 被拦） */
function applyContentSecurityPolicy(): void {
  if (!app.isPackaged) return
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [CONTENT_SECURITY_POLICY],
      },
    })
  })
}

const hasSingleInstanceLock = app.requestSingleInstanceLock()

if (!hasSingleInstanceLock) {
  app.quit()
} else {
  app.on("second-instance", () => {
    if (!mainWindow) return
    if (mainWindow.isMinimized()) mainWindow.restore()
    mainWindow.focus()
  })

  app.whenReady().then(() => {
    ensureAppDirs()
    installApplicationMenu()
    registerIpcHandlers()
    applyContentSecurityPolicy()
    mainWindow = createMainWindow()
    if (SMOKE_MODE) void runSmokeGate(mainWindow)
    else if (IT_MODE) void runIntegrationGate(mainWindow)
    else if (UI_PROBE_MODE) void runUiProbeGate(mainWindow)

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) mainWindow = createMainWindow()
    })
  })

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit()
  })
}