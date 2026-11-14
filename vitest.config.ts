/**
 * Vitest 配置
 *
 * 单测只覆盖纯函数层（解析 / 换算 / 聚合 / 签名），运行在 Node 环境；
 * 别名与 electron.vite.config.ts 的 renderer 保持一致，避免测试里出现两套路径规则。
 */
import { resolve } from "node:path"
import { defineConfig } from "vitest/config"

const rendererSrc = resolve(__dirname, "src/renderer/src")

export default defineConfig({
  resolve: {
    alias: [
      { find: /^siyuan$/, replacement: resolve(rendererSrc, "host/siyuanShim.ts") },
      { find: "@host", replacement: resolve(rendererSrc, "host") },
      { find: "@shared", replacement: resolve(__dirname, "src/shared") },
      { find: "@", replacement: rendererSrc },
    ],
  },
  test: {
    environment: "node",
    include: ["src/renderer/src/**/*.spec.ts"],
    setupFiles: ["./vitest.setup.ts"],
    // 真实 git 用例（managers/*.git.spec.ts）在并发跑时会同时 spawn 多个 git 进程，
    // Windows 上进程启动 + 磁盘竞争可让单个用例突破 20s；45s 给足余量，仍能发现真正挂起
    testTimeout: 45000,
  },
})