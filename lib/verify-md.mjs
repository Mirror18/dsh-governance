/**
 * VERIFY.md 与 verdict 的**唯一**解析口径（2026-12-06 安全评审后的修正）。
 *
 * 为什么单独抽出来：原先 `lib/verdicts.js`（插件事前 ask 用）与 `lib/gate.mjs`
 * （跑闸 / 校验用）各写了一份 `readGates`、各写了一份「什么算合格 verdict」，
 * 结果同一个 `pass: 1` 在 ask 侧判不合格、在 audit 侧判合格。判据只能有一份实现。
 *
 * 安全边界（勿删）：
 *  - `resolveInRoot(root, rel, { exts })` 是**所有**「用户/文件给出的脚本路径」的唯一入口。
 *    绝对路径、`..` 越界一律拒绝，返回 null。没有这条路，`script=/tmp/x.mjs` 或
 *    `VERIFY.md: foo: /etc/x.mjs` 就能让宿主进程执行任意代码。
 *  - 本模块只读文件；不写、不 spawn。
 */
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, join, resolve, sep } from 'node:path'

/** 不是闸门声明的键（会出现在 VERIFY.md 头部元信息里）。 */
const NON_GATE_KEYS = ['gate', 'name', 'region', 'title', 'updated', 'runner', 'workspace']

/**
 * 把 `rel` 解析成 `root` 内的绝对路径；越界（绝对路径 / `..` 逃逸 / 符号不同根）返回 null。
 * @param {string} root
 * @param {string} rel
 * @param {{ exts?: string[] }} [opts] - 若给出 exts，要求后缀匹配（例如 ['.mjs', '.js']）
 * @returns {string|null}
 */
export function resolveInRoot (root, rel, opts = {}) {
  if (typeof rel !== 'string' || rel === '') return null
  const base = resolve(root)
  if (isAbsolute(rel)) return null
  const abs = resolve(base, rel)
  if (abs !== base && !abs.startsWith(base + sep)) return null
  if (opts.exts && !opts.exts.some((e) => abs.endsWith(e))) return null
  // 符号链接逃逸（2026-12-06 复评 H2）：resolve 不跟随软链接，root/evil.mjs -> /tmp/evil.mjs
  // 会通过上面的前缀检查，而 spawn 时会解引用。这里用真实路径再比一次。
  // 只对**已存在**的路径做 realpath；不存在的交给调用方的 existsSync 报错。
  try {
    const realBase = realpathSync(base)
    const realAbs = realpathSync(abs)
    if (realAbs !== realBase && !realAbs.startsWith(realBase + sep)) return null
  } catch {
    // base 或 abs 不存在：退回纯路径判定（后续 existsSync 会给出「不存在」）。
  }
  return abs
}

/**
 * 解析 VERIFY.md 的闸门声明（`name: path` 行）。
 * 文件不存在：
 *  - 默认返回 `{}`（「已初始化但没声明闸门」与「没初始化」由调用方看 `existsSync` 区分）；
 *  - `nullIfAbsent: true` 时返回 `null`（verdicts.js 需要这个区分）。
 * 读不了的闸门路径（绝对 / 越界）**直接忽略**，并在 `invalid` 里列出，供 UI 显示。
 * @param {string} root
 * @param {{ nullIfAbsent?: boolean }} [opts]
 * @returns {Record<string,string>|null}
 */
export function readGates (root, opts = {}) {
  const p = join(root, 'VERIFY.md')
  if (!existsSync(p)) return opts.nullIfAbsent ? null : {}
  // 安全评审 M1：这里同样是 pre-execute 的同步读，符号链接/FIFO 一律不当文件读
  // （FIFO 会让整个宿主事件循环永久阻塞，实测 node 被 124 杀掉）。
  if (!isPlainFile(p)) return opts.nullIfAbsent ? null : {}
  let text
  try { text = readFileSync(p, 'utf8') } catch { return opts.nullIfAbsent ? null : {} }
  const gates = {}
  for (const line of text.split('\n')) {
    const m = line.match(/^\s*([A-Za-z][\w-]*):\s*(\S+\.mjs|\S+\.js)\s*$/)
    if (!m || NON_GATE_KEYS.includes(m[1])) continue
    // 闸门名只允许字母数字下划线短横：它会被拼进 agent/verdicts/<date>-<name>.json 路径。
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(m[1])) continue
    if (resolveInRoot(root, m[2], { exts: ['.mjs', '.js'] }) === null) continue
    gates[m[1]] = m[2]
  }
  return gates
}

