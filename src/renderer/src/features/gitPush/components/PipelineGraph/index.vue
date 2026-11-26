<!-- 流水线关系图：静态阶段网络 + 运行中操作实时高亮（只展示真实阶段，不伪造进度） -->
<template>
  <div class="gpg-panel">
    <header class="gpg-head">
      <div class="gpg-title">
        <Icon
          icon="mdi:graph-outline"
          height="14"
        />
        <span>{{ i18n.pipelineGraphView }}</span>
      </div>
      <p class="gpg-hint">
        {{ i18n.pipelineGraphHint }}
      </p>
    </header>

    <div class="gpg-stage">
      <PipelineGraphCanvas
        :layout="layout"
        :live="live"
        :i18n="i18n"
        :entry-labels="entryLabels"
        :highlight="hoveredEntries"
        @hover-node="onHoverEntries"
      />
    </div>

    <p
      class="gpg-info"
      aria-live="polite"
    >
      {{ infoText }}
    </p>

    <section
      class="gpg-legend"
      :aria-label="i18n.pipelineGraphView"
    >
      <div
        v-for="group in legendGroups"
        :key="group.category"
        class="gpg-legend-group"
      >
        <h4 class="gpg-legend-title">
          {{ i18n[group.labelKey] }}
        </h4>
        <div class="gpg-legend-items">
          <button
            v-for="entry in group.entries"
            :key="entry.id"
            type="button"
            class="gpg-chip"
            :class="[`gpg-chip--${entryStatus(entry.id)}`, { 'is-active': hoveredEntries.includes(entry.id) }]"
            @mouseenter="onHoverEntries([entry.id])"
            @mouseleave="onHoverEntries([])"
            @focus="onHoverEntries([entry.id])"
            @blur="onHoverEntries([])"
          >
            <span
              class="gpg-chip-dot"
              aria-hidden="true"
            />
            <span class="gpg-chip-label">{{ entryLabels[entry.id] }}</span>
            <span
              v-if="chipStageText(entry.id)"
              class="gpg-chip-stage"
            >{{ chipStageText(entry.id) }}</span>
            <span
              v-if="laneCount(entry.id) > 1"
              class="gpg-chip-count"
            >×{{ laneCount(entry.id) }}</span>
          </button>
        </div>
      </div>
    </section>

    <div class="gpg-status-legend">
      <span
        v-for="status in STATUS_LEGEND"
        :key="status"
        class="gpg-status-item"
      >
        <span
          class="gpg-status-dot"
          :class="`gpg-status-dot--${status}`"
          aria-hidden="true"
        />
        {{ i18n[STATUS_LABEL_KEY[status]] }}
      </span>
    </div>
  </div>
</template>

<script setup lang="ts">
import type { OpPipelineLane, PipelineStageKey, PipelineStatus } from "../../types/pipeline"
import { Icon } from "@iconify/vue"
import { computed, onMounted, onUnmounted, ref } from "vue"
import { TimerRegistry } from "@/utils/timerRegistry"
import { fmtTemplate } from "../../utils/i18nFormat"
import { PIPELINE_STAGE_LABEL_KEY } from "../../utils/opPipeline"
import {
  buildPipelineGraphLive,
  GRAPH_CATEGORY_LABEL_KEY,
  GRAPH_CATEGORY_ORDER,
  PIPELINE_GRAPH_ENTRIES,
  PIPELINE_GRAPH_LAYOUT,
} from "../../utils/pipelineGraph"
import PipelineGraphCanvas from "./PipelineGraphCanvas.vue"

const props = defineProps<{
  i18n: Record<string, any>
  /** 全量可见 lane（项目 lane + 全局 lane），由面板统一传入 */
  lanes: OpPipelineLane[]
}>()

const layout = PIPELINE_GRAPH_LAYOUT

/** 每秒刷新运行中阶段耗时；卸载即清理 */
const timers = new TimerRegistry()
const now = ref(Date.now())
onMounted(() => timers.setInterval(() => { now.value = Date.now() }, 1000))
onUnmounted(() => timers.clearAll())

const live = computed(() => buildPipelineGraphLive(props.lanes))

/** 当前高亮的入口 id（节点悬停可同时高亮多个入口） */
const hoveredEntries = ref<string[]>([])

const entryLabels = computed<Record<string, string>>(() => {
  const labels: Record<string, string> = {}
  for (const entry of PIPELINE_GRAPH_ENTRIES) {
    labels[entry.id] = props.i18n[entry.labelKey] ?? entry.id
  }
  return labels
})

const legendGroups = GRAPH_CATEGORY_ORDER.map((category) => ({
  category,
  labelKey: GRAPH_CATEGORY_LABEL_KEY[category],
  entries: PIPELINE_GRAPH_ENTRIES.filter((entry) => entry.category === category),
}))

const STATUS_LABEL_KEY: Record<PipelineStatus, string> = {
  pending: "pipelineGraphStatusPending",
  running: "pipelineGraphStatusRunning",
  done: "pipelineGraphStatusDone",
  skipped: "pipelineGraphStatusSkipped",
  fail: "pipelineGraphStatusFail",
  canceled: "pipelineGraphStatusCanceled",
}

const STATUS_LEGEND: readonly PipelineStatus[] = [
  "pending", "running", "done", "skipped", "fail", "canceled",
]

function onHoverEntries(entryIds: string[]): void {
  hoveredEntries.value = entryIds
}

function entryStatus(entryId: string): PipelineStatus {
  return live.value.entries.get(entryId)?.status ?? "pending"
}

function laneCount(entryId: string): number {
  return live.value.entries.get(entryId)?.laneCount ?? 0
}

function stageLabel(key: PipelineStageKey): string {
  return props.i18n[PIPELINE_STAGE_LABEL_KEY[key]] ?? props.i18n.pipelineGraphUnknown ?? key
}

function statusLabel(status: PipelineStatus): string {
  return props.i18n[STATUS_LABEL_KEY[status]] ?? status
}

/** 运行中入口的阶段摘要：阶段名 + 真实百分比（未上报不显示）+ 阶段耗时 */
function runningSummary(entryId: string): string {
  const item = live.value.entries.get(entryId)
  if (!item || item.status !== "running" || !item.stageKey) return ""
  const percent = item.percent !== undefined ? ` ${item.percent}%` : ""
  const elapsed = item.stageStartedAt
    ? ` ${Math.max(0, Math.floor((now.value - item.stageStartedAt) / 1000))}s`
    : ""
  return `${stageLabel(item.stageKey)}${percent}${elapsed}`
}

function chipStageText(entryId: string): string {
  return runningSummary(entryId)
}

const infoText = computed(() => {
  if (hoveredEntries.value.length === 0) return ""
  const names = hoveredEntries.value.map((id) => {
    const label = entryLabels.value[id] ?? id
    const item = live.value.entries.get(id)
    if (!item) return label
    const summary = item.status === "running" ? runningSummary(id) : statusLabel(item.status)
    return summary ? `${label}（${summary}）` : label
  })
  return fmtTemplate(props.i18n.pipelineGraphNodeOps as string, names.join(" / "))
})
</script>

<style lang="scss">
@use "../../styles/PipelineGraph.scss";
</style>
