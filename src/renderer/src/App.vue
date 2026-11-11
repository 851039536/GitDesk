<!--
  GitDesk 根组件

  启动时构造并初始化 GitPushManager，就绪后挂载 Git 主面板；
  初始化失败给出可读错误而不是白屏。自检结果写入 window.__gitdeskSelfCheck，
  供 GITDESK_SMOKE=1 的自动化门禁读取。
-->
<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, ref, shallowRef } from "vue"
import { showMessage } from "siyuan"
import Dialog from "@/components/Dialog.vue"
import { gitPushI18n } from "@host/i18n"
import HostToaster from "@host/HostToaster.vue"
import { pluginFacade } from "@host/pluginFacade"
import { bootstrapGitPush } from "@/features/gitPush/bootstrap"
import GitPushPanel from "@/features/gitPush/index.vue"
import type { GitPushManager } from "@/features/gitPush/types"

const manager = shallowRef<GitPushManager | null>(null)
const failure = shallowRef("")

/** UI 探针：`--ui-probe` 启动时自动打开一个示例弹窗并回传 computed style */
const isUiProbe = typeof location !== "undefined" && location.search.includes("ui=probe")
const probeVisible = ref(isUiProbe)

/** 采集关键节点的实际样式，定位「空白 / 透明」到底缺在哪一层 */
async function publishUiProbe(): Promise<void> {
  await nextTick()
  await new Promise(resolve => setTimeout(resolve, 300))

  const pick = (selector: string): Record<string, unknown> | null => {
    const el = document.querySelector(selector) as HTMLElement | null
    if (!el) return null
    const style = getComputedStyle(el)
    const rect = el.getBoundingClientRect()
    return {
      size: `${Math.round(rect.width)}x${Math.round(rect.height)}`,
      display: style.display,
      opacity: style.opacity,
      visibility: style.visibility,
      background: style.backgroundColor,
      color: style.color,
    }
  }

  const rootStyle = getComputedStyle(document.documentElement)
  const themeNode = document.getElementById("siyuan-kit-default-theme") as HTMLStyleElement | null
  const base = {
    themeVars: {
      primary: rootStyle.getPropertyValue("--b3-theme-primary").trim(),
      surface: rootStyle.getPropertyValue("--b3-theme-surface").trim(),
      background: rootStyle.getPropertyValue("--b3-theme-background").trim(),
    },
    themeInjected: themeNode ? "yes" : "no",
    styleSheetCount: document.styleSheets.length,
    body: pick("body"),
    appShell: pick(".app-shell"),
    panel: pick(".git-push-panel"),
    panelFirstChild: pick(".git-push-panel > *"),
  }

  // 打开真实的「添加项目」弹窗：验证 .gp-mask / .gp-dialog 的可见性与文案
  const addButton = document.querySelector(".gp-add-dropdown-btn") as HTMLElement | null
  addButton?.click()
  await new Promise(resolve => setTimeout(resolve, 200))
  const addItem = document.querySelector(".gp-add-item") as HTMLElement | null
  addItem?.click()
  await new Promise(resolve => setTimeout(resolve, 500))

  // 探针字段是逐步补进去的（下面还会动态加 darkMode），用宽松索引类型避免 TS2339
  const data: Record<string, unknown> = {
    ...base,
    panelText: (document.querySelector(".git-push-panel")?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 160),
    gitPushDialog: {
      opened: Boolean(document.querySelector(".gp-dialog")),
      mask: pick(".gp-mask"),
      dialog: pick(".gp-dialog"),
      title: document.querySelector(".gp-dialog-title")?.textContent?.trim() ?? "",
      bodyText: (document.querySelector(".gp-dialog-body")?.textContent ?? "").trim().slice(0, 60),
    },
  }

  // 暗色切换：设置 data-theme 后复核 body 背景是否跟随主题变量
  const previousTheme = document.documentElement.dataset.theme
  document.documentElement.dataset.theme = "dark"
  await new Promise(resolve => setTimeout(resolve, 120))
  const darkBackground = getComputedStyle(document.body).backgroundColor
  const darkSurface = getComputedStyle(document.documentElement).getPropertyValue("--b3-theme-surface").trim()
  if (previousTheme === undefined) delete document.documentElement.dataset.theme
  else document.documentElement.dataset.theme = previousTheme
  data.darkMode = { bodyBackground: darkBackground, surfaceVar: darkSurface }
  ;(window as unknown as Record<string, unknown>).__uiProbe = data
  console.log("[uiprobe]", JSON.stringify(data))
}

/** 把启动结果交给自动化门禁（主进程轮询该字段后退出） */
function publishSelfCheck(ok: boolean, detail: string): void {
  const summary = {
    versions: {
      node: process.versions.node,
      electron: process.versions.electron,
      chrome: process.versions.chrome,
    },
    checks: [{ name: "gitPush 初始化", ok, detail }],
    ok,
  }
  ;(window as unknown as Record<string, unknown>).__gitdeskSelfCheck = summary
  console.log("[selfcheck]", JSON.stringify(summary))
}

onMounted(async () => {
  try {
    manager.value = await bootstrapGitPush()
    // 集成门禁（scripts/it.cjs）需要驱动真实 manager；桌面端本就具备 Node 全权限
    ;(window as unknown as Record<string, unknown>).__gitDeskManager = manager.value
    // 等一轮渲染后再确认面板真的落到 DOM（避免「初始化成功但模板抛错」误报通过）
    await nextTick()
    const panel = document.querySelector(".git-push-panel")
    const childCount = panel?.childElementCount ?? 0
    publishSelfCheck(childCount > 0, `面板已渲染，一级子节点 ${childCount} 个`)
    if (isUiProbe) await publishUiProbe()
  } catch (error) {
    failure.value = error instanceof Error ? error.message : String(error)
    console.error("[gitdesk] 初始化失败:", error)
    showMessage(`初始化失败：${failure.value}`, 0, "error")
    publishSelfCheck(false, failure.value)
  }
})

onUnmounted(() => {
  manager.value?.destroy()
  manager.value = null
})
</script>

<template>
  <div class="app-shell">
    <GitPushPanel
      v-if="manager"
      :i18n="gitPushI18n"
      :plugin="pluginFacade"
      :manager="manager"
      mode="dock"
    />
    <div v-else class="app-boot">
      <span v-if="failure" class="app-boot__error">启动失败：{{ failure }}</span>
      <span v-else class="app-boot__loading">正在初始化…</span>
    </div>
  </div>

  <!-- UI 探针：仅 --ui-probe 启动时可见，用于给自动化检查提供真实渲染节点 -->
  <Dialog v-if="isUiProbe" v-model:visible="probeVisible" header="UI 探针弹窗" size="small">
    <p>用于检查弹窗是否可见、有尺寸、有背景色。</p>
    <template #footer>
      <span>footer</span>
    </template>
  </Dialog>

  <HostToaster />
</template>

<style scoped>
.app-boot {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  opacity: 0.7;
}

.app-boot__error {
  color: #cf222e;
}
</style>