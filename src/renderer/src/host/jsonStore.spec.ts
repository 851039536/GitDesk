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

  it("重命名失败时由底层直接抛出，不在宿主门面重复把 false 转成异常", async () => {
    rename.mockRejectedValue(new Error("rename failed"))

    await expect(writeJsonSlot("star-projects", [{ starred: true }]))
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

  it("删除排在已开始的写入之后，不能让排队的写把文件恢复出来", async () => {
    let releaseRename: () => void = () => undefined
    const renameGate = new Promise<void>((resolve) => {
      releaseRename = resolve
    })
    let firstRename = true
    rename.mockImplementation(async (from: string, to: string) => {
      if (firstRename) {
        firstRename = false
        await renameGate
      }
      await actualFs.rename(from, to)
    })

    const writing = pluginFacade.saveData("star-projects", [{ starred: true }])
    await vi.waitFor(() => expect(rename).toHaveBeenCalledTimes(1))
    const removing = pluginFacade.removeData("star-projects")
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(remove).not.toHaveBeenCalled()

    releaseRename()
    await Promise.all([writing, removing])
    await expect(actualFs.stat(nodePath.join(dir, "star-projects.json"))).rejects.toMatchObject({ code: "ENOENT" })
  })

  it("同一文件的写、删、写按调用顺序生效", async () => {
    const first = pluginFacade.saveData("order", { value: 1 })
    const removing = pluginFacade.removeData("order")
    const last = pluginFacade.saveData("order", { value: 2 })

    await Promise.all([first, removing, last])
    await expect(pluginFacade.loadData("order")).resolves.toEqual({ value: 2 })
  })

  it("只有文件不存在算没有数据；空文件与损坏 JSON 都是读取失败", async () => {
    const storage = new PluginStorage(pluginFacade)
    await expect(storage.loadSafe("missing")).resolves.toEqual({ ok: true, value: null })

    await actualFs.writeFile(nodePath.join(dir, "empty.json"), "")
    await expect(storage.loadSafe("empty")).resolves.toMatchObject({ ok: false })

    await actualFs.writeFile(nodePath.join(dir, "broken.json"), "{")
    await expect(storage.loadSafe("broken")).resolves.toMatchObject({ ok: false })
    await expect(pluginFacade.loadData("broken")).rejects.toThrow("读取本地存储失败：broken")
  })

  it("非 ENOENT 的读取拒绝也能穿过 loadSafe，不能被当成默认值", async () => {
    await actualFs.writeFile(nodePath.join(dir, "denied.json"), "[]")
    const readFile = vi.fn(actualFs.readFile)
    readFile.mockRejectedValueOnce(Object.assign(new Error("denied"), { code: "EACCES" }))
    ;(mocks.node as { fs: { promises: { readFile: unknown } } }).fs.promises.readFile = readFile

    const storage = new PluginStorage(pluginFacade)
    await expect(storage.loadSafe("denied")).resolves.toMatchObject({ ok: false })
  })
})
