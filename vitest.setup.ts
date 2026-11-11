/**
 * Vitest 全局准备
 *
 * 生产环境里 `globalThis.nodeRequire` 由 preload 注入；Node 下跑单测没有 preload，
 * 这里用 createRequire 补上，使 host/node 与 utils/nodeModules 的取模块路径在测试中一致。
 */
import { createRequire } from "node:module"

const globalScope = globalThis as unknown as Record<string, unknown>
if (typeof globalScope.nodeRequire !== "function") {
  globalScope.nodeRequire = createRequire(import.meta.url)
}