// 索引一致性红线（真实 git）：历史改写后，索引必须与直接跑 `git log` 逐字段等价
//
// 背景（AGENTS 硬性约定 7）：索引只做「追加」，「命中已索引 hash 即停」的增量策略在
// amend / rebase / reset / drop 这类**历史改写**之后会把旧提交永久留在段里，
// `getLog` 又整段返回 —— 报告里同一改动出现两条、作者排行与增删行虚高，
// 且只有手动「重建索引」才消失。
//
// 本文件锁住两条真实入口：
//   ① 应用内改写：`WorktreeOps.rewriteCommitMessage`（HEAD 时走 `git commit --amend`）
//   ② 外部改写：用户在终端里自己 `git commit --amend`
// 两条都用同一判据：重新加载后索引结果 ≡ 当前分支的 `git log --numstat`。
import type { NumstatCommit } from "../reportMetrics"
import type { GitPushStorage } from "../types/storage"
import { execFileSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { parseNumstatBlocks } from "../reportMetrics"
import { DEFAULT_INDEX_META } from "../types/indexCache"
import { CommitIndex } from "./CommitIndex"
import { GitExecutor } from "./GitExecutor"
import { loadIndexedCommitLog } from "./IndexedCommitLogOps"
import { MemoryIndexIO } from "./memoryIndexIo.testutil"
import { ReportOps } from "./ReportOps"
import { WorktreeOps } from "./WorktreeOps"

/** 隔离全局/系统 git 配置，结果不随开发机变化（与 incrementalScan.git.spec.ts 同策略） */
const ISOLATED_ENV: NodeJS.ProcessEnv = (() => {
  const dir = mkdtempSync(join(tmpdir(), "gp-gitcfg-indexrewrite-"))
  const globalCfg = join(dir, "gitconfig")
  const systemCfg = join(dir, "gitsystemconfig")
  writeFileSync(globalCfg, "")
  writeFileSync(systemCfg, "")
  return {
    ...process.env,
    GIT_CONFIG_GLOBAL: globalCfg,
    GIT_CONFIG_SYSTEM: systemCfg,
    GIT_CONFIG_NOSYSTEM: "1",
    TZ: "UTC",
    LC_ALL: "C",
    LANG: "C",
  }
})()

// GitExecutor 用 `...process.env` 构造子进程环境，故必须改到 process.env 上才生效
process.env.GIT_CONFIG_GLOBAL = ISOLATED_ENV.GIT_CONFIG_GLOBAL
process.env.GIT_CONFIG_SYSTEM = ISOLATED_ENV.GIT_CONFIG_SYSTEM
process.env.GIT_CONFIG_NOSYSTEM = "1"

/** 执行 git 并返回原始输出（不 trim：`\x1e` 分隔的日志首字符有意义） */
function gitRaw(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    env: ISOLATED_ENV,
  })
}

function git(cwd: string, args: string[]): string {
  return gitRaw(cwd, args).trim()
}

/** 当前分支的权威结果：`git log --numstat` 全量，转成「旧 → 新」的升序（与索引一致） */
function gitLogCommits(cwd: string): NumstatCommit[] {
  const raw = gitRaw(cwd, [
    "log", "--numstat", "--no-renames",
    "--pretty=format:%x1e%h%x1f%an%x1f%aI%x1f%s",
  ])
  return parseNumstatBlocks(raw).reverse()
}

/** 归一化比较用：索引只存这几个字段（message 已被 foldMessage 折叠） */
function normalize(commits: NumstatCommit[]) {
  return commits.map((c) => ({
    hash: c.hash,
    author: c.author,
    date: c.date,
    message: c.message,
    files: c.files.map((f) => ({ path: f.path, added: f.added, deleted: f.deleted })),
  }))
}

describe("历史改写后索引仍与 git log 等价", () => {
  let root = ""
  let executor: GitExecutor
  let worktree: WorktreeOps
  let repoSeq = 0

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), "gp-indexrewrite-"))
    executor = new GitExecutor({} as GitPushStorage)
    worktree = new WorktreeOps(executor)
  }, 60_000)

  afterAll(() => {
    try {
      rmSync(root, { recursive: true, force: true })
    } catch {
      /* 清理失败不掩盖断言 */
    }
  })

  /** 建一个带 3 条线性提交的临时仓库 */
  function makeRepo(): string {
    const repo = join(root, `repo-${++repoSeq}`)
    execFileSync("git", ["init", "-q", "-b", "main", repo], {
      encoding: "utf8",
      windowsHide: true,
      env: ISOLATED_ENV,
    })
    git(repo, ["config", "user.email", "t@example.com"])
    git(repo, ["config", "user.name", "tester"])
    git(repo, ["config", "core.autocrlf", "false"])
    for (const n of [1, 2, 3]) {
      writeFileSync(join(repo, `f${n}.txt`), `line ${n}\n`)
      git(repo, ["add", "."])
      git(repo, ["commit", "-q", "-m", `feat: 提交 ${n}`])
    }
    return repo
  }

  /** 每个用例一份全新索引，避免互相污染 */
  function makeHarness(repo: string) {
    const index = new CommitIndex(new MemoryIndexIO(), { ...DEFAULT_INDEX_META, projects: [] })
    const project = {
      id: "p1",
      name: "repo",
      path: repo,
      categoryId: "",
      addedAt: Date.now(),
    } as never
    const load = () => loadIndexedCommitLog(project, {}, {
      getIndex: async () => index,
      reportOps: new ReportOps(executor),
      getIndexMaxCommits: async () => 100_000,
      persistIndexMeta: async () => {},
      logIndexCall: () => {},
    })
    return { load, index }
  }

  it("应用内 amend（HEAD）后，索引不得残留旧提交", async () => {
    const repo = makeRepo()
    const harness = makeHarness(repo)
    await harness.load()

    const head = git(repo, ["rev-parse", "HEAD"])
    await worktree.rewriteCommitMessage(repo, head, "fix: 改写后的标题")

    const result = await harness.load()
    expect(normalize(result.commits)).toEqual(normalize(gitLogCommits(repo)))
  }, 120_000)

  it("外部终端 amend 后，索引不得残留旧提交", async () => {
    const repo = makeRepo()
    const harness = makeHarness(repo)
    await harness.load()

    // 模拟用户在自己的终端里改写 HEAD（应用完全不知情）
    git(repo, ["commit", "--amend", "-q", "-m", "fix: 终端改写"])

    const result = await harness.load()
    expect(normalize(result.commits)).toEqual(normalize(gitLogCommits(repo)))
  }, 120_000)

  it("外部 reset 回退到祖先提交后，索引不得残留被丢弃的提交", async () => {
    const repo = makeRepo()
    const harness = makeHarness(repo)
    await harness.load()

    git(repo, ["reset", "--hard", "-q", "HEAD~1"])

    const result = await harness.load()
    expect(normalize(result.commits)).toEqual(normalize(gitLogCommits(repo)))
  }, 120_000)

  it("正常前进的历史仍走增量追加，且与 git log 等价", async () => {
    const repo = makeRepo()
    const harness = makeHarness(repo)
    await harness.load()

    writeFileSync(join(repo, "f4.txt"), "line 4\n")
    git(repo, ["add", "."])
    git(repo, ["commit", "-q", "-m", "feat: 提交 4"])

    const result = await harness.load()
    expect(normalize(result.commits)).toEqual(normalize(gitLogCommits(repo)))
    // 前进历史不该被当成改写重建（否则大仓库每次刷新都要全量重扫）
    expect(result.source).toBe("incremental")
  }, 120_000)
})
