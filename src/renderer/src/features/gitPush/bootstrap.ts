/**
 * gitPush 功能启动引导
 *
 * 替代原插件的 `registerGitPush`：不再注册 Dock / 页签，只构造 manager 并完成初始化，
 * 面板由 App.vue 直接挂载。脚本会话的 pid 落盘与遗留进程清扫在这里接手。
 */
import { PluginStorage } from "@/utils/pluginStorage"
import { pluginFacade } from "@host/pluginFacade"
import { killOrphanPid } from "./managers/ScriptExecutor"
import { installScriptSessionPageGuard, scriptSessions } from "./managers/ScriptSessionStore"
import { GitPushManager } from "./types"

/** 会话 pid 落盘键（崩溃/强杀后未执行清理，下次启动据此补杀遗留进程） */
const SCRIPT_PID_KEY = "script-session-pids"

/** 持久化订阅只挂一次（会话表跨页面生命周期存活，重复挂载会重复写盘） */
let pidPersistWired = false

/** 构造并初始化 manager；调用方负责在退出时 destroy() */
export async function bootstrapGitPush(): Promise<GitPushManager> {
  // 页面卸载兜底：刷新 / 关窗不保证走统一销毁路径，须自行监听
  installScriptSessionPageGuard()

  const manager = new GitPushManager(pluginFacade)
  // 面板必须等初始化完成后再挂载：原插件在 init 末尾才挂 Dock，顺序不能提前
  await manager.init()
  await initScriptPidPersistence()
  return manager
}

/** 启动清扫上次遗留的会话进程，并把运行中 pid 持续落盘 */
async function initScriptPidPersistence(): Promise<void> {
  const storage = new PluginStorage(pluginFacade)
  const saved = await storage.load<number[]>(SCRIPT_PID_KEY)
  if (Array.isArray(saved)) {
    const current = new Set(scriptSessions.listRunningPids())
    for (const pid of saved) {
      // 只补杀上次遗留的 pid，跳过本次已启动的（防 PID 复用撞上新会话）
      if (typeof pid === "number" && !current.has(pid)) killOrphanPid(pid)
    }
  }
  await storage.save(SCRIPT_PID_KEY, scriptSessions.listRunningPids())
  if (pidPersistWired) return
  pidPersistWired = true
  scriptSessions.onPidsChange(() => {
    void storage.save(SCRIPT_PID_KEY, scriptSessions.listRunningPids())
  })
}