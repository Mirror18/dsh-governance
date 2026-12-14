// 上下文缓存命中体检（用户 m02234「把本会话最近命中率做成只读条目」）。
//
// 背景：2026-12-14 的缓存塌陷（见 docs/解释/上下文缓存命中率诊断-2026-12-14.md）里，
// 症状是「cached 恒定在 39K、input 一路涨」，但面板上看不见——只能翻 bili.log。
// 这个模块把那份日志的尾部有界读出来，给面板一条只读事实。
//
// 硬约束与本仓库其它展示模块一致：**只读、有界、零写盘、不参与判定**。
//  - lstat 必须是普通文件，符号链接/FIFO 不跟随；
//  - 只读文件尾部定长字节（读尾部而不是头部：日志是追加写的）；
//  - 不报 Token 数、额度、账单，只给命中百分比与等级。
import { closeSync, lstatSync, openSync, readSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export const DEFAULT_TAIL_BYTES = 256 * 1024
export const DEFAULT_SAMPLE = 40

/** 日志行的形状：`... [acp-usage] input=108513 cached=108160 (cache hit 100%)` */
const USAGE_RE = /\[acp-usage\]\s+input=(\d+)\s+cached=(\d+)\s+\(cache hit\s+(\d+)%\)/g

/**
 * 纯函数：从日志文本里取最后 sample 条 usage，算平均命中与「塌陷签名」。
 * 塌陷签名：cached 在样本里几乎不动（众数占比≥60%）而 input 变化超过 2 倍——
 * 这正是 39K 恒定、input 一路涨的那次事故的形状；仅凭平均命中不够，因为
 * 重启后的冷启动也会把平均值拉低。
 * 返回 { samples, avgHit, worstHit, cachedPinned, collapsed, grade, note }。
 */
export function summarizeCacheUsage(text, { sample = DEFAULT_SAMPLE } = {}) {
  const rows = []
  if (typeof text === 'string') {
    USAGE_RE.lastIndex = 0
    let m
    while ((m = USAGE_RE.exec(text)) !== null) {
      rows.push({ input: Number(m[1]), cached: Number(m[2]), hit: Number(m[3]) })
    }
  }
  const tail = rows.slice(-Math.max(1, sample))
  if (tail.length === 0) {
    return {
      samples: 0,
      avgHit: null,
      worstHit: null,
      cachedPinned: false,
      collapsed: false,
      grade: 'unknown',
      note: '没有读到缓存用量记录（日志不存在、或这个宿主没走 bili 中转）。',
    }
  }
  // 冷启动：进程刚起、缓存还没建立，命中接近 0。把它算进平均/最差会让「健康」与
  // 「塌陷」都失真（实测里最差 4% 就是一次冷启动）。这里单列出来，均值/最差只在热样本上算。
  const coldStarts = tail.filter((r) => r.hit < 20).length
  const warm = tail.filter((r) => r.hit >= 20)
  const basis = warm.length > 0 ? warm : tail
  const avgHit = Math.round(basis.reduce((n, r) => n + r.hit, 0) / basis.length)
  const worstHit = Math.min(...basis.map((r) => r.hit))
  const cachedCount = new Map()
  for (const r of tail) cachedCount.set(r.cached, (cachedCount.get(r.cached) || 0) + 1)
  const topCached = [...cachedCount.entries()].sort((a, b) => b[1] - a[1])[0]
  const inputs = tail.map((r) => r.input)
  const spread = Math.max(...inputs) / Math.max(1, Math.min(...inputs))
  const cachedPinned = topCached[1] / tail.length >= 0.6 && spread >= 2
  const collapsed = cachedPinned && avgHit < 80
  const grade = collapsed ? 'broken' : avgHit >= 90 ? 'healthy' : avgHit >= 60 ? 'degraded' : 'broken'
  return {
    samples: tail.length,
    avgHit,
    worstHit,
    cachedPinned,
    collapsed,
    coldStarts,
    grade,
    note: '按 bili 日志里最近若干次请求算的命中率，只读、不参与判定；'
      + '健康线约 96–99%，长期低于 80% 且 cached 纹丝不动，通常是一次覆盖了历史头部的压缩。',
  }
}

/** 绝对路径 → `~/…`；区外只回 basename。 */
function displayPath(p) {
  const home = resolve(homedir())
  const abs = resolve(p)
  if (abs.startsWith(home + '/')) return '~/' + abs.slice(home.length + 1)
  return abs.split('/').pop() || abs
}

/** 有界读文件尾部；lstat 必须普通文件。返回 string 或 null。 */
function readTail(file, maxBytes) {
  let st
  try { st = lstatSync(file) } catch { return null }
  if (!st.isFile()) return null
  let fd
  try {
    fd = openSync(file, 'r')
    const size = Math.min(maxBytes, st.size)
    if (size <= 0) return ''
    const buf = Buffer.alloc(size)
    const n = readSync(fd, buf, 0, size, st.size - size)
    return buf.slice(0, n).toString('utf8')
  } catch {
    return null
  } finally {
    if (fd !== undefined) { try { closeSync(fd) } catch { /* ignore */ } }
  }
}

/** bili 日志的默认位置：`$XDG_STATE_HOME/billion-context/bili.log` 或 `~/.local/state/...`。 */
export function defaultLogPath() {
  const stateHome = process.env.XDG_STATE_HOME || join(homedir(), '.local', 'state')
  return join(stateHome, 'billion-context', 'bili.log')
}

/**
 * 面板用的只读体检。logPath 可注入（测试用），tailBytes/sample 有界。
 * 返回 { ok, source, readable, ...summarizeCacheUsage() }。
 */
export function readCacheHealth({ logPath = defaultLogPath(), tailBytes = DEFAULT_TAIL_BYTES, sample = DEFAULT_SAMPLE } = {}) {
  const text = readTail(logPath, tailBytes)
  const summary = summarizeCacheUsage(text === null ? '' : text, { sample })
  return {
    ok: true,
    source: displayPath(logPath),
    readable: text !== null,
    ...summary,
  }
}
