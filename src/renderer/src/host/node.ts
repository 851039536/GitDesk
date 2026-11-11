/**
 * Node 内建模块访问入口
 *
 * 为什么不能直接写 require("node:fs")：Vite 在浏览器目标下会把静态可分析的
 * require 调用替换成 browser-external 垫片，打包后直接抛错（dev / build 都会）。
 * 因此所有 Node 模块一律经 preload 注入的 globalThis.nodeRequire 间接获取。
 */

/** 间接 require（不写成字面量调用，避免被 Vite 静态分析） */
export type NodeRequire = (id: string) => unknown

/** 获取 Node require；preload 未注入时抛出可读错误 */
export function getNodeRequire(): NodeRequire {
  const req = (globalThis as unknown as Record<string, unknown>).nodeRequire
  if (typeof req !== "function") {
    throw new Error("Node require 不可用：预加载脚本未注入 nodeRequire")
  }
  return req as NodeRequire
}

/** 按模块 id 取 Node 内建模块（调用方自行断言类型） */
export function requireNode<T>(id: string): T {
  return getNodeRequire()(id) as T
}