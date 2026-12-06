// 图片差异（F10）对**真实 git 仓库**的语义单测：HEAD/index/工作区三方取值、重命名、缺失与超限。
import { execFileSync } from "node:child_process"
import type { GitPushStorage } from "../types/storage"
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import {
  afterAll,
  describe,
  expect,
  it,
} from "vitest"
import { ImageDiffOps } from "./ImageDiffOps"
import { GitExecutor } from "./GitExecutor"

const ISOLATED_ENV: NodeJS.ProcessEnv = (() => {
  const dir = mkdtempSync(join(tmpdir(), "gp-gitcfg-image-"))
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

process.env.GIT_CONFIG_GLOBAL = ISOLATED_ENV.GIT_CONFIG_GLOBAL
process.env.GIT_CONFIG_SYSTEM = ISOLATED_ENV.GIT_CONFIG_SYSTEM
process.env.GIT_CONFIG_NOSYSTEM = "1"

function git(cwd: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    windowsHide: true,
    env: ISOLATED_ENV,
  })
}

function createOps(): ImageDiffOps {
  return new ImageDiffOps(new GitExecutor({} as GitPushStorage))
}

const created: string[] = []

/** 伪造的 PNG 字节（git 只存字节，不需要真能解码） */
function pngBytes(seed: number): Buffer {
  return Buffer.from([0x89, 0x50, 0x4e, 0x47, seed, seed, seed])
}

function initRepoWithImage(): string {
  const repo = mkdtempSync(join(tmpdir(), "gp-image-spec-"))
  created.push(repo)
  git(repo, ["init", "-q", "-b", "main"])
  git(repo, ["config", "user.email", "t@example.com"])
  git(repo, ["config", "user.name", "tester"])
  git(repo, ["config", "core.autocrlf", "false"])
  git(repo, ["config", "commit.gpgsign", "false"])
  writeFileSync(join(repo, "logo.png"), pngBytes(1))
  git(repo, ["add", "."])
  git(repo, ["commit", "-q", "-m", "chore: add logo"])
  return repo
}

afterAll(() => {
  for (const repo of created) {
    try {
      rmSync(repo, { recursive: true, force: true })
    } catch {
      /* 忽略 */
    }
  }
})

describe("ImageDiffOps —— 两个版本的取数口径", () => {
  it("未暂存：修改前取 index，修改后取工作区", async () => {
    const repo = initRepoWithImage()
    // index 里已是 v2，工作区再改成 v3
    writeFileSync(join(repo, "logo.png"), pngBytes(2))
    git(repo, ["add", "logo.png"])
    writeFileSync(join(repo, "logo.png"), pngBytes(3))

    const result = await createOps().diffChangeImages(repo, { path: "logo.png", scope: "unstaged" })

    expect(result.before.status).toBe("ok")
    expect(result.after.status).toBe("ok")
    expect(result.before.dataUrl).toMatch(/^data:image\/png;base64,/)
    // 两版内容不同：base64 必须不同（否则说明取错版本）
    expect(result.before.dataUrl).not.toBe(result.after.dataUrl)
    expect(result.before.bytes).toBe(pngBytes(2).length)
    expect(result.after.bytes).toBe(pngBytes(3).length)
  }, 30_000)

  it("已暂存：修改前取 HEAD，修改后取 index", async () => {
    const repo = initRepoWithImage()
    writeFileSync(join(repo, "logo.png"), pngBytes(4))
    git(repo, ["add", "logo.png"])

    const result = await createOps().diffChangeImages(repo, { path: "logo.png", scope: "staged" })

    expect(result.before.status).toBe("ok")
    expect(result.after.status).toBe("ok")
    expect(result.before.dataUrl).not.toBe(result.after.dataUrl)
  }, 30_000)

  it("重命名：修改前按旧路径取 HEAD 版本", async () => {
    const repo = initRepoWithImage()
    git(repo, ["mv", "logo.png", "brand.png"])
    git(repo, ["add", "."])
    writeFileSync(join(repo, "brand.png"), pngBytes(5))
    git(repo, ["add", "brand.png"])

    const result = await createOps().diffChangeImages(repo, {
      path: "brand.png",
      oldPath: "logo.png",
      scope: "staged",
    })

    expect(result.before.status).toBe("ok")
    expect(result.after.status).toBe("ok")
  }, 30_000)

  it("新增文件没有「修改前」，删除文件没有「修改后」", async () => {
    const repo = initRepoWithImage()
    writeFileSync(join(repo, "new.png"), pngBytes(6))

    const added = await createOps().diffChangeImages(repo, { path: "new.png", scope: "unstaged" })
    expect(added.before.status).toBe("missing")
    expect(added.after.status).toBe("ok")

    git(repo, ["rm", "-q", "logo.png"])
    const removed = await createOps().diffChangeImages(repo, { path: "logo.png", scope: "staged" })
    expect(removed.before.status).toBe("ok")
    expect(removed.after.status).toBe("missing")
  }, 30_000)

  it("超过上限只给尺寸，不读内容", async () => {
    const repo = initRepoWithImage()
    writeFileSync(join(repo, "logo.png"), pngBytes(7))

    const result = await createOps().diffChangeImages(repo, { path: "logo.png", scope: "unstaged" }, 4)

    expect(result.before.status).toBe("tooLarge")
    expect(result.before.dataUrl).toBeUndefined()
    expect(result.after.status).toBe("tooLarge")
    expect(result.after.bytes).toBe(pngBytes(7).length)
  }, 30_000)

  it("非图片扩展名直接拒绝", async () => {
    const repo = initRepoWithImage()
    await expect(createOps().diffChangeImages(repo, { path: "a.txt", scope: "unstaged" }))
      .rejects.toThrow("不是可预览的图片文件")
  }, 30_000)
})
