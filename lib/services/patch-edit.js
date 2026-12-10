/**
 * 只改 profile 里 cordis.patch.yml 中、蓝图点名的那几项。
 * 保留其它插件的段落、注释和未点名的键。
 * 文件缺失、不是普通文件、或不是按 `- id:` 分段时，不新建、不整文件重写。
 */
import {
  closeSync,
  lstatSync,
  openSync,
  readFileSync,
  realpathSync,
  renameSync,
  unlinkSync,
  writeSync,
} from 'node:fs'
import { join } from 'node:path'
import { profileDir } from '../plugins.js'
import { WORKFLOW_STITCH_BLUEPRINT } from './stitch-blueprint.js'

const MAX_PATCH_BYTES = 1024 * 1024

const PATCH_BLOCK_IDS = {
  'dsh-mnemon': ['mnemon', 'dsh-mnemon'],
  'dsh-taskboard': ['taskboard', 'dsh-taskboard'],
  'dsh-streamfold': ['streamfold', 'dsh-streamfold'],
  'dsh-bws': ['dsh-bws', 'bws'],
}

export function profilePatchFile () {
  return join(profileDir(), 'cordis.patch.yml')
}

export function cordisConfigs (plugin) {
  return (plugin?.configs || []).filter((cfg) => String(cfg.file || '') === 'cordis.patch.yml')
}

export function patchBlockIds (pluginId) {
  return PATCH_BLOCK_IDS[pluginId] || [pluginId]
}

function stripInlineComment (raw) {
  let quote = null
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i]
    if (quote) {
      if (ch === quote && raw[i - 1] !== '\\') quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      continue
    }
    if (ch === '#' && (i === 0 || raw[i - 1] === ' ')) return raw.slice(0, i).trim()
  }
  return raw.trim()
}

export function parseScalar (raw) {
  const text = stripInlineComment(raw)
  if (text === 'true') return true
  if (text === 'false') return false
  if (text === 'null' || text === '~' || text === '') return null
  if (/^-?\d+$/.test(text)) return Number(text)
  if (/^-?\d+\.\d+$/.test(text)) return Number(text)
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    return text.slice(1, -1)
  }
  return text
}

export function formatScalar (value) {
  if (value === true) return 'true'
  if (value === false) return 'false'
  if (value === null) return 'null'
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  if (typeof value === 'string' && /^[A-Za-z0-9_./+-]+$/.test(value)) return value
  return JSON.stringify(value)
}

function parseFlowMap (text) {
  const body = text.trim()
  if (!body.startsWith('{') || !body.endsWith('}')) return null
  const inner = body.slice(1, -1).trim()
  if (!inner) return {}
  const out = {}
  let buf = ''
  let quote = null
  const parts = []
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (quote) {
      buf += ch
      if (ch === quote && inner[i - 1] !== '\\') quote = null
      continue
    }
    if (ch === '"' || ch === "'") {
      quote = ch
      buf += ch
      continue
    }
    if (ch === ',') {
      parts.push(buf)
      buf = ''
      continue
    }
    buf += ch
  }
  if (quote) return null
  if (buf.trim()) parts.push(buf)
  for (const part of parts) {
    const m = /^([^:]+):\s*(.*)$/.exec(part.trim())
    if (!m) return null
    out[m[1].trim()] = parseScalar(m[2])
  }
  return out
}

