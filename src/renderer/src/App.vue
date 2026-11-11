<!--
  GitDesk 根组件

  启动时构造并初始化 GitPushManager，就绪后挂载 Git 主面板；
  初始化失败给出可读错误而不是白屏。自检结果写入 window.__gitdeskSelfCheck，
  供 GITDESK_SMOKE=1 的自动化门禁读取。
-->
<script setup lang="ts">
import { nextTick, onMounted, onUnmounted, shallowRef } from "vue"
import { showMessage } from "siyuan"
import { gitPushI18n } from "@host/i18n"
import HostToaster from "@host/HostToaster.vue"
import { pluginFacade } from "@host/pluginFacade"
import { bootstrapGitPush } from "@/features/gitPush/bootstrap"
import GitPushPanel from "@/features/gitPush/index.vue"
import type { GitPushManager } from "@/features/gitPush/types"

const manager = shallowRef<GitPushManager | null>(null)
const failure = shallowRef("")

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