/**
 * 人在面板上确认后，把本区闸门的当前脚本哈希写入 agent/gate-approvals.json。
 * 闸门名必须来自 VERIFY.md。脚本路径只从这份声明解析，不接受请求体里的路径。
 * 打开面板、加载插件都不调用这里。confirm 不是 true 时不写。
 * 架构锁定（architectureState / canApplyArchitecture）管的是首次搭建，不在这里改。
 */
import { criteriaHashOf, readApprovals, readGates, resolveInRoot, SCRIPT_EXTS } from './verify-md.mjs'
import { safeWriteInRoot } from './core/safety.js'

const GATE_NAME = /^[A-Za-z][A-Za-z0-9_-]*$/

function keepRecords (raw) {
  const out = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [name, rec] of Object.entries(raw)) {
    if (!GATE_NAME.test(name)) continue
    if (!rec || typeof rec !== 'object' || Array.isArray(rec)) continue
    if (typeof rec.hash !== 'string' || !/^[0-9a-f]{16}$/.test(rec.hash)) continue
    out[name] = {
      hash: rec.hash,
      approvedAt: typeof rec.approvedAt === 'string' ? rec.approvedAt : new Date(0).toISOString(),
    }
  }
  return out
}

export function approveDeclaredGate (root, gateName, options = {}) {
  if (options.confirm !== true) {
    return { ok: false, written: false, message: '需要 confirm: true 才写入人审记录' }
  }
  if (typeof gateName !== 'string' || !GATE_NAME.test(gateName)) {
    return { ok: false, written: false, message: '闸门名不合法' }
  }
  const gates = readGates(root, { nullIfAbsent: true })
  if (gates === null) return { ok: false, written: false, message: '本区没有 VERIFY.md' }
  const rel = gates[gateName]
  if (typeof rel !== 'string') {
    return { ok: false, written: false, message: '这个闸门不在 VERIFY.md 里' }
  }
  const script = resolveInRoot(root, rel, { exts: SCRIPT_EXTS })
  if (!script) {
    return { ok: false, written: false, message: '脚本不在本工作区，或不是 .mjs / .js' }
  }
  let hash
  try {
    hash = criteriaHashOf(script)
  } catch {
    return { ok: false, written: false, message: '读不到闸门脚本' }
  }
  if (!/^[0-9a-f]{16}$/.test(hash)) {
    return { ok: false, written: false, message: '脚本哈希不是 16 位' }
  }
  const next = keepRecords(readApprovals(root))
  const approvedAt = new Date().toISOString()
  next[gateName] = { hash, approvedAt }
  const written = safeWriteInRoot(
    root,
    'agent/gate-approvals.json',
    JSON.stringify(next, null, 2) + '\n',
    0o600,
  )
  if (!written.ok) return { ok: false, written: false, message: written.message }
  return {
    ok: true,
    written: true,
    gate: gateName,
    hash,
    approvedAt,
    file: 'agent/gate-approvals.json',
    message: '已写入 ' + gateName + ' 的当前脚本哈希 ' + hash,
  }
}
