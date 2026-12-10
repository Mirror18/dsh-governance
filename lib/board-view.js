/**
 * 架构看板的只读展示口径。
 *
 * 这些函数只把已经读到的文件事实收成标记（不一致 / 待审 / 红灯 / pipelineView 的段）。
 * 状态栏用前三个。pipelineView 仍放进 arch 响应，面板不画这条线。
 * 不写盘，不跑闸门，不改「什么算通过」。闸门自己的判定仍在 VERIFY.md 与 dsh-gate。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

const REFLOW_READ_CAP = 1024 * 1024

/**
 * 一份 verdict 文件在看板上算通过、红灯，还是看不懂。
 * 与闸门脚本落下的文件一致：`pass === false` 或 `exit !== 0` 算红灯，
 * `pass === true` 且 `exit === 0` 算通过。另认 synergy 样本里的 `verdict: PASS|FAIL`。
 * @param {unknown} data
 * @returns {'PASS'|'FAIL'|'UNKNOWN'}
 */
export function verdictOutcome (data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return 'UNKNOWN'
  if (data.pass === false || (typeof data.exit === 'number' && data.exit !== 0)) return 'FAIL'
  if (data.pass === true && data.exit === 0) return 'PASS'
  const word = typeof data.verdict === 'string' ? data.verdict.trim().toUpperCase() : ''
  if (word === 'FAIL' || word === 'PASS') return word
  return 'UNKNOWN'
}

/**
 * 读本区 agent/verdicts/*.json，收成按新旧排序的记录。坏文件跳过。
 * @param {string} root
 */
export function readVerdictRecords (root) {
  if (typeof root !== 'string' || root === '') return []
  const dir = join(root, 'agent', 'verdicts')
  if (!existsSync(dir)) return []
  let names
  try { names = readdirSync(dir) } catch { return [] }
  const now = Date.now()
  const out = []
  for (const name of names) {
    if (!name.endsWith('.json')) continue
    const full = join(dir, name)
    try {
      const raw = JSON.parse(readFileSync(full, 'utf8'))
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue
      const mtime = statSync(full).mtimeMs
      const startedAt = typeof raw.startedAt === 'string' ? raw.startedAt : ''
      const startedMs = startedAt ? Date.parse(startedAt) : NaN
      const ageHours = Number.isFinite(startedMs)
        ? Math.round((now - startedMs) / 3600000 * 10) / 10
        : Math.round((now - mtime) / 3600000 * 10) / 10
      const fromName = name.replace(/\.json$/, '').replace(/^\d{4}-\d{2}-\d{2}-/, '')
      const gate = typeof raw.gate === 'string' && raw.gate !== '' ? raw.gate : fromName
      out.push({
        file: name,
        gate,
        outcome: verdictOutcome(raw),
        startedAt: startedAt || new Date(mtime).toISOString(),
        ageHours,
      })
    } catch {
      // 单份坏文件不拖垮整列
    }
  }
  return out.sort((a, b) => a.ageHours - b.ageHours)
}

/** 记忆回流正文。过大或读不到就当空，避免看板为了着色去扫大文件。 */
export function readReflowText (root) {
  if (typeof root !== 'string' || root === '') return ''
  const file = join(root, 'agent', '记忆回流.md')
  try {
    const st = statSync(file)
    if (!st.isFile() || st.size > REFLOW_READ_CAP) return ''
    return readFileSync(file, 'utf8')
  } catch {
    return ''
  }
}

/**
 * 每个闸门只留最新一份。记录需带 gate；结果看 outcome，没有则看 verdict。
 * @param {Array<{ gate?: string, outcome?: string, verdict?: string, startedAt?: string, ageHours?: number }>} records
 */
export function latestVerdictByGate (records) {
  const map = {}
  const list = Array.isArray(records) ? records : []
  const sorted = [...list].sort((a, b) => {
    const aa = typeof a?.ageHours === 'number' ? a.ageHours : Number.POSITIVE_INFINITY
    const bb = typeof b?.ageHours === 'number' ? b.ageHours : Number.POSITIVE_INFINITY
    return aa - bb
  })
  for (const v of sorted) {
    if (!v || typeof v.gate !== 'string' || v.gate === '') continue
    if (map[v.gate]) continue
    const verdict = String(v.outcome || v.verdict || 'UNKNOWN').toUpperCase()
    map[v.gate] = {
      verdict,
      startedAt: typeof v.startedAt === 'string' ? v.startedAt : '',
      ageHours: typeof v.ageHours === 'number' ? v.ageHours : null,
    }
  }
  return map
}

/**
 * 左侧列表和状态栏用的三个问题标记。
 * red = 最新一份判定是红灯的闸门数，不是历史 FAIL 文件总数。
 */
