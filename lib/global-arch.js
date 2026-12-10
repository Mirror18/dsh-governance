/**
 * 全局架构层（2026-12-06 用户：「多一层目录，是全局性架构。也是可以调的，
 * 将各个工作区内，重复且不可更改的内容，给放到这里面。」）。
 *
 * 这一层放的是约束怎么划：共享设施的说明、验收条件的默认描述、目录指纹规则，
 * 以及可改的配合说明。真正在管配合的是面板「插件配合」，它读缝合诊断，不读这几段文字。
 * 工作区自己的 agent/workflow.json 只放「这个区用哪套方法 + 这个区的判据」，
 * 不去复制这些全局内容——这就是「重复且不可更改的内容上提」。
 *
 * 与 agent/workflow.json 的区别：
 *   - agent/workflow.json：每区一份，可被首次搭建写，锁定后靠派任务整理。
 *   - 本文件：本机一份，面板里随时可读可改（全局，改了所有区一起看到），
 *     但它**不参与任何判定**（D-36 教训：声明必须有消费者）。它的消费者是
 *     面板展示与 fingerprint 的规则来源，纯描述，不是判据。
 *
 * 写盘围栏与 scheme.mjs 的 H1 修复同口径：lstat 必须是普通文件、拒绝软链接、
 * 同目录 tmp + wx + rename，绝不跟随符号链接写出区外。
 */
