/**
 * 生成 renderer 实际用到的 Iconify 图标子集
 *
 * 背景：kit/iconify.ts 与 main.ts 原来分别整包 import @iconify-json/mdi(3.0MB) 与
 * @iconify-json/ph(4.46MB)，两个 JSON 会被 Vite 内联进 renderer bundle，产物因此有 11.3MB。
 * 源码里其实只有 300 来个图标字面量，这里按字面量挑出子集并落盘，运行时只读子集。
 *
 * 新增/修改图标后运行 `bun run icons:build` 重新生成，不要手改 iconData.json。
 */
const fs = require("node:fs")
const path = require("node:path")

const ROOT = path.resolve(__dirname, "..")
const SRC_DIR = path.join(ROOT, "src")
const OUT_FILE = path.join(ROOT, "src/renderer/src/components/kit/iconData.json")
const COLLECTIONS = {
  mdi: path.join(ROOT, "node_modules/@iconify-json/mdi/icons.json"),
  ph: path.join(ROOT, "node_modules/@iconify-json/ph/icons.json"),
}
const SCAN_EXTS = new Set([".ts", ".vue", ".scss", ".json"])

/** 递归列出需要扫描的源码文件 */
function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (SCAN_EXTS.has(path.extname(entry.name))) out.push(full)
  }
  return out
}

/** 从源码字面量收集 `prefix:name`，排除生成物自身避免自我强化 */
function collectNames() {
  const found = { mdi: new Set(), ph: new Set() }
  for (const file of walk(SRC_DIR)) {
    if (file === OUT_FILE) continue
    const text = fs.readFileSync(file, "utf8")
    for (const match of text.matchAll(/\b(mdi|ph):([a-zA-Z0-9_-]+)/g)) {
      found[match[1]].add(match[2])
    }
  }
  return found
}

/** 从整包挑出子集；alias 要连父图标一起带上，否则运行时找不到数据 */
function pick(collectionFile, wanted) {
  const source = JSON.parse(fs.readFileSync(collectionFile, "utf8"))
  const icons = {}
  const aliases = {}
  const missing = []
  const visited = new Set()
  const queue = [...wanted]

  while (queue.length > 0) {
    const name = queue.shift()
    if (visited.has(name)) continue
    visited.add(name)
    if (source.icons[name]) {
      icons[name] = source.icons[name]
      continue
    }
    const alias = source.aliases?.[name]
    if (alias) {
      aliases[name] = alias
      if (alias.parent) queue.push(alias.parent)
      continue
    }
    missing.push(name)
  }

  const result = { prefix: source.prefix, icons }
  if (Object.keys(aliases).length > 0) result.aliases = aliases
  if (source.width) result.width = source.width
  if (source.height) result.height = source.height
  return { result, missing }
}

/** 生成子集并打印可核对的统计 */
function main() {
  const wanted = collectNames()
  const output = {}
  for (const [prefix, file] of Object.entries(COLLECTIONS)) {
    if (!fs.existsSync(file)) throw new Error(`缺少图标集合：${file}（先 bun install）`)
    const { result, missing } = pick(file, wanted[prefix])
    output[prefix] = result
    const aliasCount = Object.keys(result.aliases || {}).length
    console.log(`[icons] ${prefix}: 引用 ${wanted[prefix].size} 个 -> 收进 ${Object.keys(result.icons).length} 个图标 + ${aliasCount} 个别名，未找到 ${missing.length} 个`)
    if (missing.length > 0) console.warn(`[icons] ${prefix} 未找到: ${missing.join(", ")}`)
  }
  fs.writeFileSync(OUT_FILE, `${JSON.stringify(output)}\n`, "utf8")
  console.log(`[icons] 写出 ${path.relative(ROOT, OUT_FILE)} (${(fs.statSync(OUT_FILE).size / 1024).toFixed(1)} KB)`)
}

main()
