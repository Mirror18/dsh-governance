/**
 * 工作流方案（workflow scheme）：**共享层只读 + 项目层声明「文档怎么搭」**。
 *
 * 2026-12-06 用户纠偏（原话）：
 *   「记忆体，wiki，CLI，等这些都是全部项目共享的。每个项目要实现的，是文档的搭建方式。
 *     也可以说，每个项目的文档，该以什么样的知识库方法去搭建。……
 *     我的约束方案，有 WIKI，记忆系统，以及项目中的文档。三者共同去完善。」
 *
 * 所以这里有两段，彼此不能混：
 *
 *  1) **共享层（SHARED）**：记忆体、Wiki 规则、验证 CLI、看板、联网检索。
 *     本机一份、全项目共用，**没有「按区开关」这回事**——面板只读展示「在不在位」，
 *     不提供勾选，也不接受写盘。上一版把它们做成了每区可勾选的能力，是错的。
 *
 *  2) **项目层（docs）**：这个项目的文档按哪套知识库方法搭、入口在哪。
 *     这才是「每个项目要自己实现」的东西。落在 `<工作区>/agent/workflow.json` 的 docs 段。
 *     它管的是载体与写法，不管「什么算通过」——后者只写在 `VERIFY.md` 里，
 *     由**共享的** CLI 去跑，插件只调不实现。
 *
 * 三层结构仍然保留，但只作用于 docs.method（全局默认方法 ← 预设 ← 项目）：
 *   全局默认  ~/.dsh/dsh-governance/schemes/default.json   面板只读
 *   预设模板  ~/.dsh/dsh-governance/schemes/presets/*.json 面板只读，可套用
 *   项目方案  <工作区>/agent/workflow.json                  面板可编辑（只改选哪个方法）
 *
 * 写盘围栏：只能落在**宿主台账已登记的工作区根**内的固定相对路径，且只允许写 docs 段。
 */
import { closeSync, existsSync, lstatSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, unlinkSync, writeFileSync, writeSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, resolve, isAbsolute, sep } from 'node:path'
import { mkdirInsideRoot } from './core/safety.js'

/** 项目方案在工作区里的固定相对路径。 */
export const PROJECT_SCHEME_REL = 'agent/workflow.json'

