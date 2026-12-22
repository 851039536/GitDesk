#!/usr/bin/env bun
/**
 * 工具链边界检查
 *
 * GitDesk 的依赖和命令入口只由 Bun 管理。这里在装包前挡住 npm/pnpm/yarn，
 * 同时检查 Bun 版本与锁文件，避免错误工具悄悄生成第二份依赖树。
 */
import { existsSync, readFileSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const EXPECTED_BUN = "1.5.0"
const FOREIGN_LOCKFILES = ["package-lock.json", "pnpm-lock.yaml", "yarn.lock"]

function fail(message) {
  console.error(`[toolchain] ${message}`)
  process.exit(1)
}

const bunVersion = process.versions.bun
if (!bunVersion) {
  fail("请通过 Bun 运行本检查。")
}
if (bunVersion !== EXPECTED_BUN) {
  fail(`当前 Bun 为 ${bunVersion}，需要 ${EXPECTED_BUN}；请先安装并切换到该版本。`)
}

const packageJson = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8"))
const expectedPackageManager = `bun@${EXPECTED_BUN}`
if (packageJson.packageManager !== expectedPackageManager) {
  fail(`package.json 的 packageManager 必须是 ${expectedPackageManager}。`)
}
if (!existsSync(join(REPO_ROOT, "bun.lock"))) {
  fail("缺少 bun.lock；请在本目录用 bun install 生成并提交锁文件。")
}

// npm 会把 npm_execpath 标成 npm-cli.js，pnpm 标成 pnpm.cjs；Bun 则指向 bun 可执行文件。
const execPath = process.env.npm_execpath
if (execPath) {
  const manager = basename(execPath).toLowerCase().replace(/\.exe$/, "")
  if (manager !== "bun" && manager !== "bunx") {
    fail(`检测到通过 ${manager} 调用。请只使用 bun install、bun run 和 bunx。`)
  }
}

if (existsSync(join(REPO_ROOT, ".npmrc"))) {
  fail("发现遗留的 .npmrc；请把安装配置放在 bunfig.toml 中。")
}
for (const lockfile of FOREIGN_LOCKFILES) {
  if (existsSync(join(REPO_ROOT, lockfile))) {
    fail(`发现 ${lockfile}；请删除它并只用 bun.lock（bun install）。`)
  }
}

console.log(`[toolchain] Bun ${bunVersion} + bun.lock，检查通过。`)
