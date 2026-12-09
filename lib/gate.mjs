/**
 * 验证闭环的五个动作（init / plan / gate / verify / audit）。
 *
 * 设计约束（2026-12-06 用户拍板「把 dsh-gate 结合到插件本身的能力当中」）：
 *  - **绝不调用 `process.exit()`**：这些函数跑在宿主进程里，exit 会把 dsh-web 整个关掉。
 *    每个函数返回 `{ exit, stdout, stderr }`，由调用方决定怎么呈现：
 *    CLI 外壳打印后 process.exit(exit)；插件走路由返回 JSON；agent 工具包装成工具结果。
 *  - **不依赖 cwd**：所有路径都由调用方传入 `root`（工作区绝对路径）。CLI 传 process.cwd()，
 *    插件传会话 `header.cwd`。这样同一份判定在两种入口下语义一致。
 *  - **只读 + 写本区**：写 `VERIFY.md` / `agent/verdicts/` / `agent/记忆回流.md`，都在 root 之内。
 *    不写 root 之外的任何路径。
 *
 * 退出码语义（与 CLI 一致，唯一真话）：0 通过 / 1 红灯 / 2 用法错。
 */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, writeFileSync, readdirSync } from 'node:fs'
import { join, resolve, basename, sep } from 'node:path'
import { homedir } from 'node:os'
import { readGates as readGatesShared, resolveInRoot, verdictTimes } from './verify-md.mjs'
import { mkdirInsideRoot } from './core/safety.js'

/** 只接受 .mjs/.js —— 闸门脚本就是 node 脚本，别的后缀不该被 spawn。 */
const SCRIPT_EXTS = ['.mjs', '.js']

/** 本地日期（避免 UTC 在 CST 00:00–08:00 把「今天」写成昨天）。 */
function localDate (d = new Date()) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** 统一结果形状。 */
function result (exit, stdout = '', stderr = '') {
  return { exit, stdout, stderr }
}

// ---------------------------------------------------------------- VERIFY.md

/** VERIFY.md 闸门声明，唯一实现在 lib/verify-md.mjs（与 verdicts.js 共用）。 */
export const readGates = (root) => readGatesShared(root)

// ---------------------------------------------------------------- init

