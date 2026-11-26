<!-- 关系图画布：纯 SVG 渲染（边在下、节点在上），只上报悬停入口集合，不持有状态 -->
<template>
  <svg
    class="gpg-canvas"
    :width="layout.width"
    :height="layout.height"
    :viewBox="`0 0 ${layout.width} ${layout.height}`"
    role="img"
    :aria-label="i18n.pipelineGraphView"
    @click="emitSelect(null)"
  >
    <g class="gpg-edges">
      <path
        v-for="edge in layout.edges"
        :key="edge.id"
        :d="edge.path"
        class="gpg-edge"
        :class="edgeClass(edge)"
      >
        <title>{{ edgeTitle(edge) }}</title>
      </path>
    </g>
    <g class="gpg-nodes">
      <g
        v-for="node in layout.nodes"
        :key="node.key"
        class="gpg-node"
        :class="[
          `gpg-node--${nodeStatus(node.key)}`,
          { 'is-dimmed': isDimmed(node.entries), 'is-selected': selectedKey === node.key },
        ]"
        :transform="`translate(${node.x} ${node.y})`"
        tabindex="0"
        role="button"
        :aria-expanded="selectedKey === node.key"
        @mouseenter="emitHover(node.entries)"
        @mouseleave="emitHover([])"
        @focus="emitHover(node.entries)"
        @blur="emitHover([])"
        @click.stop="emitSelect(node.key)"
        @keydown.enter.stop.prevent="emitSelect(node.key)"
        @keydown.space.stop.prevent="emitSelect(node.key)"
      >
        <rect
          class="gpg-node-box"
          :width="node.w"
          :height="node.h"
          :rx="6"
        />
        <rect
          v-if="node.categories.length > 0"
          class="gpg-node-cat"
          :class="`gpg-cat--${node.categories[0]}`"
          x="0"
          y="0"
          width="3"
          :height="node.h"
          :rx="1.5"
        />
        <text
          class="gpg-node-label"
          x="10"
          :y="node.h / 2 + 4"
        >{{ stageLabel(node.key) }}</text>
        <title>{{ nodeTitle(node) }}</title>
      </g>
    </g>
  </svg>
</template>

<script setup lang="ts">
import type { PipelineStageKey, PipelineStatus } from "../../types/pipeline"
import { PIPELINE_STAGE_LABEL_KEY } from "../../utils/opPipeline"
import type { GraphEdge, GraphLive, GraphLayout, GraphNode } from "../../utils/pipelineGraph"

const props = defineProps<{
  layout: GraphLayout
  live: GraphLive
  i18n: Record<string, any>
  /** 入口 id → 展示名，用于节点/边 tooltip 的「经过」列表 */
  entryLabels: Record<string, string>
  /** 当前高亮的入口 id；为空表示不暗淡任何路径 */
  highlight: string[]
  /** 当前选中的阶段（点击节点展开详情） */
  selectedKey: PipelineStageKey | null
}>()

const emit = defineEmits<{
  hoverNode: [entryIds: string[]]
  selectNode: [key: PipelineStageKey | null]
}>()

function emitHover(entryIds: readonly string[]): void {
  emit("hoverNode", [...entryIds])
}

function emitSelect(key: PipelineStageKey | null): void {
  emit("selectNode", key)
}

/** 阶段文案：走 i18n，缺失时回退到「未知阶段」再回退到键名 */
function stageLabel(key: PipelineStageKey): string {
  return props.i18n[PIPELINE_STAGE_LABEL_KEY[key]] ?? props.i18n.pipelineGraphUnknown ?? key
}

function nodeStatus(key: PipelineStageKey): PipelineStatus {
  return props.live.stages.get(key)?.status ?? "pending"
}

function isDimmed(entryIds: readonly string[]): boolean {
  return props.highlight.length > 0 && !entryIds.some((id) => props.highlight.includes(id))
}

function edgeClass(edge: GraphEdge): Record<string, boolean> {
  return {
    "is-active": props.live.activeEdgeIds.has(edge.id),
    "is-fail": edge.entries.some((id) => props.live.entries.get(id)?.status === "fail"),
    "is-dimmed": isDimmed(edge.entries),
  }
}

function entryNames(entryIds: readonly string[]): string {
  return entryIds.map((id) => props.entryLabels[id] ?? id).join(" / ")
}

function nodeTitle(node: GraphNode): string {
  return `${stageLabel(node.key)} · ${props.i18n.pipelineGraphNodeOps ?? "经过：{0}"}`.replace("{0}", entryNames(node.entries))
}

function edgeTitle(edge: GraphEdge): string {
  const from = stageLabel(edge.from)
  const to = stageLabel(edge.to)
  return `${from} → ${to} · ${entryNames(edge.entries)}`
}
</script>

<style lang="scss">
@use "../../styles/PipelineGraph.scss";
</style>
