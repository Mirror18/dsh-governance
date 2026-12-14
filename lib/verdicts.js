/**
 * 验证闭环判定（纯函数，便于测试与复用）。
 *
 * 背景（2026-12-06 用户拍板）：把原独立 CLI `dsh-gate` 的语义并入治理插件，
 * 只保留一个插件承载「程序强制约束」。CLI 的价值在于判据统一，插件的价值在于
 * **事前拦截**（tools/pre-execute 能在工具执行前 ask 或拒绝），二者合并取长。
 *
 * 设计边界（重要，勿扩大）：
 *  - 本模块**只读**文件，不写、不改任何状态。写 verdict 仍由 agent 跑本区闸门脚本完成
 *    （或保留的 CLI）。插件负责「该验证的时候提醒你验证」，不代替你验证。
 *  - 命中缺失时返回 ask（人审），**不自动拒绝**。与 policy.js 既有哲学一致：
 *    文本/路径匹配必可绕过，自动拒绝会给出「已拦截」的错觉；ask 漏匹配只等于没问。
 *  - verdict 判定是「存在性 + 时间覆盖」近似：verdict 不带 taskId，故按
 *    「本区 agent/verdicts/ 里存在 startedAt >= 本次执行的合格 verdict」判定。
 *
 * 触发时机（用户选：第一次需要验证的工具调用时）：
 *  - 工具名在 VERIFY_TRIGGERS 内（git commit/push、dsh-gate、taskboard 状态变更）；
 *  - 且本区没有 VERIFY.md → ask「先 dsh-gate init」；
 *  - 或有 VERIFY.md 但本区没有任何合格 verdict → ask「交付前先跑闸」。
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { readGates as readGatesShared, verdictTimes as verdictTimesShared } from './verify-md.mjs'

export { resolveInRoot, isQualifiedVerdict, readGates, verdictTimes } from './verify-md.mjs'

/** 触发「需要验证」的工具集合。只取真正会落地结果的动作，避免纯读工具被打扰。 */
export const VERIFY_TRIGGER_TOOLS = new Set([
  'bash',
  'terminal_send',
  'shell',
  'run_code',
  'terminal_open',
  'taskboard_move',
  'taskboard_execution_report',
])

/**
 * 「命令位置」前缀：行首、或 `;` `&&` `||` `|` 之后（允许带空白、sudo/环境变量前缀）。
 * 不能只用 `\b`：那样 `echo git commit`、`grep "git commit"` 也会命中，
 * 把纯只读操作误判成交付动作。
 *
 * 注意：命令名与可选绝对路径必须整体在同一组内，否则 `(?:/…)?git` 会让
 * 空路径前缀自己占位匹配，`echo git commit` 仍会在 `echo ` 后面命中。
 */
const CMD_START = String.raw`(?:(?<=^)|(?<=[;|&(]))[ \t]*`

/** 真正的「交付动作」判定：git commit/push、taskboard 移入 review、提交执行报告。 */
const FINALIZE_PATTERNS = [
  {
    id: 'git-finalize',
    re: new RegExp(
      String.raw`${CMD_START}(?:sudo\s+|env\s+\S+\s+|command\s+|time\s+|\w+=\S*\s+)*` +
      String.raw`(?:\/[\w./-]*\/)?git` +
      String.raw`\s+(?:(?:-c\s+\S+|-C\s+\S+|--no-pager|--git-dir=\S+|--work-tree=\S+)\s+)*` +
      String.raw`(?:commit|push)(?![\w-])`,
      'm'
    ),
  },
]

/** 只取真正执行的命令字段（与 policy.js 同口径）。 */
const CMD_KEYS = new Set(['command', 'text', 'script', 'code'])

/** 从工具参数里抽命令文本。 */
export function commandTexts (args) {
  const out = []
  if (!args || typeof args !== 'object') return out
  for (const [key, value] of Object.entries(args)) {
    if (typeof value === 'string' && CMD_KEYS.has(key)) out.push(value)
    if (Array.isArray(value) && value.every((v) => typeof v === 'string')) out.push(value.join(' '))
  }
  return out
}

