/**
 * 基线对齐报告（2026-12-15，面板 IA 重排的核心）。
 *
 * 用户命题：运行 AI 越久，风格越偏离最初设计——必须有「基线」做对齐；
 * 且这套流程不能硬链接写死，否则就是打地鼠。
 *
 * 本模块 = 数据驱动的对齐判定：把「声明的基线」与「实况」逐项比对，
 * 产出结构统一的 drift[]。判据全部来自注入的事实（各区 arch/method/signals、
 * 插件配合诊断 hasDrift），不写死任何插件名/区名到判定逻辑里，不读盘、不 spawn、
 * 不读凭证——纯函数，便于单测覆盖。
 *
 * 每条 drift 自带 fix.action（白名单）——面板据此渲染「对齐」按钮，
 * 复用既有后端动作；本模块绝不新增写/跑脚本能力，也不产生动作本身。
 */

/** 面板允许触发的既有动作白名单（不新增后端能力）。 */
export const FIX_ACTIONS = ['arch-apply', 'arch-dispatch', 'gate-approve', 'gate', 'stitch-diagnose']

const KIND_LABEL = {
  setup: '未搭建',
  method: '方法偏移',
  gate: '闸门待审',
  verdict: '验证红灯',
  owner: '能力配合漂移',
}

/** 稳定 id：同一区同类只一条，可去重、可 grep。 */
const driftId = (kind, key) => kind + ':' + key

/**
 * @param {object} input
 * @param {Array} [input.workspaces] archInfo 已算好的每区快照（id/title/arch/method/signals）
 * @param {Array} [input.diagnoses]  stitch-diagnose 的 diagnoses[]（id/title/installed/dataReady/hasDrift）
 * @returns {{ok:true, drift:Array, summary:object, source:string}}
 */
export function buildBaselineReport (input = {}) {
  const workspaces = Array.isArray(input.workspaces) ? input.workspaces : []
  const diagnoses = Array.isArray(input.diagnoses) ? input.diagnoses : []
  const drift = []
  const add = (kind, key, fields) => drift.push({
    id: driftId(kind, key),
    kind,
    label: KIND_LABEL[kind] || kind,
    ...fields,
  })

  for (const w of workspaces) {
    if (!w || w.present === false) continue
    const key = String(w.id || w.title || 'unknown')
    const title = String(w.title || key)
    const arch = w.arch && typeof w.arch === 'object' ? w.arch : {}
    const signals = w.signals && typeof w.signals === 'object' ? w.signals : {}
    const anchor = '工作区 ' + title

    // ① 全新环境：S0 未搭建 → 一等「快速搭建」入口（复用 arch-apply）。
    const stage = String(arch.stage || 'S0')
    if (stage === 'S0' && !arch.locked) {
      add('setup', key, {
        title: title + ' 还没搭建护栏',
        baseline: '每区都有 VERIFY.md 与 agent/workflow.json 骨架',
        actual: 'S0 · 未搭建' + (arch.reason ? '（' + arch.reason + '）' : ''),
        anchor,
        severity: 'info',
        fix: { action: 'arch-apply', label: '去搭建', workspaceId: w.id || w.title },
      })
    }

    // ② 风格偏移：声明的文档方法 vs 目录指纹推断——最典型的「做事做偏了」。
    // 例外：freeform 的语义是「还没定方法，先随手记；定了再改成具体方法」。
    // 目录推断出更具体的方法属正常演进，不算偏移——否则把半个机子的区都报成噪声（打地鼠）。
    const declaredMethod = String(signals.declared || w.method || '')
    if (signals.mismatch === true && declaredMethod !== 'freeform') {
      add('method', key, {
        title: title + ' 的文档方法与目录实况不符',
        baseline: String(signals.declared || w.method || w.methodLabel || '已声明方法'),
        actual: String(signals.inferred || '目录未识别'),
        anchor: anchor + ' · agent/workflow.json vs 目录指纹',
        severity: 'warn',
        fix: { action: 'arch-dispatch', label: '派发整理', workspaceId: w.id || w.title },
      })
    }

    // ③ 待审闸门：人审 hash 还没对上当前脚本 → 需要人去批准。
    const pending = Number.isInteger(signals.pending) ? signals.pending : 0
    if (pending > 0) {
      add('gate', key, {
        title: title + ' 有 ' + pending + ' 个闸门待人审',
        baseline: '闸门脚本哈希已批准（agent/gate-approvals.json）',
        actual: pending + ' 个待审',
        anchor: anchor + ' · 待审闸门',
        severity: 'warn',
        fix: { action: 'gate-approve', label: '去批准', workspaceId: w.id || w.title },
      })
    }

    // ④ 验证红灯：最新 verdict FAIL → 交付动作前应处理。
    const red = Number.isInteger(signals.red) ? signals.red : 0
    if (red > 0) {
      add('verdict', key, {
        title: title + ' 有 ' + red + ' 个闸门红灯',
        baseline: '闸门 verdict 为 PASS',
        actual: red + ' 个 FAIL',
        anchor: anchor + ' · agent/verdicts/',
        severity: 'bad',
        fix: { action: 'gate', label: '查看闸门', workspaceId: w.id || w.title },
      })
    }
  }

  // ⑤ 生态配合漂移：插件在位但配置/数据未就绪（hasDrift）——数据来自 stitch-diagnose。
  for (const d of diagnoses) {
    if (!d || d.hasDrift !== true) continue
    const key = String(d.id || d.title || 'unknown')
    add('owner', key, {
      title: (d.title || key) + ' 的配合偏离基线',
      baseline: '插件在位且配置无漂移',
      actual: d.installed === false ? '不在位' : (d.dataReady === false ? '数据未就绪' : '有漂移'),
      anchor: '插件配合 · ' + (d.title || key),
      severity: 'warn',
      fix: { action: 'stitch-diagnose', label: '查看配合' },
    })
  }

  const summary = { total: drift.length, setup: 0, method: 0, gate: 0, verdict: 0, owner: 0 }
  for (const d of drift) if (d.kind in summary) summary[d.kind]++
  return {
    ok: true,
    drift,
    summary,
    source: '只读比对：各区 arch/method/signals + 插件配合诊断，判据来自文件事实，不硬编码插件名',
  }
}
