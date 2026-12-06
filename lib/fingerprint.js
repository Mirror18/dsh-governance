/**
 * 目录指纹（2026-12-06 用户 m01814 第 4 点 + m02023 放宽指令）。
 *
 * m01814：「项目架构，可以根据程序判断，当前架构是什么样的，每种模式，docs 下的目录，
 *          其实是不一样的，所以可以根据这点，来判断是什么样的架构。」
 * m02023：「目录架构，各种知识库，肯定有他们目录分级，不可能是直接在 docs 下全部文件摊开。
 *          如果没有对应的目录架构，我们可以将模板调整为各种知识库架构认同的通用型架构，
 *          只要排查到里面有符合的目录信息即可，要求不必要那么严格，用户也会自己创建记录的。
 *          只要能识别到对应的知识库目录架构即可。」
 *
 * 据此这一版相对初版（agent-2 的严格打分表）做了三处放宽：
 *   1. 规则用「各知识库通用型目录架构」的**名字关键字 + 中英文别名**，不再绑项目私名
 *      （00-故事圣经、工作台/契约 这类私名仍保留为别名之一，但不再是唯一凭据）。
 *   2. 匹配算法改成**扫描工作区的目录分级**（有界深度 2，纯 readdir），只要命中某方法
 *      的任一目录名关键字就算「排查到符合的目录信息」→ 识别为该方法；命中越多越可信。
 *   3. 不再要求「强特征全中」才推断；有命中就给 best guess（证据少时标 weak），
 *      因为「用户也会自己创建记录的」，严格判据会把刚起步的区全判成 unknown。
 *
 * 仍然守住的底线（m01814 / agent-2 结论，用户未推翻）：
 *   - 纯只读（exists + 有界 readdir），零写盘、确定性、可重放；
 *   - 产出「声明 vs 实况」的证据，**绝不改写 agent/workflow.json 的 docs.method**；
 *   - 声明（declared，调用方从 resolveScheme 传入）永远是生效方法，指纹只当证人/建议器；
 *   - 规则是数据（来自全局架构层 fingerprints），换名字改配置即可，不改代码。
 */
import { existsSync, lstatSync, readdirSync } from 'node:fs'
import { basename, isAbsolute, join, resolve, sep } from 'node:path'

/* 只扫两层目录树（root 下一层与两层），覆盖 docs/教程 这类分级，不递归进巨型依赖。 */
const MAX_DEPTH = 2
const MAX_DIRS = 600
const MAX_FILES = 600
/** 规则来自 config.json（可能被本地进程写），全部要有硬上限，避免喂进 web 主线程同步无上界扫描（agent-3 V2）。 */
const MAX_RULES = 32
const MAX_KEYWORDS = 64
const MAX_FEATURE_LEN = 120
/** 这些目录不参与指纹，免得 node_modules/.git 把结果带偏。 */
const SKIP = new Set([
  'node_modules', '.git', '.cache', 'dist', 'build', 'vendor', '.venv', '__pycache__',
  'agent', 'verdicts', 'gates', 'plans', 'sessions', 'logs', 'storages', 'profiles',
])

/** 把规则里任意类型的数组清洗成「有界字符串数组」——null/对象/越界元素一律丢弃，不抛。 */
function strArray (v, cap = MAX_KEYWORDS) {
  if (!Array.isArray(v)) return []
  const out = []
  for (const x of v) {
    if (typeof x !== 'string') continue
    const s = x.trim()
    if (!s) continue
    out.push(s.slice(0, MAX_FEATURE_LEN))
    if (out.length >= cap) break
  }
  return out
}

/**
 * 收集工作区里的目录分级（相对路径），有界、确定性、可重放。
 * 同时收集根层与各容器层的**文件名**，供 `*.ext` 弱特征使用。
 * 注意：上界必须在**每次 push 时**检查，不能只在 walk 入口检查——否则单个目录里
 * 成千个子目录会被一次循环全 push 进来（agent-3 V2 实测 801 条）。
 */
function scanTree (root) {
  const dirs = []
  const files = []
  const walk = (dir, rel, depth) => {
    if (depth > MAX_DEPTH || dirs.length >= MAX_DIRS) return
    let entries
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue
      const childRel = rel ? rel + '/' + e.name : e.name
      if (e.isDirectory()) {
        if (SKIP.has(e.name)) continue
        if (dirs.length >= MAX_DIRS) continue
        dirs.push(childRel)
        walk(join(dir, e.name), childRel, depth + 1)
      } else if (e.isFile() && depth <= 1) {
        // 只收根层与一层容器的文件名，够 *.sh / *.py 用，不做全树文件名扫描
        if (files.length >= MAX_FILES) continue
        files.push(childRel)
      }
    }
  }
  walk(root, '', 0)
  return { dirs, files }
}

