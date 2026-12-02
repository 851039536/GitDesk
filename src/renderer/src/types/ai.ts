/**
 * AI 相关的统一类型定义
 * 消除项目中多处重复的接口定义
 */

/** API 供应商类型 */
export type AiProvider = "tongyi" | "deepseek" | "xiaomi" | "custom"

/** AI API 配置接口（统一） */
export interface AiApiConfig {
  provider: AiProvider
  model: string
  apiKey: string
  customEndpoint: string
  enableThinking?: boolean
  /** 联网搜索配置（RAG 模式） */
  searchConfig?: SearchApiConfig
}

/** DeepSeek 思考强度（官方取值：low/high/max，默认 high） */
export type DeepSeekReasoningEffort = "low" | "high" | "max"

/** AI API 调用选项 */
export interface AiCallOptions {
  systemPrompt?: string
  temperature?: number
  maxTokens?: number
  signal?: AbortSignal
  onChunk?: (chunk: string) => void
  onReasoningChunk?: (chunk: string) => void
  enableThinking?: boolean
  reasoningEffort?: DeepSeekReasoningEffort
  /** 联网搜索（RAG 模式：先搜后答，所有 provider 通用） */
  webSearch?: boolean
  /** 显式搜索关键词（优先级高于自动提取） */
  searchQuery?: string
  /** 搜索开始时回调 */
  onSearchStart?: () => void
  /** 搜索结果回调（成功时返回搜索结果列表，带来源链接） */
  onSearchResults?: (results: SearchResult[]) => void
  /** 搜索失败回调（错误信息） */
  onSearchError?: (error: string) => void
  /** 响应格式（仅 OpenAI/DeepSeek 等兼容 API 有效，强制 JSON 模式） */
  responseFormat?: { type: "json_object" } | { type: "text" }
}

/** AI 生成选项接口（用于 AIContentGenerator） */
export interface GenerateOptions {
  userInput: string
  systemPrompt: string
  temperature: number
  maxTokens: number
  context?: string
  signal?: AbortSignal
  onChunk?: (chunk: string) => void
  /** AI 模型名称（覆盖全局设置） */
  model?: string
  /** 启用思考模式（覆盖全局设置） */
  enableThinking?: boolean
  /** 思考强度（DeepSeek 思考模式：low/high/max，默认 high） */
  reasoningEffort?: DeepSeekReasoningEffort
  /** 思考过程回调（DeepSeek reasoning_content） */
  onReasoningChunk?: (chunk: string) => void
  /** 思考截断自动重试前回调（UI 层清空旧思考展示，避免新旧思考内容重复堆叠） */
  onTruncationRetry?: () => void
  /** 联网搜索（RAG 模式：先搜后答，所有 provider 通用） */
  webSearch?: boolean
  /** 显式搜索关键词（优先级高于自动提取） */
  searchQuery?: string
  /** 搜索开始时回调 */
  onSearchStart?: () => void
  /** 搜索结果回调（成功时返回搜索结果列表，带来源链接） */
  onSearchResults?: (results: SearchResult[]) => void
  /** 搜索失败回调（错误信息） */
  onSearchError?: (error: string) => void
}

// ============ 联网搜索相关类型 ============

/** 搜索引擎类型（DeepSeek 自研搜索引擎，文档 https://api-docs.deepseek.com/zh-cn/api/search/） */
export type SearchProvider = "deepseek"

/** 搜索结果条目 */
export interface SearchResult {
  title: string
  url: string
  content: string
  score?: number
}

/** 搜索 API 配置 */
export interface SearchApiConfig {
  /** 搜索引擎供应商（固定 deepseek） */
  searchProvider: SearchProvider
  /** DeepSeek API Key（复用 DeepSeek 供应商的密钥，deepseek 搜索必填） */
  deepseekApiKey: string
}
