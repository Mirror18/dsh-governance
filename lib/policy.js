/**
 * 判定逻辑（纯函数，便于测试与复用）。
 *
 * 2026-12-12 用户决策：治理环只补宿主提供不了的能力。高危命令（systemctl / npm -g /
 * 写全局配置）宿主原生审批 + auto-review 已覆盖，治理环不再重复发 ask —— 因为
 * approval/policy=never 下 ask 会直接变成 rejected，宿主自带的 auto-review 根本跑不到，
 * 形成「有自动审批却自动拒绝、无放行路径」。识别函数（isHighRiskCommand 等）保留
 * 仅作测试锚点（回归验证「识别到了但仍放行」），当前面板/审计均未 import，不是
 * 运行时判定的一部分；它们不再产生 ask，将来若接入面板展示须显式接线。
 *
 * 现在唯一触发 ask 的情形是验证闭环（lib/verdicts.js：交付前无 VERIFY.md 或无近期
 * 合格 verdict）——这是宿主没有的能力。仍然不做自动拒绝。
 *
 * 0.11.0 删除（2026-12-06 安全评审结论）：
 * - 「收尾三件」CLOSING_ITEMS/hasClosingState/isFinalizeCommand 及其分支：本机
 *   cordis.patch.yml 把 closingState 整段注释、从没启用，是死代码；DSH 原生审批
 *   （@deepseek-ai/dsh-user-approval 的 pre-execute→ask→approval.request）已经承载
 *   人审，插件不该再造第二套开关与第二个交付动作分类器。
 * - 人审开关（面板 toggle + set/askEnabled）：宿主 `approval/policy=ask|never` 才是
 *   唯一开关；插件的 enabled 由宿主策略决定，不再持久化、不再允许面板翻转。
 * 保留 evaluateAsk 壳，尤其末行 evaluateVerify —— 删了它就断了「交付前必须跑闸」。
 *
 * 安全审计加固：systemctl/npm 模式允许 flags 变化；shell 重定向/sed/cp/mv 改
 * cordis.patch.yml 也视为改全局配置 → ask；只读/说明文字不误伤。文本层固有局限
 * （未定义变量当动词、sudo、子 shell 等）写进 README，不在此假装能修。
 */
import { normalizedCandidates, normalizeText } from './parse.js'
import { evaluateVerify } from './verdicts.js'

/** 高危命令模式：行内匹配，flags/参数顺序可变（覆盖 sudo/env/bash -c 等包装）。 */
export const HIGH_RISK_PATTERNS = [
  { id: 'systemctl', re: /\bsystemctl\b(?:\s+-\S+)*\s+(?:restart|stop|kill|enable|disable|start|reload|daemon-reload|mask|unmask|isolate|poweroff|reboot)\b/ },
  { id: 'systemd-run', re: /\bsystemd-run\b(?:\s+-\S+(?:=\S+)?)*\s+.*\bsystemctl\b/ },
  { id: 'global-npm', re: /\b(?:npm|pnpm)\b(?=.*(?:\s|^)(?:-g\b|--global\b))(?=.*\b(?:install|uninstall|i|add|rm)\b)/ },
  { id: 'yarn-global', re: /\byarn\s+global\s+(?:add|remove|upgrade)\b/ },
]

