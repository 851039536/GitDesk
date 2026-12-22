// gitPush 图片差异（F10）：取同一个文件在两个版本下的 blob，供并排预览。
//
// 版本口径与变更审阅一致：
//   · 已暂存：修改前 = HEAD:<oldPath|path>，修改后 = :<path>（index）
//   · 未暂存：修改前 = :<oldPath|path>（index），修改后 = 工作区文件
//   · 新增文件「修改前」、删除文件「修改后」天然取不到 → missing
//
// 只读；不加载图片像素做 diff（git 没有），只给两版预览与大小。
import { getNodeFsPathOs } from "@/utils/nodeModules"
import {
  imageMimeForPath,
  resolveWorkspacePath,
  toDataUrl,
} from "../utils/workspaceFile"
import type { GitExecutor } from "./GitExecutor"

/**
 * 单张图片读取上限（8 MB）。
 * 预览上限比工作区文件预览（2 MB）放宽：diff 场景常要看大图细节，
 * 但 base64 会再膨胀约 33%，8 MB 已接近渲染进程里同时挂两张图的合理上限。
 */
export const IMAGE_DIFF_MAX_BYTES = 8 * 1024 * 1024

export type ImageSideStatus = "ok" | "missing" | "tooLarge"

export interface ImageSide {
  status: ImageSideStatus
  /** data URL（仅 ok） */
  dataUrl?: string
  /** 原始字节数（missing 无值） */
  bytes?: number
}

export interface ImageDiffResult {
  before: ImageSide
  after: ImageSide
}

export interface ImageDiffTarget {
  /** 当前路径（相对仓库根） */
  path: string
  /** 重命名/复制前的路径 */
  oldPath?: string
  scope: "staged" | "unstaged"
}

export class ImageDiffOps {
  private executor: GitExecutor

  constructor(executor: GitExecutor) {
    this.executor = executor
  }

  /**
   * 读取变更文件两个版本的图片。
   * 非图片扩展名直接拒绝：调用方应只在识别为位图后调用。
   */
  async diffChangeImages(
    projectPath: string,
    target: ImageDiffTarget,
    maxBytes: number = IMAGE_DIFF_MAX_BYTES,
  ): Promise<ImageDiffResult> {
    const path = target.path.trim()
    if (!path) throw new Error("文件路径不能为空")
    const mime = imageMimeForPath(path) ?? imageMimeForPath(target.oldPath ?? "")
    if (!mime) throw new Error("不是可预览的图片文件")

    const sourcePath = target.oldPath?.trim() || path
    const beforeSpec = target.scope === "staged" ? `HEAD:${sourcePath}` : `:${sourcePath}`
    // 两版互不依赖：并行读，缩短单张图片的等待（各侧仍先查大小再读内容，超限不读正文）。
    const [before, after] = await Promise.all([
      this.readGitImage(projectPath, beforeSpec, mime, maxBytes),
      target.scope === "staged"
        ? this.readGitImage(projectPath, `:${path}`, mime, maxBytes)
        : this.readWorktreeImage(projectPath, path, mime, maxBytes),
    ])

    return { before, after }
  }

  /** 从 git 对象库读图：先 cat-file 查大小，超限就不再把内容读进内存 */
  private async readGitImage(
    projectPath: string,
    spec: string,
    mime: string,
    maxBytes: number,
  ): Promise<ImageSide> {
    let size = 0
    try {
      const raw = await this.executor.execGit(projectPath, ["cat-file", "-s", spec])
      size = Number(raw.trim())
    } catch {
      // 该版本没有这个路径（新增/删除/未跟踪）都走这里
      return { status: "missing" }
    }
    if (!Number.isFinite(size) || size < 0) return { status: "missing" }
    if (size > maxBytes) return { status: "tooLarge", bytes: size }
    try {
      const buf = await this.executor.execGitStreaming(projectPath, ["show", spec], Buffer.alloc(0))
      return { status: "ok", dataUrl: toDataUrl(mime, buf), bytes: buf.length }
    } catch {
      return { status: "missing" }
    }
  }

  /** 工作区文件直接读盘（未暂存场景的「修改后」） */
  private async readWorktreeImage(
    projectPath: string,
    filePath: string,
    mime: string,
    maxBytes: number,
  ): Promise<ImageSide> {
    const node = getNodeFsPathOs()
    const absPath = resolveWorkspacePath(projectPath, filePath)
    if (!node || !absPath) return { status: "missing" }
    try {
      const stat = await node.fs.promises.stat(absPath)
      if (stat.size > maxBytes) return { status: "tooLarge", bytes: stat.size }
      const buf = await node.fs.promises.readFile(absPath)
      return { status: "ok", dataUrl: toDataUrl(mime, buf), bytes: buf.length }
    } catch {
      return { status: "missing" }
    }
  }
}
