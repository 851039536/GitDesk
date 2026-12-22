/**
 * 宿主 Plugin 门面
 *
 * 业务代码到处写 `plugin.loadData / saveData / plugin.name / plugin.i18n`，
 * 这里用一个最小门面顶替思源的 Plugin 实例，使 `PluginStorage`、`TypedStorage`
 * 以及各 managers 的构造签名都不需要改。
 */
import { gitPushI18n } from "./i18n"
import { readJsonSlot, removeJsonSlot, writeJsonSlot } from "./jsonStore"
import { getSettings } from "./settings"

export interface HostPlugin {
  name: string
  i18n: Record<string, unknown>
  /** 供 getApiConfigFromPlugin 同步读取（字段名沿用插件设置） */
  readonly settings: Record<string, unknown>
  loadData: <T = unknown>(key: string) => Promise<T | null>
  saveData: (key: string, data: unknown) => Promise<void>
  removeData: (key: string) => Promise<void>
}

export const pluginFacade: HostPlugin = {
  name: "gitdesk",
  i18n: gitPushI18n,
  get settings() {
    return getSettings() as unknown as Record<string, unknown>
  },
  async loadData<T = unknown>(key: string): Promise<T | null> {
    return readJsonSlot<T>(key)
  },
  async saveData(key: string, data: unknown): Promise<void> {
    // 对齐思源语义：写空串等价于删除
    if (data === "" || data === undefined) {
      await removeJsonSlot(key)
      return
    }
    await writeJsonSlot(key, data)
  },
  async removeData(key: string): Promise<void> {
    await removeJsonSlot(key)
  },
}
