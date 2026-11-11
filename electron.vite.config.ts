/**
 * electron-vite 构建配置
 *
 * main / preload 走 Node 目标并外置依赖；renderer 走浏览器目标，
 * 通过别名把 `siyuan` 指到宿主垫片，使搬运过来的业务代码无需改 import。
 */
import { resolve } from "node:path"
import vue from "@vitejs/plugin-vue"
import { defineConfig, externalizeDepsPlugin } from "electron-vite"

const rendererSrc = resolve(__dirname, "src/renderer/src")

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
  },
  renderer: {
    resolve: {
      alias: [
        { find: /^siyuan$/, replacement: resolve(rendererSrc, "host/siyuanShim.ts") },
        { find: "@host", replacement: resolve(rendererSrc, "host") },
        { find: "@shared", replacement: resolve(__dirname, "src/shared") },
        { find: "@", replacement: rendererSrc },
      ],
    },
    plugins: [vue()],
  },
})