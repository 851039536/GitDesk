/**
 * Node.js 模块加载工具
 *
 * 统一延迟加载 Node 内建模块并做可用性校验。
 *
 * ⚠️ 这里一律经 host/node 的 nodeRequire 间接获取模块：
 * Vite 在浏览器目标下会把可静态分析的 require 字面量调用替换成垫片，
 * 打包后直接抛错（P0 冒烟已实测）。
 */
import { requireNode } from "@host/node"

/** Node.js fs 模块类型 */
type NodeFS = typeof import("node:fs")
/** Node.js path 模块类型 */
type NodePath = typeof import("node:path")
/** Node.js os 模块类型 */
type NodeOS = typeof import("node:os")
/** Node.js child_process 模块类型 */
type NodeChildProcess = typeof import("node:child_process")
/** Node.js util 模块类型 */
type NodeUtil = typeof import("node:util")
/** Node.js crypto 模块类型 */
type NodeCrypto = typeof import("node:crypto")
/** Node.js stream 模块类型 */
type NodeStream = typeof import("node:stream")
/** Node.js http 模块类型 */
type NodeHttp = typeof import("node:http")
/** Node.js https 模块类型 */
type NodeHttps = typeof import("node:https")

/** Electron shell 最小接口（仅声明本项目用到的方法） */
interface ElectronShell {
  openPath: (path: string) => Promise<string>
  openExternal: (url: string) => Promise<void>
  showItemInFolder: (path: string) => void
  trashItem?: (path: string) => Promise<void>
  moveItemToTrash?: (path: string) => boolean
}

/**
 * 校验 require 返回值确实可用。
 * 非 Electron 前端（移动端 / 浏览器）没有 window.require，插件的 require 垫片
 * 对 node:* 返回 undefined 而不抛错，仅靠 try/catch 会得到「非 null 但成员全空」的假模块。
 */
function isUsableModule<T extends object>(mod: T | undefined, members: Array<keyof T>): mod is T {
  if (!mod) return false
  return members.every((key) => typeof mod[key] === "function")
}

/** 获取 Node.js 文件系统模块 */
export function getNodeModules(): { fs: NodeFS, path: NodePath } | null {
  try {
    const fs = requireNode<NodeFS>("node:fs")
    const path = requireNode<NodePath>("node:path")
    if (!isUsableModule(fs, ["readFileSync"]) || !isUsableModule(path, ["isAbsolute"])) return null
    return {
      fs,
      path,
    }
  } catch {
    return null
  }
}

/** 获取 Node.js 子进程、操作系统和 util 模块 */
export function getNodeProcessModules(): { child_process: NodeChildProcess, os: NodeOS, util: NodeUtil } | null {
  try {
    const child_process = requireNode<NodeChildProcess>("node:child_process")
    const os = requireNode<NodeOS>("node:os")
    const util = requireNode<NodeUtil>("node:util")
    if (
      !isUsableModule(child_process, ["execFile"])
      || !isUsableModule(os, ["tmpdir"])
      || !isUsableModule(util, ["promisify"])
    ) {
      return null
    }
    return {
      child_process,
      os,
      util,
    }
  } catch {
    return null
  }
}

/** 获取 Node.js fs、path 和 os 模块 */
export function getNodeFsPathOs(): { fs: NodeFS, path: NodePath, os: NodeOS } | null {
  try {
    const fs = requireNode<NodeFS>("node:fs")
    const os = requireNode<NodeOS>("node:os")
    const path = requireNode<NodePath>("node:path")
    if (
      !isUsableModule(fs, ["readFileSync"])
      || !isUsableModule(path, ["isAbsolute"])
      || !isUsableModule(os, ["tmpdir"])
    ) {
      return null
    }
    return {
      fs,
      path,
      os,
    }
  } catch {
    return null
  }
}

/** 获取 Node.js crypto 模块 */
export function getNodeCrypto(): { crypto: NodeCrypto } | null {
  try {
    const crypto = requireNode<NodeCrypto>("node:crypto")
    if (!isUsableModule(crypto, ["createHash"])) return null
    return { crypto }
  } catch {
    return null
  }
}

/** 获取 Node.js stream 模块 */
export function getNodeStream(): { stream: NodeStream } | null {
  try {
    const stream = requireNode<NodeStream>("node:stream")
    if (!isUsableModule(stream, ["Readable"])) return null
    return { stream }
  } catch {
    return null
  }
}

/** 获取 Node.js http/https 模块（绕过浏览器 Mixed Content 限制的直连请求用） */
export function getNodeHttp(): { http: NodeHttp, https: NodeHttps } | null {
  try {
    const http = requireNode<NodeHttp>("node:http")
    const https = requireNode<NodeHttps>("node:https")
    if (!isUsableModule(http, ["request"]) || !isUsableModule(https, ["request"])) return null
    return {
      http,
      https,
    }
  } catch {
    return null
  }
}

/** 获取 Electron 渲染进程模块（shell / clipboard / nativeImage 等） */
export function getElectronModules(): { shell: ElectronShell } | null {
  try {
    const { shell } = requireNode<{ shell: ElectronShell }>("electron")
    if (!shell) return null
    return { shell }
  } catch {
    return null
  }
}

/**
 * 获取可删除到回收站的 shell。
 *
 * 本应用没有 @electron/remote；渲染进程直接调 shell.trashItem 在部分内核版本会失败，
 * 因此这里固定返回 null，让调用方走「直接删除 / 提示用户」的兜底分支。
 */
export function getElectronRemoteShell(): ElectronShell | null {
  return null
}
