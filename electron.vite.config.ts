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
    // electron-vite 6 默认给 renderer 设 minify: false（便于调试），
    // 但发布包会直接加载产物，未压缩的 4.8 MB JS 是首屏解析成本；
    // 生产构建显式开启 Vite/Oxc 压缩，dev 模式仍走 Vite 的未压缩输出。
    build: {
      minify: true,
    },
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