/** DSH 家目录（与宿主同口径）。 */
function dshHome () {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

/**
 * 共享层：全项目共用的一份基础设施。
 * `probe` 只查**文件事实**，不猜进程状态；这些项**不参与**三层合并，也不可写盘。
 *
 * 判断「装没装」宁可粗一点（文件在 = 装了），也不假装能看出进程内的按区视图——
 * 宿主 plugin loader 是进程级的，插件拿不到「这个区别有没有挂 mnemon」。
 */
export const SHARED = [
  {
    id: 'memory',
    label: '记忆体',
    hint: 'mnemon：全局一份，各项目只是往里写自己的事实，不按区隔离存储',
    probe: () => {
      const db = join(homedir(), '.mnemon', 'data', 'main', 'mnemon.db')
      if (existsSync(db)) return { ok: true, detail: '~/.mnemon/data/main/mnemon.db 存在' }
      return { ok: false, detail: '没找到 mnemon 库（~/.mnemon/data/main/mnemon.db）' }
    },
  },
  {
    id: 'wiki',
    label: 'Wiki 规则',
    hint: '跨项目约定写在全局 AGENTS.md；每个项目的 Wiki 载体是它自己的 docs/',
    probe: () => {
      const file = join(dshHome(), 'AGENTS.md')
      if (!existsSync(file)) return { ok: false, detail: '缺少全局 AGENTS.md（跨项目约定没地方落）' }
      try {
        const text = readFileSync(file, 'utf8')
        if (!text.includes('跨项目工作流约定')) {
          return { ok: false, detail: '全局 AGENTS.md 里没有「跨项目工作流约定」段' }
        }
      } catch {
        return { ok: false, detail: '全局 AGENTS.md 读不出来' }
      }
      return { ok: true, detail: '全局 AGENTS.md 含跨项目工作流约定' }
    },
  },
  {
    id: 'cli',
    label: '验证 CLI',
    hint: 'dsh-gate：判定层，独立进程跑闸门；插件只 spawn 不实现判定',
    probe: () => {
      const cli = process.env.DSH_GATE_CLI ||
        (process.env.HOME ? `${process.env.HOME}/bin/dsh-gate` : 'dsh-gate')
      if (cli.startsWith('/')) {
        return existsSync(cli)
          ? { ok: true, detail: cli }
          : { ok: false, detail: `CLI 不在位（${cli}）` }
      }
      return { ok: true, detail: '按 PATH 查找 ' + cli }
    },
  },
  {
    id: 'taskboard',
    label: '任务看板',
    hint: 'taskboard 插件（进程级），跨轮次的事挂在看板上',
    probe: () => {
      const file = join(dshHome(), 'dsh-taskboard.json')
      return existsSync(file)
        ? { ok: true, detail: '~/.dsh/dsh-taskboard.json 存在' }
        : { ok: false, detail: '没找到看板数据（~/.dsh/dsh-taskboard.json）' }
    },
  },
  {
    id: 'web-search',
    label: '联网检索',
    // 2026-12-14 owner 归一：DSH 提供 web seam，联网检索的 sole owner 是
    // @liustack/modsearch。保留本 id 仅为共享设施在位探测契约（ok:true 恒真）。
    hint: '联网检索由 @liustack/modsearch 提供（走宿主 web 通道，进程级）',
    probe: () => ({ ok: true, detail: '联网检索能力在位（owner: @liustack/modsearch），不随区变化' }),
  },
]

/**
 * 项目层可选的**知识库方法**。这是「每个项目要自己实现的那件事」的枚举。
 *
 * 为什么是枚举而不是自由文本：方法名要能被程序读懂（面板渲染、巡检、跨区对比），
 * 自由文本只能给人看。真需要说明的补在 `docs.notes`。
 *
 * 每个方法都对应一个「文档以什么形态存在」的判断，而不是「开了什么能力」。
 */
export const DOC_METHODS = [
  {
    id: 'diataxis',
    label: 'Diátaxis + 时效轴',
    hint: '教程 / 操作指南 / 参考 / 解释 四象限，再按 现行·时间线·记录·存档 定位',
    unit: '一篇文档只服务一个象限（教程 / 怎么做 / 查什么 / 为什么）',
    index: '四象限制 + 每层 README + 根 README 入口表',
    breaks: '象限开始互相渗透（同一篇既教又查），或入口表出现超过 ~40 条却没人维护',
  },
  {
    id: 'kcs',
    label: 'KCS 知识库',
    hint: '问题 → 可复用答案 → 依据 → 边界，随用随改，一篇解决一类问题',
    unit: '一个问题（不是一篇文档，也不是一个想法）',
    index: '问题描述的关键词 + 复用次数',
    breaks: '同一现象被拆成十几篇近似答案，或答案长期不随用更新',
  },
  {
    id: 'story-bible',
    label: '故事圣经',
    hint: '设定正典 + 伏笔总表 + 状态快照，写正文前先有可查的设定',
    unit: '一条设定 / 一条伏笔 / 一次状态快照',
    index: '设定索引 + 伏笔总表的回收状态列',
    breaks: '设定只在正文里出现、没人回头补圣经；或伏笔总表只有埋没有回收',
  },
  {
    id: 'code-as-truth',
    label: '代码即真相',
    hint: '不另建文档；README + 测试就是文档，文档跟着代码改',
    unit: '一个可执行的东西（函数 / 命令 / 测试用例）',
    index: '代码搜索 + 测试名',
    breaks: '出现「代码里读不出来的设计意图」，或新人只靠读码问不出为什么',
  },
  {
    id: 'sop',
    label: 'SOP 操作手册',
    hint: '可照做的步骤 + 每步可见结果 + 验证命令，面向「照着做完」',
    unit: '一次操作（有明确的开始状态与结束状态）',
    index: '按目标查「我要完成 X」+ 步骤里的验证命令',
    breaks: '步骤依赖的环境开始分叉（同一份 SOP 要写三套前置条件）',
  },
  {
    id: 'para',
    label: 'PARA 行动分类',
    hint: 'Projects / Areas / Resources / Archives 四类，按「当前要不要行动」给资料归位',
    unit: '一份资料按当前可行动性归入 P/A/R/A 之一',
    index: '四个顶层目录 + 每个项目/领域自己的索引页',
    breaks: '项目长期没有明确完成条件，或资源层被当成垃圾桶塞满不再可行动的东西',
  },
  {
    id: 'zettelkasten',
    label: '卡片笔记（Zettelkasten）',
    hint: '原子笔记 + 双向链接 + 由链接自然长出结构，一条笔记只写一个想法',
    unit: '一张原子笔记（一个能独立成立的想法）',
    index: '笔记唯一 ID + 出链/入链（MOC 地图索引）',
    breaks: '笔记变成长篇剪藏、几乎没有链接，或链接多到失去主题只剩噪声',
  },
  {
    id: 'adr',
    label: '架构决策记录（ADR）',
    hint: '一次决策一条记录：背景 / 决定 / 后果 / 状态，按时间序列沉淀为什么这么定',
    unit: '一条决策（编号且状态：提议 / 接受 / 废弃 / 取代）',
    index: '决策编号序列 + 状态索引（现行决策表）',
    breaks: '只记结论不记背景与后果，或新决策推翻旧决策却没有标记取代关系',
  },
  {
    id: 'journal',
    label: '时间线日志',
    hint: '按时间顺序记流水（日志 / 周记 / 变更史），用时间轴回看发生过什么',
    unit: '一条带时间戳的条目（某天 / 某周发生了什么）',
    index: '按日期倒序的时间线 + 按月/周归档',
    breaks: '条目失去时间戳或顺序，或时间线里混入大量无时效的常青知识',
  },
  {
    id: 'freeform',
    label: '自由记录',
    hint: '还没定方法，先随手记；定了再改成上面任一方法',
    unit: '一次记录（没有固定粒度）',
    index: '全文搜索',
    breaks: '超过 ~50 篇还靠全文搜索找东西（五秒内找不到就该换方法）',
  },
]

/**
 * 全局默认闸门清单（2026-12-06 用户：「预设闸门等，其实是可以搞成全局默认的」）。
 *
 * 只放**与仓库内容无关、所有区都该有的通用闸**；具体项目自己的闸门写在它自己的 VERIFY.md 里，
 * 这里的清单是「默认结构」，新区 init 后即继承，项目可以增删但要自己承担后果。
 *
 * 每条 `{name, script, why, pass}`：name 是 VERIFY.md 里的闸门名，script 是相对本区根的
 * 脚本路径；why 是「为什么要有这个闸」，pass 是 0.11.0 新增的「验收通过条件」描述文字
 * （用户在面板里改的就是它，随 docs.gates.add 一起落盘）。pass 只给人看，不参与判定。
 */
export const DEFAULT_GATES = [
  {
    name: 'docs-index-sync',
    script: 'agent/gates/docs-index-sync.mjs',
    why: '新增/移动文档后两处索引必须同步，否则知识库会静默长成孤岛',
    pass: 'docs/{教程,操作指南,参考,解释}/ 下每篇正文 md（除各层 README.md）都同时出现在本层 README 与根 README 的入口表/目录树里；脚本 exit 0 才算通过',
  },
  {
    name: 'verdict-reflow',
    script: 'agent/gates/verdict-reflow.mjs',
    why: '失败必须回流成教训（症状/原因/修正三段），否则同类错误会重复犯',
    pass: 'agent/verdicts/ 下每一份 FAIL verdict 都能在 agent/记忆回流.md 找到 <gate>@<startedAt> 锚点且具备症状/原因/修正三段；脚本 exit 0 才算通过',
  },
]

const METHOD_BY_ID = new Map(DOC_METHODS.map((m) => [m.id, m]))

/** 方法 id 是否认识（写盘白名单用）。 */
export function isKnownMethod (id) {
  return METHOD_BY_ID.has(id)
}

/**
 * 方案文件大小上限：`resolveScheme` 在**每次工具调用**时都会同步读它，不能让一个巨文件拖住宿主。
 * 2026-12-06 用户拍板「压测调的太高了，这个只是我自己个人使用的项目」：从 256KB 压到 32KB。
 * `agent/workflow.json` 实际只有几行，32KB 已经宽裕；lstat 常规文件守卫保留不变（与规模无关）。
 */
const MAX_SCHEME_BYTES = 32 * 1024

function readJson (file) {
  try {
    // 安全评审 M1（2026-12-06）：这里跑在 `pre-execute` 钩子里、每个工具调用一次，而且是**同步**的。
    // 只要 `agent/workflow.json` 是 FIFO，`readFileSync` 就会永久阻塞整个宿主事件循环
    // （实测：mkfifo 后 node 直接挂死，exit=124）。所以先用 lstat 确认是**普通文件**再读。
    const st = lstatSync(file)
    if (!st.isFile()) return null
    if (st.size > MAX_SCHEME_BYTES) return null
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

/**
 * 闸门名与脚本路径的基本校验（写盘与读盘共用同一套口径）。
 * 0.11.0 起多放行一个 `pass` ——「验收通过条件」的描述文字（给人看，不参与判定）：
 * 用户在面板里改的就是它，写进本区 docs.gates.add，与 name/script 一起保存。
 * 长度上限 2000 字，防止把自由文本变成同步读盘/写盘的负担。
 */
function cleanGateEntry (gate) {
  if (!gate || typeof gate !== 'object') return null
  const name = typeof gate.name === 'string' ? gate.name.trim() : ''
  const script = typeof gate.script === 'string' ? gate.script.trim() : ''
  if (!name || !/^[A-Za-z0-9._-]+$/.test(name)) return null
  if (!script || isAbsolute(script) || script.split(/[\\/]/).includes('..')) return null
  if (!/\.(mjs|js)$/.test(script)) return null
  const why = typeof gate.why === 'string' ? gate.why.trim() : ''
  const pass = typeof gate.pass === 'string' ? gate.pass.trim().slice(0, 2000) : ''
  const out = { name, script }
  if (why) out.why = why
  if (pass) out.pass = pass
  return out
}

/**
 * 方案的规范形状：只留 docs（method / entry / notes / gates）。
 * 共享层不在方案文件里，写了也不认。
 */
function normalize (raw) {
  const out = { docs: {} }
  if (!raw || typeof raw !== 'object') return out
  const docs = raw.docs
  if (docs && typeof docs === 'object' && !Array.isArray(docs)) {
    if (typeof docs.method === 'string' && METHOD_BY_ID.has(docs.method)) out.docs.method = docs.method
    if (typeof docs.entry === 'string' && docs.entry !== '') out.docs.entry = docs.entry
    if (typeof docs.notes === 'string' && docs.notes !== '') out.docs.notes = docs.notes
    if (docs.gates && typeof docs.gates === 'object' && !Array.isArray(docs.gates)) {
      const add = Array.isArray(docs.gates.add)
        ? docs.gates.add.map(cleanGateEntry).filter(Boolean)
        : []
      const remove = Array.isArray(docs.gates.remove)
        ? docs.gates.remove.filter((n) => typeof n === 'string' && n.trim() !== '').map((n) => n.trim())
        : []
      if (add.length || remove.length) out.docs.gates = { add, remove }
    }
  }
  return out
}

/** 方案目录（全局默认 + 预设）。 */
export function schemesDir () {
  return join(dshHome(), 'dsh-governance', 'schemes')
}

/** 读全局默认方案；没有就返回空方案（不隐式造文件）。 */
export function readGlobalScheme () {
  const raw = readJson(join(schemesDir(), 'default.json'))
  return raw ? { present: true, ...normalize(raw) } : { present: false, docs: {} }
}

/**
 * 读全部预设模板。坏文件单独标出来，不让一个残留文件拖垮整块面板。
 * @returns {{ name: string, docs: object, error?: string }[]}
 */
export function readPresets () {
  const dir = join(schemesDir(), 'presets')
  if (!existsSync(dir)) return []
  let names = []
  try {
    names = readdirSync(dir)
  } catch {
    return []
  }
  return names
    .filter((n) => typeof n === 'string' && n.endsWith('.json'))
    .sort()
    .map((n) => {
      const name = n.slice(0, -'.json'.length)
      const raw = readJson(join(dir, n))
      if (!raw) return { name, docs: {}, error: 'JSON 解析失败' }
      // 「项目整体架构看板」要把每个预设**列全**给人选：label 是人看的方案名，
      // description 说清它适合哪类项目、首次搭建会落什么（D-37）。两者只从预设文件读，
      // 不在面板里写死——加新预设不用改前端代码。
      return {
        name,
        label: typeof raw.label === 'string' && raw.label.trim() !== '' ? raw.label.trim() : name,
        description: typeof raw.description === 'string' ? raw.description : '',
        ...normalize(raw),
      }
    })
}

/** 读项目方案（不存在返回 null，不隐式造）。 */
export function readProjectScheme (root) {
  if (typeof root !== 'string' || root === '') return null
  const file = join(root, PROJECT_SCHEME_REL)
  if (!existsSync(file)) return null
  // 安全评审 M4：项目文件必须是常规文件。软链接意味着「区外可以替本区做决定」，
  // 直接把整份内容采纳进来等于把判据的决定权交出去 —— 按损坏处理（fail-closed）。
  try {
    if (!lstatSync(file).isFile()) return { present: true, broken: true, docs: {}, scheme: null, why: '不是常规文件' }
  } catch {
    return { present: true, broken: true, docs: {}, scheme: null, why: '无法 lstat' }
  }
  const raw = readJson(file)
  if (raw === null) return { present: true, broken: true, docs: {}, scheme: null }
  return {
    present: true,
    broken: false,
    scheme: typeof raw?.scheme === 'string' ? raw.scheme : null,
    ...normalize(raw),
  }
}

/**
 * 合并出本区生效的**文档方法**，并记录它来自哪一层（面板要显示来源）。
 * 顺序：全局默认 → 预设（项目指名的）→ 项目文件。
 * 共享层不参与合并——它是全项目共用的，不存在「本区覆盖」。
 * @param {string} root
 * @param {{ presets?: ReturnType<typeof readPresets> }} [opts] 可注入已读好的预设，少读几次盘。
 */
export function resolveScheme (root, opts = {}) {
  const global = readGlobalScheme()
  const project = readProjectScheme(root)
  const presets = Array.isArray(opts.presets) ? opts.presets : readPresets()

  const layers = [{ layer: 'global', docs: global.docs }]
  const problems = []

  if (project?.broken) {
    problems.push(`${PROJECT_SCHEME_REL} 不是合法 JSON，已忽略项目层`)
  }
  if (project?.scheme) {
    const preset = presets.find((p) => p.name === project.scheme)
    if (!preset) problems.push(`项目引用的预设「${project.scheme}」不存在，已忽略`)
    else if (preset.error) problems.push(`预设「${preset.name}」不可用：${preset.error}`)
    else layers.push({ layer: `preset:${preset.name}`, docs: preset.docs })
  }
  if (project && !project.broken) layers.push({ layer: 'project', docs: project.docs })

  const merged = {}
  let source = 'undeclared'
  for (const { layer, docs } of layers) {
    for (const [key, value] of Object.entries(docs || {})) {
      merged[key] = value
      source = layer
    }
  }

  // 闸门清单：默认结构来自全局（代码里的 DEFAULT_GATES，全局配置可增删），
  // 项目只在 docs.gates 里 add / remove，不能凭空替换整套默认结构。
  const gates = resolveGates({ globalDocs: global.docs, projectDocs: project?.broken ? {} : (project?.docs || {}), problems })

  return {
    ok: true,
    root,
    scheme: project?.scheme ?? null,
    globalPresent: global.present,
    projectFile: project ? PROJECT_SCHEME_REL : null,
    projectBroken: project?.broken === true,
    docs: {
      method: merged.method ?? null,
      entry: merged.entry ?? null,
      notes: merged.notes ?? null,
      gates: merged.gates ?? null,
    },
    gates,
    docsSource: source,
    problems,
  }
}

/**
 * 生效的闸门清单 = 全局默认结构 − 全局/项目移除 + 全局/项目新增。
 * 同名以「后出现的定义」为准（项目可覆盖默认脚本路径，但要自己承担人审 hash 变化）。
 */
export function resolveGates ({ globalDocs = {}, projectDocs = {}, problems = [] } = {}) {
  const byName = new Map(DEFAULT_GATES.map((g) => [g.name, { ...g, source: 'default' }]))

  const applySide = (docsObj, layer) => {
    const g = docsObj && docsObj.gates
    if (!g || typeof g !== 'object') return
    for (const name of Array.isArray(g.remove) ? g.remove : []) {
      if (!byName.has(name)) { problems.push(`${layer} 要移除的闸门「${name}」不在默认清单里，已忽略`); continue }
      byName.delete(name)
    }
    for (const entry of Array.isArray(g.add) ? g.add : []) {
      const clean = cleanGateEntry(entry)
      if (!clean) { problems.push(`${layer} 新增的闸门条目不合法（需要 name 与相对 script 路径），已忽略`); continue }
      byName.set(clean.name, { ...clean, source: layer })
    }
  }

  applySide(globalDocs, 'global')
  applySide(projectDocs, 'project')

  return {
    base: DEFAULT_GATES.map((g) => ({ ...g })),
    effective: [...byName.values()],
  }
}

/**
 * 把「本区声明的文档方法」与「本区实际有什么」对齐：只算差，不写盘。
 *
 * 三条诚实点：
 *  - 没声明方法：不算欠账，只是提示「还没选」——方法是要人定的，不是插件替它选。
 *  - 声明了 entry 但文件不在：这是**真欠账**（说好了入口在哪，实际没有）。
 *  - 方法本身不校验目录结构：不同项目方法不同，插件不能拿一套目录形状套所有区。
 *
 * @returns {{ method: object|null, entry: object|null, issues: string[] }}
 */
export function checkDocs (root, resolved) {
  const issues = []
  const method = resolved.docs?.method
    ? { ...METHOD_BY_ID.get(resolved.docs.method) }
    : null
  if (resolved.docs?.method && !method) {
    issues.push(`未知文档方法：${resolved.docs.method}`)
  }
  const entry = resolved.docs?.entry || null
  let entryCheck = null
  if (entry) {
    let ok = false
    let detail = ''
    try {
      // 只接受根内相对路径：entry 是「这个项目的文档入口」，不该指到区外。
      const abs = resolve(root, entry)
      const rel = relative(root, abs)
      if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
        detail = '入口必须是本工作区内的相对路径'
      } else if (!existsSync(abs)) {
        detail = `入口文件不存在：${entry}`
      } else {
        ok = true
        detail = entry
      }
    } catch (error) {
      detail = '检查失败：' + String(error?.message ?? error)
    }
    entryCheck = { value: entry, ok, detail }
    if (!ok) issues.push(detail)
  }
  if (!resolved.docs?.method) issues.push('还没声明这个项目的文档搭建方式')

  /**
   * 安全评审 L3（2026-12-06）：`docs.gates` 此前**只有声明没有消费者** ——
   * resolveGates 算出了生效清单，面板也画出来了，但没有任何判定路径读它。
   * 等于「全局默认闸门」只是面板上的装饰。这里把它接上：
   *
   *  1. 生效清单里的每一条，脚本必须在**本区**真实存在（否则声明无效）；
   *  2. 生效清单里的每一条，必须在 VERIFY.md 里声明（否则它永远不会被跑）；
   *  3. VERIFY.md 里声明了、但不在生效清单里的闸门，标成「清单外」（这是提示不是欠账——
   *     单人项目临时加个闸是合法的，但它不该被误认为默认结构的一部分）。
   */
  const gateIssues = []
  const gateNotes = []
  let gateCheck = null
  if (resolved.gates && Array.isArray(resolved.gates.effective)) {
    const effective = resolved.gates.effective
    const declared = readVerifyGates(root)
    gateCheck = effective.map((g) => {
      let scriptOk = false
      let detail = ''
      try {
        const abs = resolve(root, g.script)
        const rel = relative(root, abs)
        if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
          detail = '脚本必须是本工作区内的相对路径'
        } else if (!existsSync(abs)) {
          detail = `脚本不存在：${g.script}`
        } else if (!statSync(abs).isFile()) {
          detail = `不是常规文件：${g.script}`
        } else {
          scriptOk = true
          detail = g.script
        }
      } catch (error) {
        detail = '检查失败：' + String(error?.message ?? error)
      }
      const inVerify = typeof declared[g.name] === 'string'
      const ok = scriptOk && inVerify
      const missing = []
      if (!scriptOk) missing.push(detail)
      if (!inVerify) missing.push(`VERIFY.md 里没有声明「${g.name}」，它永远不会被跑`)
      if (missing.length) gateIssues.push(`闸门「${g.name}」：${missing.join('；')}`)
      // 0.11.0：把 pass（验收通过条件描述）带出来给面板展示与编辑；判定路径不读它。
      return { name: g.name, script: g.script, source: g.source, ok, detail, inVerify, pass: g.pass || '', why: g.why || '' }
    })

    const effectiveNames = new Set(effective.map((g) => g.name))
    for (const name of Object.keys(declared)) {
      if (!effectiveNames.has(name)) gateNotes.push(`VERIFY.md 里的「${name}」不在生效清单内（清单外闸门，仍可手动跑）`)
    }
    issues.push(...gateIssues)
  }

  return { method, entry: entryCheck, gates: gateCheck, gateNotes, issues }
}

/**
 * 只读 VERIFY.md 的闸门声明（`name: path` 行）。
 *
 * 这里刻意不复用 `lib/verify-md.mjs`：那一份是「判据唯一实现」，插件不该 import CLI
 * 的判定代码（分层规则）。这里只是**为了让面板和检查看到同一批名字**的轻量解析，
 * 不参与任何判定，解析失败一律当空。
 */
function readVerifyGates (root) {
  const out = {}
  try {
    const p = join(root, 'VERIFY.md')
    if (!existsSync(p) || !statSync(p).isFile()) return out
    for (const line of readFileSync(p, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Za-z][A-Za-z0-9_-]*):\s*(\S+\.(?:mjs|js))\s*$/)
      if (m) out[m[1]] = m[2]
    }
  } catch { /* 读不到就当没声明 */ }
  return out
}