const EXEC_TOOL_NAMES = new Set(['bash', 'terminal_send', 'shell', 'run_code', 'terminal_open'])
const FILE_TOOL_NAMES = new Set(['write', 'edit', 'notebook_edit'])
const PATH_KEYS = new Set(['file_path', 'path', 'target'])
/** 只取真正执行的命令字段；description / pattern / content 不算命令。 */
const CMD_KEYS = new Set(['command', 'text', 'script', 'code'])
/** shell 里能把文本写进文件的写法（重定向 / sed -i / cp / mv / tee / Python 写文件）。 */
const SHELL_WRITE_RE = /(?:>+\s*\S*cordis\.patch\.yml|\bsed\b[^|]*\s-i[^\n]*cordis\.patch\.yml|\bperl\b[^\n]*\s-i[^\n]*cordis\.patch\.yml|\b(?:cp|mv|tee|install|ln|rm|truncate|dd)\b[^\n]*cordis\.patch\.yml|\b(?:python\w*|node)\b[^\n]*\b(?:open\s*\(|writeFileSync|appendFileSync|createWriteStream|copyFileSync|renameSync)[^\n]*cordis\.patch\.yml|\bcordis\.patch\.yml[^\n]*>)/
const GLOBAL_CONFIG_RE = /(?:\.dsh\/profiles|\bcordis\.patch\.yml\b)/

/** 命令文本字段（任意工具名都取，防塞进非 command 字段绕过）。 */
export function commandTexts (toolName, args) {
  const out = []
  if (!args || typeof args !== 'object') return out
  for (const [key, value] of Object.entries(args)) {
    if (typeof value === 'string' && CMD_KEYS.has(key)) out.push(value)
    // 数组型命令参数（如 {args:[...]}），拼接后参与匹配。
    if (Array.isArray(value) && value.every((v) => typeof v === 'string')) out.push(value.join(' '))
  }
  return out
}

/** 写/改工具的路径字段（仅这些字段参与「改全局配置」判定）。 */
export function writtenPaths (toolName, args) {
  if (!FILE_TOOL_NAMES.has(toolName) || !args || typeof args !== 'object') return []
  return Object.entries(args)
    .filter(([key, value]) => PATH_KEYS.has(key) && typeof value === 'string')
    .map(([, value]) => value)
}

/** 命中高危命令文本（行内，覆盖包装形式）→ true。 */
export function isHighRiskCommand (toolName, args) {
  return commandTexts(toolName, args)
    .flatMap((text) => normalizedCandidates(text))
    .some((c) => HIGH_RISK_PATTERNS.some((p) => p.re.test(c)))
}

/** 写/改工具改到全局配置（cordis.patch.yml）→ true；只读/提及不算。 */
export function writesGlobalConfig (toolName, args) {
  return writtenPaths(toolName, args).some((p) => GLOBAL_CONFIG_RE.test(normalizeText(p)))
}

/** shell 重定向/sed/cp/mv 改 cordis.patch.yml → true（自授权关开关路径）。 */
export function shellWritesGlobalConfig (toolName, args) {
  if (!EXEC_TOOL_NAMES.has(toolName)) return false
  return commandTexts(toolName, args).some((text) => SHELL_WRITE_RE.test(normalizeText(text)))
}

/**
 * 统一入口：只有验证闭环会返回 ask 决策；高危/写全局配置一律放行（undefined → next()）。
 * 没有自动拒绝——ask 批准即解决，漏匹配也不造成「已拦截」错觉。
 *
 * `enabled` 由宿主 `approval/policy` 决定（本插件不再持久化自己的开关）；为兼容旧
 * 调用方仍收这个参数，但唯一真开关是宿主的 policy。高危命令交给宿主原生审批 +
 * auto-review（它们才有「放行」路径）；治理环发 ask 只会在 policy=never 下变成
 * rejected、把宿主自动审批挡在门外。识别函数仍 export，但仅作测试锚点（面板/审计当前
 * 未 import），不在此产生 ask。
 *
 * 验证闭环（见 lib/verdicts.js）：本区没有 VERIFY.md、或交付前没有近期合格 verdict
 * 时也 ask——这是宿主没有的能力，是治理环唯一仍拦截的情形。
 */
export function evaluateAsk ({ toolName, args, enabled, root, verifyEnabled, now }) {
  if (enabled !== true) return undefined
  // 高危命令/写全局配置：交给宿主处理，治理环不再重复发 ask（详见文件头 2026-12-12 决策）。
  // 验证闭环是宿主没有的能力，原样保留。
  return evaluateVerify({ toolName, args, root, now, verifyEnabled })
}
