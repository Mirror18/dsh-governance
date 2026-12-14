/**
 * 审批同意后自动跑闸（2026-12-13 用户拍板「方向 B」）。
 *
 * 问题（用户 m00001 原话：「依旧会提醒 dsh-gate init 并且同意后，依旧没得执行。
 * 因为下次 git 操作的时候，依旧会出现」）：宿主 `dsh-tools/lib/pipeline.js` 的
 * `serviceAsk` 把审批结果 `allowed-once` 一对一映射成 `{ kind: 'allow' }`——只放行
 * **那一次**工具调用。ask 文案里让人跑的 `dsh-gate init` / `dsh-gate gate` 一个字
 * 都不会被执行。于是没有新 verdict，6 小时窗口一过，下次 git 提交又弹同一句 ask：
 * 「同意」被误当成「已经跑过闸」。
 *
 * 宿主已经给了扩展点：`approval/request` 是 cordis waterfall
 * （`dsh-user-approval/lib/index.js:201`）。本模块在拿到宿主**真实裁决之后**
 * （先 `await next()`，不抢先、不改写）补一步：只在本插件自己发起的验证 ask
 * 被 `allowed-once` 批准时，按本区 VERIFY.md 声明的闸门 spawn `dsh-gate`。
 *
 * 分层没变：判定仍在 CLI（插件只调不实现，见 lib/runner.mjs 头注释）。
 *
 * 硬边界（每条都有对应测试）：
 *  1. 只在 `allowed-once` 时跑；`rejected`/`cancelled`/`unavailable` 一律不跑。
 *  2. 只跑本插件 ask 对应的那一次调用（`callId` + 发起审批的 agent 对象**双重**关联），
 *     别人的审批、别的会话撞同一个 `callId` 都不碰（安全评审 M1）。
 *  3. 只在本会话**自己的**目录跑：判定根来自 `workdir` / `git -C` 的调用一律跳过——
 *     审批只授权了「这一次工具调用」，没授权执行另一个目录里 VERIFY.md 声明的脚本
 *     （安全评审 H1）。
 *  4. 6 小时内已有合格 verdict 就不重跑（安全评审 M3：自动路径不该反复撞 CLI 的当日去重）。
 *  5. 没有 VERIFY.md 时**绝不自动 init**：那等于在模型选定的目录里写骨架
 *     （安全评审 M4）。如实记一条日志，交回人决定。
 *  6. 跑闸结果**绝不影响**审批 outcome：异常、超时、CLI 缺失都只记日志。
 *
 * 仍未解决（评审 H2，既有设计缺陷，本模块不负责）：`agent/gate-approvals.json` 与
 * verdict 都放在工作区内，agent 写一份就能让 6 小时窗口静音。修它要把审批记录移出
 * 工作区并加签名，属跨模块设计变更，另行处理。
 */

/** 关联表里一条记录能活多久（秒级就够：pre-execute 与 approval 在同一次调用内）。 */
export const PENDING_TTL_MS = 5 * 60 * 1000

/** 关联表上限：长会话里防泄漏（正常情况下每次审批都会 take 掉）。 */
export const PENDING_MAX = 64

/**
 * 自动跑闸的超时。调用方已改为**不阻塞**裁决（fire-and-forget），所以这个值只限制
 * 后台子进程活多久，不再决定工具调用挂多久（安全评审 M2）。
 */
export const AUTO_GATE_TIMEOUT_MS = 120_000

/**
 * 建立「callId → 本区根 + 发起者」的关联表。
 *
 * 为什么需要它：`approval.request` 只带 `{ agent, toolName, callId, reason }`，
 * 不带工作区根；而跑闸必须知道跑哪个区的 VERIFY.md。根的来源只能是 pre-execute
 * 阶段按宿主同口径解析出来的那个，**绝不能**在审批回调里退回某个全局目录。
 *
 * 为什么还要 `owner`：`callId` 不是宿主唯一标识（缺省还是可预测的 `call-<index>`），
 * 而根级未打 scope tag 的监听会收到**所有会话**的审批。只比 `callId` 的话，另一个
 * 会话的审批可以借用/覆盖本会话的记录，把 root 换成任意目录（评审 M1）。
 *
 * @param {{ ttlMs?: number, max?: number, now?: () => number }} [opts]
 */
