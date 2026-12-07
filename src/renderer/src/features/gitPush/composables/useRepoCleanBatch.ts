// 全部项目体检编排：逐个仓库只读扫描，汇总「哪些项目有超阈值大文件」
//
// 与单项目体检（RepoCleanPanel 的 runScan）共用 manager.scanRepoObjects，区别只在于
// 范围、并发与结果承载：这里按项目并发 2 逐个跑、单项目失败只落 error 行不中断整轮，
// 摘要写缓存（跨会话恢复排行），明细 result 只留内存供下钻直接展示。
import type { Ref } from "vue"
import type { GitProject, GitPushManager, RepoBatchScanRow, RepoBatchScanStatus, RepoBatchScanSummary, RepoScanResult } from "../types"
import { computed, onUnmounted, ref } from "vue"
import { getErrorMessage } from "@/utils/stringUtils"
import { poolProcess } from "../utils/runtime"
import { resolveValidPath } from "../utils/project"

/**
 * 项目级并发。
 *
 * 体检单仓库要连跑 4~6 条 git（含对象全表扫描），且候选集与 Top N 明细都驻留内存；
 * 取 2（与一致性分析同口径）既能让长尾仓库不空转，又不至于把本地池瞬间占满、
 * 让用户点卡片/暂存时明显变慢。
 */
const BATCH_SCAN_CONCURRENCY = 2

/** 排行权重：有结果的在前（按体积排），异常/取消的在最后，避免一眼全是失败行 */
const STATUS_WEIGHT: Record<RepoBatchScanStatus, number> = {
  ok: 0,
  empty: 1,
  scanning: 2,
  pending: 3,
  canceled: 4,
  error: 5,
}

/** 把一次体检结果压成可持久化的摘要（Top N 明细不落盘） */
function toSummary(result: RepoScanResult, thresholdMb: number): RepoBatchScanSummary {
  const top = result.topBlobs[0]
  return {
    packSize: result.packSize,
    objectCount: result.objectCount,
    oversizedCount: result.oversizedCount,
    oversizedBytes: result.oversizedBytes,
    topBlobPath: top?.path ?? "",
    topBlobSize: top?.size ?? 0,
    scannedAt: result.scannedAt,
    thresholdMb,
  }
}

/** 状态行（项目身份统一从这里取，避免每处手拼） */
function rowOf(project: Pick<GitProject, "id" | "name" | "path">, status: RepoBatchScanStatus): RepoBatchScanRow {
  return { projectId: project.id, name: project.name, path: project.path, status }
}

