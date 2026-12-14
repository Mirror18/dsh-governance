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
import { readCacheHealth } from './cache-health.js'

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

// ---------------------------------------------------------------------------
// 重复注入审查（用户 m00001「是否有重复注入、成本是否合适」）
// 硬约束同本文件顶部：**只读、有界、零写盘、不参与判定**。
// 只做「同主题是否落到≥2个每会话注入源」的只读审计 + 注入体量分档。
// 不报 Token 数 / 额度 / 账单 / 百分比——只给等级与主题锚点。
// ---------------------------------------------------------------------------

// 主题锚点：固定短语。重复是语义级（措辞不同但主题相同），不是逐字行比对——
// 全局与项目 AGENTS.md 无逐字相同行却都讲「三层分工」。
//
// groups = OR-of-AND：命中「任意一组」即算该源覆盖此主题，组内关键词必须**同时**出现。
// 为什么不用「任一片段命中」：单字词会撞上完全不同的概念——
//   · docs-zmt 有自己的「知识层/执行层/协议层/记忆层」四层（与插件的三层分工无关），
//     「执行层」一词就把它的 AGENTS.md 误判成重复；
//   · 「交付前」在内容工作区是「交付前自问」，与「交付动作需先验证」不是一回事。
// 所以 three-layer 要求 判定层+触发层 同现或 判定层+执行层 同现，delivery-verify 只认
// 明确说法（交付动作 / 交付前验证 / 合格 verdict / git commit / in_review）。
const TOPIC_ANCHORS = [
  { id: 'three-layer', label: '三层分工 / 插件调 CLI',
    groups: [['三层分工'], ['插件调 CLI'], ['判定层', '触发层'], ['判定层', '执行层']] },
  { id: 'delivery-verify', label: '交付动作 / 交付前验证',
    groups: [['交付动作'], ['交付前验证'], ['合格 verdict'], ['in_review'], ['git commit']] },
  { id: 'test-green', label: '测试全绿 / 闸门通过',
    groups: [['npm test'], ['测试全绿'], ['dsh-gate']] },
  { id: 'restart-discipline', label: '重启 / 重装纪律',
    groups: [['dsh-dev'], ['延时重启'], ['systemctl restart']] },
  { id: 'memory-isolation', label: '记忆 / 工作区隔离',
    groups: [['记忆回流'], ['按工作区隔离'], ['不跨区写']] },
]

const BUDGET_TIERS = [
  { max: 12000, level: 'light' },
  { max: 48000, level: 'medium' },
]
const AUDIT_READ_BYTES = 8192 // 审计读上限：足够命中主题锚点，远小于整份注入

/**
 * 纯函数：给定注入源数组，审计「同主题是否重复注入」+ 注入体量分档。
 * sources: [{ label, path, present?, text? }] —— text 为已读到的正文；
 *   present===false 或 text 为 null/undefined 视为「读不到」，相关主题记 possible，不编造 yes/no。
 * 返回 { verdict, repeated[], budget, readBytes, note }:
 *   verdict: 'yes' | 'no' | 'possible' —— 至少一个主题在≥2个可读源命中→yes；
 *     所有源可读且无重复→no；只要有源读不到且无法排除重复→possible。
 *   repeated[]: [{ id, label, sources:[label...] }]
 *   budget.level: 'light' | 'medium' | 'heavy'（按可读源正文合计字节分档，只给等级）
 */
