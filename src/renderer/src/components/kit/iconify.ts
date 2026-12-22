/**
 * kit/iconify.ts —— 图标数据离线注册（自包含迁移的组成部分）
 *
 * 把图标子集注入 @iconify/vue 的内部注册表，使 <Icon icon="mdi:*"> 完全离线可用。
 * 未注册时 @iconify/vue 会转而请求 api.iconify.design，断网/内网环境下图标全部
 * 空白且不报错，是最容易漏、症状最迷惑的一步。
 *
 * 不再整包 import @iconify-json/*（mdi 3.0MB + ph 4.46MB 会被 Vite 内联进 bundle）。
 * iconData.json 由 `bun run icons:build` 按源码里实际出现的图标字面量生成，新增图标后重跑。
 *
 * 由 IconWrapper.vue 以副作用导入（import "./kit/iconify"）触发，模块级幂等。
 */

import iconData from "./iconData.json"
import { addCollection } from "@iconify/vue"

let registered = false

/** 注册图标子集（幂等；重复调用无副作用） */
export function setupKitIcons(): void {
  if (registered)
    return
  addCollection(iconData.mdi as never)
  addCollection(iconData.ph as never)
  registered = true
}

// 副作用：被 IconWrapper import 时自动注册一次
setupKitIcons()