export function useRepoCleanBatch(
  manager: GitPushManager,
  projects: Ref<GitProject[]>,
  thresholdMb: Ref<number>,
) {
  /** 运行时行（含 result 明细；displayRows 负责过滤已删项目与排序） */
  const rows = ref<RepoBatchScanRow[]>([])
  const running = ref(false)
  const progress = ref({ done: 0, total: 0 })
  /** 缓存里那一轮的完成时间 */
  const cachedAt = ref("")
  let controller: AbortController | null = null
  let cacheLoaded = false

  /**
   * 已展示结果是否过期：逐行比较阈值。
   *
   * 不能只看 cache 顶层的 thresholdMb：批量体检跑到一半改阈值、或之后只重扫单个项目，
   * 会出现「这一行是 50MB 口径、其余行是 10MB 口径」的混合结果，必须提示重扫。
   * 只算仍在项目列表里的行（已删除项目的旧结果不应让整轮一直显示过期）。
   */
  const stale = computed(() => {
    if (running.value) return false
    const existing = new Set(projects.value.map((project) => project.id))
    return rows.value.some((row) =>
      existing.has(row.projectId) && !!row.summary && row.summary.thresholdMb !== thresholdMb.value)
  })

  /** 展示行：过滤已删除项目 + 排序（有大文件的项目排前面） */
  const displayRows = computed<RepoBatchScanRow[]>(() => {
    const existing = new Set(projects.value.map((p) => p.id))
    return rows.value
      .filter((row) => existing.has(row.projectId))
      .sort((a, b) => {
        const weight = STATUS_WEIGHT[a.status] - STATUS_WEIGHT[b.status]
        if (weight !== 0) return weight
        const oversized = (b.summary?.oversizedBytes ?? 0) - (a.summary?.oversizedBytes ?? 0)
        if (oversized !== 0) return oversized
        return (b.summary?.packSize ?? 0) - (a.summary?.packSize ?? 0)
      })
  })

  /** 汇总（只统计有结果的项目）：共 X 个，Y 个存在超阈值大文件 */
  const summary = computed(() => {
    let total = 0
    let affected = 0
    for (const row of displayRows.value) {
      if (!row.summary) continue
      total++
      if (row.summary.oversizedCount > 0) affected++
    }
    return { total, affected }
  })

  /** 是否有可展示的结果（含缓存恢复） */
  const hasResult = computed(() => displayRows.value.length > 0)

  /** 加载跨会话缓存（只读一次；项目过滤交给 displayRows，避免项目列表尚未加载时把缓存清空） */
  async function loadCache(): Promise<void> {
    if (cacheLoaded) return
    cacheLoaded = true
    try {
      const cache = await manager.storage.repoCleanBatchCache.loadOrDefault()
      if (!cache.scannedAt || cache.rows.length === 0) return
      // 已有更新的一轮结果（例如用户先点了单项目体检）时不要覆盖
      if (running.value || rows.value.length > 0) return
      rows.value = cache.rows.map((row) => ({
        projectId: row.projectId,
        name: row.name,
        path: row.path,
        status: row.summary.objectCount === 0 ? "empty" : "ok",
        // 旧缓存没有逐行阈值字段：回退到 cache 顶层（那一轮只有一个口径）
        summary: { ...row.summary, thresholdMb: row.summary.thresholdMb ?? cache.thresholdMb },
      }))
      cachedAt.value = cache.scannedAt
    } catch (e: unknown) {
      // 缓存只是「上次结果」，读失败不该影响本次使用
      console.warn("[gitPush] 全部项目体检：加载缓存失败", getErrorMessage(e))
    }
  }
  void loadCache()

  /** 写缓存：只存有摘要的行（失败/取消是一次性状态，不固化）；至少一行成功才覆盖旧缓存 */
  async function saveCache(): Promise<void> {
    const persisted = displayRows.value
      .filter((row) => row.summary)
      .map((row) => ({
        projectId: row.projectId,
        name: row.name,
        path: row.path,
        summary: row.summary!,
      }))
    if (persisted.length === 0) return
    try {
      await manager.storage.repoCleanBatchCache.save({
        scannedAt: cachedAt.value || new Date().toISOString(),
        // 顶层阈值只服务旧缓存兼容；真实口径已逐行存在 summary.thresholdMb
        thresholdMb: thresholdMb.value,
        rows: persisted,
      })
    } catch (e: unknown) {
      console.warn("[gitPush] 全部项目体检：保存缓存失败", getErrorMessage(e))
    }
  }

  /** 跑一轮全部项目体检（单项目失败不中断；取消时在飞项目标 canceled） */
  async function runAll(): Promise<void> {
    if (running.value) return
    running.value = true
    controller = new AbortController()
    const signal = controller.signal
    const threshold = thresholdMb.value
    // 开始即快照：体检期间增删项目不影响本轮行数与下标
    const snapshot = projects.value.slice()
    rows.value = snapshot.map((project) => rowOf(project, "pending"))
    progress.value = { done: 0, total: snapshot.length }

    const results: RepoBatchScanRow[] = new Array(snapshot.length)
    try {
      await poolProcess(snapshot, BATCH_SCAN_CONCURRENCY, async (project, index) => {
        if (signal.aborted) {
          results[index] = rowOf(project, "canceled")
          progress.value.done++
          rows.value[index] = results[index]
          return
        }
        rows.value[index] = rowOf(project, "scanning")
        try {
          // 多设备兼容：按本机实际存在的路径扫描（主路径 → localPaths），避免公司电脑路径在本机 ENOENT
          const result = await manager.scanRepoObjects(resolveValidPath(project), threshold, undefined, signal)
          results[index] = {
            ...rowOf(project, result.objectCount === 0 ? "empty" : "ok"),
            summary: toSummary(result, threshold),
            result,
          }
        } catch (e: unknown) {
          const canceled = signal.aborted || (e instanceof Error && e.message === "操作已取消")
          results[index] = {
            ...rowOf(project, canceled ? "canceled" : "error"),
            error: canceled ? undefined : getErrorMessage(e) || String(e),
          }
        } finally {
          progress.value.done++
          rows.value[index] = results[index]
        }
      })
      rows.value = results.filter((row): row is RepoBatchScanRow => !!row)
      // 取消过的轮次是「半轮」：已完成行的明细可以留下供下钻，但绝不刷新缓存，
      // 否则下一会话会把「3/20 个项目」当成上次完整体检。
      if (!signal.aborted) {
        cachedAt.value = new Date().toISOString()
        await saveCache()
      }
    } catch (e: unknown) {
      // 兜底：poolProcess 本身抛错时不能让未完成的行永远停在 scanning
      const message = getErrorMessage(e) || String(e)
      for (let i = 0; i < snapshot.length; i++) {
        if (!results[i]) results[i] = { ...rowOf(snapshot[i], "error"), error: message }
      }
      rows.value = results.filter((row): row is RepoBatchScanRow => !!row)
    } finally {
      running.value = false
      controller = null
    }
  }

  /** 取消进行中的批量体检（在飞子进程被 kill，排队项直接标 canceled） */
  function cancel(): void {
    controller?.abort()
  }

  /**
   * 记录单项目体检结果（下钻后重扫 / 单项目体检完成时调用）。
   * 让「全部项目」排行与本轮单项目结果保持一致，而不是等下一次全量。
   */
  function recordResult(project: Pick<GitProject, "id" | "name" | "path">, result: RepoScanResult): void {
    const next: RepoBatchScanRow = {
      ...rowOf(project, result.objectCount === 0 ? "empty" : "ok"),
      summary: toSummary(result, thresholdMb.value),
      result,
    }
    const index = rows.value.findIndex((row) => row.projectId === project.id)
    if (index >= 0) rows.value[index] = next
    else rows.value = [...rows.value, next]
    cachedAt.value = new Date().toISOString()
    void saveCache()
  }

  // 组件卸载（切走视图）时取消：批量扫描可能连跑数分钟，不能让它在后台空转
  onUnmounted(cancel)

  return {
    /** 已过滤 + 排序的展示行（含 result 明细） */
    rows: displayRows,
    running,
    progress,
    stale,
    summary,
    hasResult,
    runAll,
    cancel,
    recordResult,
    loadCache,
  }
}
