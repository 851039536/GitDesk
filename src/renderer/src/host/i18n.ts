/**
 * 应用内 i18n
 *
 * 108 个业务组件全部通过 props 拿 `i18n` 对象（`i18n.xxx`），
 * 因此这里保持「一个响应式对象 + setLocale 整体覆盖」的最小方案，
 * 不引入 vue-i18n，模板零改动。
 */
import { reactive } from "vue"
import enUS from "@/i18n/en_US.json"
import zhCN from "@/i18n/zh_CN.json"

export type AppLocale = "zh_CN" | "en_US"

/** 分片：键结构沿用原插件（含 enableGitPush / gitPush 顶层分组） */
const SHARDS: Record<AppLocale, typeof zhCN> = { zh_CN: zhCN, en_US: enUS }

let currentLocale: AppLocale = "zh_CN"

/** Git 功能文案对象（模板直接读 i18n.xxx） */
export const gitPushI18n = reactive({ ...SHARDS.zh_CN.gitPush }) as Record<string, unknown>

/** 当前语言 */
export function getLocale(): AppLocale {
  return currentLocale
}

/** 切换语言（就地覆盖，保持对象引用不变） */
export function setLocale(locale: AppLocale): void {
  currentLocale = locale
  Object.assign(gitPushI18n, SHARDS[locale].gitPush)
}