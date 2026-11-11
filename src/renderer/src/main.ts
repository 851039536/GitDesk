/**
 * 渲染进程入口
 *
 * 启动顺序：先取应用路径（后续存储 / SQLite 依赖它）→ 载入设置并应用语言与主题
 * → 注册图标集 → 挂载应用。任何一步失败都要在控制台留下可诊断信息。
 */
// 全局样式必须排在 App 之前：它承载 gitPush 的公共基座，组件样式需要在其后覆盖
import "./index.scss"
import { createApp } from "vue"
import { addCollection } from "@iconify/vue"
import phIcons from "@iconify-json/ph/icons.json"
// 副作用：注册 mdi 图标集（组件库内 IconWrapper 也会触发，这里显式一次保证尽早可用）
import "@/components/kit/iconify"
import App from "./App.vue"
import { applyDefaultTheme } from "@/components/kit/theme"
import { loadAppPaths } from "@host/appPaths"
import { setLocale } from "@host/i18n"
import { applyTheme, loadSettings } from "@host/settings"

/** 启动引导 */
async function bootstrap(): Promise<void> {
  // 本应用自己就是主题的提供方（没有思源注入 --b3-*），强制注入一次再挂载，
  // 不依赖组件库的「宿主检测」启发式判断
  applyDefaultTheme({})

  await loadAppPaths()
  const settings = await loadSettings()
  setLocale(settings.locale)
  applyTheme(settings.theme)
  // ph 图标集按需注册（组件库只用 mdi，业务侧可能引用 ph）
  addCollection(phIcons as never)

  createApp(App).mount("#app")
}

bootstrap().catch((error) => {
  console.error("[bootstrap] 启动失败:", error)
  const root = document.getElementById("app")
  if (root) {
    root.textContent = `启动失败：${error instanceof Error ? error.message : String(error)}`
  }
})