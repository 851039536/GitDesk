#!/usr/bin/env node
/**
 * UI 探针：启动 GitDesk（读 `out/`），用 Chrome DevTools Protocol 在渲染进程里执行一段 JS 并打印结果。
 *
 * 为什么存在：界面「没反应 / 看不到 / 位置不对」这类问题，靠读代码猜最费时间。今天那次
 * 「提交日志悬停不出行数」的实际原因是气泡 `position: fixed` 被行上的 `content-visibility: auto`
 * 建立成包含块、坐标整体偏移到视口外 —— 只有把元素的 classList / rect / opacity / 父节点
 * 读出来才看得见。所以把「启动应用 + 连 CDP + 执行表达式」固化成一个只读工具。
 *
 * 只读约定：本脚本只执行你给的表达式，不点击业务按钮、不写业务数据；探针结束后关掉它自己
 * 启动的应用（`--keep` 时不关）。不要在表达式里做写操作（提交 / 暂存 / 删除）。
 *
 * 用法：
 *   node scripts/ui-probe.mjs "document.querySelectorAll('.gp-card').length"
 *   node scripts/ui-probe.mjs --file probe.js            # 表达式写在文件里（避免 PowerShell 引号地狱）
 *   node scripts/ui-probe.mjs --hover ".bcl-entry" --wait 700 "document.querySelector('.si-tooltip')?.className"
 *   node scripts/ui-probe.mjs --keep "..."               # 保留窗口，便于连续探测（记得自己关）
 *   node scripts/ui-probe.mjs --attach 9333 "..."        # 连已在跑的实例（不启动新应用）
 *   node scripts/ui-probe.mjs --wait-for .gp-card "..."  # 等某选择器出现（首屏数据是异步加载的）
 *
 * 判读口径（读出来之后怎么下结论）：
 *   - rect 与 inline 的 top/left 不一致 → 祖先给 position: fixed 建立了包含块
 *     （transform / filter / contain / content-visibility / will-change），浮层要 Teleport 到 body；
 *   - opacity: 0 且带着 `*-enter-from` → 过渡没走完：窗口被遮挡时 rAF 被节流（先看 visibilityState）；
 *   - 元素根本不存在 → 组件没挂载 / v-if 条件不满足 / 数据没来（再查上层状态）；
 *   - 元素存在但 rect 宽高为 0 → 被裁剪或未布局（查祖先 overflow / content-visibility / display）。
 */
import { execFileSync, spawn } from "node:child_process"
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const OUT_ENTRY = join(REPO_ROOT, "out", "main", "index.js")
const RENDERER_HTML = join(REPO_ROOT, "out", "renderer", "index.html")
const SRC_ROOT = join(REPO_ROOT, "src")

/** 默认调试端口（与手动 `electron . --remote-debugging-port=9333` 一致） */
const DEFAULT_PORT = 9333
/** 等待应用开窗 + 首屏渲染的上限：冷启动实测 3~6s，给足余量 */
const READY_TIMEOUT_MS = 60_000

function parseArgs(argv) {
  const opts = {
    port: DEFAULT_PORT,
    keep: false,
    attach: false,
    hover: "",
    wait: 400,
    file: "",
    waitFor: "",
    expression: "",
  }
  const rest = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === "--keep") opts.keep = true
    else if (arg === "--attach") opts.attach = true
    else if (arg === "--port") opts.port = Number(argv[++i]) || DEFAULT_PORT
    else if (arg === "--hover") opts.hover = argv[++i] || ""
    else if (arg === "--wait") opts.wait = Number(argv[++i]) || 400
    else if (arg === "--file") opts.file = argv[++i] || ""
    else if (arg === "--wait-for") opts.waitFor = argv[++i] || ""
    else rest.push(arg)
  }
  opts.expression = opts.file ? readFileSync(resolve(process.cwd(), opts.file), "utf8") : rest.join(" ")
  if (!opts.expression.trim()) {
    console.error("[ui-probe] 缺少要执行的表达式。示例：node scripts/ui-probe.mjs \"document.title\"")
    process.exit(2)
  }
  return opts
}

/** 递归取目录里最新的 mtime（只用于「产物是否落后于源码」的提醒，慢一点没关系） */
function newestMtime(dir) {
  let newest = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) newest = Math.max(newest, newestMtime(full))
    else newest = Math.max(newest, statSync(full).mtimeMs)
  }
  return newest
}

/** 产物存在性 + 新鲜度提醒（今天踩过：改了代码却对着 09:54 的旧 out/ 测了半天） */
function checkBuild() {
  if (!existsSync(OUT_ENTRY) || !existsSync(RENDERER_HTML)) {
    console.error("[ui-probe] 找不到 out/ 产物，先跑 `bun run build`（或 `bun run dev` 直接在开发服务器上看）")
    process.exit(2)
  }
  const builtAt = Math.min(statSync(OUT_ENTRY).mtimeMs, statSync(RENDERER_HTML).mtimeMs)
  const srcAt = newestMtime(SRC_ROOT)
  if (srcAt > builtAt) {
    const minutes = Math.round((srcAt - builtAt) / 60000)
    console.warn(`[ui-probe] ⚠️ out/ 比 src/ 旧约 ${minutes} 分钟：探测到的是旧代码，先 \`bun run build\``)
  }
}

