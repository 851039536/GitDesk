// gitPush i18n 占位替换单一真源（纯叶子模块：不 import 任何桶/运行时，Node 单测可直接加载）
//
// 模板约定统一为 {0} {1} … 顺序占位（数值按序号逐个替换，只替换首个出现）。
// 历史上此逻辑有三份实现（index.vue tf() 可变参、htmlReport fmt() 单参、组件内联 .replace("{0}")），
// 占位风格漂移风险高；现统一委托本函数。

/**
 * 按序号替换模板占位：fmtTemplate("共 {0} 个文件，展示前 {1} 个", 200, 12)。
 * 无占位/无参数时原样返回；args 少于占位数时未替换占位保留（避免 undefined 泄漏）。
 */
export function fmtTemplate(template: string, ...args: (string | number)[]): string {
  let s = String(template ?? "")
  args.forEach((a, i) => {
    s = s.replace(`{${i}}`, String(a))
  })
  return s
}

/**
 * 把 AI 降级原因转成用户可读提示。
 *
 * 只接收结构化字段而不是 CommitMsgResult 类型，是为了让本模块继续当叶子模块
 * （不引入 managers 层的运行时依赖，Node 单测可直接加载）。
 * 生成提交与修正提交必须共用这一套口径：否则「没配密钥」在一边被说成「调用失败」，
 * 用户排查方向会被带偏。
 */
export function describeAiFallback(
  result: { fallback?: string, detail?: string },
  t: (key: string, ...args: (string | number)[]) => string,
): string {
  switch (result.fallback) {
    case "no-key":
      return t("aiFallbackNoKey")
    case "no-diff":
      return t("aiFallbackNoDiff")
    case "api-error":
      return t("aiFallbackApiError", result.detail || "-")
    case "invalid-format":
      return t("aiFallbackInvalidFormat")
    case "reasoning-leak":
      return t("aiFallbackReasoningLeak")
    default:
      // 老调用点没有 fallback 字段时的兜底文案（保留原文案，行为不退化）
      return t("aiHeuristic")
  }
}