import {
  closeSync,
  lstatSync,
  openSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'
import { mkdirInsideRoot } from './core/safety.js'

/** 方案与全局架构层都挂在 $DSH_HOME 下。 */
function dshHome () {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

/** 全局架构层的目录与文件（都落在 $DSH_HOME，绝不落在某个工作区里）。 */
export function archDir () {
  return join(dshHome(), 'dsh-governance', 'architecture')
}
export function archFile () {
  return join(archDir(), 'config.json')
}

const MAX_ARCH_BYTES = 32 * 1024

/**
 * 默认全局架构描述。用户 m01846：
 * 「还可以展示，当前的 dsh，是用了哪些工作流去搭建 dsh，并且里面开启了什么样的配置，
 *   才能达到当前各个插件之间的联合使用……我这个插件，充当的就是缝合。」
 * 「这一套描述，可以不固定，后续插件的升级，可能会解决这些问题。」
 *
 * 所以每条 cooperation 都是**可编辑的描述数据**，不是写死在前端的代码：
 *   title    —— 这条联动叫什么
 *   plugins  —— 参与的是哪些插件
 *   config   —— 当前 DSH 开了什么配置才让它成立（对应 cordis.patch.yml / profile）
 *   effect   —— 联合起来达到的效果
 *   gap      —— 还差什么（宿主没给的）
 *   stitch   —— 本插件「缝合」补了什么
 */
export const DEFAULT_ARCH = {
  version: 1,
  note:
    '全局架构层写的是约束怎么划：共享设施、验收说明、目录指纹规则，本机一份。' +
    '改这里只改所有区看到的说明，不改判定，也不改别的插件的配置。' +
    '插件要做的事是缝合各个插件、管它们怎么配合、聚合能力时省成本，那张面在上面的「插件配合」。',

  /** 本机 DSH 用哪些工作流搭起来的、联合起来才有现在这套效果。描述可不固定。 */
  cooperation: [
    {
      id: 'memory',
      title: '记忆体：跨会话的连续性',
      plugins: ['dsh-mnemon'],
      config:
        'cordis.patch.yml：- id: mnemon，storageScope: workspaces（按区隔离）、' +
        'runtimeMemory.bm25Recall/indexPush/inheritToSubagents、idleReview(silent,spawn)、' +
        'memoryView 三层策略（default-three-tier + auto-capture/light-context/scoped）',
      effect:
        '会话结束前把值得留的压成记忆，下次会话自动注入；子 agent 继承热记忆，' +
        '让「上次踩过的坑」不用重讲一遍。',
      gap: '记忆只记「发生过什么」，不判断「这次交付到底做完没有」。',
      stitch:
        '本插件不碰记忆体本身；只在交付动作前查 VERIFY.md 的判据是否跑过、' +
        'verdict 是否还在 6 小时窗口内——把「记忆里的经验」换成「程序判过的结论」。',
    },
    {
      id: 'verdict',
      title: '验证闭环：LLM 说做好了 ≠ 程序判过了',
      plugins: ['dsh-governance', 'dsh-gate(CLI)', 'dsh-plugin-guard'],
      config:
        '三层：判定层 ~/bin/dsh-gate（独立进程，脚本死循环伤不到宿主）；' +
        '触发层 dsh-governance 在 tools/pre-execute 只读判定 + 弹 ask，不自己跑脚本；' +
        '执行层 agent 在 bash 里调 dsh-gate gate/verify。全局 AGENTS.md 的「跨项目工作流约定」。',
      effect:
        'git commit/push、taskboard_move→in_review、execution_report 之前若本区没验证，' +
        '插件弹 ask；判据（VERIFY.md 里的闸门）每区自己写，跑判据的 CLI 全机一份。',
      gap: '宿主没有「交付动作」这个概念（全核心 grep VERIFY.md/verdict 零命中）。',
      stitch:
        '这正是本插件存在的理由：宿主给了 pre-execute + ask + approval 这套承载机制，' +
        '但「什么算交付」「什么算通过」需要有人定义。插件定义它，CLI 判它。',
    },
    {
      id: 'dispatch',
      title: '看板派发：锁定之后的架构调整',
      plugins: ['dsh-taskboard', 'dsh-governance'],
      config:
        'profile 依赖 dsh-taskboard；POST /dsh-taskboard/tasks（同源、JSON、' +
        '必填 title+workspaceId+urgency，status 只 backlog/todo）。',
      effect:
        '工作区跑过第一次会话后架构锁定，面板不再直接写，改成派一张 backlog 卡到该区，' +
        '由那个区的会话自己按方法整理文档、跑闸、产 verdict。',
      gap: 'taskboard 只管任务，不知道「架构」是什么、也不校验整理是否合规。',
      stitch:
        '本插件生成带具体步骤与 checklist 的整理任务，并把「判据是本区的、CLI 是全局的」' +
        '写进 prompt，避免被派发的会话去改全局配置。',
    },
    {
      id: 'wiki',
      title: 'Wiki 规则：文档该长成什么样',
      plugins: ['docs/README.md(方法)', 'AGENTS.md(全局约定)', 'dsh-governance'],
      config:
        '全局 ~/.dsh/AGENTS.md 的「跨项目工作流约定」段；每区 docs.method ' +
        '（diataxis/kcs/story-bible/code-as-truth/sop/freeform）与文档入口。',
      effect:
        '规则归共享层（怎么分类、何时冻结、索引必须同步），载体归项目层（各区自己的 docs/）。',
      gap: '「规则写了」不等于「文档照做了」，需要程序能判的索引同步与围栏检查。',
      stitch:
        'docs-index-sync 闸门强制「新增文档必须同时进本层 README 与根 README」；' +
        'fingerprint 只读体检把「声明的方法」与「实际目录」摆在一起给人看，不改写声明。',
    },
    {
      id: 'planning',
      title: '计划与归档：动手前 / 收尾后',
      plugins: ['dsh-planning-with-files', 'planning-with-files(skill)', 'session-archive', 'dsh-context', 'billion-context'],
      config:
        'dsh-context 0.90.1 + billion-context 0.1.218（长会话压缩）；' +
        'session-archive autoArchiveDays:30；composer-history historyScope:workspace。',
      effect:
        '长回合不丢上下文，动手前 dsh-gate plan 过计划闸，收尾后 dsh-gate audit 查欠账。',
      gap: '压缩会丢细节；压缩过的历史不能当成原始判据。',
      stitch:
        '本插件的 LEDGER/STATE/记忆回流.md 是「压缩后仍能重建」的账本：' +
        'D-n 决策、当前相位、失败回流三段式，都要求写相对本区根的完整路径，便于反查。' +
        '长会话压缩只交给 billion-context，压缩结果不当成原始判据。',
    },
    {
      id: 'cost',
      title: '聚合能力时省成本',
      plugins: ['dsh-mnemon', 'dsh-squeeze', 'billion-context', 'dsh-context', 'dsh-planning-with-files', '@liustack/modsearch'],
      config:
        '不新造计费。口径来自各插件已有的省法：memoryView 三层按需展开、长材料交 helper、' +
        '长会话压缩与缓存账本、计划落在文件里、抓取钉在本地。面板不写成本数字。',
      effect:
        '同一件事只让一个插件做。记忆、摘要、压缩、计划、用量、取证各有一个主人，' +
        '不把每个插件的注入都叠进每个会话。',
      gap: '宿主不会自动禁止第二个插件再往每个会话注入同一件事。',
      stitch:
        '配合管理面把独占写在每一行上。dsh-context 的 System Prompt 前后缀会进每个会话（含子代理），' +
        '前后缀不拿来再灌别的插件已经注入的内容。用量面板上的成本是启发式估算，不是账单。',
    },
    {
      id: 'subagents',
      title: '多 agent 与安全评审',
      plugins: ['agent-team(核心)', '@deepseek-ai/dsh-subagent-codex', '@deepseek-ai/dsh-subagent-claude-code'],
      config:
        'cordis.patch.yml：- id: agent-team defaultEnabled:true、maxTasks:256；' +
        '第三方 dsh-agent-teams 已卸载（与核心双面板冲突）。',
      effect:
        '改 agent 工具/面板路由前，派一个无上下文 subagent 只读找授权绕过；' +
        '报出的洞先写失败测试再修（0.9.2 的 H1/H2/H3 就是这么抓出来的）。',
      gap: '评审是「人发起」的流程，宿主不会自动在改动前拦。',
      stitch:
        '本插件把这条写进全局 AGENTS.md 硬规则，并在自己的 CHANGELOG/LEDGER 里留证据；' +
        '面板的「交付动作人审提醒」若与宿主 approval 重复即删除，不叠床架屋。',
    },
  ],

  /** 本插件做什么（用户：缝合各个插件、管配合、管人怎么管理，聚合时省成本）。 */
  stitch:
    '这个插件用来缝合 DSH 里的各个插件，用它们各自的能力。要管的是它们怎么配合，以及人怎么管理这套配合；' +
    '把能力聚合到一起时还要省成本。同一件事只让一个插件做，不把每个插件的注入都叠进每个会话：' +
    '记忆按 memoryView 三层按需展开，长材料交 dsh-squeeze，长会话压缩交给 billion-context，' +
    '用量只看 dsh-context 的面板。dsh-context 的 System Prompt 前后缀会进每个会话，' +
    '前后缀不拿来再灌别的插件已经注入的内容。' +
    '共享设施本机一份只读、锁定的工作区不在面板里改文件，是约束怎么划，不是这个插件的目的。' +
    '这里不新造计费，也不写成本数字。',

  /** 闸门「验收通过条件」的默认描述（用户 m01814 第 3 点：页面上无法修改）。 */
  gatePasses: {
    'docs-index-sync':
      'docs/{教程,操作指南,参考,解释} 下每个 .md 都同时出现在本层 README 与根 README 的入口里；' +
      '全部命中即 PASS，缺一处即 FAIL 并列出文件名。',
    'verdict-reflow':
      'agent/verdicts/ 下每份 FAIL verdict 都能在 agent/记忆回流.md 找到 ' +
      '<gate>@<startedAt> 锚点与「症状 / 原因 / 修正」三段；全部命中即 PASS。',
    'plugin-manifest':
      'profile 的 package.json 必须是 JSON 对象；dsh.profile.bundles 缺省为空名单，非字符串数组即 FAIL。' +
      '每个 link: 或 file: 插件的 exports["./client"] 必须是可读的普通文件；' +
      '列入 bundles 的 dsh.bundle.patch 必须是包内 ./ 路径、解析后仍在包内，且是可读的普通文件；全部成立即 PASS。',
  },

  /**
   * 目录指纹规则（用户 m01814 第 4 点 + m02023 放宽指令）。
   *
   * m02023：「各种知识库，肯定有他们目录分级，不可能是直接在 docs 下全部文件摊开……
   *   将模板调整为各种知识库架构认同的通用型架构，只要排查到里面有符合的目录信息即可，
   *   要求不必要那么严格，用户也会自己创建记录的。」
   *
   * 所以规则用**各知识库通用型目录架构的名字关键字（中英文别名）**，不绑单个项目的私名：
   *   dirs     —— 通用目录名关键字；扫工作区目录分级，命中任一即可识别
   *   files    —— 通用特征文件名（可选）
   *   exts     —— 通用特征后缀（可选）
   *   minHits  —— 命中几个目录才算「更像」（只影响置信度，不阻止识别）
   * 规则是数据，不是代码——换名字改这里即可，不改代码。只读体检，绝不改写 docs.method。
   */
  fingerprints: [
    {
      method: 'diataxis',
      label: 'Diátaxis 四象限',
      dirs: [
        '教程', '操作指南', '参考', '解释', '学习笔记',
        'tutorial', 'tutorials', 'how-to', 'howto', 'guide', 'guides',
        'reference', 'explanation', 'explanations',
      ],
      files: ['docs/README.md'],
      minHits: 2,
      note: '教程/操作指南/参考/解释（或 tutorial/how-to/reference/explanation）四象限分级；命中 2 个以上更像。',
    },
    {
      method: 'kcs',
      label: 'KCS 问题知识库',
      dirs: [
        '知识库', '问题', '答案', '问答', '案例', '条目', '工作台', '契约',
        'knowledge', 'kb', 'articles', 'articles', 'questions', 'solutions',
        'faq', 'patterns', 'runbooks',
      ],
      files: ['quality-gates.json', 'check.mjs', '工作台/契约/quality-gates.json'],
      minHits: 1,
      note: 'KCS 以「问题 → 可复用答案 → 依据 → 边界」为单元，通用分级是问题/答案/知识条目/契约；四段本身是 md 标题，故靠目录名与检查脚本识别。',
    },
    {
      method: 'story-bible',
      label: '故事圣经',
      dirs: [
        '故事圣经', '世界观', '设定', '人物', '角色', '伏笔', '章节', '正文',
        '状态', '结构', '素材', '大纲',
        'bible', 'worldbuilding', 'lore', 'canon', 'characters', 'chapters',
        'manuscript', 'outline', 'scenes',
      ],
      files: ['伏笔总表.md'],
      minHits: 2,
      note: '叙事类知识库的通用分级：设定/世界观、人物、伏笔、正文、状态快照、结构；命中 2 个以上更像。',
    },
    {
      method: 'code-as-truth',
      label: '代码即真相',
      dirs: [
        'src', 'lib', 'test', 'tests', 'spec', 'specs', 'packages', 'modules',
        '源代码', '测试', '模块',
      ],
      files: ['package.json', 'Cargo.toml', 'pyproject.toml', 'go.mod'],
      minHits: 2,
      note: '以可执行代码与测试名为真相：src/、tests/、specs/、packages/ 这类分级；命中 2 个以上更像。',
    },
    {
      method: 'sop',
      label: 'SOP 操作手册',
      dirs: [
        '操作', '手册', '流程', '运维', '部署', '脚本', 'SOP', 'sop',
        'runbook', 'runbooks', 'deploy', 'scripts', 'bin', 'ops', 'operations',
        'procedures',
      ],
      files: ['README.md'],
      exts: ['sh', 'py'],
      minHits: 1,
      note: '一次操作为单元：runbook/、deploy/、scripts/、运维/、流程/ 这类分级；脚本后缀作弱证据。',
    },
    {
      method: 'freeform',
      label: '自由记录',
      dirs: [
        '记录', '笔记', '随笔', '杂项', '随手', '日志', '收件箱',
        'notes', 'journal', 'log', 'logs', 'inbox', 'misc', 'scratch',
      ],
      files: ['README.md'],
      minHits: 1,
      note: '无强结构，靠 notes/、记录/、inbox/ 这类通用记录分级识别；不主动抢判，只作兜底候选。',
    },
  ],
}

/** 读全局架构层：没有就返回内置默认（不隐式造文件，展示层照样能跑）。 */
export function readGlobalArch () {
  const file = archFile()
  let raw
  try {
    const st = lstatSync(file)
    if (!st.isFile() || st.size > MAX_ARCH_BYTES) return { present: false, ...structuredClone(DEFAULT_ARCH) }
    raw = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return { present: false, ...structuredClone(DEFAULT_ARCH) }
  }
  return { present: true, ...mergeArch(raw) }
}

/**
 * 把外部 config.json 合进默认结构：顶层允许自由增删（用户要「可以不固定」），
 * 但 cooperation 必须是数组、fingerprints 必须是数组，坏形状退回默认，不让面板崩。
 *
 * D-39（用户 m02544）：**识别规则 fingerprints 不允许改，只允许看**。
 * 它是「用我们自己的知识库架构创建的」通用型目录分级，改识别条件没用；
 * 面板把它单独渲染成人类可读卡，并从可编辑 JSON 里剔除。这里在服务端强制回填内置
 * 值——无论 config.json 里写了什么、无论请求体带了什么，都以 DEFAULT_ARCH 为准，
 * 避免「面板不给改，但直接 POST global-set 就能改」的判断分叉。
 */
function mergeArch (raw) {
  const base = structuredClone(DEFAULT_ARCH)
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base
  const out = { ...base, ...raw }
  out.version = 1
  if (!Array.isArray(out.cooperation)) out.cooperation = base.cooperation
  if (!out.gatePasses || typeof out.gatePasses !== 'object' || Array.isArray(out.gatePasses)) {
    out.gatePasses = base.gatePasses
  }
  out.fingerprints = base.fingerprints // 恒为内置，忽略外部（D-39：只读识别规则）
  return out
}

/**
 * 写全局架构层（面板「全局架构」节点可编辑）。
 * 唯一写盘入口：与 scheme.mjs H1 同款——目标文件 lstat 必须普通文件、拒绝软链接、
 * 同目录 tmp + wx + rename。root 固定为 $DSH_HOME，不接受请求体传路径。
 */
export function writeGlobalArch (content) {
  const dir = archDir()
  // 先确认已存在的祖先仍在 $DSH_HOME 内，再补建缺失目录（0o700）。
  // 先 mkdir 再检查的话，dsh-governance 若是指向家目录外的符号链接，子目录会建到外面。
  const ensured = mkdirInsideRoot(dshHome(), dir, 0o700)
  if (!ensured.ok) return { ok: false, message: ensured.message }
  const realDir = ensured.realDir
  // 用 realDir 拼绝对路径，不再引用可能被替换的字面 dir/target。
  const realTarget = join(realDir, 'config.json')

  // 只接受普通对象：null / 数组 / 字符串 / 数字一律拒（route.js 也挡一层，这里是判定层）。
  if (!content || typeof content !== 'object' || Array.isArray(content)) {
    return { ok: false, message: '全局架构内容必须是对象' }
  }
  // D-39：fingerprints 是内置只读识别规则，落盘前强制回填（客户端传什么都忽略）。
  // 这样「面板不给改」和「直接 POST 也不能改」说的是同一件事，不留下第二条写入路径。
  const toWrite = { ...content, fingerprints: structuredClone(DEFAULT_ARCH.fingerprints) }
  let body
  try {
    body = JSON.stringify(toWrite, null, 2) + '\n'
  } catch (error) {
    return { ok: false, message: '全局架构内容不是可序列化的 JSON：' + error.message }
  }
  if (Buffer.byteLength(body) > MAX_ARCH_BYTES) {
    return { ok: false, message: '全局架构内容超过 ' + MAX_ARCH_BYTES + ' 字节，拒绝写入' }
  }

  // 目标文件级围栏：存在就必须 lstat 为普通文件（软链接/FIFO 一律拒），同样锚定 realDir。
  try {
    const st = lstatSync(realTarget)
    if (!st.isFile()) return { ok: false, message: '目标文件不是普通文件（符号链接或特殊文件），拒绝写入' }
  } catch (error) {
    if (error && error.code !== 'ENOENT') {
      return { ok: false, message: '无法检查目标文件：' + error.message }
    }
  }

  const tmp = join(realDir, 'config.json.tmp-' + process.pid)
  let fd
  try {
    // 0600：全局架构描述可能含本机路径/配置说明，不对外开放（与旧 state.json 同口径）。
    fd = openSync(tmp, 'wx', 0o600)
    writeSync(fd, body)
    closeSync(fd)
    fd = null
    renameSync(tmp, realTarget)
  } catch (error) {
    if (fd !== null && fd !== undefined) {
      try { closeSync(fd) } catch { /* ignore */ }
    }
    try { unlinkSync(tmp) } catch { /* ignore */ }
    return { ok: false, message: '写入失败：' + error.message }
  }
  return { ok: true, file: realTarget }
}

/** 仅供诊断：相对 $DSH_HOME 的展示路径。 */
export function archDisplayPath () {
  const home = dshHome()
  const p = resolve(archFile())
  return p.startsWith(resolve(home) + sep) ? relative(resolve(home), p) : p
}
