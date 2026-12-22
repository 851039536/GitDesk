import { promises as actualFs } from "node:fs"
import { tmpdir } from "node:os"
import nodePath from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  node: null as unknown,
  file: "",
  encrypt: async (value: string): Promise<string> => (value ? `enc:${value}` : ""),
  decrypt: async (value: string): Promise<string> => (
    value.startsWith("enc:") ? value.slice(4) : value
  ),
}))

vi.mock("@/utils/nodeModules", () => ({
  getNodeModules: () => mocks.node,
}))
vi.mock("./appPaths", () => ({
  getAppPaths: () => ({ settingsFile: mocks.file }),
}))
vi.mock("@/utils/settingsCrypto", () => ({
  encryptSettingStrict: (value: string) => mocks.encrypt(value),
  decryptSettingStrict: (value: string) => mocks.decrypt(value),
}))

describe("应用设置的提交契约", () => {
  let rename: ReturnType<typeof vi.fn>
  let dir: string
  let settings: typeof import("./settings")

  beforeEach(async () => {
    dir = await actualFs.mkdtemp(nodePath.join(tmpdir(), "gitdesk-settings-"))
    mocks.file = nodePath.join(dir, "settings.json")
    mocks.encrypt = async (value: string) => (value ? `enc:${value}` : "")
    mocks.decrypt = async (value: string) => (
      value.startsWith("enc:") ? value.slice(4) : value
    )
    rename = vi.fn(actualFs.rename)
    mocks.node = {
      fs: {
        promises: {
          mkdir: actualFs.mkdir,
          writeFile: actualFs.writeFile,
          readFile: actualFs.readFile,
          rename,
          rm: actualFs.rm,
        },
      },
      path: nodePath,
    }
    vi.spyOn(console, "error").mockImplementation(() => undefined)
    vi.resetModules()
    settings = await import("./settings")
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    mocks.node = null
    await actualFs.rm(dir, { recursive: true, force: true })
  })

  it("改名失败时不提交内存，原文件保持上一份设置", async () => {
    await expect(settings.saveSettings({ theme: "dark" })).resolves.toBe(true)
    rename.mockRejectedValueOnce(new Error("rename failed"))

    await expect(settings.saveSettings({ theme: "light", aiApiKey: "new-secret" })).resolves.toBe(false)

    expect(settings.getSettings().theme).toBe("dark")
    expect(settings.getSettings().aiApiKey).toBe("")
    const onDisk = JSON.parse(await actualFs.readFile(mocks.file, "utf8")) as Record<string, unknown>
    expect(onDisk.theme).toBe("dark")
    expect(onDisk.aiApiKey).toBe("")
    expect(onDisk.aiApiKey).not.toBe("new-secret")
  })

  it("慢保存期间提交的第二次补丁按调用顺序合并，两者都落盘", async () => {
    let releaseEncrypt: () => void = () => undefined
    const encryptGate = new Promise<void>((resolve) => {
      releaseEncrypt = resolve
    })
    let first = true
    mocks.encrypt = async (value: string) => {
      if (first) {
        first = false
        await encryptGate
      }
      return `enc:${value}`
    }

    const firstSave = settings.saveSettings({ theme: "dark" })
    await vi.waitFor(() => expect(first).toBe(false))
    const secondSave = settings.saveSettings({ aiModel: "latest" })
    releaseEncrypt()

    await expect(firstSave).resolves.toBe(true)
    await expect(secondSave).resolves.toBe(true)
    expect(settings.getSettings()).toMatchObject({ theme: "dark", aiModel: "latest" })
    const onDisk = JSON.parse(await actualFs.readFile(mocks.file, "utf8")) as Record<string, unknown>
    expect(onDisk).toMatchObject({ theme: "dark", aiModel: "latest" })
  })

  it("保存尚未落定时主动重读会等它完成，不能把旧磁盘值写回内存", async () => {
    let releaseEncrypt: () => void = () => undefined
    const encryptGate = new Promise<void>((resolve) => {
      releaseEncrypt = resolve
    })
    let first = true
    mocks.encrypt = async (value: string) => {
      if (first) {
        first = false
        await encryptGate
      }
      return value ? `enc:${value}` : ""
    }

    const saving = settings.saveSettings({ theme: "dark" })
    await vi.waitFor(() => expect(first).toBe(false))
    const reloading = settings.loadSettings()
    releaseEncrypt()

    await expect(saving).resolves.toBe(true)
    await expect(reloading).resolves.toMatchObject({ theme: "dark" })
    expect(settings.getSettings().theme).toBe("dark")
  })

  it("加密失败时不写明文、不提交缓存，后续保存仍能执行", async () => {
    mocks.encrypt = async () => {
      throw new Error("encrypt failed")
    }

    await expect(settings.saveSettings({ aiApiKey: "top-secret" })).resolves.toBe(false)
    expect(settings.getSettings().aiApiKey).toBe("")
    await expect(actualFs.stat(mocks.file)).rejects.toMatchObject({ code: "ENOENT" })

    mocks.encrypt = async (value: string) => `enc:${value}`
    await expect(settings.saveSettings({ theme: "dark" })).resolves.toBe(true)
    expect(settings.getSettings().theme).toBe("dark")
  })

  it("损坏的设置读取失败后，直接保存也不能用默认缓存把它覆盖", async () => {
    await actualFs.writeFile(mocks.file, "{broken", "utf8")

    await expect(settings.loadSettings()).rejects.toThrow("读取设置失败")
    await expect(settings.saveSettings({ theme: "dark" })).resolves.toBe(false)
    await expect(actualFs.readFile(mocks.file, "utf8")).resolves.toBe("{broken")

    await actualFs.writeFile(mocks.file, "{}", "utf8")
    await expect(settings.saveSettings({ theme: "dark" })).resolves.toBe(true)
  })

  it("严格解密失败不把密文当成可继续保存的明文", async () => {
    await actualFs.writeFile(mocks.file, JSON.stringify({ aiApiKey: "enc:damaged" }), "utf8")
    mocks.decrypt = async () => {
      throw new Error("decrypt failed")
    }

    await expect(settings.loadSettings()).rejects.toThrow("读取设置失败")
    await expect(settings.saveSettings({ aiModel: "latest" })).resolves.toBe(false)
    await expect(actualFs.readFile(mocks.file, "utf8")).resolves.toContain("enc:damaged")
  })
})
