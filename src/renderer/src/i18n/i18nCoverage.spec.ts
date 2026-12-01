/**
 * i18n 死键护栏（gitPush 分组）
 *
 * 背景：`gitPush` 文案表在组件里是 `Record<string, any>`（见 host/i18n.ts），typecheck
 * 既抓不到「引用了不存在的键」，也抓不到「键还在、但已经没人引用」。2026-12 手工清掉
 * 57 个死键（1547 → 1490）靠的是全仓子串扫描，不可持续，这里固化成用例：
 *
 *   zh_CN.json 的 gitPush 分组里，每个键必须满足其一：
 *     1) 在源码里以字面量出现（`i18n.foo`、`"foo"`、`KEY_META` 映射里的字符串值都算）；
 *     2) 出现在 DYNAMIC_KEY_GROUPS —— 运行期由模板字符串拼出来，字面搜索查不到。
 *
 * 判据是「标识符边界」而不是裸子串：`fetchError` 不会因为仓里存在 `fetchErrors` 变量
 * 就算被引用。上一轮清理时这类子串假阳性正是最容易骗过人眼的地方。
 *
 * 已知局限（有意选择）：不剥注释，注释里出现的键名也算引用。宁可漏报（死键没被抓到），
 * 也不制造假红让人去改无关文件。
 */
import { readFileSync, readdirSync } from "node:fs"
import { dirname, extname, join, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { describe, expect, it } from "vitest"

/** 本文件所在目录：src/renderer/src/i18n */
const HERE = dirname(fileURLToPath(import.meta.url))
/** 仓库根：src/renderer/src/i18n 往上四级 */
const REPO_ROOT = resolve(HERE, "../../../..")
const SRC_ROOT = join(REPO_ROOT, "src")
const I18N_JSON = join(HERE, "zh_CN.json")
const SELF = resolve(fileURLToPath(import.meta.url))

/**
 * 参与「字面引用」判定的扩展名。
 * 刻意不含 .json：zh_CN.json 本身就是键的集合，扫它等于让每个键自己证明自己活着。
 */
const CODE_EXTENSIONS = new Set([".ts", ".vue", ".scss", ".css", ".js", ".mjs", ".cjs"])

/**
 * 运行期拼接取键的白名单。
 *
 * 维护约定：
 * - 只放「字面搜索确实查不到、但运行时可达」的键；能用字面量引用的键不许塞进来。
 * - 每条都要写明出处；`file` + `snippet` 会在用例里校验仍然存在，动态取键被删掉后
 *   这里会红，逼着一起收缩白名单（否则死键会被白名单永久掩盖）。
 */
const DYNAMIC_KEY_GROUPS = [
  {
    // 出处：LargeBlobSection.vue:121
    //   const suffix = kind === "local" ? "Local" : kind === "remote" ? "Remote" : "Other"
    //       :129 props.i18n[`repoCleanAnchor${suffix}`]      → 标签
    //       :130 props.i18n[`repoCleanAnchor${suffix}Tip`]   → 悬停提示
    // suffix 只可能是 Local / Remote / Other，构造不出第四种组合（例如 repoCleanAnchorCol）。
    file: "src/renderer/src/features/gitPush/components/RepoCleanPanel/LargeBlobSection.vue",
    snippet: "repoCleanAnchor${suffix}",
    keys: [
      "repoCleanAnchorLocal", // suffix="Local"：本地仓库内大文件的标签
      "repoCleanAnchorLocalTip", // suffix="Local"：本地仓库内大文件的悬停提示
      "repoCleanAnchorRemote", // suffix="Remote"：已在远程的大文件标签
      "repoCleanAnchorRemoteTip", // suffix="Remote"：已在远程的大文件悬停提示
      "repoCleanAnchorOther", // suffix="Other"：无法判定来源的标签
      "repoCleanAnchorOtherTip", // suffix="Other"：无法判定来源的悬停提示
    ],
  },
] as const

interface ZhCnFile {
  gitPush: Record<string, string>
}

const zhCN = JSON.parse(readFileSync(I18N_JSON, "utf8")) as ZhCnFile
const GIT_PUSH_KEYS = Object.keys(zhCN.gitPush)

let tokenCache: Set<string> | null = null

/** 递归收集 src/ 下全部源码标识符（键名都是 camelCase 标识符，可直接按集合比对） */
function collectSourceTokens(): Set<string> {
  const tokens = new Set<string>()
  const walk = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      if (!CODE_EXTENSIONS.has(extname(entry.name))) continue
      // 本文件里的白名单字面量不能算「源码引用」，否则白名单自己把死键兜活了
      if (resolve(full) === SELF) continue
      const text = readFileSync(full, "utf8")
      for (const match of text.matchAll(/[A-Za-z_$][A-Za-z0-9_$]*/g)) tokens.add(match[0])
    }
  }
  walk(SRC_ROOT)
  return tokens
}

function sourceTokens(): Set<string> {
  tokenCache ??= collectSourceTokens()
  return tokenCache
}

/** 白名单里的全部键（含出处，供失败信息直接指路） */
function whitelistedKeys(): Map<string, string> {
  const map = new Map<string, string>()
  for (const group of DYNAMIC_KEY_GROUPS) {
    for (const key of group.keys) map.set(key, `${group.file} 的 \`${group.snippet}\``)
  }
  return map
}

describe("i18n 死键护栏（gitPush 分组）", () => {
  it("分组非空且规模合理（分组被改名/清空时，下面的断言不能变成空转）", () => {
    expect(GIT_PUSH_KEYS.length).toBeGreaterThan(1000)
  })

  it("每个键要么被源码字面引用，要么在动态取键白名单里", () => {
    const tokens = sourceTokens()
    const allowed = whitelistedKeys()
    const dead = GIT_PUSH_KEYS.filter((key) => !tokens.has(key) && !allowed.has(key))
    expect(
      dead,
      [
        "以下 gitPush 键既没有字面引用，也不在动态取键白名单里（疑似死键）：",
        ...dead.map((key) => `  - ${key}`),
        "",
        "处理方式：确实没人用 → 从 zh_CN.json 删除；运行期拼接可达 → 加进本文件的 DYNAMIC_KEY_GROUPS 并写清出处。",
      ].join("\n"),
    ).toEqual([])
  })

  it("白名单条目必须是真·动态键：拼接证据仍在源码里", () => {
    for (const group of DYNAMIC_KEY_GROUPS) {
      const text = readFileSync(join(REPO_ROOT, group.file), "utf8")
      expect(
        text,
        `${group.file} 里已找不到拼接表达式 \`${group.snippet}\`：动态取键可能被删了，请同步收缩白名单。`,
      ).toContain(group.snippet)
    }
  })

  it("白名单里的键必须真实存在于 zh_CN.json（防止白名单腐烂）", () => {
    const missing = [...whitelistedKeys().keys()].filter((key) => !(key in zhCN.gitPush))
    expect(
      missing,
      `以下键已在 zh_CN.json 中删除，但仍留在 DYNAMIC_KEY_GROUPS 白名单里：${missing.join("、")}`,
    ).toEqual([])
  })
})