/**
 * 目录名是否命中某个关键字。
 * 只做「目录名包含关键字」的正向子串（含相等），关键字 ≥2 字防误命中。
 * 刻意不做反向子串：那会让 `03-状态` 这类带前缀的私名关键字反向命中 `状态`，
 * 把噪声放大（m02023 要的是「通用型架构」的名字，不是私名前缀）。
 */
function dirMatches (dirName, keyword) {
  const name = dirName.toLowerCase()
  const key = typeof keyword === 'string' ? keyword.toLowerCase() : ''
  if (!key || key.length < 2) return false
  return name === key || name.includes(key)
}
/** 关键字的「具体度」：越长越具体，用于一个目录只归给最具体的方法。 */
function keywordSpecificity (keyword) {
  return typeof keyword === 'string' ? keyword.length : 0
}

/**
 * 判定一个「相对路径特征」是否命中（兼容旧规则的精确 strong/weak 路径写法）。
 *  - `*.ext` 形态：在扫描到的文件里是否有该后缀的普通文件
 *  - 普通路径：相对 root 的 existsSync，越界一律 safe:false
 */
function matchPath (root, raw, scannedFiles) {
  const feature = typeof raw === 'string' ? raw.trim() : ''
  if (!feature || isAbsolute(feature) || feature.split(/[\\/]/).includes('..')) {
    return { hit: false, path: feature, safe: false }
  }
  const star = /^\*\.([A-Za-z0-9]+)$/.exec(feature)
  if (star) {
    const ext = '.' + star[1]
    const found = scannedFiles.find((f) => f.endsWith(ext))
    return { hit: Boolean(found), path: found || feature, safe: true }
  }
  const abs = resolve(root, feature)
  if (!(abs === resolve(root) || abs.startsWith(resolve(root) + sep))) {
    return { hit: false, path: feature, safe: false }
  }
  return { hit: existsSync(abs), path: feature, safe: true }
}

/**
 * 只读指纹体检。
 * @param {string} root 工作区根（必须是绝对路径）
 * @param {{ rules?: Array, declared?: string, methodLabels?: object }} [opts]
 * @returns {{
 *   ok: boolean, root: string, declared: string, inferred: string|null,
 *   confidence: 'strong'|'weak'|'none', candidates: Array, evidence: Array,
 *   structure: Array, mismatch: boolean, note: string, problems: Array
 * }}
 */
