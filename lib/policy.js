/**
 * 判定逻辑（纯函数，便于测试与复用）。
 *
 * 阶段 2 最终形态：**只做「升级人审（ask）」，不做自动拒绝、不验 verdict。**
 * 理由：插件拿不到宿主真实 argv（工具执行对象只有 {name, arguments}），文本匹配必可绕过；
 * 自动拒绝 + verdict 放行会给出「已拦截」错觉且 verdict 可自签，比不开更危险。
 * 仅 ask 时漏匹配 = 不多问（等价没装插件），人审批准即解决路径，语义诚实。
 *
 * 安全审计后的加固（H1/H2/H4/F1/H5/H6）：
 * - systemctl/npm 模式允许 flags 与参数顺序变化；
 * - shell 重定向/sed/cp/mv 改 cordis.patch.yml 也视为自授权关开关 → ask；
 * - 只读/说明文字不误伤；更多写工具名与数组参数纳入判定。
 * 文本层固有局限（未定义变量当动词、sudo git、子 shell 等）写进 README，不在此假装能修。
 */
import { normalizedCandidates, normalizeText } from './parse.js'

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

/** 收尾三件；缺字段一律视为未完成。 */
export const CLOSING_ITEMS = [
  { key: 'dispositionRecord', label: '处置记录已写' },
  { key: 'eventLog', label: '事件簿已记' },
  { key: 'auditGreen', label: 'dsh-audit 全绿' },
]

/** 是否配置了收尾三件状态（没配则跳过收尾检查，避免无解地每次问）。 */
export function hasClosingState (closingStatus) {
  return closingStatus && typeof closingStatus === 'object'
    && CLOSING_ITEMS.some((item) => item.key in closingStatus)
}

/** 只认命令字段里「段首」的 git commit/push，避免 description/echo 误报。 */
export function isFinalizeCommand (toolName, args) {
  if (!EXEC_TOOL_NAMES.has(toolName)) return false
  const GIT_FINALIZE_RE = /(?:^|[\s;&|(])(?:sudo\s+|env\s+\S+\s+|command\s+|time\s+)*(?:\/[\w./-]*\/)?git\s+(?:(?:-c\s+\S+|-C\s+\S+|--no-pager|--git-dir=\S+|--work-tree=\S+)\s+)*(?:commit|push)\b/
  return commandTexts(toolName, args)
    .flatMap((text) => normalizedCandidates(text))
    .some((s) => GIT_FINALIZE_RE.test(s))
}

/**
 * 统一入口：开关开启时，命中任一情形返回 ask 决策；否则 undefined（交回 next()）。
 * 没有自动拒绝、没有 verdict——ask 批准即解决，漏匹配也不造成「已拦截」错觉。
 */
export function evaluateAsk ({ toolName, args, closingStatus, enabled }) {
  if (enabled !== true) return undefined
  if (isHighRiskCommand(toolName, args) || shellWritesGlobalConfig(toolName, args)) {
    return {
      kind: 'ask',
      reason: '治理环提醒：检测到高危命令（systemctl / npm -g 等，或写全局配置 cordis.patch.yml），请确认是否继续。',
      displayReason: '治理环：高危命令/写全局配置需人审确认',
    }
  }
  if (writesGlobalConfig(toolName, args)) {
    return {
      kind: 'ask',
      reason: '治理环提醒：检测到写全局配置（cordis.patch.yml），请确认是否继续。',
      displayReason: '治理环：改全局配置需人审确认',
    }
  }
  if (hasClosingState(closingStatus) && isFinalizeCommand(toolName, args)) {
    const status = closingStatus
    const missing = CLOSING_ITEMS.filter((item) => status[item.key] !== true)
    if (missing.length > 0) {
      const labels = missing.map((item) => item.label).join('、')
      return {
        kind: 'ask',
        reason: `提交前治理收尾三件未完成：${labels}。请确认是否继续。`,
        displayReason: `治理环：收尾缺 ${labels}，是否继续 commit/push？`,
      }
    }
  }
  return undefined
}