/**
 * 本区「点了名的闸门」清单，给面板 / 协同中枢用。
 *
 * 权威来源仍是 `readGates`（`name: relative/script.mjs`）。另外收录说明文字里的
 * `` `dsh-gate gate <name>` ``：有的区只在正文里点名、还没写成声明行。
 * 判定路径（免 ask）不要用这个函数——它多出来的散文名字没有脚本路径，不能放行。
 * @param {string} root
 * @returns {string[]}
 */
const PROSE_GATE_RE = /`dsh-gate\s+gate\s+([A-Za-z][A-Za-z0-9_-]*)`/g

export function collectDeclaredGateNames (root) {
  const names = []
  const seen = new Set()
  const add = (n) => {
    if (typeof n !== 'string' || !/^[A-Za-z][A-Za-z0-9_-]*$/.test(n) || seen.has(n)) return
    seen.add(n)
    names.push(n)
  }
  const gates = readGates(root)
  if (gates) for (const name of Object.keys(gates)) add(name)
  const p = join(root, 'VERIFY.md')
  if (!isPlainFile(p)) return names
  let text
  try { text = readFileSync(p, 'utf8') } catch { return names }
  for (const m of text.matchAll(PROSE_GATE_RE)) add(m[1])
  return names
}

/** 闸门脚本只认这两种后缀（与 CLI 的 SCRIPT_EXTS 一致；`.cjs` 不算，见安全评审 M3）。 */
export const SCRIPT_EXTS = ['.mjs', '.js']

/** verdict 文件大小上限：resolveScheme 在每次工具调用时都会读它，不能让一个巨文件拖垮宿主。 */
// 2026-12-06 用户拍板「压测调的太高了，这个只是我自己个人使用的项目」：
// 下面两个上限原来是按「2 万份 verdict / 256KB 方案文件」的对抗压测定的，
// 个人项目根本到不了那个量级。守卫（lstat / isPlainFile）一律保留——那是真安全，
// 与规模无关；只把「上限」压到个人项目实际规模，不为不存在的负载做优化。
const MAX_VERDICT_BYTES = 32 * 1024

/**
 * 每次判定最多扫多少个 verdict 文件（安全评审 M2）。
 * 免 ask 只关心「最近 6 小时内有没有」；个人项目一天最多几份 verdict，
 * 扫最近 40 个绰绰有余，多出的历史条目只会让 pre-execute 的同步 I/O 无谓变长。
 */
const MAX_VERDICT_SCAN = 40

/** 读文件前的常规文件守卫（安全评审 M1）：符号链接/目录/FIFO 一律不当文件读。 */
function isPlainFile (p) {
  try { return lstatSync(p).isFile() } catch { return false }
}

/**
 * `agent/gate-approvals.json`：`{ "<gate>": { hash, approvedAt } }`。
 *
 * 安全评审 H2（2026-12-06）：这个文件此前**只被面板读取**，判定路径从不看它。
 * 于是 agent 只要自己写一份 `{pass:true, exit:0, criteriaHash:<自己算的>}` 的 verdict，
 * 就能让交付 ask 永久静音——而 criteriaHash 谁都能算，它证明不了「这个脚本有人审过」。
 * 现在它是判定链的一环：verdict 合格 = 形状合格 + 闸门已声明 + 脚本未改 + **脚本已人审**。
 */
export function readApprovals (root) {
  const p = join(root, 'agent', 'gate-approvals.json')
  if (!isPlainFile(p)) return {}
  try {
    const raw = JSON.parse(readFileSync(p, 'utf8'))
    return raw && typeof raw === 'object' ? raw : {}
  } catch { return {} }
}

/** 闸门脚本的判据指纹（同 CLI `cmdGate`：sha256 前 16 位）。 */
export function criteriaHashOf (scriptPath) {
  return createHash('sha256').update(readFileSync(scriptPath)).digest('hex').slice(0, 16)
}

/**
 * 一个 verdict 是否「合格且可用于覆盖某次执行」。
 *
 * 加严（2026-12-06 安全评审 H1）：只认 `pass===true` + `startedAt` 太松 —— agent 手写
 * `{"pass":true,"startedAt":"<now>"}` 就能把整个验证闭环永久关掉。所以这里要求
 * 与 CLI `cmdVerify` 同口径的四个字段：`gate`（字符串）、`exit`（必须是 0）、
 * `criteriaHash`（16 位十六进制）、`startedAt`（可解析）。
 *
 * 注意：这里**不**校验 hash 是否等于当前脚本（需要 root，见 `isVerdictUsableAt`）。
 * 没校验 hash 的 verdict 只能算「形状合格」，不能用来免 ask。
 * @param {any} v
 * @returns {boolean}
 */
