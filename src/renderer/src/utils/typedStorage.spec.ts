import { describe, expect, it, vi } from "vitest"
import { TypedStorage } from "./typedStorage"
import type { PluginStorage } from "./pluginStorage"

function reader(readSafe: () => Promise<{ ok: true, value: unknown } | { ok: false, error: unknown }>): PluginStorage {
  return {
    loadSafe: vi.fn(readSafe),
    load: vi.fn(async () => {
      const result = await readSafe()
      return result.ok ? result.value : null
    }),
    save: vi.fn(async () => undefined),
  } as unknown as PluginStorage
}

describe("TypedStorage 的严格读取", () => {
  it("键不存在仍用默认值，新字段缺失仍与默认值合并", async () => {
    const missing = new TypedStorage(
      reader(async () => ({ ok: true, value: null })),
      "missing",
      { enabled: true, label: "default" },
    )
    await expect(missing.loadStrict()).resolves.toEqual({ enabled: true, label: "default" })

    const oldShape = new TypedStorage(
      reader(async () => ({ ok: true, value: { label: "saved" } })),
      "old-shape",
      { enabled: true, label: "default" },
    )
    await expect(oldShape.loadStrict()).resolves.toEqual({ enabled: true, label: "saved" })
  })

  it("读取失败抛错，不能返回默认数组", async () => {
    const storage = reader(async () => ({ ok: false, error: new Error("EACCES") }))
    const typed = new TypedStorage(storage, "projects", [] as string[])

    await expect(typed.loadStrict()).rejects.toThrow("读取存储失败：projects")
  })

  it("已有值类型不符时严格读取拒绝，宽松入口才回退默认值", async () => {
    const storage = {
      loadSafe: vi.fn(async () => ({ ok: true as const, value: { not: "an array" } })),
      load: vi.fn(async () => ({ not: "an array" })),
    } as unknown as PluginStorage
    const typed = new TypedStorage(storage, "projects", [] as string[])

    await expect(typed.loadStrict()).rejects.toThrow("存储值类型不符：projects")
    await expect(typed.loadOrDefault()).resolves.toEqual([])
  })

  it("旧版本写下的布尔和数字字符串仍按合法值读取", async () => {
    const bool = new TypedStorage(
      reader(async () => ({ ok: true, value: "false" })),
      "flag",
      true,
    )
    const number = new TypedStorage(
      reader(async () => ({ ok: true, value: "10" })),
      "count",
      3,
    )
    await expect(bool.loadStrict()).resolves.toBe(false)
    await expect(number.loadStrict()).resolves.toBe(10)
  })
})