function keyAt (line) {
  if (/^\s*$/.test(line) || /^\s*#/.test(line)) return null
  const m = /^(\s*)(-\s+)?([^:#\s][^:]*):\s*(.*)$/.exec(line)
  if (!m) return null
  const dash = m[2] || ''
  return {
    col: m[1].length + dash.length,
    key: m[3].trim(),
    rest: stripInlineComment(m[4]),
    rawRest: m[4],
  }
}

function parseLevel (entries, index, col) {
  const obj = {}
  let i = index
  while (i < entries.length) {
    const entry = entries[i]
    if (entry.col < col) break
    if (entry.col > col) {
      i += 1
      continue
    }
    i += 1
    if (entry.rest.startsWith('{') && entry.rest.endsWith('}')) {
      const flow = parseFlowMap(entry.rest)
      obj[entry.key] = flow == null ? { __unparsed: entry.rest } : flow
      continue
    }
    if (entry.rest === '' || entry.rest === '|' || entry.rest === '>') {
      if (i < entries.length && entries[i].col > entry.col) {
        const child = parseLevel(entries, i, entries[i].col)
        obj[entry.key] = child.value
        i = child.next
      } else {
        obj[entry.key] = null
      }
      continue
    }
    obj[entry.key] = parseScalar(entry.rest)
  }
  return { value: obj, next: i }
}

export function parseIdBlocks (text) {
  const lines = String(text || '').replace(/\r\n/g, '\n').split('\n')
  const starts = []
  for (let i = 0; i < lines.length; i++) {
    const info = keyAt(lines[i])
    if (info && info.key === 'id' && lines[i].trimStart().startsWith('-')) starts.push({ index: i, id: String(parseScalar(info.rest)) })
  }
  if (starts.length === 0) return { ok: false, reason: 'no-id-blocks', lines, blocks: [] }
  const blocks = starts.map((start, n) => {
    const end = n + 1 < starts.length ? starts[n + 1].index : lines.length
    const slice = lines.slice(start.index, end)
    const entries = []
    slice.forEach((line, offset) => {
      const info = keyAt(line)
      if (info) entries.push({ ...info, line: start.index + offset })
    })
    const tree = entries.length ? parseLevel(entries, 0, entries[0].col).value : {}
    return { id: start.id, start: start.index, end, tree }
  })
  return { ok: true, lines, blocks }
}

export function readPath (tree, path) {
  const parts = String(path).split('.')
  let cur = tree
  for (const part of parts) {
    if (!cur || typeof cur !== 'object' || Array.isArray(cur) || !Object.prototype.hasOwnProperty.call(cur, part)) {
      return { found: false, value: undefined }
    }
    cur = cur[part]
  }
  if (cur && typeof cur === 'object' && !Array.isArray(cur) && Object.prototype.hasOwnProperty.call(cur, '__unparsed')) {
    return { found: true, unverifiable: true, value: undefined }
  }
  return { found: true, unverifiable: false, value: cur }
}

export function recommendationMet (actual, recommended) {
  if (Array.isArray(recommended)) {
    return JSON.stringify(actual) === JSON.stringify(recommended)
  }
  if (recommended && typeof recommended === 'object') {
    if (!actual || typeof actual !== 'object' || Array.isArray(actual)) return false
    return Object.entries(recommended).every(([key, value]) => recommendationMet(actual[key], value))
  }
  return actual === recommended
}

function blockKeyColumn (lines, start) {
  const info = keyAt(lines[start])
  return info ? info.col : 2
}

function trailingBlankCount (lines, start, end) {
  let n = 0
  for (let i = end - 1; i > start; i--) {
    if (lines[i] === '') n += 1
    else break
  }
  return n
}

function formatTree (value, col) {
  const pad = ' '.repeat(col)
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const lines = []
    for (const [key, child] of Object.entries(value)) {
      if (child && typeof child === 'object' && !Array.isArray(child)) {
        lines.push(pad + key + ':')
        lines.push(...formatTree(child, col + 2))
      } else {
        lines.push(pad + key + ': ' + formatScalar(child))
      }
    }
    return lines
  }
  return [pad.trimEnd()]
}

function childEnd (lines, line, end) {
  const info = keyAt(lines[line])
  let last = line
  for (let i = line + 1; i < end; i++) {
    if (lines[i] === '' || /^\s*#/.test(lines[i])) {
      const ahead = lines.slice(i + 1, end).find((row) => row !== '' && !/^\s*#/.test(row))
      if (ahead == null) {
        last = i
        continue
      }
      const next = keyAt(ahead)
      if (!next || next.col <= info.col) break
      last = i
      continue
    }
    const next = keyAt(lines[i])
    if (!next || next.col <= info.col) break
    last = i
  }
  return last + 1
}

function replaceScalarKeepingComment (line, info, value) {
  const commentAt = info.rawRest.indexOf('#')
  const comment = commentAt >= 0 ? info.rawRest.slice(commentAt) : ''
  const head = line.slice(0, line.indexOf(info.key) + info.key.length)
  return head + ': ' + formatScalar(value) + (comment ? '  ' + comment : '')
}

function findDirectChild (lines, from, to, col, key) {
  for (let i = from; i < to; i++) {
    const info = keyAt(lines[i])
    if (!info || info.col !== col) continue
    if (info.key === key) return i
  }
  return -1
}

function insertChunk (lines, index, chunk) {
  lines.splice(index, 0, ...chunk)
  return chunk.length
}

/** 在 [start, end) 里写入 path。返回新的 end。只补推荐键，不删同级其它键。 */
function setPath (lines, start, end, path, value) {
  const parts = path.split('.')
  let parentLine = null
  let regionStart = start
  let regionEnd = end
  for (let depth = 0; depth < parts.length; depth++) {
    const part = parts[depth]
    const last = depth === parts.length - 1
    const col = parentLine == null ? blockKeyColumn(lines, start) : keyAt(lines[parentLine]).col + 2
    const from = parentLine == null ? regionStart : parentLine + 1
    const to = parentLine == null ? regionEnd : childEnd(lines, parentLine, regionEnd)
    let line = findDirectChild(lines, from, to, col, part)
    if (line < 0 && parentLine != null) {
      const parent = keyAt(lines[parentLine])
      if (parent.rest.startsWith('{') && parent.rest.endsWith('}')) {
        const flow = parseFlowMap(parent.rest)
        if (!flow) return end
        lines[parentLine] = lines[parentLine].slice(0, lines[parentLine].indexOf(parent.key) + parent.key.length) + ':'
        const nested = Object.entries(flow).map(([key, child]) => ' '.repeat(parent.col + 2) + key + ': ' + formatScalar(child))
        const grew = insertChunk(lines, parentLine + 1, nested)
        end += grew
        regionEnd += grew
        line = findDirectChild(lines, parentLine + 1, childEnd(lines, parentLine, end), parent.col + 2, part)
      }
    }
    if (line < 0) {
      const insertAt = parentLine == null ? end - trailingBlankCount(lines, start, end) : childEnd(lines, parentLine, end)
      const chunk = []
      if (last && value && typeof value === 'object' && !Array.isArray(value)) {
        chunk.push(' '.repeat(col) + part + ':')
        chunk.push(...formatTree(value, col + 2))
      } else if (last) {
        chunk.push(' '.repeat(col) + part + ': ' + formatScalar(value))
      } else {
        chunk.push(' '.repeat(col) + part + ':')
      }
      insertChunk(lines, insertAt, chunk)
      end += chunk.length
      regionEnd += chunk.length
      if (last) return end
      parentLine = insertAt
      continue
    }
    if (!last) {
      const info = keyAt(lines[line])
      if (info.rest !== '' && info.rest !== '|' && info.rest !== '>' && !(info.rest.startsWith('{') && info.rest.endsWith('}'))) {
        return end
      }
      parentLine = line
      continue
    }
    const info = keyAt(lines[line])
    const isMap = value && typeof value === 'object' && !Array.isArray(value)
    if (isMap) {
      if (info.rest !== '' && info.rest !== '|' && info.rest !== '>') {
        lines[line] = lines[line].slice(0, lines[line].indexOf(info.key) + info.key.length) + ':'
      }
      let cursorEnd = end
      for (const [childKey, childVal] of Object.entries(value)) {
        cursorEnd = setPath(lines, start, cursorEnd, path + '.' + childKey, childVal)
      }
      return cursorEnd
    }
    const dropTo = childEnd(lines, line, end)
    if (dropTo > line + 1 && (info.rest === '' || info.rest === '|' || info.rest === '>')) {
      lines.splice(line + 1, dropTo - line - 1)
      end -= dropTo - line - 1
    }
    lines[line] = replaceScalarKeepingComment(lines[line], keyAt(lines[line]), value)
    return end
  }
  return end
}

function ensureBlock (lines, pluginId) {
  const parsed = parseIdBlocks(lines.join('\n'))
  const ids = patchBlockIds(pluginId)
  const existing = parsed.blocks.find((block) => ids.includes(block.id))
  if (existing) return { lines: parsed.lines, block: existing, created: false }
  const id = ids[0]
  const col = parsed.blocks.length ? blockKeyColumn(parsed.lines, parsed.blocks[0].start) : 2
  const addition = ['- id: ' + formatScalar(id)]
  if (parsed.lines.length && parsed.lines[parsed.lines.length - 1] !== '') addition.unshift('')
  const start = parsed.lines.length + (addition[0] === '' ? 1 : 0)
  parsed.lines.push(...addition)
  return {
    lines: parsed.lines,
    created: true,
    block: { id, start, end: parsed.lines.length, tree: { id } },
    indent: col,
  }
}

export function editProfileText (text, pluginId) {
  const plugin = WORKFLOW_STITCH_BLUEPRINT.find((item) => item.id === pluginId)
  if (!plugin) return { ok: false, writable: false, message: '未知的插件 ID: ' + pluginId }
  const configs = cordisConfigs(plugin)
  const alreadyThere = (plugin.configs || []).filter((cfg) => {
    const file = String(cfg.file || '')
    return file.includes('cordis.patch.yml') && file !== 'cordis.patch.yml'
  })
  if (configs.length === 0 && alreadyThere.length === 0) {
    return {
      ok: true,
      writable: false,
      changes: [],
      message: '这个插件的推荐项不在 cordis.patch.yml。面板不会改 profile，也不会改看板设置、补丁或闸门文件。',
    }
  }
  const parsed = parseIdBlocks(text)
  if (!parsed.ok) {
    return {
      ok: true,
      writable: false,
      changes: [],
      message: '这份 cordis.patch.yml 不是按 - id: 分段的。面板不会整文件重写，以免冲掉注释和其它插件。',
    }
  }
  const ids = patchBlockIds(pluginId)
  let block = parsed.blocks.find((item) => ids.includes(item.id))
  const changes = []
  for (const cfg of configs) {
    const got = block ? readPath(block.tree, cfg.key) : { found: false }
    if (got.unverifiable) {
      return {
        ok: true,
        writable: false,
        changes: [],
        message: '键 ' + cfg.key + ' 的写法面板解析不了。为避免改坏相邻配置，这次不写入。',
      }
    }
    const matches = got.found && recommendationMet(got.value, cfg.recommended)
    if (!matches) {
      changes.push({
        key: cfg.key,
        before: got.found ? got.value : null,
        after: cfg.recommended,
        missing: !got.found,
      })
    }
  }
  for (const cfg of alreadyThere) {
    const got = block ? readPath(block.tree, cfg.key) : { found: false }
    if (!got.found || got.unverifiable) continue
    if (!recommendationMet(got.value, cfg.recommended)) {
      changes.push({
        key: cfg.key,
        before: got.value,
        after: cfg.recommended,
        missing: false,
      })
    }
  }
  if (changes.length === 0) {
    if (configs.length === 0) {
      return {
        ok: true,
        writable: false,
        changes: [],
        message: 'cordis.patch.yml 里没有这项已写好的键。面板不会为看板新造一段配置。',
      }
    }
    return { ok: true, writable: true, changes: [], text, message: '推荐值已经在 profile 里，没有要写的。' }
  }
  const ensured = ensureBlock(parsed.lines.slice(), pluginId)
  let lines = ensured.lines
  let current = parseIdBlocks(lines.join('\n'))
  block = current.blocks.find((item) => ids.includes(item.id))
  for (const change of changes) {
    const nextEnd = setPath(lines, block.start, block.end, change.key, change.after)
    const grew = nextEnd - block.end
    block.end = nextEnd
    for (const other of current.blocks) {
      if (other.start > block.start) {
        other.start += grew
        other.end += grew
      }
    }
  }
  let next = lines.join('\n')
  if (!next.endsWith('\n')) next += '\n'
  const check = parseIdBlocks(next)
  const written = check.blocks.find((item) => ids.includes(item.id))
  for (const cfg of configs.concat(alreadyThere.filter((item) => changes.some((change) => change.key === item.key))) ) {
    const got = readPath(written.tree, cfg.key)
    if (!got.found || !recommendationMet(got.value, cfg.recommended)) {
      return { ok: false, writable: false, message: '写入预览没能让 ' + cfg.key + ' 变成推荐值，已取消。' }
    }
  }
  return { ok: true, writable: true, changes, text: next, createdBlock: ensured.created === true }
}

function inspectFile () {
  const dir = profileDir()
  let realDir
  try {
    const st = lstatSync(dir)
    if (!st.isDirectory()) {
      return { ok: false, message: 'profile 目录不是普通目录，面板不会改宿主配置。' }
    }
    realDir = realpathSync(dir)
  } catch (error) {
    const missing = error && error.code === 'ENOENT'
    return {
      ok: false,
      message: missing
        ? '找不到 profile 目录，面板不会新建宿主配置。'
        : '无法检查 profile 目录：' + error.message,
    }
  }
  const file = join(realDir, 'cordis.patch.yml')
  try {
    const st = lstatSync(file)
    if (st.isSymbolicLink() || !st.isFile()) {
      return { ok: false, message: 'cordis.patch.yml 不是普通文件，面板拒绝写入。' }
    }
    if (st.size > MAX_PATCH_BYTES) {
      return { ok: false, message: 'cordis.patch.yml 超过可读上限，面板不改它。' }
    }
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return { ok: false, message: 'profile 里没有 cordis.patch.yml，面板不会新建这份宿主配置。' }
    }
    return { ok: false, message: '无法检查 cordis.patch.yml：' + error.message }
  }
  return { ok: true, file, realDir }
}

export function readProfilePatch () {
  const inspected = inspectFile()
  if (!inspected.ok) return { ok: false, writable: false, message: inspected.message, content: null }
  try {
    return { ok: true, writable: true, file: inspected.file, content: readFileSync(inspected.file, 'utf8') }
  } catch (error) {
    return { ok: false, writable: false, message: '无法读取 cordis.patch.yml：' + error.message, content: null }
  }
}

function commitText (file, realDir, text) {
  if (Buffer.byteLength(text) > MAX_PATCH_BYTES) {
    return { ok: false, message: '要写入的内容超过上限，已拒绝。' }
  }
  const tmp = join(realDir, 'cordis.patch.yml.tmp-' + process.pid)
  let fd
  try {
    fd = openSync(tmp, 'wx', 0o600)
    writeSync(fd, text)
    closeSync(fd)
    fd = null
    renameSync(tmp, file)
  } catch (error) {
    if (fd != null) {
      try { closeSync(fd) } catch { /* ignore */ }
    }
    try { unlinkSync(tmp) } catch { /* ignore */ }
    return { ok: false, message: '写入失败：' + error.message }
  }
  return { ok: true, file }
}

export function previewProfileApply (pluginId) {
  const plugin = WORKFLOW_STITCH_BLUEPRINT.find((item) => item.id === pluginId)
  if (!plugin) return { ok: false, writable: false, message: '未知的插件 ID: ' + pluginId }
  const read = readProfilePatch()
  if (!read.ok) {
    return { ok: true, writable: false, pluginId, title: plugin.title, changes: [], message: read.message }
  }
  const edited = editProfileText(read.content, pluginId)
  return {
    ok: true,
    writable: edited.writable === true,
    pluginId,
    title: plugin.title,
    file: read.file,
    changes: edited.changes || [],
    createdBlock: edited.createdBlock === true,
    message: edited.message || (edited.changes && edited.changes.length
      ? '下面这些键会写进 cordis.patch.yml。其它插件的段落和注释保留。还没有写入。'
      : '没有要写的。'),
  }
}

export function applyProfileRecommendation (pluginId) {
  const read = readProfilePatch()
  if (!read.ok) return { ok: false, writable: false, message: read.message }
  const edited = editProfileText(read.content, pluginId)
  if (!edited.ok) return edited
  if (edited.writable !== true) return { ok: false, writable: false, message: edited.message, changes: [] }
  if (!edited.changes || edited.changes.length === 0) {
    return { ok: true, wrote: false, changes: [], message: edited.message }
  }
  const inspected = inspectFile()
  if (!inspected.ok) return { ok: false, message: inspected.message }
  const committed = commitText(inspected.file, inspected.realDir, edited.text)
  if (!committed.ok) return committed
  return { ok: true, wrote: true, file: committed.file, changes: edited.changes, message: '已写入推荐配置。' }
}
