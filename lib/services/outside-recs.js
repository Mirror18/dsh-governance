/**
 * 蓝图里不单写在 cordis.patch.yml 的推荐项：读它们真正落盘的地方。
 * 能核对就给出 matches。不能由面板写的，写明原因，不生成文件。
 */
import { lstatSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, join } from 'node:path'
import { profileDir, readPatched } from '../plugins.js'
import { patchBlockIds, readPath } from './patch-edit.js'

const LEDGER_BYTES = 2 * 1024 * 1024
const AFFIX_KEYS = ['systemPromptPrefix', 'systemPromptSuffix', 'promptPrefix', 'promptSuffix']

function dshHome () {
  return process.env.DSH_HOME || join(homedir(), '.dsh')
}

export function taskboardLedgerPath () {
  return join(dshHome(), 'dsh-taskboard.json')
}

function collectKey (node, key, out, depth) {
  if (depth > 8 || node == null) return
  if (Array.isArray(node)) {
    for (const item of node) collectKey(item, key, out, depth + 1)
    return
  }
  if (typeof node !== 'object') return
  for (const [name, value] of Object.entries(node)) {
    if (name === key && (value == null || typeof value !== 'object')) out.push(value)
    else collectKey(value, key, out, depth + 1)
  }
}

export function readLedgerValues (text) {
  let data
  try {
    data = JSON.parse(text)
  } catch {
    return { ok: false, reason: '台账不是 JSON，不能从里面读看板设置。' }
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, reason: '台账不是对象，不能从里面读看板设置。' }
  }
  const pick = (key) => {
    const found = []
    collectKey(data, key, found, 0)
    if (found.length === 0) return { found: false }
    const first = JSON.stringify(found[0])
    if (found.some((value) => JSON.stringify(value) !== first)) {
      return { found: true, ambiguous: true }
    }
    return { found: true, ambiguous: false, value: found[0] }
  }
  // 真实台账把默认隔离写成 defaultIsolation；isolation 是蓝图里的旧键名。
  // 两者都读，优先 defaultIsolation，兼容旧台账与旧夹具。
  const isolation = pick('defaultIsolation')
  return {
    ok: true,
    allowClaimFromLinkedRoots: pick('allowClaimFromLinkedRoots'),
    isolation: isolation.found ? isolation : pick('isolation'),
  }
}

export function readTaskboardLedger () {
  const file = taskboardLedgerPath()
  let st
  try {
    st = lstatSync(file)
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return { ok: false, missing: true, reason: '没有 ~/.dsh/dsh-taskboard.json，读不到看板设置。' }
    }
    return { ok: false, reason: '无法检查看板台账：' + error.message }
  }
  if (st.isSymbolicLink() || !st.isFile()) {
    return { ok: false, reason: 'dsh-taskboard.json 不是普通文件，面板不读也不写。' }
  }
  if (st.size > LEDGER_BYTES) {
    return { ok: false, reason: 'dsh-taskboard.json 超过可读上限，面板不读也不写。' }
  }
  try {
    return { ...readLedgerValues(readFileSync(file, 'utf8')), file }
  } catch (error) {
    return { ok: false, reason: '无法读取看板台账：' + error.message }
  }
}

export function inspectSitePatch (relFile, registeredRows) {
  const name = basename(relFile)
  const file = join(profileDir(), 'patches', name)
  const registered = (registeredRows || []).some((row) => row.file === relFile || row.file === 'patches/' + name || basename(row.file || '') === name)
  let present = false
  let blocked = ''
  try {
    const st = lstatSync(file)
    if (st.isSymbolicLink() || !st.isFile()) blocked = '补丁路径不是普通文件。'
    else present = true
  } catch (error) {
    if (!error || error.code !== 'ENOENT') blocked = '无法检查补丁文件。'
  }
  return { name, file, present, registered, blocked }
}

function patchHit (parsed, pluginId, key) {
  if (!parsed || parsed.ok !== true) return { found: false }
  const block = parsed.blocks.find((item) => patchBlockIds(pluginId).includes(item.id))
  if (!block) return { found: false }
  return readPath(block.tree, key)
}

function ledgerNote () {
  return '这份文件是看板自己的任务台账。外部改它会和看板落盘抢写。要改设置，用任务看板自己的设置面板。这里不写。'
}

