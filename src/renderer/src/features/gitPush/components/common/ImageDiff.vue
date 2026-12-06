<!-- gitPush 图片差异：左右并排展示「修改前 / 修改后」两版位图（只读，纯展示） -->
<template>
  <div class="gp-imgdiff">
    <div class="gp-imgdiff__pane">
      <div class="gp-imgdiff__label">
        <span>{{ i18n.imageDiffBefore }}</span>
        <span
          v-if="oldPath"
          class="gp-imgdiff__path"
          :title="oldPath"
        >{{ oldPath }}</span>
        <span
          v-if="before.bytes"
          class="gp-imgdiff__size"
        >{{ formatBytes(before.bytes) }}</span>
      </div>
      <div class="gp-imgdiff__frame">
        <img
          v-if="before.status === 'ok' && before.dataUrl"
          :src="before.dataUrl"
          :alt="`${i18n.imageDiffBefore} ${oldPath || filePath}`"
        >
        <span
          v-else
          class="gp-imgdiff__missing"
        >{{ sideText(before) }}</span>
      </div>
    </div>

    <div class="gp-imgdiff__pane">
      <div class="gp-imgdiff__label">
        <span>{{ i18n.imageDiffAfter }}</span>
        <span
          class="gp-imgdiff__path"
          :title="filePath"
        >{{ filePath }}</span>
        <span
          v-if="after.bytes"
          class="gp-imgdiff__size"
        >{{ formatBytes(after.bytes) }}</span>
      </div>
      <div class="gp-imgdiff__frame">
        <img
          v-if="after.status === 'ok' && after.dataUrl"
          :src="after.dataUrl"
          :alt="`${i18n.imageDiffAfter} ${filePath}`"
        >
        <span
          v-else
          class="gp-imgdiff__missing"
        >{{ sideText(after) }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
// 只负责两版图片的并排呈现；取数与大小上限在 managers/ImageDiffOps。
// 一律用 <img src="data:...">：CSP 允许 data:，且 <img> 里的 svg 不会执行脚本。
import type { ImageSide } from "../../managers/ImageDiffOps"
import { formatBytes } from "@/utils/format"

const props = defineProps<{
  i18n: Record<string, any>
  /** 当前路径（右侧「修改后」） */
  filePath: string
  /** 重命名/复制前路径（左侧「修改前」展示用；缺省同 filePath） */
  oldPath?: string
  before: ImageSide
  after: ImageSide
}>()

/** 该版本不可预览的原因文案 */
function sideText(side: ImageSide): string {
  if (side.status === "tooLarge") {
    return props.i18n.imageDiffTooLarge.replace("{0}", formatBytes(side.bytes ?? 0))
  }
  return props.i18n.imageDiffMissing
}
</script>

<style lang="scss">
@use "../../styles/ImageDiff.scss";
</style>
