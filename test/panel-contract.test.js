/**
 * 面板契约：client.js 是宿主里的浏览器包，单测跑不了 React。
 * 这里锁住展示层：工作区只留状态栏、架构、指纹、闸门；
 * 全局视图第一张是插件配合，读诊断接口的真实字段。后端 action 仍挂在路由上。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const client = readFileSync(resolve(root, 'client.js'), 'utf8')
const index = readFileSync(resolve(root, 'index.js'), 'utf8')
const route = readFileSync(resolve(root, 'lib/route.js'), 'utf8')

test('面板：错误留在页内红条，不用 alert，标题不带表情', () => {
  assert.equal(client.includes('alert('), false)
  assert.equal(/[🧠🔥🚀⚠️]/.test(client), false)
  assert.match(client, /className: 'govx-err'/)
})

test('面板：工作区只留状态栏、本区架构、目录指纹、闸门', () => {
  assert.match(client, /govx-status/)
  assert.match(client, /派发整理任务/)
  assert.match(client, /目录指纹：声明 vs 实况/)
  assert.match(client, /首次搭建/)
  assert.match(client, /架构已锁定/)
  assert.match(client, /闸门：通用 \+ 本区自定义/)
  assert.match(client, /6 小时内仍可用的合格 verdict/)
  const view = client.slice(client.indexOf('const workspaceView'))
  const order = ['statusBar', 'archCard', 'fpCard', 'gateCard'].map((name) => view.indexOf(name))
  assert.ok(order.every((n) => n >= 0))
  assert.deepEqual(order, [...order].sort((a, b) => a - b))
  assert.equal(view.includes('synergyCard'), false)
  assert.equal(view.includes('memoryGovernorCard'), false)
  assert.equal(view.includes('crossDispatchCard'), false)
  for (const gone of [
    '记忆中枢',
    '跨工作区任务',
    '一键注入架构契约并热身记忆体',
    '生成跨区任务信封',
    '填入跨区任务信封',
    '红灯回流',
    '流水线',
    'govx-line',
    'govx-ws-flags',
  ]) {
    assert.equal(client.includes(gone), false, gone)
  }
})

test('面板：派发整理任务固定在锁定卡，指纹卡不放按钮', () => {
  const fpCardSrc = client.slice(client.indexOf('const fpCard'), client.indexOf('let archCard'))
  assert.equal(fpCardSrc.includes('dispatchBtn'), false)
  assert.equal(client.includes('fpDispatch'), false)
  assert.equal(client.includes('派发整理任务在上面'), false)
  assert.match(client, /目录和声明不一致。整理用这张卡上的「派发整理任务」/)
  const lockedSrc = client.slice(client.indexOf('架构已锁定'))
  assert.match(lockedSrc, /presetPicker,\s*\n\s*dispatchBtn/)
})

test('面板：全局视图以插件配合开头，状态字段和接口一致，成本在同一张卡', () => {
  const gview = client.slice(client.indexOf('const globalView'), client.indexOf('const workspaceView'))
  assert.equal(gview.includes('stitchCard'), false)
  assert.equal(gview.includes('costCard'), false)
  assert.match(gview, /coopCard/)
  assert.match(gview, /globalCard/)
  assert.ok(gview.indexOf('coopCard') < gview.indexOf('globalCard'))
  assert.ok(gview.indexOf('globalCard') < gview.indexOf('pluginCard'))
  const card = client.slice(client.indexOf('const coopCard'), client.indexOf('const globalView'))
  assert.match(card, /插件配合/)
  assert.match(card, /summary\.ready/)
  assert.match(card, /driftCount/)
  assert.match(card, /hasDrift/)
  assert.match(card, /installed/)
  assert.match(card, /能力/)
  assert.match(card, /交接/)
  assert.match(card, /成本/)
  assert.match(card, /上下文/)
  assert.match(card, /Token/)
  assert.match(card, /配额/)
  assert.match(card, /刷新配合/)
  assert.match(card, /看推荐片段/)
  assert.match(card, /不写入 profile/)
  assert.match(card, /准备写入/)
  assert.match(card, /确认写入/)
  assert.match(card, /准备安装/)
  assert.match(card, /确认安装/)
  assert.match(card, /准备补齐缺失/)
  assert.match(card, /不执行 npm install -g/)
  assert.match(card, /不覆盖/)
  assert.match(card, /成本叠注入/)
  assert.equal(card.includes('overallAligned'), false)
  assert.equal(card.includes('status.installed'), false)
  assert.match(client, /工作流相关插件（进程级共享，只读）/)
  assert.match(client, /这个插件做什么/)
  assert.match(client, /高级：自由 JSON/)
  for (const gone of ['工作流插件缝合', '一键生态体检', '查看推荐配置补丁', '未检测到', '存在待调优项']) {
    assert.equal(client.includes(gone), false, gone)
  }
})

test('面板：打开就看见三条业务，配合卡里再分成这三段', () => {
  const page = client.slice(client.lastIndexOf("return h('div', { className: 'govx-page' }"))
  for (const line of ['这些插件怎么配合', '人怎么管理这套配合', '哪里在省成本']) {
    assert.match(page, new RegExp(line))
  }
  const lead = page.slice(page.indexOf("className: 'govx-lead'"), page.indexOf('isGlobal'))
  for (const line of ['这些插件怎么配合', '人怎么管理这套配合', '哪里在省成本']) {
    assert.match(lead, new RegExp(line))
  }
  assert.match(lead, /会叠上、可能叠上、未叠上/)
  const card = client.slice(client.indexOf('const coopCard'), client.indexOf('const globalView'))
  assert.match(card, /这些插件怎么配合/)
  assert.match(card, /人怎么管理这套配合/)
  assert.match(card, /哪里在省成本/)
  assert.match(card, /className: 'govx-lanes'/)
  assert.match(card, /确认写入/)
  assert.match(card, /确认安装/)
  assert.match(client, /className: 'govx-review'/)
  assert.match(client, /className: 'govx-marks'/)
  const css = client.slice(client.indexOf('const CSS'), client.indexOf('function ensureStyle'))
  const narrow = css.slice(css.lastIndexOf('@media (max-width: 760px)'))
  assert.ok(css.indexOf('.govx-lanes {') < css.lastIndexOf('@media (max-width: 760px)'))
  assert.ok(css.indexOf('.govx-marks {') < css.lastIndexOf('@media (max-width: 760px)'))
  assert.match(narrow, /\.govx-lead, \.govx-lanes \{ grid-template-columns: 1fr; \}/)
  assert.match(narrow, /\.govx-marks \{ grid-template-columns: 1fr 1fr; \}/)
})

test('面板：能力地图是全局视图的只读附属卡，三问齐全、不按区、不写入', () => {
  assert.match(index, /buildCapabilityMap/)
  assert.match(index, /async capabilityInfo/)
  assert.match(route, /action === 'capability-map'/)
  assert.match(client, /action: 'capability-map'/)
  assert.match(client, /capabilityCard/)
  assert.match(client, /能力地图：三问盘点/)
  for (const q of ['① DSH 已内置', '② 插件可提供', '③ 最终需要']) {
    assert.match(client, new RegExp(q))
  }
  const card = client.slice(client.indexOf('const capabilityCard'), client.indexOf('const globalView'))
  // 只读：卡内没有写动作、没有 workflow.json 写入、没有按区开关
  assert.equal(card.includes('action:'), false)
  assert.equal(card.includes('workspaceId'), false)
  assert.equal(card.includes('disabled:'), false)
  assert.match(card, /不写任何文件/)
  assert.match(card, /不按区开关插件/)
  // 全局视图里排在插件配合之后
  const gview = client.slice(client.indexOf('const globalView'), client.indexOf('const workspaceView'))
  assert.ok(gview.indexOf('coopCard') < gview.indexOf('capabilityCard'))
})

test('面板入口叫治理环，第一张卡仍是插件配合', () => {
  assert.equal((client.match(/label: \(\) => '治理环'/g) || []).length, 2)
  assert.match(client, /govx-h2' \}, '治理环'/)
  assert.match(client, /正在读取治理环/)
  assert.match(client, /配合与工作区/)
  assert.match(client, /全局配合（本机一份）/)
  assert.match(client, /全局说明（本机一份，可调）/)
  assert.match(client, /保存全局说明/)
  assert.match(client, /插件配合/)
  assert.equal(client.includes('插件缝合'), false)
  for (const gone of ['项目架构', '项目整体架构', '架构节点', '全局架构层', '保存全局架构']) {
    assert.equal(client.includes(gone), false, gone)
  }
})

test('面板：闸门行用确认批准写人审，不再复制终端命令', () => {
  assert.match(client, /确认批准/)
  assert.match(client, /action: 'gate-approve'/)
  assert.match(client, /confirm: true/)
  assert.match(client, /当前脚本哈希/)
  assert.equal(client.includes('复制 approve'), false)
  assert.equal(client.includes('终端执行 dsh-gate approve'), false)
  assert.equal(client.includes('dsh-gate approve'), false)
})

test('面板：锁定时自定义闸门不给改，确认批准不看这把锁', () => {
  assert.match(client, /const gatesLocked = Boolean\(chosen && chosen\.arch && chosen\.arch\.locked === true\)/)
  assert.match(client, /gateRow\(g, !gatesLocked\)/)
  assert.match(client, /架构已锁定。保存验收条件和添加自定义闸门在这里拒绝，不写盘。确认批准仍可点。/)
  assert.match(client, /row\.arch\.locked === true/)
  assert.match(client, /保存验收条件/)
  assert.match(client, /添加自定义闸门/)
  assert.match(client, /disabled: state\.busy \|\| isGlobal,\s*\n\s*onClick: \(\) => approveGate\(gate\.name\)/)
  assert.match(client, /disabled: state\.busy \|\| isGlobal, onClick: \(\) => approveGate\(g\)/)
})

test('arch 响应仍带只读标记和流水线视图；拿掉的卡片对应 action 仍挂着', () => {
  assert.match(index, /boardSignalsFromFacts/)
  assert.match(index, /latestVerdictByGate/)
  assert.match(index, /pipelineLineStages/)
  assert.match(index, /latestVerdicts:/)
  assert.match(index, /pipelineView:/)
  assert.match(index, /async memoryWarmup/)
  assert.match(index, /async crossTaskPrepare/)
  assert.match(index, /async stitchDiagnose/)
  assert.match(index, /async autoReflow/)
  for (const action of [
    'memory-warmup',
    'cross-task-prepare',
    'stitch-diagnose',
    'stitch-snippet',
    'stitch-apply-preview',
    'stitch-apply',
    'stitch-install-preview',
    'stitch-install',
    'full-stitch-config',
    'auto-reflow',
    'match-task',
    'pipeline-status',
  ]) {
    assert.ok(route.includes(action), action)
  }
})