// 面板写不了的配置，告诉人去哪个 UI 改、改哪一项。区分三类：设置面板可改、
// 升级插件更新补丁、内建行为无需改。只给导航，不代替人操作，也不在这里写任何文件。
const OUTSIDE_NAV = {
  allowClaimFromLinkedRoots: {
    label: '去哪改',
    text: '任务看板 → 设置 → 看板设置 → 通用设置 →「从关联工作区根目录认领」选「允许」或「禁止（默认）」→ 保存设置。这个开关对整个看板生效。',
  },
  isolation: {
    label: '去哪改',
    text: '任务看板 → 设置 → 看板设置 → 通用设置 →「默认执行隔离」选 worktree 或 none → 保存设置。这个默认值对整个看板生效。',
  },
  turnErrorCapture: {
    label: '去哪改',
    text: '这项是随 dsh-taskboard 插件发版的补丁，升级该插件即可更新；面板不生成、不覆盖补丁文件。',
  },
  architecture: {
    label: '去哪改',
    text: '这项是 dsh-gate 命令行工具在不在探测路径上，不是配置项。缺了就用本行「准备安装」走随插件的安装程序；不执行 npm install -g，也不改 AGENTS.md。',
  },
  approvalToken: {
    label: '去哪改',
    text: '人审记录写在各工作区的 agent/gate-approvals.json。要去对应工作区的治理环 → 闸门行点「确认批准」，这张全局卡不写某一个区。',
  },
}

