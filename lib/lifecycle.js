/**
 * 治理环生命周期派生状态机（2026-12-13 用户拍板 m00545）。
 *
 * 单一真源：S0–S3 阶段不存盘，每次都从**可观测事实**现算：
 *  - 会话数（有没有跑过会话）
 *  - 骨架（agent/workflow.json 与 VERIFY.md 在不在）
 *  - 闸门声明数（VERIFY.md 里 `name: path` 的真实行数）
 *  - 近期合格 verdict（形状 + 声明 + hash + 人审 + 6h 时间窗，由调用方按 verdict 口径算好注入）
 *
 * 推荐流转（不强制回退，verdict 过期由 audit 报欠账，不把 stage 打回去）：
 *   init → S0（空）/ S1（骨架齐零闸门） → S2（声明首闸门） → S3（首个合格 verdict）
 *
 * 本模块只读，不写盘。读盘细节（会话目录布局、verdict 判据）刻意不在这里复制：
 * 能注入就注入（evaluateVerify 口径），不注入才用本模块内的轻量读盘兜底，
 * 让单测与生产都能拿同一把尺子。
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { homedir } from 'node:os'

export const STAGE_S0 = 'S0' // 未搭建
export const STAGE_S1 = 'S1' // 空骨架
export const STAGE_S2 = 'S2' // 成长期
export const STAGE_S3 = 'S3' // 成熟期

export const STAGE_LABELS = {
  [STAGE_S0]: '未搭建',
  [STAGE_S1]: '空骨架',
  [STAGE_S2]: '成长期',
  [STAGE_S3]: '成熟期',
}

/** 复刻宿主的 projectKey（与 architecture.js 同尺子，避免两处漂移）。 */
function projectKey (cwd) {
  if (!cwd) throw new Error('cannot encode an empty project path')
  let readable = ''
  let separatorRun = false
  for (let i = 0; i < cwd.length; i++) {
    const code = cwd.charCodeAt(i)
    const ch = String.fromCharCode(code)
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!separatorRun) readable += '-'
      separatorRun = true
    } else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch
      separatorRun = false
    } else {
      readable += '~' + code.toString(16).toUpperCase().padStart(4, '0')
      separatorRun = false
    }
  }
  return `--${(readable.replace(/^-+/, '') || 'root').slice(0, 251)}--`
}

/** 会话数兜底读盘：注入了 sessions 就不跑这段。 */
function readSessionCount (root) {
  if (typeof root !== 'string' || !isAbsolute(root)) return 0
  try {
    const home = process.env.DSH_HOME || join(homedir(), '.dsh')
    const dir = join(home, 'sessions', projectKey(root))
    if (!statSync(dir).isDirectory()) return 0
    return readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).length
  } catch {
    return 0
  }
}

/** 骨架存在性兜底读盘。 */
function readSkeleton (root) {
  if (typeof root !== 'string' || !isAbsolute(root)) {
    return { hasScheme: false, hasVerify: false }
  }
  try {
    return {
      hasScheme: existsSync(join(root, 'agent', 'workflow.json')),
      hasVerify: existsSync(join(root, 'VERIFY.md')),
    }
  } catch {
    return { hasScheme: false, hasVerify: false }
  }
}

/**
 * 闸门声明数兜底读盘（与 verify-md.mjs 的读法一致：忽略标题与说明里的冒号）。
 * 注入了 gates 就不跑这段。
 */
const NON_GATE_KEYS = new Set(['gate', 'name', 'region', 'title', 'updated', 'runner', 'workspace'])
const GATE_LINE = /^\s*([A-Za-z][\w-]*):\s*(\S+\.(?:mjs|js))\s*$/

function readGateCount (root) {
  if (typeof root !== 'string' || !isAbsolute(root)) return 0
  let text
  try {
    text = readFileSync(join(root, 'VERIFY.md'), 'utf8')
  } catch {
    return 0
  }
  let count = 0
  for (const line of text.split(/\r?\n/)) {
    const m = GATE_LINE.exec(line)
    if (!m || NON_GATE_KEYS.has(m[1].toLowerCase())) continue
    count++
  }
  return count
}

/**
 * 从可观测事实派生生命周期阶段。
 *
 * @param {string} root - 工作区绝对路径
 * @param {object} [opts] - 可注入的事实（不注入则按上面兜底读盘）
 * @param {number} [opts.sessions]
 * @param {boolean} [opts.hasScheme]
 * @param {boolean} [opts.hasVerify]
 * @param {object|number} [opts.gates] - 闸门声明对象或数量
 * @param {boolean} [opts.recentVerdict] - 本区是否有近期合格 verdict
 * @returns {{ stage: string, label: string, locked: boolean, reason: string, facts: object }}
 */
export function deriveLifecycle (root, opts = {}) {
  const sessions = numOr(opts.sessions, () => readSessionCount(root))
  const hasScheme = boolOr(opts.hasScheme, () => readSkeleton(root).hasScheme)
  const hasVerify = boolOr(opts.hasVerify, () => readSkeleton(root).hasVerify)
  const gateCount = gateCountOr(opts.gates, () => readGateCount(root))
  const recentVerdict = boolOr(opts.recentVerdict, () => false)

  const skeletonReady = hasScheme && hasVerify
  const locked = sessions > 0 || skeletonReady

  // 阶段只由可观测事实推进：骨架没齐就是 S0（哪怕有会话，会话只决定 locked）。
  // 骨架齐、零闸门 = S1；有闸门 = S2；再加近期合格 verdict 且判据仍在 = S3。
  let stage
  if (!skeletonReady) {
    stage = STAGE_S0
  } else if (gateCount === 0) {
    stage = STAGE_S1
  } else if (recentVerdict) {
    stage = STAGE_S3
  } else {
    stage = STAGE_S2
  }

  let reason
  if (sessions > 0) {
    reason = `已经跑过 ${sessions} 次会话，架构已锁定；要改请派发整理任务`
  } else if (!skeletonReady) {
    reason = '还没跑过会话，可以在这里搭第一次骨架'
  } else {
    reason = '首次骨架已搭建，架构已锁定；要改请派发整理任务'
  }

  return {
    stage,
    label: STAGE_LABELS[stage],
    locked,
    reason,
    facts: { sessions, hasScheme, hasVerify, gateCount, recentVerdict },
  }
}

function numOr (value, fallback) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback()
}

function boolOr (value, fallback) {
  return typeof value === 'boolean' ? value : fallback()
}

function gateCountOr (value, fallback) {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (value && typeof value === 'object' && !Array.isArray(value)) return Object.keys(value).length
  return fallback()
}
