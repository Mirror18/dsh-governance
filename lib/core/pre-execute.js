/**
 * tools/pre-execute 拦截器核心服务
 *
 * 职责：
 * 1. 拦截高危终端操作（系统级破坏性命令）；
 * 2. 拦截未经程序验证闭环的交付动作（git commit/push、看板流转 in_review 等）；
 * 3. 遵从工作区契约（若未声明 verification.enabled 则不拦截，声明即契约）；
 * 4. 插件自身绝不直接运行判据或自签放行，只调独立 dsh-gate CLI 判定。
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { resolveScheme } from '../scheme.mjs'

const VERIFY_VALIDITY_MS = 6 * 60 * 60 * 1000 // 6 小时内的合格判据视为有效

/**
 * 判定命令是否属于最终交付性动作
 */
export function isDeliveryAction(toolName, args) {
  if (toolName === 'taskboard_move') {
    return args?.status === 'in_review'
  }
  if (toolName === 'taskboard_execution_report') {
    return true
  }
  if (toolName === 'bash') {
    const cmd = args?.command
    if (typeof cmd !== 'string') return false
    // 识别 git commit / git push
    const normalized = cmd.trim().replace(/\\\n/g, ' ')
    return /\bgit\s+(commit|push)\b/.test(normalized)
  }
  return false
}

/**
 * 判定命令是否含有极端破坏性系统操作
 */
export function isDangerousSystemCommand(command) {
  if (typeof command !== 'string') return false
  const cmd = command.trim()
  if (/\brm\s+-[a-zA-Z]*r[a-zA-Z]*f[a-zA-Z]*\s+([/~]|\$HOME|\.\.)\s*$/.test(cmd)) return true
  if (/\bmkfs\b/.test(cmd)) return true
  if (/\bdd\s+if=.*of=\/dev\//.test(cmd)) return true
  if (/\bchmod\s+(-R\s+)?777\s+\//.test(cmd)) return true
  return false
}

/**
 * 检查指定工作区在有效窗口内是否存在通过的 verdict
 */
export function checkRecentValidVerdict(root) {
  const verdictsDir = join(root, 'agent', 'verdicts')
  if (!existsSync(verdictsDir)) {
    return { ok: false, reason: '未找到 agent/verdicts 目录，尚未执行过闸门验证' }
  }

  try {
    const files = readdirSync(verdictsDir).filter((f) => f.endsWith('.json'))
    if (files.length === 0) {
      return { ok: false, reason: 'agent/verdicts 目录下无判据记录' }
    }

    const now = Date.now()
    const validVerdicts = []

    for (const f of files) {
      try {
        const full = join(verdictsDir, f)
        const content = JSON.parse(readFileSync(full, 'utf8'))
        const time = new Date(content.timestamp || content.time || 0).getTime()
        const isPassed = content.verdict === 'PASS' || content.status === 'PASS' || content.passed === true
        if (isPassed && now - time <= VERIFY_VALIDITY_MS) {
          validVerdicts.push({ file: f, timestamp: time })
        }
      } catch {
        // 忽略异常的单个 verdict 文件
      }
    }

    if (validVerdicts.length > 0) {
      return { ok: true, count: validVerdicts.length, latest: validVerdicts[0] }
    }

    return { ok: false, reason: '近 6 小时内没有通过 (PASS) 的验证判据记录' }
  } catch (err) {
    return { ok: false, reason: '检查判据记录异常: ' + err.message }
  }
}

/**
 * pre-execute 钩子总评判
 */
export function evaluatePreExecute(toolName, args, workspaceRoot) {
  // 1. 高危系统指令阻断
  if (toolName === 'bash' && isDangerousSystemCommand(args?.command)) {
    return {
      intercept: true,
      blockDirectly: true,
      reason: '检测到高危系统破坏性指令，根据治理安全规则已被直接阻断。',
    }
  }

  // 2. 如果不是交付动作，直接放行
  if (!isDeliveryAction(toolName, args)) {
    return { intercept: false }
  }

  // 3. 检查工作区方案契约：若未开启 verification，则声明即契约，不拦截
  if (!workspaceRoot) {
    return { intercept: false }
  }

  try {
    const scheme = resolveScheme(workspaceRoot)
    const verificationEnabled = scheme?.capabilities?.verification?.enabled === true
    if (!verificationEnabled) {
      // 本区未声明验证闭环契约，放行
      return { intercept: false }
    }

    // 4. 已声明验证闭环契约，检查 6 小时合格判据
    const check = checkRecentValidVerdict(workspaceRoot)
    if (check.ok) {
      // 验证在位，放行
      return { intercept: false }
    }

    // 5. 阻断并提示先通过独立 CLI 跑闸门
    return {
      intercept: true,
      blockDirectly: false,
      requireApproval: true,
      reason: `【工作流治理拦截】当前工作区声明了验证闭环要求，但 ${check.reason}。请先在终端运行「dsh-gate gate <闸门名>」生成合格 verdict 并自验，避免未经机器验证的代码或任务交付。`,
    }
  } catch (err) {
    return { intercept: false }
  }
}