export function createPendingAsks ({ ttlMs = PENDING_TTL_MS, max = PENDING_MAX, now = () => Date.now() } = {}) {
  const entries = new Map()

  const prune = (t) => {
    for (const [key, value] of entries) {
      if (!(t - value.at <= ttlMs)) entries.delete(key)
    }
    // Map 保持插入序：按键删到不超上限即可（最旧的先删）。
    while (entries.size > max) {
      const oldest = entries.keys().next()
      if (oldest.done) break
      entries.delete(oldest.value)
    }
  }

  return {
    /**
     * 记一次「本插件要发的 ask」。
     *
     * 同一 `callId` 已有**未过期**记录时拒绝覆盖并返回 false：两条 ask 撞键时
     * 谁先谁赢，后到的不会被悄悄替换成另一个根（评审 M1）。
     *
     * @param {unknown} callId
     * @param {{ root?: string, sessionRoot?: string, toolName?: string, owner?: object }} info
     * @returns {boolean} 是否真的记下了（没有 callId 或撞车就 false）
     */
    remember (callId, info = {}) {
      if (typeof callId !== 'string' || callId === '') return false
      const t = now()
      prune(t)
      const existing = entries.get(callId)
      if (existing && t - existing.at <= ttlMs) return false
      entries.set(callId, { ...info, at: t })
      prune(t)
      return true
    },
    /**
     * 取走一次关联（取走即删：同一次审批不会跑两次闸）。
     *
     * `owner` 必须是登记时的同一个对象（宿主给的是同一个 agent 实例）。身份不符时
     * **不取走、不删除**——另一个会话可以撞 `callId`，但不能把别人的记录消耗掉。
     *
     * @param {unknown} callId
     * @param {object} [owner]
     * @returns {{ root?: string, sessionRoot?: string, toolName?: string, owner?: object, at: number }|undefined}
     */
    take (callId, owner) {
      if (typeof callId !== 'string' || callId === '') return undefined
      const hit = entries.get(callId)
      if (!hit) return undefined
      if (!(now() - hit.at <= ttlMs)) {
        entries.delete(callId)
        return undefined
      }
      if (hit.owner !== undefined && hit.owner !== owner) return undefined
      entries.delete(callId)
      return hit
    },
    /** 只读：当前挂了多少条（测试与排障用）。 */
    get size () { return entries.size },
    /** dispose 时清空：热重载不该把旧实例的关联留给新实例。 */
    clear () { entries.clear() },
  }
}

/**
 * 本区这一轮该跑什么。
 *
 * 只取 VERIFY.md 里**第一条**声明的闸门；顺序只来自声明，绝不接受外部输入的名字/路径。
 *
 * - 没有 VERIFY.md（`null`）→ `null`：**不自动 init**（评审 M4）；
 * - 声明里零闸门（S1 空骨架）→ `null`（**不假装跑过**）；
 * - 有闸门 → `gate <第一条>`，`stale` 时追加 `--force`（当日旧 verdict 已过 6 小时窗口，
 *   不加 `--force` 会被 CLI 的当日去重挡住，等于补跑永远无效。调用方只在「已确认没有
 *   新鲜 verdict」时才传 `stale`，所以这里不会变成无脑反复跑）。
 *
 * @param {Record<string, string>|null} gates - `readGates(root, { nullIfAbsent: true })`
 * @param {{ stale?: boolean }} [opts]
 * @returns {{ action: 'gate', args: string[], gate: string }|null}
 */
export function planAutoGate (gates, { stale = false } = {}) {
  if (gates === null || gates === undefined) return null
  if (typeof gates !== 'object') return null
  const names = Object.keys(gates).filter((n) => typeof n === 'string' && n !== '')
  if (names.length === 0) return null
  const gate = names[0]
  return { action: 'gate', args: stale ? [gate, '--force'] : [gate], gate }
}