export function boardSignalsFromFacts ({ fp, pending, verdicts } = {}) {
  const latest = latestVerdictByGate(verdicts)
  let red = 0
  for (const v of Object.values(latest)) {
    if (v && String(v.verdict || '').toUpperCase() === 'FAIL') red++
  }
  const declared = fp && typeof fp.declared === 'string' && fp.declared !== '' ? fp.declared : null
  const inferred = fp && typeof fp.inferred === 'string' && fp.inferred !== '' ? fp.inferred : null
  return {
    mismatch: Boolean(fp && fp.mismatch),
    pending: Array.isArray(pending) ? pending.length : 0,
    red,
    declared,
    inferred,
  }
}

/** 红灯里还没在回流正文出现锚点的份数。`##` 与 `###` 都算已写下。 */
export function countUnreflowed (records, reflowText) {
  const text = typeof reflowText === 'string' ? reflowText : ''
  let n = 0
  for (const v of Array.isArray(records) ? records : []) {
    const outcome = String(v?.outcome || v?.verdict || '').toUpperCase()
    if (outcome !== 'FAIL') continue
    const gate = typeof v.gate === 'string' ? v.gate : ''
    const started = typeof v.startedAt === 'string' ? v.startedAt : ''
    const anchor = gate && started ? `${gate}@${started}` : gate
    if (!anchor || !text.includes(anchor)) n++
  }
  return n
}

/**
 * 五阶流水线的展示段。state: ok / warn / bad / idle。
 * bad 只留给红灯本身和还没沉淀的红灯；缺规则、缺合格判定用 warn。
 * `unreflowedFailures` 仍是 synergy 健康度里那一个数（一键回流按钮认它）；
 * 线段红不红看 `pendingReflow`，把真实 verdict 文件也算进去。
 */
export function pipelineLineStages (pipeline, records, reflowText) {
  const pipe = pipeline && typeof pipeline === 'object' ? pipeline : null
  const list = Array.isArray(records) ? records : []
  if (!pipe && list.length === 0) {
    return { score: null, unreflowedFailures: 0, pendingReflow: 0, stages: [] }
  }
  const gates = pipe && pipe.gates && typeof pipe.gates === 'object' ? pipe.gates : {}
  const health = pipe && pipe.health && typeof pipe.health === 'object' ? pipe.health : {}
  const reflow = pipe && pipe.reflow && typeof pipe.reflow === 'object' ? pipe.reflow : {}
  const declared = Array.isArray(gates.declared) ? gates.declared.length : 0
  const passRecent = Number(gates.validPassCount) || 0
  const rulesPresent = Boolean(pipe && pipe.rulesPresent === true)
  const latest = latestVerdictByGate(list)
  let red = 0
  let freshPass = false
  let stalePass = false
  for (const v of Object.values(latest)) {
    if (!v) continue
    if (String(v.verdict || '').toUpperCase() === 'FAIL') red++
    else if (String(v.verdict || '').toUpperCase() === 'PASS') {
      if (typeof v.ageHours === 'number' && v.ageHours <= 6) freshPass = true
      else stalePass = true
    }
  }
  const synergyUnreflowed = Number(health.unreflowedFailures) || 0
  const pendingReflow = Math.max(synergyUnreflowed, countUnreflowed(list, reflowText))
  const score = typeof health.score === 'number' ? health.score : null
  const anchors = Number(reflow.totalAnchors) || 0

  let gateState = 'idle'
  let gateSub = '未读到裁决'
  if (pipe || list.length > 0) {
    if (red > 0) {
      gateState = 'bad'
      gateSub = red + ' 个红灯'
    } else if (passRecent > 0 || freshPass) {
      gateState = 'ok'
      gateSub = passRecent > 0 ? (passRecent + ' 份近 6 小时合格') : '近 6 小时有合格判定'
    } else if (stalePass) {
      gateState = 'warn'
      gateSub = '最近通过已超过 6 小时'
    } else if (declared > 0 || pipe) {
      gateState = 'warn'
      gateSub = declared > 0 ? '近 6 小时无合格判定' : '未声明闸门'
    }
  }

  const reflowState = pendingReflow > 0 ? 'bad' : (anchors > 0 ? 'ok' : 'idle')
  const reflowSub = pendingReflow > 0
    ? pendingReflow + ' 处红灯待沉淀'
    : (anchors > 0 ? '回流台账在位' : '尚无回流记录')

  return {
    score,
    unreflowedFailures: synergyUnreflowed,
    pendingReflow,
    stages: [
      {
        id: 'memory',
        num: '01',
        title: '长期记忆',
        sub: rulesPresent ? '项目规则在位' : '缺少 AGENTS.md',
        state: rulesPresent ? 'ok' : 'warn',
      },
      { id: 'task', num: '02', title: '任务协作', sub: '看板派发与认领', state: 'idle' },
      { id: 'run', num: '03', title: '执行环境', sub: '会话内交付', state: 'idle' },
      { id: 'gate', num: '04', title: '独立裁决', sub: gateSub, state: gateState },
      { id: 'reflow', num: '05', title: '失败沉淀', sub: reflowSub, state: reflowState },
    ],
  }
}