export function classifyOutsideConfig (cfg, plugin, parsed, ledger, sitePatches) {
  const base = {
    key: cfg.key,
    recommended: cfg.recommended,
    why: cfg.why,
    effect: cfg.effect,
    targetFile: cfg.file,
    writable: false,
    navigate: OUTSIDE_NAV[cfg.key] || null,
  }
  if (cfg.key === 'allowClaimFromLinkedRoots') {
    const fromPatch = patchHit(parsed, plugin.id, cfg.key)
    const fromLedger = ledger && ledger.ok ? ledger.allowClaimFromLinkedRoots : null
    if (fromPatch.found && !fromPatch.unverifiable) {
      const matches = fromPatch.value === cfg.recommended
      return {
        ...base,
        writable: true,
        livesAt: 'profile 的 cordis.patch.yml 里已有这个键',
        valueStatus: matches ? 'match' : 'mismatch',
        matches,
        actual: fromPatch.value,
        isConfigured: matches,
        writeBlock: '',
      }
    }
    if (!ledger || ledger.missing) {
      return {
        ...base,
        livesAt: '~/.dsh/dsh-taskboard.json',
        valueStatus: 'unreadable',
        matches: null,
        actual: null,
        isConfigured: null,
        note: ledger && ledger.reason ? ledger.reason : '没有看板台账。',
        writeBlock: '能力矩阵写明 cordis.patch.yml 对看板只有 insert，没有这项配置。面板不会往 patch 里造一个看板不读的键，也不新建台账。' + ledgerNote(),
      }
    }
    if (!ledger.ok) {
      return {
        ...base,
        livesAt: '~/.dsh/dsh-taskboard.json',
        valueStatus: 'unreadable',
        matches: null,
        actual: null,
        isConfigured: null,
        note: ledger.reason,
        writeBlock: ledgerNote(),
      }
    }
    if (fromLedger && fromLedger.ambiguous) {
      return {
        ...base,
        livesAt: '~/.dsh/dsh-taskboard.json',
        valueStatus: 'unreadable',
        matches: null,
        actual: null,
        isConfigured: null,
        note: '台账里这个键出现了多次且值不一样，不能认定哪一个是看板设置。',
        writeBlock: ledgerNote(),
      }
    }
    const actual = fromLedger && fromLedger.found ? fromLedger.value : false
    const matches = actual === cfg.recommended
    return {
      ...base,
      livesAt: '~/.dsh/dsh-taskboard.json',
      valueStatus: matches ? 'match' : 'mismatch',
      matches,
      actual,
      isConfigured: matches,
      note: fromLedger && fromLedger.found ? '' : '台账里没有这个键。能力矩阵写明默认是关。',
      writeBlock: ledgerNote(),
    }
  }
  if (cfg.key === 'isolation') {
    if (!ledger || ledger.missing || !ledger.ok) {
      return {
        ...base,
        livesAt: '~/.dsh/dsh-taskboard.json',
        valueStatus: 'unreadable',
        matches: null,
        actual: null,
        isConfigured: null,
        note: ledger && ledger.reason ? ledger.reason : '没有看板台账。',
        writeBlock: ledgerNote(),
      }
    }
    const found = ledger.isolation
    if (found && found.ambiguous) {
      return {
        ...base,
        livesAt: '~/.dsh/dsh-taskboard.json',
        valueStatus: 'unreadable',
        matches: null,
        actual: null,
        isConfigured: null,
        note: '台账里 defaultIsolation 出现了多次且值不一样，不能认定哪一个是默认隔离。',
        writeBlock: ledgerNote(),
      }
    }
    if (!found || !found.found) {
      return {
        ...base,
        livesAt: '~/.dsh/dsh-taskboard.json',
        valueStatus: 'unreadable',
        matches: null,
        actual: null,
        isConfigured: null,
        note: '台账里没有 defaultIsolation。文档没写缺省值，不能把它当成 worktree。',
        writeBlock: ledgerNote(),
      }
    }
    const matches = found.value === cfg.recommended
    return {
      ...base,
      livesAt: '~/.dsh/dsh-taskboard.json',
      valueStatus: matches ? 'match' : 'mismatch',
      matches,
      actual: found.value,
      isConfigured: matches,
      writeBlock: ledgerNote(),
    }
  }
  if (cfg.key === 'turnErrorCapture') {
    const rel = 'patches/dsh-taskboard@0.10.4.patch'
    const site = (sitePatches && sitePatches[rel]) || inspectSitePatch(rel, sitePatches && sitePatches.rows)
    const matches = site.present === true && site.registered === true && !site.blocked
    return {
      ...base,
      livesAt: 'profile 的 patches/dsh-taskboard@0.10.4.patch，并在 pnpm-workspace.yaml 的 patchedDependencies 里登记',
      valueStatus: matches ? 'match' : 'mismatch',
      matches,
      actual: matches ? 'registered' : (site.present ? 'file-only' : null),
      isConfigured: matches,
      note: '推荐值 detailed-object 指补丁的行为。蓝图没有补丁正文，这里只核对文件在不在、有没有登记。',
      writeBlock: site.blocked || '面板不会生成或覆盖补丁文件。',
    }
  }
  if (cfg.key === 'architecture') {
    const matches = plugin.installed === true
    return {
      ...base,
      livesAt: (plugin.detail || '探测路径上的 dsh-gate 可执行文件') + '。这不是 AGENTS.md 里的一个键',
      valueStatus: matches ? 'match' : 'mismatch',
      matches,
      actual: matches ? 'out-of-process' : null,
      isConfigured: matches,
      note: matches ? 'CLI 在探测路径上，判定在宿主进程外。' : '探测路径上没有 dsh-gate，谈不上进程外判定。',
      writeBlock: '面板不改 AGENTS.md。缺少的 CLI 用「准备安装」走随插件的安装程序，不执行 npm install -g，也不覆盖已有文件。',
    }
  }
  if (cfg.key === 'approvalToken') {
    return {
      ...base,
      livesAt: '各工作区的 agent/gate-approvals.json',
      valueStatus: 'refused',
      matches: null,
      actual: null,
      isConfigured: null,
      note: '人审记录在各工作区的 agent/gate-approvals.json。推荐值不是一个固定哈希，这张卡不对某一个工作区做比对。',
      writeBlock: '这张卡不写人审记录。工作区闸门行上的「确认批准」才写入该区的文件。',
    }
  }
  return {
    ...base,
    livesAt: cfg.file,
    valueStatus: 'unreadable',
    matches: null,
    actual: null,
    isConfigured: null,
    note: '这项不在 cordis.patch.yml，面板没有它的可写位置。',
    writeBlock: '面板不写这项。',
  }
}

