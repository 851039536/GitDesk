<!-- gitPush 仓库清理右栏：BFG 风险提示（数字口径在工具栏与 KPI 卡已展示，不在右栏重复第三遍） -->
<template>
  <div class="grcp-summary">
    <!-- 标题："历史清理（BFG）" -->
    <div class="grcp-summary-title">
      <Icon
        icon="mdi:broom"
        height="12"
      />
      <span>{{ i18n.bfgTitle }}</span>
    </div>

    <!-- 风险清单：复用向导里的既有提示，避免同一件事两套说法 -->
    <ul class="grcp-summary-risks">
      <li
        v-for="tip in riskTips"
        :key="tip"
      >
        <Icon
          icon="mdi:information-outline"
          height="12"
        />
        <span>{{ tip }}</span>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
// gitPush 仓库清理右栏（纯展示：只放风险提示；可清理范围数字在 KPI 卡与吸附条各有一份，不重复）
import { computed } from "vue"
import { Icon } from "@iconify/vue"

const props = defineProps<{
  i18n: Record<string, any>
}>()

/** 风险提示（文案复用 BFG 向导的既有三条：重写历史 / HEAD 保护 / 远端需强推） */
const riskTips = computed(() => [
  String(props.i18n.bfgWarnDestructive ?? ""),
  String(props.i18n.bfgWarnHeadProtected ?? ""),
  String(props.i18n.bfgWarnForcePushAfter ?? ""),
])
</script>
