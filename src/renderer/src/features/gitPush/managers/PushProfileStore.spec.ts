import type { GitPushStorage } from "../types/storage"
import { describe, expect, it, vi } from "vitest"
import { PushProfileStore } from "./PushProfileStore"

describe("推送账号加载的失败语义", () => {
  it("账号列表读取失败时抛错，不把空列表当成已加载结果", async () => {
    const loadProfiles = vi.fn(async () => {
      throw new Error("EACCES")
    })
    const storage = {
      pushProfiles: { loadStrict: loadProfiles },
      defaultPushProfileId: { loadStrict: vi.fn(async () => "") },
    } as unknown as GitPushStorage
    const store = new PushProfileStore(storage)

    await expect(store.load()).rejects.toThrow("EACCES")
    expect(loadProfiles).toHaveBeenCalledOnce()
    expect(store.hasAny()).toBe(false)

    const loadDefaults = vi.fn(async () => {
      throw new Error("EACCES")
    })
    const defaultsFail = {
      pushProfiles: { loadStrict: vi.fn(async () => []) },
      defaultPushProfileId: { loadStrict: loadDefaults },
    } as unknown as GitPushStorage
    await expect(new PushProfileStore(defaultsFail).load()).rejects.toThrow("EACCES")
    expect(loadDefaults).toHaveBeenCalledOnce()
  })
})
