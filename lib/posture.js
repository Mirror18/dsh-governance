/**
 * 审批策略 posture 适配（概念宪法 §1 R1–R3，2026-12-14）。
 *
 * 问题：宿主 `dsh-user-approval` 在 `approval/policy=never` 时，`decide()` 在派发
 * `approval/request` waterfall 之前就直接 `rejected`。治理环原来唯一的执法手段是
 * 返回 `ask`——never 下这变成「硬拒绝 + 无放行路径」的死锁：解除 ask 恰需要人审，
 * 而 never 禁止人审。
 *
 * 本模块把「治理环对每种审批策略的立场」做成可判定的纯函数（不读文件、不写状态）：
 *  - cooperative（ask / auto-review 等可人审策略）：ask 原样返回，人可批准。
 *  - deterministic（never 且有可跑闸门）：ask 变 `auto-gate` 决策——由调用方在本会话
 *    工作区后台自动跑闸，失败原样红灯上报，但**不阻断**工具调用、**不 approve**（R2）。
 *  - unsupported（never 且无 VERIFY.md / 零闸门）：ask 变 `pass-flag`，放行并如实标记
 *    「本策略不做交付前验证」，不假装验过（R3：解除路径必须存在）。
 *
 * R2 信任根不可自签：deterministic 不依赖人审 hash，改用「判据脚本 hash 锁定 + verdict
 * 由独立 CLI 产出」。本模块绝不产生 approve 动作。
 */
export const POSTURES = ['cooperative', 'deterministic', 'unsupported']

/**
 * 三 posture 的人读口径（面板「人与关口」只读展示用，概念宪法 §1 R1–R3）。
 * 与 resolvePosture / adaptDecisionForPosture 同源，避免 UI 与判定两处解释分叉。
 * 只读常量：不含任何动作、approve 语义或路径。
 */
export const POSTURE_INFO = {
  cooperative: {
    label: '合作（可人审）',
    behavior: '策略为 ask / auto-review 或未指定时：交付动作照常弹 ask，由人批准。行为与改动前一致。',
    rule: 'R1：ask 必须给人留批准路径；宿主可人审时才用。',
  },
  deterministic: {
    label: '确定性（never + 有闸门）',
    behavior: '策略为 never 且本区有可自动跑的闸门时：ask 转成后台自动跑闸，失败原样红灯上报，但不阻断工具调用。',
    rule: 'R2：不自签信任根——不调用 approve、不依赖人审 hash，判据由独立 CLI 在子进程产出 verdict。',
  },
  unsupported: {
    label: '不支持（never + 无闸门）',
    behavior: '策略为 never 且本区没有可自动跑的闸门时：放行并标记「本策略不做交付前验证」，不假装验过。',
    rule: 'R3：解除路径必须存在——如实标记跳过、不假装验过，也不制造无放行的硬拒绝死锁。',
  },
}

/** 只有宿主明确报 `never` 才走非合作 posture；其余（含未知/缺省）一律 cooperative，宁可多问。 */
export function resolvePosture ({ policy, canAutoGate = false } = {}) {
  if (policy !== 'never') return 'cooperative'
  return canAutoGate ? 'deterministic' : 'unsupported'
}

/**
 * 把一个 evaluateVerify 的 ask 决策按 posture 改写。
 * 非 ask 决策（allow / undefined / 已是别的 kind）原样返回，不二次加工。
 *
 * @param {object|undefined} decision
 * @param {string} posture
 * @returns {object|undefined}
 */
export function adaptDecisionForPosture (decision, posture) {
  if (!decision || decision.kind !== 'ask') return decision
  if (posture === 'deterministic') {
    return {
      kind: 'auto-gate',
      reason: `治理环：本会话审批策略为 never，无法人审；改为自动跑闸判定。\n${decision.reason || ''}\n`
        + '自动跑闸失败会原样上报红灯，但不阻断本次操作；请据红灯由你决定如何处理。',
      displayReason: decision.displayReason || '治理环：never 策略下自动跑闸验证',
      // R2：绝不携带 approve 语义
      originalReason: decision.reason,
      originalDisplayReason: decision.displayReason,
    }
  }
  if (posture === 'unsupported') {
    return {
      kind: 'pass-flag',
      flag: 'verification: unsupported-never',
      reason: `治理环：本会话审批策略为 never，且本区无可自动执行的验证闸门；`
        + '交付前验证门禁在本次会话不支持（不假装验过）。\n' + (decision.reason || ''),
      displayReason: '治理环：never 策略下无验证闸门，跳过交付前验证',
    }
  }
  // cooperative 及未知 posture：原样返回，保持 ask 行为不变
  return decision
}