export function fingerprint (root, opts = {}) {
  const out = {
    ok: false,
    root: '',
    declared: typeof opts.declared === 'string' ? opts.declared : '',
    inferred: null,
    confidence: 'none',
    candidates: [],
    evidence: [],
    structure: [],
    mismatch: false,
    note: '',
    problems: [],
  }
  if (typeof root !== 'string' || !isAbsolute(root) || !existsSync(root)) {
    out.note = '工作区根无效或不存在，跳过指纹体检'
    return out
  }
  out.ok = true
  out.root = root

  // 规则是全局配置里的数据（可能被本地进程写），进循环前统一清洗 + 截断，
  // 任何非字符串/超长/超量元素都不会把 archInfo 抛成 400（agent-3 V2）。
  const rules = (Array.isArray(opts.rules) ? opts.rules : [])
    .slice(0, MAX_RULES)
    .filter((r) => r && typeof r === 'object' && typeof r.method === 'string' && r.method)
    .map((r) => ({
      method: r.method.slice(0, 40),
      label: typeof r.label === 'string' ? r.label.slice(0, 80) : r.method.slice(0, 40),
      note: typeof r.note === 'string' ? r.note.slice(0, 300) : '',
      dirs: strArray(r.dirs),
      files: strArray(r.files),
      exts: strArray(r.exts),
      strong: strArray(r.strong),
      weak: strArray(r.weak),
      counter: strArray(r.counter),
      minHits: Number.isInteger(r.minHits) && r.minHits > 0 ? Math.min(r.minHits, 10) : 1,
    }))
  if (!rules.length) {
    out.note = '全局架构层没有配置 fingerprints 规则，跳过体检（声明仍生效）'
    return out
  }

  const scanned = scanTree(root)
  out.structure = scanned.dirs.slice(0, MAX_DIRS) // 回给面板的目录清单也要有硬上限

  // 第一步：给每个目录找「最具体」的命中关键字，一个目录只归给一个方法，
  // 避免 `操作指南` 同时被 diataxis 的 `操作指南` 与 sop 的 `操作` 命中。
  // rules 已在上一步清洗过：dirs/method 一定是有界字符串，不再逐一做类型兜底。
  const dirOwners = new Map() // dir -> { method, keyword }
  for (const dir of scanned.dirs) {
    const name = basename(dir)
    let best = null
    for (const rule of rules) {
      for (const kw of rule.dirs) {
        if (!dirMatches(name, kw)) continue
        const spec = keywordSpecificity(kw)
        if (!best || spec > best.spec || (spec === best.spec && rule.method < best.method)) {
          best = { method: rule.method, keyword: kw, spec }
        }
      }
    }
    if (best) dirOwners.set(dir, best)
  }

  for (const rule of rules) {
    // exts 允许写成 'sh' 或 '*.sh' 两种，统一成 '*.sh' 再交给 matchPath
    const exts = rule.exts.map((e) => (e.startsWith('*.') ? e : '*.' + e))
    // 兼容初版规则里的精确路径 strong/weak（旧配置也能用，不会崩）
    const counter = rule.counter
    const minHits = rule.minHits

    const hits = []
    for (const [dir, owner] of dirOwners) {
      if (owner.method !== rule.method) continue
      hits.push({ dir, keyword: owner.keyword })
      out.evidence.push({ path: dir, kind: 'dir', method: rule.method, keyword: owner.keyword })
    }

    let fileHits = 0
    for (const f of [...rule.files, ...exts, ...rule.strong, ...rule.weak]) {
      const m = matchPath(root, f, scanned.files)
      if (!m.safe) { out.problems.push(`规则 ${rule.method} 含越界特征 ${f}，已忽略`); continue }
      if (m.hit) {
        fileHits++
        out.evidence.push({ path: m.path, kind: 'file', method: rule.method, feature: f })
      }
    }

    let counterHit = 0
    for (const f of counter) {
      const m = matchPath(root, f, scanned.files)
      if (!m.safe) { out.problems.push(`规则 ${rule.method} 含越界反证 ${f}，已忽略`); continue }
      if (m.hit) counterHit++
    }

    // 宽松计分：每个目录关键字命中 +3，每个特征文件/后缀 +1，每条反证 -3。
    // 不再要求「强特征全中」——只要排查到符合的目录信息就进候选。
    let score = hits.length * 3 + fileHits - 3 * counterHit
    if (score < 0) score = 0
    if (score === 0 && hits.length === 0 && fileHits === 0) continue

    out.candidates.push({
      method: rule.method,
      label: typeof rule.label === 'string' ? rule.label : rule.method,
      note: typeof rule.note === 'string' ? rule.note : '',
      score,
      hits: hits.length,
      hitDirs: hits.map((h) => h.dir),
      fileHits,
      minHits,
    })
  }

  out.candidates.sort((a, b) => b.hits - a.hits || b.score - a.score || a.method.localeCompare(b.method))
  const top = out.candidates[0]
  const second = out.candidates[1]

  if (!top) {
    out.note = '没排查到任何符合的目录分级，无法从目录推断；以 docs.method 声明为准'
  } else {
    // 放宽后：有命中就给 best guess，不再因「证据不足」直接返回 null。
    const lead = second ? top.hits - second.hits : top.hits
    const enough = top.hits >= top.minHits
    out.inferred = top.method
    if (enough && (lead >= 2 || !second)) {
      out.confidence = 'strong'
      out.note = `排查到目录分级指向「${top.label}」（命中 ${top.hits} 个目录：${top.hitDirs.slice(0, 4).join('、')}${top.hitDirs.length > 4 ? '…' : ''}）；` +
        '这是只读体检结论，不改写 docs.method'
    } else if (enough && lead < 2 && second) {
      out.confidence = 'weak'
      out.note = `「${top.label}」与「${second.label}」的目录特征接近（命中 ${top.hits} / ${second.hits}），` +
        `暂按「${top.label}」识别，仅供参考；以 docs.method 声明为准`
    } else {
      out.confidence = 'weak'
      out.note = `只排查到少量目录信息，最接近「${top.label}」（命中 ${top.hits} 个，需 ${top.minHits} 个才更可信）；` +
        '用户可继续创建记录，以 docs.method 声明为准'
    }
  }

  // 声明永远优先：只有「有声明 + 有识别 + 两者不一致」才算 mismatch（只提示，不改写）
  out.mismatch = Boolean(out.declared && out.inferred && out.declared !== out.inferred)

  return out
}

/** 供面板显示：把候选压成一行短句。 */
export function fingerprintLine (fp) {
  if (!fp || !fp.ok) return fp && fp.note ? fp.note : '未体检'
  if (fp.mismatch) return `声明 ${fp.declared}，但目录像 ${fp.inferred}（建议核对）`
  if (fp.inferred) return `目录体检：${fp.inferred}（与声明一致）`
  return fp.note || '未体检'
}
