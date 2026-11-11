<!-- 项目配置导出/导入弹窗（导出：选范围存 JSON；导入：选文件 → 预览 → 勾选合并） -->
<template>
  <div
    ref="rootRef"
    tabindex="-1"
    class="gp-mask"
    @keydown.escape="close"
    @click.self="close"
  >
    <div class="gp-dialog gp-dialog--transfer">
      <!-- 弹窗头部 -->
      <div class="gp-dialog-header">
        <span class="gp-dialog-title">{{ i18n.transferTitle }}</span>
        <button
          class="vp-btn vp-btn--ghost vp-btn--sm"
          :disabled="importing || exporting"
          @click="close"
        >
          <Icon
            icon="mdi:close"
            height="12"
          />
        </button>
      </div>

      <!-- 页签：导出 / 导入（写入中禁用，避免中途切换） -->
      <div
        class="gp-transfer-tabs"
        role="tablist"
      >
        <button
          v-for="tab in TABS"
          :key="tab.key"
          class="gp-transfer-tab"
          :class="{ 'is-active': activeTab === tab.key }"
          role="tab"
          :aria-selected="activeTab === tab.key"
          :disabled="importing || exporting"
          @click="switchTab(tab.key)"
        >
          <Icon
            :icon="tab.icon"
            height="12"
          />
          <span>{{ i18n[tab.labelKey] }}</span>
        </button>
      </div>

      <div class="gp-dialog-body">
        <!-- ── 导出页 ── -->
        <template v-if="activeTab === 'export'">
          <div class="gp-transfer-scope">
            <label class="gp-transfer-check is-locked">
              <input
                type="checkbox"
                checked
                disabled
              >
              <span>{{ i18n.transferScopeProjects }}</span>
            </label>
            <label class="gp-transfer-check">
              <input
                v-model="includeTags"
                type="checkbox"
              >
              <span>{{ i18n.transferScopeTags }}</span>
            </label>
            <label class="gp-transfer-check">
              <input
                v-model="includeTemplates"
                type="checkbox"
              >
              <span>{{ i18n.transferScopeTemplates }}</span>
            </label>
          </div>
          <div class="gp-transfer-summary">
            {{ exportSummary }}
          </div>
          <div class="gp-transfer-hint">
            <Icon
              icon="mdi:information-outline"
              height="12"
            />
            <span>{{ i18n.transferExportHint }}</span>
          </div>
          <div
            v-if="projectCount === 0"
            class="gp-transfer-hint is-warn"
          >
            {{ i18n.transferExportEmpty }}
          </div>
          <div
            v-if="exportError"
            class="gp-error"
          >
            {{ exportError }}
          </div>
        </template>

        <!-- ── 导入页 ── -->
        <template v-else>
          <div class="gp-transfer-file-row">
            <button
              class="vp-btn vp-btn--ghost vp-btn--sm"
              :disabled="importing"
              @click="pickFile"
            >
              <Icon
                icon="mdi:file-document-outline"
                height="12"
              />
              <span>{{ i18n.transferPickFile }}</span>
            </button>
            <span
              class="gp-transfer-file-name"
              :title="sourceName"
            >{{ sourceName || i18n.transferNoFile }}</span>
            <span
              v-if="sourceSize > 0"
              class="gp-transfer-file-size"
            >{{ sizeText }}</span>
          </div>

          <template v-if="plan">
            <div class="gp-transfer-summary">
              {{ importSummary }}
            </div>
            <div
              v-if="plan.ignoredSlots > 0"
              class="gp-transfer-warn"
            >
              {{ i18n.transferWarnIgnoredSlots.replace("{0}", String(plan.ignoredSlots)) }}
            </div>
            <div
              v-if="plan.danglingCategories > 0"
              class="gp-transfer-warn"
            >
              {{ i18n.transferWarnDanglingCategory.replace("{0}", String(plan.danglingCategories)) }}
            </div>

            <div class="gp-transfer-table-wrap">
              <table class="gp-transfer-table">
                <thead>
                  <tr>
                    <th class="is-check">
                      <input
                        type="checkbox"
                        :checked="allSelected"
                        :disabled="selectableKeys.length === 0 || importing"
                        @change="toggleAll(selectableKeys)"
                      >
                    </th>
                    <th>{{ i18n.transferColStatus }}</th>
                    <th>{{ i18n.transferColItem }}</th>
                    <th>{{ i18n.transferColPath }}</th>
                    <th>{{ i18n.transferColCategory }}</th>
                    <th>{{ i18n.transferColDiff }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="row in plan.rows"
                    :key="row.key"
                  >
                    <td class="is-check">
                      <input
                        type="checkbox"
                        :checked="!!selection[row.key]"
                        :disabled="!isSelectable(row) || importing"
                        @change="toggleRow(row.key)"
                      >
                    </td>
                    <td>
                      <span
                        class="gp-transfer-badge"
                        :class="`is-${row.status}`"
                      >{{ statusText(row.status) }}</span>
                    </td>
                    <td
                      class="gp-transfer-name"
                      :title="row.project.name"
                    >
                      {{ row.project.name }}
                    </td>
                    <td
                      class="gp-transfer-path"
                      :title="row.pathIssue ? row.project.path : row.resolvedPath"
                    >
                      <span>{{ row.pathIssue ? row.project.path : row.resolvedPath }}</span>
                      <span
                        v-if="row.pathSource === 'alternate'"
                        class="gp-transfer-alt"
                      >{{ i18n.transferAlternatePath }}</span>
                    </td>
                    <td>{{ row.targetCategoryName || i18n.transferUncategorized }}</td>
                    <td class="gp-transfer-diff">
                      {{ diffText(row) }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <div class="gp-transfer-legend">
              {{ i18n.transferLegend }}
            </div>
          </template>

          <div
            v-else-if="!importError"
            class="gp-transfer-hint"
          >
            <Icon
              icon="mdi:information-outline"
              height="12"
            />
            <span>{{ i18n.transferImportHint }}</span>
          </div>

          <div
            v-if="progress"
            class="gp-transfer-progress"
          >
            {{ progressText }}
          </div>
          <div
            v-if="importError"
            class="gp-error"
          >
            {{ importError }}
          </div>
        </template>
      </div>

      <!-- 底部操作栏 -->
      <div class="gp-dialog-footer">
        <button
          class="vp-btn vp-btn--ghost vp-btn--sm"
          :disabled="importing || exporting"
          @click="close"
        >
          {{ i18n.cancel }}
        </button>
        <button
          v-if="activeTab === 'export'"
          class="vp-btn vp-btn--primary vp-btn--sm"
          :disabled="exporting || projectCount === 0"
          @click="handleExport"
        >
          <Icon
            v-if="exporting"
            icon="mdi:loading"
            class="gp-spin"
            height="12"
          />
          <span>{{ i18n.transferExportButton }}</span>
        </button>
        <button
          v-else
          class="vp-btn vp-btn--primary vp-btn--sm"
          :disabled="importing || !plan || selectedCount === 0"
          @click="handleApply"
        >
          <Icon
            v-if="importing"
            icon="mdi:loading"
            class="gp-spin"
            height="12"
          />
          <span>{{ importing ? i18n.transferImporting : `${i18n.transferImportButton} (${selectedCount})` }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
// 项目配置导出/导入弹窗：只负责渲染与交互，状态机在 useProjectTransfer
import type { GitPushManager } from "../../GitPushManager"
import type { ImportPreviewRow, ImportRowStatus, ImportStats } from "../../types/projectTransfer"
import type { TransferTab } from "../../composables/useProjectTransfer"
import { Icon } from "@iconify/vue"
import { computed } from "vue"
import { useDialogKeyboard } from "../../composables/useDialogKeyboard"
import { useProjectTransfer } from "../../composables/useProjectTransfer"
import { PROJECT_DIFF_FIELD_META } from "../../types/projectTransfer"
import { isImportRowSelectable } from "../../utils/projectTransfer"

const props = withDefaults(defineProps<{
  i18n: Record<string, any>
  manager: GitPushManager
  /** 已配置项目数（导出页汇总与空态用） */
  projectCount?: number
  /** 分类数（导出页汇总用） */
  categoryCount?: number
  /** 打开时落在哪一页 */
  initialTab?: TransferTab
  /** 导入成功后刷新列表（由 index.vue 提供：清调度缓存 + 重读项目/分类/模板） */
  refreshProjects?: () => Promise<void>
}>(), {
  projectCount: 0,
  categoryCount: 0,
  initialTab: "export",
  refreshProjects: async () => {},
})

const emit = defineEmits<{
  close: []
}>()

const TABS: { key: TransferTab, icon: string, labelKey: string }[] = [
  { key: "export", icon: "mdi:file-export-outline", labelKey: "transferTabExport" },
  { key: "import", icon: "mdi:file-import-outline", labelKey: "transferTabImport" },
]

const {
  activeTab,
  includeTags,
  includeTemplates,
  exporting,
  exportError,
  handleExport,
  importing,
  importError,
  plan,
  selection,
  progress,
  sourceName,
  sourceSize,
  selectedCount,
  pickFile,
  toggleRow,
  toggleAll,
  handleApply,
  close,
} = useProjectTransfer({
  manager: props.manager,
  i18n: props.i18n,
  onApplied: () => props.refreshProjects(),
  onClose: () => emit("close"),
})

const { rootRef } = useDialogKeyboard()
void rootRef

// 入口决定初始页签（「导出项目配置」/「导入项目配置」共用同一个弹窗）
activeTab.value = props.initialTab

const STATUS_LABEL_KEY: Record<ImportRowStatus, string> = {
  new: "transferStatusNew",
  changed: "transferStatusChanged",
  same: "transferStatusSame",
  invalid: "transferStatusInvalid",
  duplicate: "transferStatusDuplicate",
}

const FIELD_LABEL_KEY: Record<string, string> = Object.fromEntries(
  PROJECT_DIFF_FIELD_META.map((meta) => [meta.key, meta.labelKey]),
)

const selectableKeys = computed(() => (plan.value?.rows ?? []).filter(isImportRowSelectable).map((row) => row.key))
const allSelected = computed(() =>
  selectableKeys.value.length > 0 && selectableKeys.value.every((key) => selection.value[key]),
)

const exportSummary = computed(() =>
  props.i18n.transferExportSummary
    .replace("{0}", String(props.projectCount))
    .replace("{1}", String(props.categoryCount)),
)

const importSummary = computed(() => {
  const stats: ImportStats | undefined = plan.value?.stats
  if (!stats) {
    return ""
  }
  return props.i18n.transferSummary
    .replace("{0}", String(stats.total))
    .replace("{1}", String(stats.new))
    .replace("{2}", String(stats.changed))
    .replace("{3}", String(stats.same))
    .replace("{4}", String(stats.invalid + stats.duplicate))
})

const sizeText = computed(() => {
  if (sourceSize.value <= 0) {
    return ""
  }
  if (sourceSize.value < 1024) {
    return `${sourceSize.value} B`
  }
  return `${(sourceSize.value / 1024).toFixed(1)} KB`
})

const progressText = computed(() => {
  const current = progress.value
  if (!current) {
    return ""
  }
  const template = current.phase === "validate"
    ? props.i18n.transferValidating
    : props.i18n.transferDetectingRemotes
  return template.replace("{0}", String(current.current)).replace("{1}", String(current.total))
})

function switchTab(tab: TransferTab) {
  activeTab.value = tab
}

function isSelectable(row: ImportPreviewRow): boolean {
  return isImportRowSelectable(row)
}

function statusText(status: ImportRowStatus): string {
  const text = props.i18n[STATUS_LABEL_KEY[status]]
  return typeof text === "string" ? text : status
}

/** 差异列：只对「有差异」行展示字段中文名，其余给占位符 */
function diffText(row: ImportPreviewRow): string {
  if (row.status !== "changed" || row.diffFields.length === 0) {
    return "-"
  }
  return row.diffFields
    .map((field) => {
      const text = props.i18n[FIELD_LABEL_KEY[field] ?? field]
      return typeof text === "string" ? text : field
    })
    .join("、")
}
</script>

<style lang="scss">
@use "../../styles/ProjectTransferDialog.scss";
</style>
