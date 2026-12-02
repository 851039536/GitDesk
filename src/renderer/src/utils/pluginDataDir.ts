/**
 * 插件数据目录（兼容层）
 *
 * 原实现返回思源的 petal 目录；GitDesk 只有单一应用数据目录，
 * 因此这里统一指向 `<dataRoot>`，并保持原函数签名（`plugin` 参数不再使用）。
 */
import type { Plugin } from "siyuan"
import { getDataRoot } from "@host/appPaths"

/** 取数据目录（保持异步签名以兼容原调用方） */
export async function resolvePluginDataDir(_plugin?: Plugin): Promise<string> {
  return getDataRoot()
}
