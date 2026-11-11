// 项目配置导出/导入的宿主侧编排：文件对话框、限长读写、进度与文案提示
// 解析/合并规则在 utils/projectTransfer.ts，落盘在 managers/ProjectTransferOps.ts，本层只管「怎么和磁盘打交道」
import type { ImportPlan, ImportProgress, TransferErrorCode } from "../types/projectTransfer"
import type { GitPushManager } from "../GitPushManager"
import { computed, ref } from "vue"
import { showMessage } from "siyuan"
import { pickFiles, pickSavePath } from "@/utils/electronDialog"
import { getNodeModules } from "@/utils/nodeModules"
import { getErrorMessage } from "@/utils/stringUtils"
import { defaultSelectedKeys } from "../managers/ProjectTransferOps"
import { MAX_IMPORT_BYTES, TRANSFER_ERROR_LABEL_KEY } from "../utils/projectTransfer"

/** 弹窗页签：导出 / 导入 */
export type TransferTab = "export" | "import"

export interface UseProjectTransferOptions {
  manager: GitPushManager
  /** 业务文案表（组件通过 props 持有的同一份，动态取键用） */
  i18n: Record<string, any>
  /** 导入成功后刷新列表（由 index.vue 提供 loadProjects 等） */
  onApplied: () => Promise<void>
  /** 请求关闭弹窗（父组件用 v-if 控制挂载） */
  onClose: () => void
}

/** 导出文件默认名：带分钟级时间戳，多次导出不会互相覆盖 */
function buildExportFileName(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0")
  const date = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}`
  return `gitdesk-projects-${date}-${pad(now.getHours())}${pad(now.getMinutes())}.json`
}

export function useProjectTransfer(options: UseProjectTransferOptions) {
  const activeTab = ref<TransferTab>("export")

  // ── 导出态 ──
  const includeTags = ref(true)
  const includeTemplates = ref(true)
  const exporting = ref(false)
  const exportError = ref("")

  // ── 导入态 ──
  const importing = ref(false)
  const importError = ref("")
  const plan = ref<ImportPlan | null>(null)
  const selection = ref<Record<string, boolean>>({})
  const progress = ref<ImportProgress | null>(null)
  const sourceName = ref("")
  const sourceSize = ref(0)

  const selectedKeys = computed(() => Object.keys(selection.value).filter((key) => selection.value[key]))
  const selectedCount = computed(() => selectedKeys.value.length)

  /** 错误码 → 中文文案（`{0}` 目前只有「文件过大」用得到） */
  function errorText(code: TransferErrorCode): string {
    const key = TRANSFER_ERROR_LABEL_KEY[code]
    const text = options.i18n[key]
    const fallback = typeof text === "string" ? text : code
    return fallback.replace("{0}", String(Math.round(MAX_IMPORT_BYTES / 1024 / 1024)))
  }

  function close() {
    // 写入中不允许关闭，避免用户以为取消成功、实际已落盘一半
    if (importing.value || exporting.value) {
      return
    }
    exportError.value = ""
    resetImport()
    options.onClose()
  }

  function resetImport() {
    plan.value = null
    selection.value = {}
    progress.value = null
    importError.value = ""
    sourceName.value = ""
    sourceSize.value = 0
  }

  // ── 导出 ──

  async function handleExport(): Promise<void> {
    exportError.value = ""
    exporting.value = true
    try {
      const payload = await options.manager.buildProjectExport({
        includeTags: includeTags.value,
        includeTemplates: includeTemplates.value,
      })
      const node = getNodeModules()
      if (!node) {
        exportError.value = errorText("desktopOnly")
        return
      }
      const target = await pickSavePath(
        options.i18n.exportProjectConfig,
        buildExportFileName(new Date()),
        [{ name: "JSON", extensions: ["json"] }],
      )
      if (!target) {
        return
      }
      await node.fs.promises.writeFile(target, JSON.stringify(payload, null, 2), "utf8")
      showMessage(options.i18n.transferExportSuccess.replace("{0}", target), 5000, "info")
      options.onClose()
    } catch (error: unknown) {
      exportError.value = options.i18n.transferExportFailed.replace("{0}", getErrorMessage(error))
    } finally {
      exporting.value = false
    }
  }

  // ── 导入 ──

  async function pickFile(): Promise<void> {
    const paths = await pickFiles(
      options.i18n.transferPickFile,
      [{ name: "JSON", extensions: ["json"] }],
      false,
    )
    const target = paths?.[0]
    if (!target) {
      return
    }
    await loadFile(target)
  }

  async function loadFile(target: string): Promise<void> {
    plan.value = null
    selection.value = {}
    importError.value = ""
    progress.value = null
    const node = getNodeModules()
    if (!node) {
      importError.value = errorText("desktopOnly")
      return
    }
    try {
      const stat = await node.fs.promises.stat(target)
      if (!stat.isFile()) {
        importError.value = errorText("fileUnreadable")
        return
      }
      // 先看大小再读内容：坏文件不该先读进内存再拒绝
      if (stat.size > MAX_IMPORT_BYTES) {
        importError.value = errorText("fileTooLarge")
        return
      }
      sourceName.value = node.path.basename(target)
      sourceSize.value = stat.size
      const text = await node.fs.promises.readFile(target, "utf8")
      const result = await options.manager.previewProjectImport(text, (next) => {
        progress.value = next
      })
      if (!result.ok) {
        importError.value = errorText(result.error)
        return
      }
      plan.value = result.plan
      const next: Record<string, boolean> = {}
      for (const key of defaultSelectedKeys(result.plan.rows)) {
        next[key] = true
      }
      selection.value = next
    } catch (error: unknown) {
      importError.value = getErrorMessage(error) || errorText("fileUnreadable")
    } finally {
      progress.value = null
    }
  }

  function toggleRow(key: string) {
    selection.value = { ...selection.value, [key]: !selection.value[key] }
  }

  /** 全选 / 全不选（只作用于可勾选行） */
  function toggleAll(keys: string[]) {
    const allSelected = keys.every((key) => selection.value[key])
    const next: Record<string, boolean> = { ...selection.value }
    for (const key of keys) {
      next[key] = !allSelected
    }
    selection.value = next
  }

  async function handleApply(): Promise<void> {
    const current = plan.value
    if (!current) {
      return
    }
    const keys = selectedKeys.value
    if (keys.length === 0) {
      importError.value = options.i18n.transferImportNone
      return
    }
    importing.value = true
    importError.value = ""
    try {
      const result = await options.manager.applyProjectImport(current, keys, (next) => {
        progress.value = next
      })
      await options.onApplied()
      let message = options.i18n.transferImportSuccess
        .replace("{0}", String(result.added))
        .replace("{1}", String(result.updated))
        .replace("{2}", String(current.newCategories.length))
      if (result.skipped > 0) {
        message += options.i18n.transferImportPartial.replace("{0}", String(result.skipped))
      }
      showMessage(message, 5000, "info")
      options.onClose()
      resetImport()
    } catch (error: unknown) {
      importError.value = options.i18n.transferImportFailed.replace("{0}", getErrorMessage(error))
    } finally {
      importing.value = false
      progress.value = null
    }
  }

  return {
    activeTab,
    // 导出
    includeTags,
    includeTemplates,
    exporting,
    exportError,
    handleExport,
    // 导入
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
    // 生命周期
    close,
  }
}