export function classifySitePatch (entry, sitePatches) {
  const site = (sitePatches && sitePatches[entry.file]) || inspectSitePatch(entry.file, sitePatches && sitePatches.rows)
  const matches = site.present === true && site.registered === true && !site.blocked
  const pkg = String(entry.file || '').match(/patches\/([^/]+)\.patch/)
  const owner = pkg ? pkg[1].replace(/@[\d.]+$/, '') : '对应插件'
  return {
    id: entry.id,
    file: entry.file,
    why: entry.why,
    livesAt: 'profile 的 ' + entry.file + '，并在 pnpm-workspace.yaml 登记',
    present: site.present === true,
    registered: site.registered === true,
    matches,
    installed: matches,
    status: matches ? 'registered' : 'missing-patch-file',
    writeBlock: site.blocked || '蓝图没有补丁正文。面板不会生成或覆盖这个文件。',
    navigate: {
      label: '去哪改',
      text: '这项是随 ' + owner + ' 插件发版的补丁，升级该插件即可更新；面板不生成、不覆盖补丁文件。',
    },
  }
}

export function loadSitePatches (options = {}) {
  if (options.sitePatches) return options.sitePatches
  let rows = []
  try { rows = readPatched() } catch { rows = [] }
  const out = { rows }
  for (const row of rows) {
    if (row.file) out[row.file] = inspectSitePatch(row.file, rows)
  }
  for (const rel of ['patches/dsh-taskboard@0.10.4.patch', 'patches/dsh-streamfold@0.7.15.patch']) {
    if (!out[rel]) out[rel] = inspectSitePatch(rel, rows)
  }
  return out
}

export function loadLedger (options = {}) {
  if (options.ledger) return options.ledger
  if (Object.prototype.hasOwnProperty.call(options, 'ledgerText')) {
    if (options.ledgerText == null) return { ok: false, missing: true, reason: '没有 ~/.dsh/dsh-taskboard.json，读不到看板设置。' }
    return readLedgerValues(String(options.ledgerText))
  }
  return readTaskboardLedger()
}

const AFFIX_LABEL = {
  systemPromptPrefix: 'prefix',
  promptPrefix: 'prefix',
  systemPromptSuffix: 'suffix',
  promptSuffix: 'suffix',
}

export function readContextAffixes (parsed) {
  if (!parsed || parsed.ok !== true) return { found: false, affixes: [] }
  const affixes = []
  for (const block of parsed.blocks) {
    if (block.id !== 'dsh-context' && block.id !== 'context') continue
    for (const key of AFFIX_KEYS) {
      for (const path of [key, 'config.' + key]) {
        const got = readPath(block.tree, path)
        if (!got.found || got.unverifiable) continue
        affixes.push({ key: path, kind: AFFIX_LABEL[key], empty: got.value == null || got.value === '' })
      }
    }
  }
  return { found: affixes.length > 0, affixes }
}

export function contextOverlapFromAffixes (affixes, owners) {
  const leaveEmpty = owners.length
    ? '前后缀留空。已在位的注入留给 ' + owners.join('、') + '，不要用前后缀再灌一遍。'
    : '前后缀留空，避免把一段说明写进每个会话。'
  if (!affixes || affixes.found !== true) {
    return {
      stacked: 'possible',
      detail: '用量面板上的成本是启发式估算，不是账单。前后缀会追加到每个会话，包括子代理。设置页在「设置 → 插件 → dsh-context → Configuration」。本仓库没有这段正文的落盘路径，profile 的 cordis.patch.yml 里也没有 systemPromptPrefix 或 systemPromptSuffix。这里不报 Token 数，也不能改判成会叠上或未叠上。',
      change: leaveEmpty,
    }
  }
  const filled = affixes.affixes.filter((item) => item.empty !== true)
  if (filled.length === 0) {
    return {
      stacked: 'no',
      detail: '在 cordis.patch.yml 的 dsh-context（或 context）段读到了前后缀键，值都是空的，不会把另一段正文追加进每个会话。用量仍是启发式估算，不是账单。这里不报 Token 数。',
      change: leaveEmpty,
    }
  }
  return {
    stacked: 'yes',
    detail: '在 cordis.patch.yml 的 dsh-context（或 context）段读到前后缀有正文，会追加到每个会话，包括子代理。面板不展示这段正文，也不报 Token 数。用量仍是启发式估算，不是账单。',
    change: leaveEmpty,
  }
}