/** 幂等：已存在的普通文件就保留，只补缺。符号链接或越出工作区时 exit 1，不写到区外。 */
export function cmdInit (root, args = []) {
  const region = args[0] || basename(root)
  const created = []
  const kept = []
  const verifyPath = join(root, 'VERIFY.md')
  let verifyKind = 'missing'
  try {
    const st = lstatSync(verifyPath)
    verifyKind = st.isSymbolicLink() ? 'symlink' : st.isFile() ? 'file' : 'other'
  } catch (err) {
    if (!err || err.code !== 'ENOENT') return result(1, '', `FAIL 无法检查 VERIFY.md：${err.message}`)
  }
  if (verifyKind === 'symlink' || verifyKind === 'other') {
    return result(1, '', 'FAIL VERIFY.md 不是普通文件（符号链接或特殊文件），拒绝写入')
  }
  if (verifyKind === 'file') {
    kept.push(verifyPath)
  } else {
    writeFileSync(verifyPath, `# VERIFY.md —— ${region}

本区「什么算通过」的程序判据。闸门由 dsh-governance 插件与 dsh-gate 共用同一份解析；新工作区改这一份即适配，不用改全局约定。

## 闸门（name: 脚本路径，相对本工作区根）
\`\`\`
# 例：把下面的注释换成真实闸门脚本
# docs-index-sync: agent/gates/docs-index-sync.mjs
\`\`\`

## 记忆载体
- 教训回流：agent/记忆回流.md（症状 / 原因 / 修正 三段）
- verdict：agent/verdicts/<date>-<gate>.json

## 明确不做什么
- （本区不靠什么验证，写清楚以免被套用别的区）

_由 dsh-gate init 生成于 ${localDate()}；判据随本区演进自行修改。_
`, 'utf8')
    created.push(verifyPath)
  }
  const agent = mkdirInsideRoot(root, join(root, 'agent'))
  if (!agent.ok) return result(1, '', `FAIL ${agent.message}`)
  for (const name of ['verdicts', 'gates']) {
    const logical = join(root, 'agent', name)
    const existed = existsSync(logical)
    const sub = mkdirInsideRoot(root, join(agent.realDir, name))
    if (!sub.ok) return result(1, '', `FAIL ${sub.message}`)
    if (!existed) created.push(logical + '/')
  }
  const memo = join(agent.realDir, '记忆回流.md')
  let memoKind = 'missing'
  try {
    const st = lstatSync(memo)
    memoKind = st.isSymbolicLink() ? 'symlink' : st.isFile() ? 'file' : 'other'
  } catch (err) {
    if (!err || err.code !== 'ENOENT') return result(1, '', `FAIL 无法检查记忆回流.md：${err.message}`)
  }
  if (memoKind === 'file') {
    kept.push(memo)
  } else if (memoKind === 'missing') {
    writeFileSync(memo, `# 记忆回流（${region}）\n\n每次红灯/纠正写一条，格式：\n\n## <gate>@<ISO 时间>\n- 症状：\n- 原因：\n- 修正：\n`, 'utf8')
    created.push(join(root, 'agent', '记忆回流.md'))
  } else {
    return result(1, '', 'FAIL 记忆回流.md 不是普通文件（符号链接或特殊文件），拒绝写入')
  }
  const lines = []
  if (!created.length) {
    lines.push(`PASS 本区已初始化，无需改动（${region}）`)
    for (const k of kept) lines.push(`  已有  ${k}`)
  } else {
    lines.push(`PASS 已初始化 ${region}：`)
    for (const c of created) lines.push(`  新建  ${c}`)
    for (const k of kept) lines.push(`  保留  ${k}`)
  }
  // 部分存在时也要明说「保留了哪些」，否则调用方无法确认没被覆盖。
  if (created.length && !kept.some((k) => /VERIFY\.md$/.test(k))) {
    lines.push('  VERIFY.md 为本轮新建')
  }
  lines.push('下一步：在 VERIFY.md 声明你的闸门脚本，然后 gate / verify / audit')
  return result(0, lines.join('\n'))
}

// ---------------------------------------------------------------- plan

