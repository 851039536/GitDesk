/**
 * AI 供应商元数据（与思源插件 superPanel 的 providers.ts 同源）
 *
 * 只保留桌面端需要的部分：下拉展示名、默认模型、模型清单。
 * i18n 键落在 `gitPush` 分组（`aiProviderTongyi` 等），缺失时回退中文名。
 */
import type { ProviderModels } from "@/config/aiModels"
import { PROVIDER_MODELS } from "@/config/aiModels"

export interface ProviderMeta {
  id: string
  /** i18n 键名（在 gitPush 分组下） */
  i18nKey: string
  /** 中文回退显示名 */
  fallbackName: string
  /** 推荐模型（common 列表第一项） */
  defaultModel: string
  /** 模型清单 */
  models: ProviderModels
}

/**
 * 供应商列表（有序）。
 * defaultModel 从清单 common 首项派生，避免「默认模型」与「模型清单」两处硬编码漂移。
 */
export const PROVIDERS: ProviderMeta[] = [
  {
    id: "tongyi",
    i18nKey: "aiProviderTongyi",
    fallbackName: "通义千问",
    defaultModel: PROVIDER_MODELS.tongyi.common[0]?.value ?? "",
    models: PROVIDER_MODELS.tongyi,
  },
  {
    id: "deepseek",
    i18nKey: "aiProviderDeepseek",
    fallbackName: "DeepSeek",
    defaultModel: PROVIDER_MODELS.deepseek.common[0]?.value ?? "",
    models: PROVIDER_MODELS.deepseek,
  },
  {
    id: "xiaomi",
    i18nKey: "aiProviderXiaomi",
    fallbackName: "小米 MiMo",
    defaultModel: PROVIDER_MODELS.xiaomi.common[0]?.value ?? "",
    models: PROVIDER_MODELS.xiaomi,
  },
  {
    id: "custom",
    i18nKey: "aiProviderCustom",
    fallbackName: "自定义 API",
    defaultModel: "",
    models: PROVIDER_MODELS.custom,
  },
]

/** 供应商 ID → 元数据 */
export const PROVIDER_MAP: Record<string, ProviderMeta> = Object.fromEntries(
  PROVIDERS.map((p) => [p.id, p]),
)

/** 取供应商默认模型（未知供应商返回空串） */
export function getDefaultModel(providerId: string): string {
  return PROVIDER_MAP[providerId]?.defaultModel ?? ""
}

/** 取供应商显示名（i18n 优先，回退中文名） */
export function getProviderDisplayName(providerId: string, i18n: Record<string, any>): string {
  const meta = PROVIDER_MAP[providerId]
  if (!meta) return providerId
  return i18n[meta.i18nKey] || meta.fallbackName
}