function electronBinary() {
  const dir = join(REPO_ROOT, "node_modules", "electron", "dist")
  const win = join(dir, "electron.exe")
  if (process.platform === "win32") return existsSync(win) ? win : join(dir, "electron.exe")
  return join(dir, "electron")
}

function launchApp(port) {
  const binary = electronBinary()
  if (!existsSync(binary)) {
    console.error(`[ui-probe] 找不到 Electron 可执行文件：${binary}`)
    process.exit(2)
  }
  const env = { ...process.env }
  // DSH 等宿主会给子进程注入 ELECTRON_RUN_AS_NODE=1，那样 electron 会以纯 Node 运行并在
  // `app.getPath` 处崩掉；启动应用前必须摘掉。
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(binary, [".", `--remote-debugging-port=${port}`], {
    cwd: REPO_ROOT,
    env,
    stdio: "ignore",
  })
  child.on("error", (error) => {
    console.error("[ui-probe] 启动应用失败:", error)
    process.exit(1)
  })
  return child
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function waitForPage(port) {
  const deadline = Date.now() + READY_TIMEOUT_MS
  while (Date.now() < deadline) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()
      const page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl)
      if (page) return page
    } catch {
      /* 应用还没开调试端口：继续等 */
    }
    await sleep(400)
  }
  throw new Error(`${READY_TIMEOUT_MS / 1000}s 内没等到可调试的页面（端口 ${port}）`)
}

function connect(url) {
  if (typeof WebSocket !== "function") {
    throw new Error("当前 Node 没有内置 WebSocket（需 Node ≥22），请升级 Node 后再用本探针")
  }
  const ws = new WebSocket(url)
  const pending = new Map()
  let nextId = 0
  ws.addEventListener("message", (event) => {
    const msg = JSON.parse(event.data)
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg)
      pending.delete(msg.id)
    }
  })
  const opened = new Promise((res, rej) => {
    ws.addEventListener("open", res)
    ws.addEventListener("error", rej)
  })
  return {
    opened,
    send(method, params = {}) {
      return new Promise((res) => {
        const id = ++nextId
        pending.set(id, res)
        ws.send(JSON.stringify({
          id,
          method,
          params,
        }))
      })
    },
    close: () => ws.close(),
  }
}

async function evaluate(client, expression) {
  const res = await client.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  })
  const { result, exceptionDetails } = res.result ?? {}
  if (exceptionDetails) {
    const detail = exceptionDetails.exception?.description || exceptionDetails.text
    throw new Error(detail || "表达式抛错")
  }
  return result?.value
}

/**
 * 等应用真正就绪：Vue 挂载完成（#app 有子节点）且（可选）目标选择器出现。
 *
 * 为什么要等：CDP 的页面 target 一出现就能连上，但此刻 `App.vue` 可能还在 await 初始化，
 * 直接执行表达式会看到空 DOM —— 典型误判是「列表/卡片不存在」。首屏数据（项目列表、
 * 提交日志）本身也是异步加载，需要 --wait-for 指定真正关心的选择器。
 */
async function waitForReady(client, selector) {
  const deadline = Date.now() + READY_TIMEOUT_MS
  while (Date.now() < deadline) {
    const ready = await evaluate(client, `(() => ({
      mounted: document.readyState === "complete" && (document.querySelector("#app")?.childElementCount ?? 0) > 0,
      target: ${selector ? `!!document.querySelector(${JSON.stringify(selector)})` : "true"},
    }))()`)
    if (ready?.mounted && ready?.target) return
    await sleep(300)
  }
  throw new Error(
    selector
      ? `等待选择器超时：${selector} 未出现（页面已挂载？检查视图/页签是否需要先切换）`
      : "等待应用挂载超时（#app 一直为空）",
  )
}

function killTree(child) {
  if (!child || child.killed) return
  try {
    if (process.platform === "win32") {
      execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" })
    } else {
      child.kill("SIGTERM")
    }
  } catch {
    /* 已经退出：无需处理 */
  }
}

const opts = parseArgs(process.argv.slice(2))
let child = null

try {
  if (!opts.attach) {
    checkBuild()
    child = launchApp(opts.port)
  }
  const page = await waitForPage(opts.port)
  const client = connect(page.webSocketDebuggerUrl)
  await client.opened
  await client.send("Runtime.enable")
  // 窗口切到前台：被遮挡时 Chromium 会节流 rAF，过渡类会停在 enter-from（opacity 0），造成假阴性
  await client.send("Page.enable").catch(() => {})
  await client.send("Page.bringToFront").catch(() => {})
  await waitForReady(client, opts.waitFor)

  if (opts.hover) {
    await evaluate(client, `(() => {
      const el = document.querySelector(${JSON.stringify(opts.hover)})
      if (!el) return false
      el.dispatchEvent(new PointerEvent("pointerenter", { bubbles: false, relatedTarget: null }))
      return true
    })()`)
    await sleep(opts.wait)
  }

  const value = await evaluate(client, opts.expression)
  console.log(typeof value === "string" ? value : JSON.stringify(value, null, 2))
  client.close()
  process.exitCode = 0
} catch (error) {
  console.error("[ui-probe] 失败:", error?.message || error)
  process.exitCode = 1
} finally {
  if (child && !opts.keep) killTree(child)
  else if (child) console.log(`[ui-probe] 应用仍在运行（PID ${child.pid}，端口 ${opts.port}），用完请手动关闭`)
}
