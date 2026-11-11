/**
 * 中文文案单一真源
 *
 * GitDesk 只提供中文界面，不再有语言切换机制。但 `features/gitPush/` 的 108 个业务组件
 * 仍通过 props 拿 `i18n` 对象（`i18n.xxx`），所以这里保留一个响应式对象作为文案表，
 * 让模板零改动；去掉 en_US 分片与 setLocale 后，运行时不再持有任何语言状态。
 */
import { reactive } from "vue"
import zhCN from "@/i18n/zh_CN.json"

/** Git 功能文案对象（模板直接读 i18n.xxx） */
export const gitPushI18n = reactive({ ...zhCN.gitPush }) as Record<string, unknown>