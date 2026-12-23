#!/usr/bin/env bun
/**
 * 全局 z-index 审计：≥1000 的层级字面量必须改走 components/kit/variables.scss 的 $z-* Token。
 *
 * 规则来自 AGENTS.md「层级（z-index）约定」：
 *   - 全局层（遮罩 / 弹层 / 提示 / 菜单）统一引用 $z-* Token，禁止写 10000 这类数字；
 *   - 组件内部的局部叠层（sticky 表头、角标、图表控件等的 1/2/10/20/-1）不在此列，仍可就地声明。
 *
 * 只扫源码，不解析构建产物；只读、不修改任何文件。
 */
import { readdirSync, readFileSync } from "node:fs"
import { dirname, extname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..")
const SRC_ROOT = join(REPO_ROOT, "src/renderer/src")
const GLOBAL_THRESHOLD = 1000

function walkFiles(dir) {
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...walkFiles(full))
    else if (entry.isFile() && [".scss", ".vue", ".ts"].includes(extname(entry.name))) out.push(full)
  }
  return out
}

/** 去掉注释，避免把说明文字里的“z-index: 10000”当成代码 */
function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (match) => match.replace(/[^\n]/g, " "))
    .replace(/(^|[^:])\/\/[^\n]*/g, (match, prefix) => prefix + " ".repeat(match.length - prefix.length))
}

function main() {
  const errors = []
  const patterns = [
    /z-index\s*:\s*(-?\d+)/g,
    /zIndex\s*:\s*["']?(-?\d+)/g,
  ]

  for (const file of walkFiles(SRC_ROOT).sort()) {
    const source = stripComments(readFileSync(file, "utf8"))
    const lines = source.split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      for (const pattern of patterns) {
        pattern.lastIndex = 0
        let match
        while ((match = pattern.exec(lines[i])) !== null) {
          const value = Number(match[1])
          if (Math.abs(value) < GLOBAL_THRESHOLD) continue
          errors.push(`${relative(REPO_ROOT, file)}:${i + 1}  ${match[0].trim()}（≥${GLOBAL_THRESHOLD}，请改用 kit/variables.scss 的 $z-* Token）`)
        }
      }
    }
  }

  if (errors.length) {
    console.error("❌ 全局 z-index 审计失败：")
    for (const error of errors) console.error(`  ${error}`)
    console.error("\n层级 Token 真源：src/renderer/src/components/kit/variables.scss；约定见 AGENTS.md。")
    process.exitCode = 1
    return
  }

  console.log("✅ 全局 z-index 审计通过")
}

main()
