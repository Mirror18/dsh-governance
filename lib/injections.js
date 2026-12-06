// 全局注入展示（D-39，用户 m02544）：把「每会话真正注入、调整会实际影响项目」的两类东西
// 摆到全局架构层节点上：全局 AGENTS.md、全局 skills、以及各工作区自己的 AGENTS.md。
//
// 硬约束：**只读、有界、零写盘**。
//  - 一律 lstat 必须普通文件，软链接/FIFO 不跟随（H1/M1 同款）；
//  - 一律只读文件开头有界字节（openSync + readSync 到定长 Buffer），文件再大也不会整份进内存；
//  - 目录扫描只一层、限个数；路径对面板只给 `~/…` 形式，不回传绝对路径。
// 这些是「展示」，不是「判定」：本模块不参与 evaluateAsk / verdict / gate 的任何路径。
import { closeSync, lstatSync, openSync, readSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'

const MAX_PREVIEW = 1200       // 面板里 AGENTS.md 预览字符上限
const MAX_SKILL_BYTES = 4096   // 解析 frontmatter 只读这么多
const MAX_SKILL_DIRS = 64      // skills/ 一层目录扫描上限
const MAX_WORKSPACES = 64

function dshHome() {
  return resolve(process.env.DSH_HOME || join(homedir(), '.dsh'))
}

/** 绝对路径 → `~/…`；区外路径只回传 basename，避免把本机绝对路径灌进面板。 */
function displayPath(p) {
  const home = resolve(homedir())
  const abs = resolve(p)
  if (abs === home) return '~'
  if (abs.startsWith(home + sep)) return '~/' + relative(home, abs)
  return abs.split(sep).pop() || abs
}

/**
 * 有界读文件开头：lstat 必须普通文件；openSync('r') + readSync 到定长 Buffer。
 * 返回 {present, bytes, preview, note?}；不存在返回 null。
 */
function boundedRead(file, maxBytes) {
  let st
  try { st = lstatSync(file) } catch { return null }
  if (!st.isFile()) return { present: true, bytes: 0, preview: '', note: '不是普通文件，跳过' }
  let fd
  try {
    fd = openSync(file, 'r')
    const size = Math.min(maxBytes, st.size)
    const buf = Buffer.alloc(size)
    const n = readSync(fd, buf, 0, size, 0)
    return { present: true, bytes: st.size, preview: buf.slice(0, n).toString('utf8') }
  } catch (error) {
    return { present: true, bytes: st.size, preview: '', note: '读取失败：' + error.message }
  } finally {
    if (fd !== undefined) { try { closeSync(fd) } catch { /* ignore */ } }
  }
}

/** 解析 SKILL.md 开头的 YAML frontmatter，只取 name / description 两行（不引 YAML 依赖）。 */
function frontmatter(text) {
  const out = {}
  const m = /^---\s*\n([\s\S]*?)\n---/.exec(text)
  if (!m) return out
  for (const line of m[1].split('\n')) {
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line)
    if (kv) out[kv[1]] = kv[2].trim()
  }
  return out
}

function readGlobalAgents() {
  const file = join(dshHome(), 'AGENTS.md')
  const r = boundedRead(file, MAX_PREVIEW)
  if (!r) return { present: false, path: '~/.dsh/AGENTS.md', preview: '', note: '不存在' }
  return {
    present: true,
    path: displayPath(file),
    bytes: r.bytes,
    // 面板只显示开头片段；字符裁到 MAX_PREVIEW，避免长文件把 DOM 撑爆。
    preview: r.preview.slice(0, MAX_PREVIEW),
    note: r.note || (r.bytes > r.preview.length ? '（仅显示开头）' : ''),
  }
}

function readSkills() {
  const dir = join(dshHome(), 'skills')
  let entries
  try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return [] }
  const out = []
  for (const ent of entries.slice(0, MAX_SKILL_DIRS)) {
    if (!ent.isDirectory()) continue
    const file = join(dir, ent.name, 'SKILL.md')
    const r = boundedRead(file, MAX_SKILL_BYTES)
    if (!r) continue
    const fm = frontmatter(r.preview)
    let hasBin = false
    try { hasBin = lstatSync(join(dir, ent.name, 'bin')).isDirectory() } catch { /* ignore */ }
    out.push({
      name: fm.name || ent.name,
      description: (fm.description || '').slice(0, 300),
      dir: displayPath(join(dir, ent.name)),
      hasBin,
      bytes: r.bytes,
    })
  }
  return out
}

function readWorkspaceAgents(workspaces) {
  return (Array.isArray(workspaces) ? workspaces : []).slice(0, MAX_WORKSPACES).map((w) => {
    const base = { title: w.title || w.id || '?', path: w.path ? displayPath(w.path) : null }
    if (!w.path || w.present === false || typeof w.path !== 'string' || !w.path.startsWith(sep)) {
      return { ...base, agents: { present: false, note: '目录不可达' } }
    }
    const file = join(w.path, 'AGENTS.md')
    const r = boundedRead(file, 320)
    if (!r) return { ...base, agents: { present: false, note: '无 AGENTS.md' } }
    return {
      ...base,
      agents: {
        present: true,
        bytes: r.bytes,
        // 只显示首行，避免把别区正文整段灌进全局视图。
        preview: r.preview.split('\n')[0].slice(0, 200),
        note: r.note || '',
      },
    }
  })
}

/**
 * 面板「全局注入」卡的唯一数据源。只读、有界、不写盘、不 spawn。
 * workspaces：`listWorkspaceRecords()` 的结果（含 id/title/path/present）。
 */
export function injectionBoard({ workspaces = [] } = {}) {
  return {
    ok: true,
    globalAgents: readGlobalAgents(),
    skills: readSkills(),
    workspaces: readWorkspaceAgents(workspaces),
    note: '这些文件与 skill 由宿主每会话注入，改它们会实际影响对应项目；'
      + '本卡只读展示，不提供编辑入口（要改请直接编辑文件）。',
  }
}