/**
 * 从 `dsh-gate gate` 的 stdout 里取回 verdict 路径。
 *
 * CLI 固定打印 `verdict → <path> (exit=<n>)`。取**最后**一处匹配（闸门脚本自己也可能
 * 打印同样形状的行，最后一行才是 CLI 的）；取到多行/取不到都返回 null（调用方跳过 verify）。
 *
 * @param {unknown} stdout
 * @returns {string|null}
 */
export function extractVerdictPath (stdout) {
  if (typeof stdout !== 'string' || stdout === '') return null
  const all = [...stdout.matchAll(/verdict\s*→\s*(.+?)\s*\(exit=\d+\)/g)]
  if (all.length === 0) return null
  return all[all.length - 1][1].trim()
}

/**
 * 审批通过后跑闸。
 *
 * @param {object} input
 * @param {{ callId?: unknown, toolName?: unknown, agent?: object }} input.request - `approval/request` 的事件对象
 * @param {string} input.outcome - 宿主裁决（`allowed-once` 才跑）
 * @param {object} [input.owner] - 审批事件里的 agent 对象；必须与登记时同一个实例
 * @param {ReturnType<typeof createPendingAsks>} input.pending
 * @param {string} input.cli - `dsh-gate` 可执行路径
 * @param {(cli: string, opts: object) => Promise<{exit:number,stdout:string,stderr:string}>} input.runCli
 * @param {(root: string, opts?: object) => Record<string,string>|null} input.readGates
 * @param {(root: string) => boolean} [input.hasFreshVerdict] - 本区 6 小时内是否已有合格 verdict
 * @param {{ info?: Function, warn?: Function }} [input.logger]
 * @param {number} [input.timeoutMs]
 * @returns {Promise<{ ran: boolean, reason?: string, action?: string, gate?: string|null, exit?: number }>}
 */
