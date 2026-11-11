/**
 * P0 冒烟门禁
 *
 * 用隐藏窗口验证渲染进程真的拿到了本项目赖以生存的三项能力：
 * node:sqlite / git 子进程 / fs.watch。任一失败即退出码 1。
 * 这不是单元测试，而是换壳方案的前置可行性验证。
 */
const { app, BrowserWindow } = require("electron")

const CHECK_SOURCE = `(async () => {
  const out = {
    node: process.versions.node,
    electron: process.versions.electron,
    chrome: process.versions.chrome,
  }

  try {
    const sqlite = require("node:sqlite")
    const db = new sqlite.DatabaseSync(":memory:")
    db.exec("CREATE TABLE probe (v INTEGER)")
    db.exec("INSERT INTO probe VALUES (7)")
    const row = db.prepare("SELECT v FROM probe").get()
    db.close()
    out.sqlite = { ok: row && row.v === 7, detail: "select v=" + (row && row.v) }
  } catch (error) {
    out.sqlite = { ok: false, detail: String((error && error.message) || error) }
  }

  try {
    const cp = require("node:child_process")
    const version = await new Promise((resolve, reject) => {
      cp.execFile("git", ["--version"], { timeout: 5000 }, (error, stdout) => {
        if (error) reject(error)
        else resolve(String(stdout).trim())
      })
    })
    out.git = { ok: /^git version/.test(version), detail: version }
  } catch (error) {
    out.git = { ok: false, detail: String((error && error.message) || error) }
  }

  try {
    const fs = require("node:fs")
    const os = require("node:os")
    const path = require("node:path")
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gitdesk-smoke-"))
    const changed = await new Promise((resolve) => {
      const watcher = fs.watch(dir, () => { watcher.close(); resolve(true) })
      setTimeout(() => { watcher.close(); resolve(false) }, 2000)
      fs.writeFileSync(path.join(dir, "probe.txt"), "probe")
    })
    fs.rmSync(dir, { recursive: true, force: true })
    out.watch = { ok: changed, detail: changed ? "收到变更事件" : "2 秒内未收到事件" }
  } catch (error) {
    out.watch = { ok: false, detail: String((error && error.message) || error) }
  }

  return out
})()`

const TIMEOUT_MS = 30000

app.disableHardwareAcceleration()

const timer = setTimeout(() => {
  console.error("[smoke] 超时，未能在 30 秒内完成自检")
  app.exit(1)
}, TIMEOUT_MS)

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    show: false,
    webPreferences: { nodeIntegration: true, contextIsolation: false, sandbox: false },
  })

  try {
    await win.loadURL("data:text/html,<html><body>smoke</body></html>")
    const result = await win.webContents.executeJavaScript(CHECK_SOURCE, true)
    const ok = Boolean(result.sqlite?.ok && result.git?.ok && result.watch?.ok)
    console.log("[smoke] 渲染进程能力自检")
    console.log(JSON.stringify(result, null, 2))
    clearTimeout(timer)
    app.exit(ok ? 0 : 1)
  } catch (error) {
    console.error("[smoke] 自检异常:", error)
    clearTimeout(timer)
    app.exit(1)
  }
})