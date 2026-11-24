/**
 * 集成门禁脚本（在渲染进程执行）
 *
 * 用真实 git 仓库跑一遍核心链路：添加项目 → 工作区状态 → 暂存 → 暂存区 diff
 * → 提交 → 提交历史 → Stash 存取。临时仓库与项目记录在 finally 中清理。
 *
 * 由 `electron . --it` 触发（main/index.ts 的 IT_MODE）。
 */
export const IT_SCENARIO = `(async () => {
  const steps = []
  const push = (name, ok, detail) => steps.push({ name, ok, detail: detail || "" })
  const mgr = window.__gitDeskManager
  if (!mgr) return { ok: false, steps: [{ name: "manager", ok: false, detail: "未就绪" }] }

  const fs = require("node:fs")
  const os = require("node:os")
  const path = require("node:path")
  const cp = require("node:child_process")
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "gitdesk-it-"))
  let projectId = ""

  try {
    const run = (args) => cp.execFileSync("git", args, { cwd: dir, encoding: "utf8" })
    run(["init"])
    run(["config", "user.email", "it@gitdesk.local"])
    run(["config", "user.name", "GitDesk IT"])
    fs.writeFileSync(path.join(dir, "a.txt"), "hello" + String.fromCharCode(10))

    const project = await mgr.addProject("IT 自检仓库", dir)
    projectId = project.id
    push("添加项目", Boolean(project.id), dir)

    const tree1 = await mgr.getWorkingTreeStatus(dir)
    push("工作区状态", tree1.files.some((f) => f.path === "a.txt" && !f.staged), "未跟踪 a.txt")

    await mgr.stageFile(dir, "a.txt")
    const tree2 = await mgr.getWorkingTreeStatus(dir)
    push("暂存文件", tree2.files.some((f) => f.path === "a.txt" && f.staged), "a.txt 已暂存")

    const diff = await mgr.getFileDiff(dir, "a.txt", true)
    push("暂存区差异", typeof diff === "string" && diff.indexOf("+hello") >= 0, "diff 含 +hello")

    const hash = await mgr.commit(dir, "feat: 集成自检")
    push("提交", typeof hash === "string" && hash.length >= 7, String(hash).slice(0, 7))

    const log = await mgr.getCommitLog(dir, 5)
    push("提交历史", log.length > 0 && String(log[0].hash || "").length >= 7, log.length + " 条")

    // 诊断：对比原生 git 输出，区分「git 没提交上」与「解析/执行器问题」
    const rawLog = cp.execFileSync("git", ["log", "-5", "--format=%H%n%s%n%an%n%ar%n%aI%n%p"], { cwd: dir, encoding: "utf8" })
    push("git log 原始输出", rawLog.trim().length > 0, rawLog.trim().replace(/\\n/g, " | ").slice(0, 60))
    const logAll = await mgr.getCommitLog(dir, "all")
    push("提交历史(all)", logAll.length > 0, logAll.length + " 条")

    // 写操作日志：首个提交没有 headBefore 不入账，第二次提交必须留下可撤销线索
    // ⚠️ mgr.commit 返回 git 的 stdout（"[master abc123] ..."），不是 oid；前一提交 oid 从提交历史取
    const firstHash = String(log[0].hash || "")
    fs.appendFileSync(path.join(dir, "a.txt"), "second" + String.fromCharCode(10))
    await mgr.stageFile(dir, "a.txt")
    await mgr.commit(dir, "feat: 第二次提交")
    const secondHead = await mgr.getHeadHash(dir)
    const journalDir = (await mgr.getIndexStatus()).dir
    const entries = fs.readdirSync(journalDir)
      .filter((f) => f.endsWith(".journal.ndjson"))
      .flatMap((f) => {
        try {
          return fs.readFileSync(path.join(journalDir, f), "utf8").trim().split("\\n").filter(Boolean)
            .map((line) => { try { return JSON.parse(line) } catch { return null } })
        } catch { return [] }
      })
    const journalEntry = entries.find((e) => e && e.headBefore === firstHash && e.label === "feat: 第二次提交")
    push("写操作日志", Boolean(journalEntry && journalEntry.op === "commit" && journalEntry.branchBefore.length > 0),
      journalEntry ? journalEntry.headBefore.slice(0, 7) + " -> " + String(secondHead).slice(0, 7) : "无记录")

    fs.appendFileSync(path.join(dir, "a.txt"), "change" + String.fromCharCode(10))
    await mgr.stashSave(dir, "it stash")
    const stashes = await mgr.stashList(dir)
    push("Stash 保存", stashes.length > 0, stashes.length + " 条")

    await mgr.stashPop(dir, 0)
    const stashesAfter = await mgr.stashList(dir)
    push("Stash 恢复", stashesAfter.length === 0, "已弹回")

    // 分支切换（先把工作区还原，避免脏工作区干扰）
    run(["checkout", "--", "a.txt"])
    run(["branch", "feature-it"])
    await mgr.switchBranch(dir, "feature-it")
    const tree3 = await mgr.getWorkingTreeStatus(dir)
    push("切换分支", tree3.branch === "feature-it", tree3.branch)

    // 行数统计落到 SQLite（gp_project_stats / gp_file_lines）
    const stats = await mgr.scanProjectLineStats(project, () => true, true)
    push("行数统计(SQLite)", stats.fileCount >= 1 && stats.totalLines >= 1, stats.totalLines + " 行 / " + stats.fileCount + " 文件 / " + stats.source)

    // 本地提交索引目录解析（NDJSON 落盘位置）
    const indexStatus = await mgr.getIndexStatus()
    push("提交索引目录", typeof indexStatus.dir === "string" && indexStatus.dir.length > 0, indexStatus.dir)
  } catch (error) {
    push("异常", false, String((error && error.message) || error))
  } finally {
    try {
      if (projectId) await mgr.removeProject(projectId)
    } catch {}
    try {
      fs.rmSync(dir, { recursive: true, force: true })
    } catch {}
  }

  return { ok: steps.length > 0 && steps.every((s) => s.ok), steps }
})()`