/**
 * 这次调用是否「要求交付」。taskboard_move 只有目标状态是 in_review 才算。
 * @param {string} toolName - 工具名
 * @param {unknown} args - 解析后的参数
 * @returns {boolean}
 */
export function isFinalizeCall (toolName, args) {
  if (!VERIFY_TRIGGER_TOOLS.has(toolName)) return false
  if (toolName === 'taskboard_move') {
    const to = args && typeof args === 'object' ? args.status : undefined
    return to === 'in_review'
  }
  if (toolName === 'taskboard_execution_report') return true
  return commandTexts(args).some((text) => FINALIZE_PATTERNS.some((p) => p.re.test(text)))
}

/** 交付前 verdict 的有效窗口（与 ask 判定、自动跑闸共用一份）。 */
export const VERDICT_MAX_AGE_MS = 6 * 60 * 60 * 1000

export function hasRecentPassingVerdict (root, now, maxAgeMs) {
  return verdictTimesShared(root).some((t) => t <= now && now - t <= maxAgeMs)
}

/**
 * 验证闭环判定入口。开关开启、且这次是交付动作时，检查本区状态。
 * @param {object} input
 * @param {string} input.toolName
 * @param {unknown} input.args
 * @param {string|undefined} input.root - 本会话工作区绝对路径（拿不到则不判定）
 * @param {number} [input.now]
 * @param {number} [input.verdictMaxAgeMs]
 * @param {boolean} input.verifyEnabled
 * @returns {object|undefined} ask 决策或 undefined
 */
export function evaluateVerify ({
  toolName,
  args,
  root,
  now = Date.now(),
  verdictMaxAgeMs = VERDICT_MAX_AGE_MS,
  verifyEnabled,
}) {
  if (verifyEnabled !== true) return undefined
  if (!isFinalizeCall(toolName, args)) return undefined
  // 拿不到工作区路径就不判定：宁可漏问，不误伤全体。
  if (typeof root !== 'string' || root === '') return undefined

  let abs
  try { abs = resolve(root) } catch { return undefined }
  try { if (!statSync(abs).isDirectory()) return undefined } catch { return undefined }

  const gates = readGatesShared(abs, { nullIfAbsent: true })
  if (gates === null) {
    return {
      kind: 'ask',
      reason: `治理环提醒：本工作区还没有 VERIFY.md（${abs}），无法判定「什么算通过」。\n先跑: dsh-gate init（幂等，已存在则只补缺）\n若本区确实不需要验证闭环，请明确告知用户后继续。`,
      displayReason: '治理环：本区未初始化验证闭环，先 dsh-gate init',
    }
  }
  // S1 空骨架分流（2026-12-13 m00545）：有 VERIFY.md 但零真实闸门时，发「去跑闸」
  // 是无解的——根本没闸可跑。改发「补闸门声明」ask，把人引导到写 name: path 行。
  if (Object.keys(gates).length === 0) {
    return {
      kind: 'ask',
      reason: `治理环提醒：本区有 VERIFY.md，但还没有声明任何闸门（S1 空骨架）。\n请先在 VERIFY.md 写一条闸门声明，格式：\n  gate-name: agent/gates/gate-name.mjs\n声明并跑过一次闸门、产出合格 verdict 后，交付 ask 才会静音。\n若本次改动确实无需验证，请说明理由后再继续。`,
      displayReason: '治理环：本区 VERIFY.md 尚无闸门，先补闸门声明',
    }
  }
  if (hasRecentPassingVerdict(abs, now, verdictMaxAgeMs)) return undefined
  return {
    kind: 'ask',
    reason: `治理环提醒：本区有 VERIFY.md 但最近 ${Math.round(verdictMaxAgeMs / 3600000)} 小时内没有合格 verdict。\n交付前先跑: dsh-gate gate <name>，再用 dsh-gate verify <verdict> 确认判据未失效。\n若本次改动确实无需验证，请说明理由后再继续。`,
    displayReason: '治理环：交付前无近期合格 verdict，先跑闸',
  }
}
