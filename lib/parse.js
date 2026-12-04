/**
 * 命令文本规范化：扩大召回（宁可多问一次，不漏包装形式），同时压掉只读/说明文字的误报。
 * 插件拿不到宿主真实 argv，只能对命令文本做匹配；仅用于 ask 人审提醒，
 * 漏匹配 = 不多问（等价没装插件），不会造成「已拦截」错觉。
 */

function expandVars (text) {
  if (typeof text !== 'string') return ''
  const vars = {}
  for (const m of text.matchAll(/\b([A-Za-z_][A-Za-z0-9_]*)=(?:"([^"]*)"|'([^']*)'|([^\s;|&]+))/g)) {
    vars[m[1]] = m[2] ?? m[3] ?? m[4] ?? ''
  }
  let out = text
  for (let i = 0; i < 3; i++) {
    const next = out
      .replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (all, k) => vars[k] ?? all)
      .replace(/\$([A-Za-z_][A-Za-z0-9_]*)/g, (all, k) => vars[k] ?? all)
    if (next === out) break
    out = next
  }
  return out.replace(/\\(.)/g, '$1')
}

function stripQuotes (text) {
  return text.replace(/"([^"]*)"/g, '$1').replace(/'([^']*)'/g, '$1')
}

/** 只读/检视类段头：这些段的文本是「被查看的内容」，不是要执行的命令。 */
const READONLY_HEADS = new Set([
  'grep', 'egrep', 'fgrep', 'rg', 'cat', 'less', 'more', 'head', 'tail',
  'ls', 'find', 'wc', 'diff', 'stat', 'file', 'tree', 'which', 'whereis', 'type',
])

/** 整串归一化：所有语句分隔符压成空格，供行内匹配（覆盖 sudo/env/bash -c 等包装）。 */
export function normalizeText (text) {
  return stripQuotes(expandVars(text))
    .replace(/[\n\r;|&]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * 生成「用于匹配」的候选文本：
 * - 去掉整行 `#` 注释（行内 # 保留，避免把注释行与下一行拼成一条命令）。
 * - 变量展开、引号外 ; | & 切段；换行当续行空白（shell 里换行是分隔符，但这里保守地当续行以召回）。
 * - echo/printf 段只保留段头（引号内是字面说明，如 `echo 'npm i -g 用于说明'`），防误伤。
 * - grep/cat 等只读段整段丢弃（被查看的内容不是要执行的命令）。
 * - 其余段去引号，让 `bash -c "systemctl ..."` 的内容纳入匹配。
 */

/** 从一段命令里抽出会被执行的内层文本：$(...)、反引号、find -exec … \; 、xargs 之后的命令。 */
function extractInnerCommands (segment) {
  const found = []
  const push = (text) => {
    const t = stripQuotes(text).replace(/\s+/g, ' ').trim()
    if (t) found.push(t)
  }
  // $( ... )：取最外层配对括号
  for (let i = 0; i < segment.length; i++) {
    if (segment[i] !== '$' || segment[i + 1] !== '(') continue
    let depth = 0
    let end = -1
    for (let j = i + 1; j < segment.length; j++) {
      if (segment[j] === '(') depth++
      else if (segment[j] === ')') { depth--; if (depth === 0) { end = j; break } }
    }
    if (end > i) push(segment.slice(i + 2, end))
  }
  // <( ... ) / >( ... )：进程替换，同样会被执行。
  for (const m of segment.matchAll(/[<>]\(([\s\S]*?)\)/g)) push(m[1])
  // `...`
  for (const m of segment.matchAll(/`([^`]*)`/g)) push(m[1])
  // find ... -exec <cmd ...> \;   （到 `\;` 或 `+` 结束）
  const execMatch = segment.match(/\s-exec(?:dir)?\s+([\s\S]*?)(?:\s\\;|\s\+|$)/)
  if (execMatch) push(execMatch[1])
  const xargsMatch = segment.match(/\bxargs(?:\s+-\S+)*\s+(.+)$/)
  if (xargsMatch) push(xargsMatch[1])
  return found
}

export function commandCandidates (text) {
  const noFullLineComments = String(text)
    .split(/[\n\r]/)
    .filter((line) => !/^\s*#/.test(line))
    .join('\n')
  const src = expandVars(noFullLineComments)
  const raw = []
  let cur = ''
  let quote = null
  for (const ch of src) {
    if (quote) {
      if (ch === quote) quote = null
      cur += /[\n\r]/.test(ch) ? ' ' : ch
      continue
    }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue }
    if (/[\n\r]/.test(ch)) { cur += ' '; continue }
    if (/[;|&]/.test(ch)) { raw.push(cur); cur = ''; continue }
    cur += ch
  }
  raw.push(cur)
  const out = []
  for (const seg of raw) {
    const s = seg.replace(/\s+/g, ' ').trim()
    if (!s) continue
    // 只读段里可能藏着真正会被执行的子命令：命令替换 $(...) / `...`、find -exec ... \;
    // 把这些内层文本作为独立候选放回去，避免「cat $(systemctl restart …)」被整段丢弃。
    for (const inner of extractInnerCommands(s)) out.push(inner)
    const head = s.split(/\s+/)[0].toLowerCase()
    if (head === 'echo' || head === 'printf') { out.push('echo'); continue }
    if (READONLY_HEADS.has(head)) continue
    out.push(stripQuotes(s).replace(/\s+/g, ' ').trim())
  }
  return out.filter(Boolean)
}

/** base64 -d | bash：解出负载追加为候选。 */
export function normalizedCandidates (text) {
  const out = commandCandidates(text)
  for (const m of text.matchAll(/\b([A-Za-z0-9+/]{8,}={0,2})\s*\|\s*(?:base64\s+-d|base64\s+--decode|openssl\s+base64\s+-d)/g)) {
    try {
      const decoded = Buffer.from(m[1], 'base64').toString('utf8')
      if (/[\x20-\x7e]/.test(decoded)) out.push(normalizeText(decoded))
    } catch {}
  }
  return out
}
