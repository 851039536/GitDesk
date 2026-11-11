// src/utils/aiApi.spec.ts — 错误响应体解析单测
//
// 覆盖重点：优先取服务端 error.message（401 的响应体带缩进有多行，整段塞进提示会变成乱码）、
// 兼容 error 为字符串 / message 在顶层的两种写法、非 JSON 响应截断 200 字符、空响应体返回空串。
import { describe, expect, it } from "vitest"
import { extractApiErrorDetail } from "./aiApi"

describe("extractApiErrorDetail", () => {
  it("嵌套 error.message：只取那一句，不带 JSON 外壳", () => {
    const raw = `{
    "error": {
        "message": "Invalid API Key",
        "param": "Please provide valid API Key",
        "code": "401",
        "type": "invalid_key"
    }
}`
    expect(extractApiErrorDetail(raw)).toBe("Invalid API Key")
  })

  it("error 为字符串时直接使用", () => {
    expect(extractApiErrorDetail(`{"error":"rate limit exceeded"}`)).toBe("rate limit exceeded")
  })

  it("message 在顶层时也能取到", () => {
    expect(extractApiErrorDetail(`{"message":"model not found"}`)).toBe("model not found")
  })

  it("非 JSON 响应（网关 HTML / 纯文本）截断到 200 字符", () => {
    const raw = `<html>${"x".repeat(500)}</html>`
    const out = extractApiErrorDetail(raw)
    expect(out).toHaveLength(200)
    expect(out.startsWith("<html>")).toBe(true)
  })

  it("空响应体返回空串，调用方据此不拼接多余空格", () => {
    expect(extractApiErrorDetail("   ")).toBe("")
  })
})