export function auditRepeated(sources = []) {
  const list = Array.isArray(sources) ? sources : []
  const readable = list.filter((s) => s && s.present !== false && typeof s.text === 'string')
  const unreadable = list.length - readable.length
  // 只读到开头（文件大于审计读上限）的源：锚点可能落在没读到的部分，
  // 「这里没命中」不等于「没有」——计入 partial，不得据此报确定的 no。
  const partial = readable.filter((s) => s.truncated === true).length
  const repeated = []
  for (const anchor of TOPIC_ANCHORS) {
    // 组内 AND、组间 OR：命中任意一组即算覆盖该主题。
    const hits = readable
      .filter((s) => anchor.groups.some((group) => group.every((kw) => s.text.includes(kw))))
      .map((s) => s.label)
    if (hits.length >= 2) repeated.push({ id: anchor.id, label: anchor.label, sources: hits })
  }
  // yes 优先：已抓到重复就是确定结论，读不到/只读到开头的源只说明「可能还有更多」，不把已确认的降级。
  // 无重复时，读不到或只读到开头的源无法排除重复 → possible；全部读完且干净 → no。
  const unknown = unreadable + partial
  const verdict = repeated.length > 0 ? 'yes' : (unknown > 0 ? 'possible' : 'no')
  const readBytes = readable.reduce((n, s) => n + Buffer.byteLength(s.text, 'utf8'), 0)
  const tier = BUDGET_TIERS.find((t) => readBytes <= t.max)
  const budget = { level: tier ? tier.level : 'heavy' }
  return {
    verdict,
    repeated,
    budget,
    readBytes,
    partial,
    note: '同主题落在≥2个每会话注入源就是重复；读不到或只读到开头的源记「可能」。'
      + '这里只给等级与主题，不报 Token 数、剩余额度或账单。',
  }
}

/**
 * 有界读「审计用」正文：与 boundedRead 同源规则（lstat 普通文件 + 定长读）。
 * 返回 { text, truncated }：truncated 表示文件比审计读上限长、只读到开头；
 * 失败/不可读返回 null（调用方据此记「读不到」）。
 */
function boundedText(file) {
  let st
  try { st = lstatSync(file) } catch { return null }
  if (!st.isFile()) return null
  let fd
  try {
    fd = openSync(file, 'r')
    const size = Math.min(AUDIT_READ_BYTES, st.size)
    const buf = Buffer.alloc(size)
    const n = readSync(fd, buf, 0, size, 0)
    return { text: buf.slice(0, n).toString('utf8'), truncated: st.size > AUDIT_READ_BYTES }
  } catch {
    return null
  } finally {
    if (fd !== undefined) { try { closeSync(fd) } catch { /* ignore */ } }
  }
}

/**
 * 面板「全局注入」卡的唯一数据源。只读、有界、不写盘、不 spawn。
 * workspaces：`listWorkspaceRecords()` 的结果（含 id/title/path/present）。
 */
export function injectionBoard({ workspaces = [] } = {}) {
  const globalAgents = readGlobalAgents()
  const wsRows = readWorkspaceAgents(workspaces)
  // 审计源：全局 AGENTS.md + 各工作区 AGENTS.md。skills 只在前 4KB 里取 frontmatter，
  // 语义主题少且已单独枚举，不计入「重复注入」判定（避免误报）。
  //
  // 直接按台账记录取原始路径，**不再按 title 反查**：title 可重名（resolveWorkspaceRoot
  // 对重名本就拒绝），反查会永远命中第一条，把第一个区的文件读两遍、第二个区根本没读，
  // 审计据此给出的重复结论是假的。上限与 readWorkspaceAgents 保持同一个 MAX_WORKSPACES。
  const auditSources = []
  const globalText = globalAgents.present ? boundedText(join(dshHome(), 'AGENTS.md')) : null
  auditSources.push({
    label: '全局 AGENTS.md',
    path: '~/.dsh/AGENTS.md',
    present: globalAgents.present && globalText !== null,
    text: globalText ? globalText.text : null,
    truncated: globalText ? globalText.truncated : false,
  })
  for (const raw of workspaces.slice(0, MAX_WORKSPACES)) {
    const label = raw.title || raw.id
    if (!raw.path || raw.present !== true) {
      auditSources.push({ label, path: null, present: false, text: null, truncated: false })
      continue
    }
    // 审计用原始绝对路径（内部用，不回传面板）。
    const read = boundedText(join(raw.path, 'AGENTS.md'))
    auditSources.push({
      label,
      path: null,
      present: read !== null,
      text: read ? read.text : null,
      truncated: read ? read.truncated : false,
    })
  }
  return {
    ok: true,
    globalAgents,
    skills: readSkills(),
    workspaces: wsRows,
    audit: auditRepeated(auditSources),
    // 上下文缓存命中（只读，用户 m02234）：跨会话读 bili 日志尾部，给面板一条「成本是否合适」的事实。
    cache: readCacheHealth(),
    note: '这些文件与 skill 由宿主每会话注入，改它们会实际影响对应项目；'
      + '本卡只读展示，不提供编辑入口（要改请直接编辑文件）。',
  }
}
