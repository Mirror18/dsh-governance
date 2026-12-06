/**
 * 只读状态视图：面板要展示「本区声明了哪些闸门 / 哪些待审 / 已批准的 hash」。
 *
 * 为什么单独一个文件：`lib/verify-md.mjs` 是「判据唯一实现」，插件与 CLI 都要用它；
 * 而**人审记录**（`agent/gate-approvals.json`）的读取口径本应由 CLI 拥有，插件不 spawn、
 * 只按**文件格式**只读一遍，供面板展示。这里刻意不 import CLI 的任何代码——
 * 分层规则是「插件不实现判定」，展示用的读取不构成判定。
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { readApprovals, readGates, resolveInRoot } from './verify-md.mjs'
import { createHash } from 'node:crypto'

/**
 * VERIFY.md 里能当闸门跑的后缀。
 *
 * 2026-12-06 安全评审 M3：面板曾认 `.cjs`，而 CLI（`lib/gate.mjs` 的 SCRIPT_EXTS）与
 * `readGates` 的解析正则只认 `.mjs`/`.js`。结果是面板显示「已批准」而 CLI 根本跑不了它，
 * 两处口径不同就等于两套判定。这里与 CLI 对齐；`readGates` 本身也拒收 `.cjs`。
 */
const SCRIPT_EXTS = ['.mjs', '.js']

/**
 * `agent/gate-approvals.json`：`{ "<gate>": { hash, approvedAt } }`。
 *
 * 2026-12-06 安全评审 H2 修复后，这个读取口径已上移到 `lib/verify-md.mjs`
 * （判定路径也要用它，不能面板一套、判定一套）。这里只做转出，避免两份实现。
 */
export { readApprovals } from './verify-md.mjs'

/**
 * 哪些闸门脚本还没人审、或批准后又被改了。
 * 返回 `{ gate, rel, hash, reason: 'new' | 'changed' }[]`。**只读，不执行任何脚本。**
 */
export function pendingApprovals (root) {
  // nullIfAbsent：本区没有 VERIFY.md 时返回 null（不是空对象），要先兜底。
  const gates = readGates(root, { nullIfAbsent: true }) || {}
  const approved = readApprovals(root)
  const out = []
  for (const [gate, rel] of Object.entries(gates)) {
    const abs = resolveInRoot(root, rel, { exts: SCRIPT_EXTS })
    if (!abs || !existsSync(abs)) continue
    const hash = createHash('sha256').update(readFileSync(abs)).digest('hex').slice(0, 16)
    const rec = approved[gate]
    if (!rec || typeof rec.hash !== 'string') out.push({ gate, rel, hash, reason: 'new' })
    else if (rec.hash !== hash) out.push({ gate, rel, hash, reason: 'changed' })
  }
  return out
}