export async function autoGateOnApprove ({
  request,
  outcome,
  owner,
  pending,
  cli,
  runCli,
  readGates,
  hasFreshVerdict,
  logger = {},
  timeoutMs = AUTO_GATE_TIMEOUT_MS,
} = {}) {
  const info = typeof logger.info === 'function' ? logger.info : () => {}
  const warn = typeof logger.warn === 'function' ? logger.warn : () => {}
  const skip = (reason) => ({ ran: false, reason })

  // ① 只在真的被批准时跑。拒绝/取消/无审批通道都不该产生副作用。
  if (outcome !== 'allowed-once') return skip('outcome:' + String(outcome))
  if (!pending || typeof pending.take !== 'function') return skip('no-pending-store')
  if (typeof cli !== 'string' || cli === '') return skip('no-cli')

  // ② 只认本插件自己那次 ask：callId 不在表里、或 approval 的 agent 与登记时不是
  //    同一个对象（别的会话撞了同一个 callId），都不是我们的审批。
  const hit = pending.take(request?.callId, owner)
  if (!hit) return skip('unrelated-approval')
  if (typeof hit.toolName === 'string' && typeof request?.toolName === 'string' && hit.toolName !== request.toolName) {
    return skip('tool-mismatch')
  }

  const root = hit.root
  if (typeof root !== 'string' || root === '') return skip('no-root')

  // ③ 评审 H1：`allowed-once` 只授权了这一次工具调用。若判定根被 `workdir` / `git -C`
  //    换到了别的目录，跑那儿 VERIFY.md 声明的脚本等于越权执行任意目录的内容。
  //    只在会话自己的目录补跑；换过根就如实跳过。
  const sessionRoot = hit.sessionRoot
  if (typeof sessionRoot !== 'string' || sessionRoot === '' || root !== sessionRoot) {
    warn(`跳过自动跑闸（root-override）：本次交付动作在 ${root}，不是本会话自己的目录 ${sessionRoot ?? '(未知)'}；`
      + '审批只授权了那一次工具调用，不能据此执行另一个目录里 VERIFY.md 声明的闸门脚本。')
    return skip('root-override')
  }

  // ④ 评审 M3：6 小时内已有合格 verdict 就不重跑——否则「同意」会变成反复执行的滑块。
  if (typeof hasFreshVerdict === 'function') {
    let fresh = false
    try {
      fresh = hasFreshVerdict(root) === true
    } catch (error) {
      warn(`判定近期 verdict 失败，按「没有」处理（会补跑一次）：${error?.message ?? error}`)
    }
    if (fresh) {
      info(`本区 6 小时内已有合格 verdict，跳过自动跑闸（${root}）。`)
      return skip('fresh-verdict')
    }
  }

  let gates
  try {
    gates = readGates(root, { nullIfAbsent: true })
  } catch (error) {
    warn(`读取本区 VERIFY.md 失败，跳过自动跑闸：${error?.message ?? error}`)
    return skip('read-gates-failed')
  }

  // ⑤ 评审 M4：没有 VERIFY.md 时绝不自动 init。ask 的 init 分支本就是「本区还没接入
  //    验证闭环」的如实报告，自动写骨架会把「未接入」伪装成「已接入且已跑过」。
  if (gates === null) {
    warn(`本区还没有 VERIFY.md（${root}），跳过自动跑闸：自动 init 会在模型选定的目录里写骨架，`
      + '不做。如需接入验证闭环，请人工跑 `dsh-gate init` 后按本区实情声明闸门。')
    return skip('no-verify-md')
  }

  const plan = planAutoGate(gates, { stale: true })
  if (plan === null) {
    // S1 空骨架：没有可跑的闸门。如实说明，不假装已经跑过（否则下次照样弹 ask，且更难查）。
    warn(`本区 VERIFY.md 没有声明任何闸门（${root}），没有可自动跑的闸；请在 VERIFY.md 里补 "name: <脚本路径>" 后重试。`)
    return skip('no-gates-declared')
  }

  let result
  try {
    result = await runCli(cli, { root, action: plan.action, args: plan.args, timeoutMs })
  } catch (error) {
    warn(`自动跑闸失败（${plan.action}）：${error?.message ?? error}`)
    return skip('run-threw')
  }

  const exit = Number.isInteger(result?.exit) ? result.exit : 1
  const detail = String(result?.stderr || result?.stdout || '').trim().split('\n').slice(-4).join(' | ')
  if (exit === 0) {
    info(`已自动跑闸：${plan.action} ${plan.gate} → exit 0${detail ? '（' + detail + '）' : ''}`)
  } else {
    warn(`自动跑闸未通过：${plan.action} ${plan.gate} → exit ${exit}${detail ? '（' + detail + '）' : ''}`)
  }

  // ⑥ gate 成功后顺带重放一次 verify，把 ask 文案里那句「确认判据未失效」也做实。
  //    失败只记日志：审批结果已经定了，这里多做一件事不该反过来阻断工具调用。
  if (plan.action === 'gate' && exit === 0) {
    const abs = extractVerdictPath(result?.stdout)
    // CLI 只收相对本区根、且限定在 agent/verdicts/ 下的路径（`resolveInRoot`），
    // 所以这里必须真的在 root 之下；`/w` 与 `/w2` 这种前缀相同的不算。
    const prefix = root.endsWith('/') ? root : root + '/'
    if (abs && abs.startsWith(prefix)) {
      const rel = abs.slice(prefix.length)
      try {
        const verified = await runCli(cli, { root, action: 'verify', args: [rel], timeoutMs })
        if (verified?.exit !== 0) {
          warn(`verdict 重放校验未通过（${rel}）→ exit ${verified?.exit ?? '?'}`)
        }
      } catch (error) {
        warn(`verdict 重放校验异常：${error?.message ?? error}`)
      }
    }
  }

  return { ran: true, action: plan.action, gate: plan.gate, exit }
}