export function isQualifiedVerdict (v) {
  if (!v || typeof v !== 'object') return false
  if (v.pass !== true) return false
  if (v.exit !== 0) return false
  if (typeof v.gate !== 'string' || v.gate === '') return false
  if (typeof v.criteriaHash !== 'string' || !/^[0-9a-f]{16}$/.test(v.criteriaHash)) return false
  if (typeof v.startedAt !== 'string') return false
  return Number.isFinite(new Date(v.startedAt).getTime())
}

/**
 * 这个 verdict 在本区**此刻**还能不能用：形状合格 + 闸门在 VERIFY.md 里声明过 + 判据 hash 未变。
 *
 * 与 CLI `cmdVerify` 的唯一区别是「闸门脚本查找」：verify 允许在 `agent/gates/`、
 * `scripts/` 里找同名脚本以兼容旧 verdict；而免 ask 是**主动放行**，只认 VERIFY.md
 * 的声明（多一条来源就多一条绕过路径）。
 * @param {string} root
 * @param {any} v
 * @param {Record<string,string>} [gates] - 已解析的 VERIFY.md 声明（省掉重复读盘）
 * @returns {boolean}
 */
export function isVerdictUsableAt (root, v, gates) {
  if (!isQualifiedVerdict(v)) return false
  const declared = (gates ?? readGates(root, { nullIfAbsent: true }) ?? {})[v.gate]
  if (typeof declared !== 'string') return false
  const script = resolveInRoot(root, declared, { exts: SCRIPT_EXTS })
  if (!script || !existsSync(script)) return false
  try {
    if (!statSync(script).isFile()) return false
    if (criteriaHashOf(script) !== v.criteriaHash) return false
  } catch {
    return false
  }
  // 安全评审 H2：判据 hash 只证明「脚本没改过」，证明不了「有人审过」。
  // 必须同时满足：该闸门在 gate-approvals.json 里有记录，且记录里的 hash 与当前脚本一致。
  const rec = readApprovals(root)[v.gate]
  if (!rec || typeof rec.hash !== 'string') return false
  return rec.hash === v.criteriaHash
}

/**
 * 列出本区**此刻仍然可用**的合格 verdict 的时间戳（毫秒）。
 * 坏 JSON / 形状不合格 / hash 已失效的条目一律跳过。
 * @param {string} root
 * @returns {number[]}
 */
export function verdictTimes (root) {
  const dir = join(root, 'agent', 'verdicts')
  if (!existsSync(dir)) return []
  const gates = readGates(root, { nullIfAbsent: true })
  if (gates === null) return []

  /**
   * 安全评审 M2（2026-12-06）：这个函数在**每次工具调用**的 pre-execute 里同步跑。
   * 原先无条件遍历目录 + 逐个 statSync/readFileSync + 解析，实测 20000 个 verdict
   * 让事件循环一次阻塞 403ms —— 一个区的历史记录能拖慢整台宿主。
   *
   * 处置：只扫**最近 MAX_VERDICT_SCAN 个**（按 mtime 倒序）。免 ask 只需要「最近 6 小时内
   * 有无合格 verdict」，历史更早的文件不可能在窗口内，扫它们不改变判定结果。
   */
  let files
  try { files = readdirSync(dir).filter((f) => f.endsWith('.json')) } catch { return [] }
  if (files.length > MAX_VERDICT_SCAN) {
    const scored = []
    for (const f of files) {
      try { scored.push([f, statSync(join(dir, f)).mtimeMs]) } catch { /* 读不到就跳过 */ }
    }
    scored.sort((a, b) => b[1] - a[1])
    files = scored.slice(0, MAX_VERDICT_SCAN).map(([f]) => f)
  }

  const times = []
  for (const f of files) {
    try {
      const p = join(dir, f)
      if (statSync(p).size > MAX_VERDICT_BYTES) continue
      const v = JSON.parse(readFileSync(p, 'utf8'))
      if (isVerdictUsableAt(root, v, gates)) times.push(new Date(v.startedAt).getTime())
    } catch { /* 坏 verdict 不算合格 */ }
  }
  return times
}
