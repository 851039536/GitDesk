import { promises as actualFs } from "node:fs"
import { tmpdir } from "node:os"
import nodePath from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { PluginStorage } from "@/utils/pluginStorage"
import { TypedStorage } from "@/utils/typedStorage"

const mocks = vi.hoisted(() => ({
  node: null as unknown,
  storageDir: "",
}))

vi.mock("@/utils/nodeModules", () => ({
  getNodeModules: () => mocks.node,
}))
vi.mock("./appPaths", () => ({
  getStorageDir: () => mocks.storageDir,
}))

import { writeJsonSlot } from "./jsonStore"
import { pluginFacade } from "./pluginFacade"

describe("JSON 槽写入失败契约", () => {
  let rename: ReturnType<typeof vi.fn>
  let remove: ReturnType<typeof vi.fn>
  let dir: string

  beforeEach(async () => {
    dir = await actualFs.mkdtemp(nodePath.join(tmpdir(), "gitdesk-json-store-"))
    mocks.storageDir = dir
    rename = vi.fn(actualFs.rename)
    remove = vi.fn(actualFs.rm)
    mocks.node = {
      fs: {
        promises: {
          mkdir: actualFs.mkdir,
          writeFile: actualFs.writeFile,
          readFile: actualFs.readFile,
          rename,
          rm: remove,
        },
      },
      path: nodePath,
    }
    vi.spyOn(console, "error").mockImplementation(() => {})
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    mocks.node = null
    await actualFs.rm(dir, { recursive: true, force: true })
  })

  it("重命名失败时返回 false，并由宿主门面向上抛出", async () => {
    rename.mockRejectedValue(new Error("rename failed"))

    await expect(writeJsonSlot("star-projects", [{ starred: true }])).resolves.toBe(false)
    await expect(pluginFacade.saveData("star-projects", [{ starred: true }]))
      .rejects.toThrow("写入本地存储失败：star-projects")
    await expect(actualFs.stat(nodePath.join(dir, "star-projects.json"))).rejects.toMatchObject({ code: "ENOENT" })
  })

  it("失败能穿过 PluginStorage，被 TypedStorage 转成异常", async () => {
    rename.mockRejectedValueOnce(new Error("rename failed"))
    const storage = new TypedStorage(
      new PluginStorage(pluginFacade),
      "star-projects",
      [] as Array<{ starred: boolean }>,
    )

    await expect(storage.save([{ starred: true }])).rejects.toThrow("保存存储失败：star-projects")
    await expect(storage.load()).resolves.toBeNull()
  })

  it("一次失败不会污染队列，后续写入仍会真实落盘", async () => {
    rename.mockRejectedValueOnce(new Error("rename failed"))
    const storage = new TypedStorage(
      new PluginStorage(pluginFacade),
      "star-projects",
      [] as Array<{ starred: boolean }>,
    )

    await expect(storage.save([{ starred: true }])).rejects.toThrow()
    await storage.save([{ starred: true }])

    await expect(storage.load()).resolves.toEqual([{ starred: true }])
    expect(JSON.parse(await actualFs.readFile(nodePath.join(dir, "star-projects.json"), "utf8")))
      .toEqual([{ starred: true }])
  })

  it("删除失败同样不能伪装成完成", async () => {
    await actualFs.writeFile(nodePath.join(dir, "star-projects.json"), "[]")
    remove.mockRejectedValueOnce(new Error("remove failed"))

    await expect(pluginFacade.removeData("star-projects"))
      .rejects.toThrow("删除本地存储失败：star-projects")
    await expect(actualFs.readFile(nodePath.join(dir, "star-projects.json"), "utf8")).resolves.toBe("[]")
  })
})