/**
 * 共享层快照：只读，不可写。每一项都是「本机这份设施在不在位」。
 * @returns {{ id, label, hint, ok, detail }[]}
 */
export function checkShared () {
  return SHARED.map((item) => {
    let probe
    try {
      probe = item.probe()
    } catch (error) {
      probe = { ok: false, detail: '检查失败：' + String(error?.message ?? error) }
    }
    return { id: item.id, label: item.label, hint: item.hint, ok: probe.ok === true, detail: probe.detail || '' }
  })
}

/**
 * 写项目方案。只允许对**已登记工作区根**内的固定相对路径写，
 * 且只合并 `docs` / `scheme` 两个键（其它键一律丢弃，不从请求体重建整份文件）。
 * @param {{ root: string, patch: object }} input
 * @returns {{ ok: true, file: string } | { ok: false, message: string }}
 */
export function writeProjectScheme ({ root, patch }) {
  if (typeof root !== 'string' || root === '' || !isAbsolute(root)) {
    return { ok: false, message: '工作区根必须是绝对路径' }
  }
  if (!existsSync(root)) return { ok: false, message: '工作区目录不存在' }

  const file = resolve(root, PROJECT_SCHEME_REL)
  // 围栏：解析后必须仍在 root 之内（`agent/workflow.json` 里没有 `..`，但这里不假设）。
  const rel = relative(root, file)
  if (rel === '' || rel.startsWith('..') || isAbsolute(rel)) {
    return { ok: false, message: '目标路径越出工作区根' }
  }

  const current = readJson(file) || {}
  const next = { ...current }

  if (patch && typeof patch === 'object') {
    if (patch.scheme === null) delete next.scheme
    else if (typeof patch.scheme === 'string' && patch.scheme !== '') next.scheme = patch.scheme

    if (patch.docs && typeof patch.docs === 'object' && !Array.isArray(patch.docs)) {
      const docs = { ...(current.docs && typeof current.docs === 'object' ? current.docs : {}) }
      for (const [key, value] of Object.entries(patch.docs)) {
        if (key === 'method') {
          // method 只接受枚举里的 id；null 表示清掉（回到继承全局默认）。
          if (value === null) { delete docs.method; continue }
          if (typeof value !== 'string' || !METHOD_BY_ID.has(value)) {
            return { ok: false, message: `未知文档方法：${String(value)}` }
          }
          docs.method = value
          continue
        }
        if (key === 'entry' || key === 'notes') {
          if (value === null) { delete docs[key]; continue }
          if (typeof value !== 'string') return { ok: false, message: `docs.${key} 必须是字符串` }
          if (value === '') { delete docs[key]; continue }
          docs[key] = value
          continue
        }
        if (key === 'gates') {
          // 只允许「相对默认结构的增删」，不能整份替换——默认结构是全局的。
          if (value === null) { delete docs.gates; continue }
          if (typeof value !== 'object' || Array.isArray(value)) {
            return { ok: false, message: 'docs.gates 必须是对象（可含 add / remove）' }
          }
          const prev = docs.gates && typeof docs.gates === 'object' ? docs.gates : {}
          const add = Array.isArray(value.add)
            ? value.add.map(cleanGateEntry).filter(Boolean)
            : (Array.isArray(prev.add) ? prev.add : [])
          const remove = Array.isArray(value.remove)
            ? value.remove.filter((n) => typeof n === 'string' && n.trim() !== '').map((n) => n.trim())
            : (Array.isArray(prev.remove) ? prev.remove : [])
          if (Array.isArray(value.add) && add.length !== value.add.length) {
            return { ok: false, message: 'docs.gates.add 有条目不合法（需要 name 与本区内相对 script 路径）' }
          }
          if (add.length === 0 && remove.length === 0) delete docs.gates
          else docs.gates = { add, remove }
          continue
        }
        return { ok: false, message: `未知 docs 键：${key}` }
      }
      if (Object.keys(docs).length === 0) delete next.docs
      else next.docs = docs
    }
  }

  next.version = 1
  // 先确认 agent/ 的真实路径仍在工作区内，再创建缺失的目录。
  // 祖先若是指向区外的符号链接，先 mkdir 会把子目录建到区外。
  const agentDir = mkdirInsideRoot(root, join(root, 'agent'))
  if (!agentDir.ok) return { ok: false, message: agentDir.message }
  const target = join(agentDir.realDir, 'workflow.json')

  // 目标文件级围栏（安全评审 H1，2026-12-06）：上面只对 root 与 agent/ **目录**做了 realpath，
  // 目标文件本身从没查过。若 `agent/workflow.json` 是一条指向区外的软链接，目录检查全过、
  // 写盘却跟着软链接落到了区外（实测能把全局 default.json 覆盖成任意 docs 值）。
  // 这里在落盘前 lstat 一次：存在就必须是普通文件，符号链接与 FIFO 一律拒绝。
  let exists = false
  try {
    const st = lstatSync(target)
    if (!st.isFile()) return { ok: false, message: '目标路径不是普通文件（符号链接或特殊文件），拒绝写入' }
    exists = true
  } catch (error) {
    if (error && error.code !== 'ENOENT') return { ok: false, message: `无法检查目标文件：${error.message}` }
  }

  // 同目录临时文件 + rename：即使中途有别的进程把 target 换成软链接，也是 rename 覆盖链接本身，
  // 不会跟随到它指向的地方；顺带避免写到一半留下半个 JSON（评审 M1/L2 的建议做法）。
  const tmp = `${target}.tmp-${process.pid}`
  let fd
  try {
    fd = openSync(tmp, 'wx', 0o644)
    writeSync(fd, JSON.stringify(next, null, 2) + '\n')
    closeSync(fd)
    fd = undefined
    renameSync(tmp, target)
  } catch (error) {
    if (fd !== undefined) { try { closeSync(fd) } catch {} }
    try { unlinkSync(tmp) } catch {}
    return { ok: false, message: `写入失败：${error.message}` }
  }
  if (!exists) { /* 新建：rename 已就位，无需额外动作 */ }
  return { ok: true, file: PROJECT_SCHEME_REL }
}