function section (text, title) {
  const lines = text.split('\n')
  const re = new RegExp(`^##\\s+${title}(?:\\s|$)`)
  const idx = lines.findIndex((l) => re.test(l))
  if (idx < 0) return ''
  const out = []
  for (let i = idx + 1; i < lines.length; i++) {
    if (/^##\s/.test(lines[i])) break
    out.push(lines[i])
  }
  return out.join('\n')
}

/** 前置计划闸：必须有「目标文件」路径条目 +「验证」可执行命令，且不引用已退役约束。 */
export function cmdPlan (root, args = []) {
  const file = args[0]
  if (!file) return result(2, '', '用法: dsh-gate plan <plan-file>')
  // 围栏：计划文件必须在 root 内（原 CLI 用 cwd，插件改用 root，绝对路径一律拒）。
  const abs = resolveInRoot(root, file)
  if (!abs) return result(2, '', `FAIL 计划文件必须在本工作区内（相对路径）: ${file}`)
  if (!existsSync(abs)) return result(1, '', `FAIL 计划文件不存在: ${file}`)
  const text = readFileSync(abs, 'utf8')
  const fails = []
  const targets = section(text, '目标文件')
  const pathLines = targets.split('\n').filter((l) => /(?:^|\s)[^\s]*[/.][^\s]*(?:\.md|\.mjs|\.js|\.ts|\.py|\.json|\.yml|\.yaml|\/)/.test(l))
  if (!pathLines.length) fails.push('「目标文件」段没有任何文件路径条目')
  const verify = section(text, '验证')
  const hasCmd = /```[\s\S]*```/.test(verify) || /\b(node|bash|sh|npm|pnpm|npx|python3?|dsh-gate)\b/.test(verify)
  if (!verify.trim() || !hasCmd) fails.push('「验证」段没有可执行的验证命令（需代码块或 node/bash/dsh-gate 命令）')
  const cpath = join(root, 'agent', 'CONSTITUTION.md')
  if (existsSync(cpath)) {
    const retired = [...readFileSync(cpath, 'utf8').matchAll(/\|\[retired\]\|[\s\S]*?~~(.+?)~~/g)].map((m) => m[1].trim())
    const active = text.split('\n').filter((l) => !/退役|retired|已弃|替代|~~/.test(l)).join('\n')
    // 只报「命中了第几条退役约束」，不回显约束原文：回显会让 plan 变成读任意文件的侧信道。
    retired.forEach((t, i) => { if (t && active.includes(t)) fails.push(`计划把已退役约束当作活约束引用（第 ${i + 1} 条退役约束）`) })
  }
  if (fails.length) return result(1, [`plan: 检查 ${file}`, ...fails.map((f) => `FAIL ${f}`)].join('\n'))
  return result(0, `plan: 检查 ${file}\nPASS 计划可验证（有目标文件 + 验证命令），且未引用已退役约束`)
}

// ---------------------------------------------------------------- gate

function criteriaHash (scriptPath) {
  return createHash('sha256').update(readFileSync(scriptPath)).digest('hex').slice(0, 16)
}

function verdictPathFor (root, gate) {
  return join(root, 'agent', 'verdicts', `${localDate()}-${gate}.json`)
}

/** 跑 VERIFY.md 声明的闸门并产 verdict（带 criteriaHash，脚本一改旧 verdict 自动失效）。 */
export function cmdGate (root, args = []) {
  const name = args[0]
  if (!name || name.startsWith('-')) return result(2, '', '用法: dsh-gate gate <name> [--force]')
  const force = args.includes('--force')
  const verifyPath = join(root, 'VERIFY.md')
  if (!existsSync(verifyPath)) {
    return result(1, '', `FAIL 本区没有 VERIFY.md（${verifyPath}）—— 尚未初始化，无法判定「什么算通过」。\n     先跑: dsh-gate init     （幂等，可随时重跑）`)
  }
  const gates = readGates(root)
  // 安全边界：闸门脚本只能来自本区 VERIFY.md 的声明，且必须落在 root 内。
  // 曾经支持的 `script=<绝对路径>` 逃生口已删除（可执行任意 node 脚本，安全评审 H2）。
  const scriptRel = gates[name]
  if (!scriptRel) return result(1, '', `FAIL VERIFY.md 未声明闸门「${name}」。先在 VERIFY.md 加 "${name}: <脚本路径>"`)
  const script = resolveInRoot(root, scriptRel, { exts: SCRIPT_EXTS })
  if (!script) return result(1, '', `FAIL 闸门脚本必须在本工作区内: ${scriptRel}`)
  if (!existsSync(script)) return result(1, '', `FAIL 闸门脚本不存在: ${scriptRel}`)
  const verdictDir = mkdirInsideRoot(root, join(root, 'agent', 'verdicts'))
  if (!verdictDir.ok) return result(1, '', `FAIL ${verdictDir.message}`)
  const vpath = join(verdictDir.realDir, `${localDate()}-${name}.json`)
  try {
    const st = lstatSync(vpath)
    if (!st.isFile()) return result(1, '', `FAIL verdict 路径不是普通文件（符号链接或特殊文件），拒绝写入: ${vpath}`)
    if (!force) return result(2, '', `今日 verdict 已存在且未失效: ${vpath}\n重跑加 --force`)
  } catch (err) {
    if (!err || err.code !== 'ENOENT') return result(1, '', `FAIL 无法检查 verdict：${err.message}`)
  }
  const hash = criteriaHash(script)
  const startedAt = new Date().toISOString()
  const run = spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8', timeout: 120_000 })
  const finishedAt = new Date().toISOString()
  const tail = `${run.stdout || ''}\n${run.stderr || ''}`.split('\n').map((s) => s.trimEnd()).filter(Boolean).slice(-30)
  const verdict = {
    gate: name,
    criteriaHash: hash,
    startedAt,
    finishedAt,
    exit: run.status ?? 1,
    pass: run.status === 0,
    outputTail: tail,
    runner: 'dsh-governance/dsh-gate',
    workspace: root,
  }
  writeFileSync(vpath, `${JSON.stringify(verdict, null, 2)}\n`)
  return result(verdict.exit, `${tail.join('\n')}\n\nverdict → ${vpath} (exit=${verdict.exit})`)
}

// ---------------------------------------------------------------- verify

/**
 * 重放校验 verdict：字段齐全、记录为通过、判据 hash 未变。
 *
 * 安全边界（安全评审 M1）：verdict 路径必须落在本工作区 `agent/verdicts/` 内。
 * 否则 `verify /home/.../任意.json` 就成了「读任意文件 + 回显字段」的侧信道。
 */
export function cmdVerify (root, args = []) {
  const file = args[0]
  if (!file) return result(2, '', '用法: dsh-gate verify <verdict.json>')
  const abs = resolveInRoot(root, file, { exts: ['.json'] })
  if (!abs) return result(2, '', `FAIL verdict 必须在本工作区内（相对路径）: ${file}`)
  const vdir = resolve(join(root, 'agent', 'verdicts'))
  if (abs !== vdir && !abs.startsWith(vdir + sep)) {
    return result(1, '', `FAIL verdict 只能放在 agent/verdicts/ 下: ${file}`)
  }
  if (!existsSync(abs)) return result(1, '', `FAIL verdict 不存在: ${file}`)
  let v
  // 坏 JSON 是常见状态（编辑器截断、磁盘满写一半、agent 写错），必须给红灯而不是抛异常：
  // 这些函数跑在宿主进程里，抛出会变成 500，甚至未捕获 rejection 关掉 dsh-web。
  try { v = JSON.parse(readFileSync(abs, 'utf8')) } catch {
    return result(1, '', `FAIL verdict 是坏 JSON: ${file}`)
  }
  const need = ['gate', 'criteriaHash', 'exit', 'pass', 'startedAt', 'outputTail']
  const missing = need.filter((k) => !v || typeof v !== 'object' || !(k in v))
  if (missing.length) return result(1, '', `FAIL verdict 缺字段: ${missing.join(', ')}`)
  if (!v.pass) return result(1, '', `FAIL verdict 记录为未通过（exit=${v.exit}）: ${v.gate}`)
  const gates = readGates(root)
  const declared = gates[v.gate]
  const candidates = declared
    ? [resolveInRoot(root, declared, { exts: SCRIPT_EXTS })].filter(Boolean)
    : []
  // 兼容未在 VERIFY.md 声明的旧 verdict：只在固定的两个目录里找，不认任意路径。
  candidates.push(join(root, 'agent', 'gates', `${v.gate}.mjs`), join(root, 'scripts', `${v.gate}.mjs`))
  const script = candidates.find((p) => existsSync(p))
  if (!script) return result(1, '', `FAIL 闸门脚本已不存在（判据无法校验）: ${v.gate}`)
  const hash = criteriaHash(script)
  if (hash !== v.criteriaHash) return result(1, '', `FAIL 判据已变更（hash ${v.criteriaHash} → ${hash}），verdict 失效，需重跑 dsh-gate gate`)
  return result(0, `PASS verdict 完整且判据未变: ${v.gate} @ ${v.startedAt}`)
}

// ---------------------------------------------------------------- audit

/**
 * 事后审计：本工作区已 in_review 但无覆盖其执行时间的合格 verdict 的任务。
 * verdict 不带 taskId，按「任务所属工作区 + 任务最后执行时间」近似匹配——输出里如实说明。
 */
export function cmdAudit (root, args = [], { allowAll = false } = {}) {
  // --all 只给本地 CLI 用（人要总览全机欠账）；插件里默认拒绝，避免跨区台账经 GUI 外泄（安全评审 M2）。
  const all = args.includes('--all') && allowAll === true
  const home = homedir()
  const tbPath = join(home, '.dsh', 'dsh-taskboard.json')
  const wsPath = join(home, '.dsh', 'storages', 'workspace.json')
  if (!existsSync(tbPath)) return result(0, 'FAIL 找不到看板台账；audit 跳过（不误报）')
  const tb = JSON.parse(readFileSync(tbPath, 'utf8'))
  const wsMap = {}
  let wsId = null
  if (existsSync(wsPath)) {
    const ws = JSON.parse(readFileSync(wsPath, 'utf8'))
    const table = ws.tables?.workspaces || ws.workspaces || {}
    const cwd = resolve(root)
    for (const [id, meta] of Object.entries(table)) {
      const p = meta?.path
      if (!p) continue
      wsMap[id] = p
      if (!wsId && resolve(p) === cwd) wsId = id
    }
  }
  if (!wsId && !all) {
    return result(1, '', 'FAIL 无法识别当前工作区（registry 里没有 path 等于 cwd 的记录）：' + resolve(root) +
      '\n     为避免把它区任务当成本区欠账，已拒绝执行。复验: dsh-gate audit --all')
  }
  const tasks = (tb.tasks || []).filter((t) =>
    t.status === 'in_review' && t.trashedAt === void 0 && (all ? true : t.workspaceId === wsId))

  const deficits = []
  const unparsable = []
  const seen = new Set()
  let totalVerdicts = 0
  for (const t of tasks) {
    const rootForTask = wsMap[t.workspaceId] || root
    const times = verdictTimes(rootForTask)
    if (!seen.has(rootForTask)) { seen.add(rootForTask); totalVerdicts += times.length }
    const starts = (t.executions || []).map((e) => e.startedAt)
      .map((s) => new Date(s).getTime()).filter((n) => Number.isFinite(n))
    if (!starts.length && (t.executions || []).length) {
      // 执行时间坏掉时不能当「0」混进欠账计数——那会让 audit 每次都报同一张卡（狼来了）。
      unparsable.push(t)
      continue
    }
    const lastStart = starts.length ? Math.max(...starts) : 0
    if (!times.some((ts) => ts >= lastStart)) deficits.push({ t, root: rootForTask })
  }

  const head = `audit: 工作区 ${wsId ? wsId.slice(0, 8) : '(未识别)'}${all ? ' [全工作区]' : ''} · in_review 任务 ${tasks.length} · 合格 verdict(按任务所属区) ${totalVerdicts}`
  const note = '注：verdict 不带 taskId，按「任务所属工作区 + 任务最后执行时间」近似匹配；以下为疑似欠账，请人工复核。'
  // 执行时间不可解析的卡单独列出，不混进「欠账」——否则 audit 会永久报同一张卡。
  const badLines = unparsable.map((t) => `  · ${t.id} ${t.title}（执行时间不可解析，无法判定，请核对看板记录）`)
  if (!deficits.length && !unparsable.length) return result(0, `${head}\n${note}\nPASS 无明显欠账（所有 in_review 任务都有覆盖其执行时间的合格 verdict）`)
  if (!deficits.length) return result(1, [head, note, '以下任务执行时间不可解析（不计入欠账）:', ...badLines].join('\n'))
  // 输出只给工作区目录名，不给绝对路径（跨区列表容易变成路径枚举）。
  const lines = [head, note, ...deficits.map(({ t, root: r }) => `FAIL 欠账: ${t.id} ${t.title} (verdict 区: ${basename(r)})`)]
  if (unparsable.length) lines.push('以下任务执行时间不可解析（不计入欠账）:', ...badLines)
  lines.push(`共 ${deficits.length} 项疑似缺 verdict —— 请补跑闸门或确认属免验证任务。`)
  return result(1, lines.join('\n'))
}

/** 子命令表，供 CLI 与插件路由共用。 */
export const ACTIONS = {
  init: cmdInit,
  plan: cmdPlan,
  gate: cmdGate,
  verify: cmdVerify,
  audit: cmdAudit,
}
