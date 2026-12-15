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

test('面板：全局视图按主线排出能力地图→配合→落点，状态字段和接口一致，成本在同一张卡', () => {
  const gview = client.slice(client.indexOf('const globalView'), client.indexOf('const workspaceView'))
  assert.equal(gview.includes('stitchCard'), false)
  assert.equal(gview.includes('costCard'), false)
  assert.match(gview, /coopCard/)
  assert.match(gview, /globalCard/)
  // 主线排序：三问（盘能力/定工作流）→ 配插件 → 定盘星/人与关口 → 看落点
  assert.ok(gview.indexOf('capabilityCard') < gview.indexOf('coopCard'))
  assert.ok(gview.indexOf('coopCard') < gview.indexOf('northStar'))
  assert.ok(gview.indexOf('northStar') < gview.indexOf('postureCard'))
  assert.ok(gview.indexOf('postureCard') < gview.indexOf('guardMatrix'))
  assert.ok(gview.indexOf('guardMatrix') < gview.indexOf('globalCard'))
  // 低权重诊断（识别规则/插件清单/缓存等）收进溯源匣，数据不删；能力地图已提为一级卡
  assert.match(gview, /traceBox/)
  assert.match(client, /const traceBox = h\('details'/)
  assert.match(client, /rulesCard, injectionsCard, cacheCard, sharedCard, pluginCard\)/)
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

test('面板：打开就看见主线三段导览，配合卡保留三段业务', () => {
  const page = client.slice(client.lastIndexOf("return h('div', { className: 'govx-page' }"))
  for (const line of ['主线 ① 盘能力 · 定工作流', '主线 ② 配插件 · 管配合', '主线 ③ 看落点 · 基线对齐']) {
    assert.match(page, new RegExp(line))
  }
  const lead = page.slice(page.indexOf("className: 'govx-lead'"), page.indexOf('isGlobal'))
  for (const line of ['主线 ① 盘能力 · 定工作流', '主线 ② 配插件 · 管配合', '主线 ③ 看落点 · 基线对齐']) {
    assert.match(lead, new RegExp(line))
  }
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

test('面板：只读/补丁/advisory 项渲染「去哪改」导航，不写台账也不造补丁', () => {
  const card = client.slice(client.indexOf('const coopCard'), client.indexOf('const globalView'))
  // 配置项与补丁项之后都渲染 navigate 行，复用醒目样式（govx-nav）而非普通 hint。
  assert.match(card, /c\.navigate/)
  assert.match(card, /p\.navigate/)
  assert.match(card, /className: 'govx-nav'/)
  assert.match(card, /govx-nav-label/)
  assert.match(card, /govx-nav-text/)
  assert.match(card, /c\.navigate\.label \|\| '去哪改'/)
  // 导航正文由后端 outside-recs.js 提供（在 stitch-ecosystem.test.js 里断言其
  // 精确落点：看板设置/通用设置/gate-approvals.json/升级插件）；这里只锁
  // 面板如实渲染后端给的 navigate.text，不把正文硬编码进 client.js。
  assert.match(card, /c\.navigate\.text/)
  assert.match(card, /p\.navigate\.text/)
  // 样式存在：蓝色左侧色条 + 徽标。
  const css = client.slice(client.indexOf('const CSS'), client.indexOf('function ensureStyle'))
  assert.match(css, /\.govx-nav \{/)
  assert.match(css, /\.govx-nav-label \{/)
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
  const card = client.slice(client.indexOf('const capabilityCard'), client.indexOf('// ============================================================ 信息架构重排'))
  // 只读：卡内没有写动作、没有 workflow.json 写入、没有按区开关
  assert.equal(card.includes('action:'), false)
  assert.equal(card.includes('workspaceId'), false)
  assert.equal(card.includes('disabled:'), false)
  assert.match(card, /不写任何文件/)
  assert.match(card, /不按区开关插件/)
  // 主线重排：能力地图提为全局视图第一张一级卡（三问是主线第一问），但卡片本身仍只读、不写入。
  const gview = client.slice(client.indexOf('const globalView'), client.indexOf('const workspaceView'))
  assert.ok(gview.indexOf('capabilityCard') < gview.indexOf('coopCard'), '能力地图须排在插件配合之前（主线首卡）')
  assert.ok(gview.indexOf('traceBox') > 0)
  assert.match(client, /const traceBox = h\('details'/)
  assert.match(client, /rulesCard, injectionsCard, cacheCard, sharedCard, pluginCard\)/)
  // 卡片加 accent 强调，作为主线入口；段落内不出现写动作
  assert.match(client, /const capabilityCard = h\('section', \{ className: 'govx-card', 'data-accent': true \}/)
  assert.match(client, /主线第 ① 步 · 盘能力 \/ 定工作流/)
})

test('面板：能力缺口逐项渲染可点「定位」，纯 DOM 不写入；配合行带锚点', () => {
  // 缺口段：读 cap.needed.gaps（扁平整项），按 kind 上徽标，targetId 才出「定位」按钮。
  assert.match(client, /能力缺口 · ' \+ \(cap\.needed\.gap \|\| 0\)/)
  assert.match(client, /Array\.isArray\(cap\.needed\.gaps\) && cap\.needed\.gaps\.length > 0/)
  assert.match(client, /gapKindLabel = \{ conflict: '多主人', missing: '能力缺位', unmodeled: '未建模' \}/)
  assert.match(client, /onClick: \(\) => locateCoop\(g\.targetId\)/)
  assert.match(client, /'定位到配合行'/)
  // 定位只用 getElementById + scrollIntoView，不写文件、不发 action、不 eval。
  const loc = client.slice(client.indexOf('const locateCoop'), client.indexOf('const gapKindLabel'))
  assert.match(loc, /document\.getElementById\('govx-coop-' \+ targetId\)/)
  assert.match(loc, /scrollIntoView/)
  assert.equal(loc.includes('action:'), false)
  assert.equal(loc.includes('innerHTML'), false)
  // 配合行有对应锚点，供「定位」滚到。
  assert.match(client, /id: 'govx-coop-' \+ d\.id/)
})

test('面板入口叫治理环，插件配合卡在位', () => {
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

test('面板：待审审批横幅在工作区视图顶部显眼可点，批准不跳顶', () => {
  // 横幅是独立 section，定义在 workspaceView 之前、并作为 workspaceView 的首个子节点排在最前（statusBar 之前）。
  const pageReturn = client.lastIndexOf('return h(\'div\', { className: \'govx-page\'')
  const view = client.slice(client.indexOf('const reviewBanner'), pageReturn)
  assert.match(view, /const reviewBanner/)
  assert.ok(view.indexOf('const reviewBanner') < view.indexOf('const workspaceView'))
  const workspaceBody = client.slice(client.indexOf('const workspaceView'), pageReturn)
  assert.ok(workspaceBody.indexOf('reviewBanner,') < workspaceBody.indexOf('statusBar,'), '横幅须排在 statusBar 之前')
  assert.match(view, /className: 'govx-banner'/)
  assert.match(view, /待你批准的闸门/)
  // 横幅按钮直调 approveGate，且用 pending 列表的名字/哈希。
  const bannerSrc = client.slice(client.indexOf('const reviewBanner'), client.indexOf('const workspaceView'))
  assert.match(bannerSrc, /onClick: \(\) => approveGate\(p\.gate\)/)
  assert.match(bannerSrc, /p\.hash/)
  // 样式存在且醒目（warning 色 + 左侧色条）。
  const css = client.slice(client.indexOf('const CSS'), client.indexOf('function ensureStyle'))
  assert.match(css, /\.govx-banner \{/)
  assert.match(css, /box-shadow: inset 3px 0 0 var\(--dsw-alias-state-warning-primary/)
})

test('面板：动作后刷新走 silent，不切 loading、不卸载滚动容器（消除跳顶）', () => {
  // load 支持 silent 模式：silent 分支不写 phase:'loading'，保住 .govx-page 节点。
  assert.match(client, /const load = React\.useCallback\(async \(which, opts\) =>/)
  assert.match(client, /const silent = Boolean\(opts && opts\.silent\)/)
  assert.match(client, /silent \? \{ \.\.\.s, error: null \} : \{ \.\.\.s, phase: 'loading', error: null \}/)
  assert.match(client, /silent\s*\n\s*\? \{ \.\.\.s, busy: false, error: error\.message \}/)
  // 所有动作后的局部刷新都带 silent；首次 load() 与 select 不带（仍可短暂 loading）。
  const after = client.slice(client.indexOf('const applyArch'))
  const refreshes = after.match(/await load\([^\n]*\)/g) || []
  assert.ok(refreshes.length >= 6, '动作后应有多处局部刷新')
  for (const r of refreshes) {
    assert.match(r, /silent: true/, '动作后刷新必须 silent：' + r)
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

test('面板：架构标记展示 S0–S3 生命周期阶段（stage/label），不是布尔二态', () => {
  // 阶段文案来自 lib/lifecycle.js 的 deriveLifecycle（S0 未搭建 / S1 空骨架 / S2 成长期 / S3 成熟期）。
  assert.match(client, /const archStage = chosen && chosen\.arch \? \(chosen\.arch\.stage \|\| ''\) : ''/)
  assert.match(client, /const archLabel = chosen && chosen\.arch \? \(chosen\.arch\.label \|\| ''\) : ''/)
  assert.match(client, /const stageText = archStage \? \(archStage \+ \(archLabel \? ' ' \+ archLabel : ''\)\) : '—'/)
  assert.match(client, /stageBadge\(chosen\.arch && chosen\.arch\.locked \? '已锁定' : '可首次搭建'\)/)
  assert.match(client, /stageText \+ ' · 未锁定'/)
  assert.match(client, /stageText \+ ' · 已锁定'/)
  // TDZ 回归：archCard 与状态栏都引用 stageText，声明必须早于两处最早的使用点。
  // 曾把 const stageText 放在 statusBar 旁（line ~1546），archCard（line ~1007）先执行 → ReferenceError 面板崩溃。
  const declAt = client.indexOf('const stageText =')
  const archCardAt = client.indexOf('let archCard')
  const statusBarAt = client.indexOf('const statusBar =')
  assert.ok(declAt > 0 && archCardAt > 0 && statusBarAt > 0)
  assert.ok(declAt < archCardAt, 'stageText 声明必须早于 archCard（否则 const TDZ 崩溃）')
  assert.ok(declAt < statusBarAt)
  // 后端 archInfo 的无根 fallback 也要带 stage/label，保证 API 字段恒定。
  assert.match(index, /stage: 'S0', label: '未搭建'/)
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

test('面板：人读文本用正文样式，代码文本（自由 JSON）单独保留等宽样式', () => {
  // 给人读的 textarea（定位/联动/验收）跟随正文，不再是 11px 等宽代码字体。
  assert.match(client, /\.govx-textarea \{[^}]*font: inherit; font-size: 13px; line-height: 1\.6/)
  assert.equal(/\.govx-textarea \{[^}]*ui-monospace/.test(client), false)
  // 确实要当代码看的自由 JSON 文本域，另套一个显式的 code 类保留等宽。
  assert.match(client, /\.govx-textarea-code \{ font-family: ui-monospace, monospace; font-size: 11px/)
  assert.match(client, /className: 'govx-textarea govx-textarea-code', value: state\.globalJson/)
})

test('面板：刷新配合成功后给可见反馈，数字不变也知道读过', () => {
  assert.match(client, /coopRefreshedAt: null/)
  assert.match(client, /coopRefreshedAt: ok \? Date\.now\(\) : s\.coopRefreshedAt/)
  assert.match(client, /'刚刚读取 ' \+ new Date\(state\.coopRefreshedAt\)/)
  assert.match(client, /className: 'govx-refresh-note'/)
})

test('面板：注入体检三处调用同源，不出现「同一判断写两遍」', () => {
  // globalArch / archInfo / injections action 必须走同一个入口。
  // 曾漏传 workspaces：面板（带各区）读 yes/heavy，injections action（只读全局）读 no/light，
  // 同一个 injectionBoard() 给出相反结论 —— 正是 AGENTS.md 警示的判断分叉。
  const bare = index.match(/injectionBoard\(\)/g) || []
  assert.equal(bare.length, 0, '不得有无参 injectionBoard() 调用')
  assert.equal((index.match(/injectionBoard\(/g) || []).length, 1, '只允许在唯一入口里构造一次')
  assert.match(index, /const injectionSnapshot = \(\) => injectionBoard\(\{ workspaces: listWorkspaceRecords\(\) \}\)/)
  assert.equal((index.match(/injectionSnapshot\(\)/g) || []).length, 3, '三处调用点都用同一入口')
})

test('面板：注入卡渲染「重复注入审查」与注入体量等级，只标等级不报数字', () => {
  const card = client.slice(client.indexOf('const audit = injections.audit'), client.indexOf('// ------------------------------------------- 目录指纹'))
  assert.match(card, /重复注入审查/)
  assert.match(card, /const repeated = Array\.isArray\(audit\.repeated\)/)
  assert.match(card, /auditVerdict === 'yes'/)
  assert.match(card, /注入体量：' \+ budgetLabel/)
  assert.match(card, /同时注入于：/)
  // 只给等级映射，不出现可换算数字字段
  assert.match(card, /light: '轻量', medium: '中等', heavy: '偏重'/)
  assert.equal(card.includes('audit.budget.level +'), false)
})

test('面板：缓存命中卡只读展示百分比与等级，并挂进渲染列表', () => {
  // 用户 m02234：命中率塌陷要能在面板看见。只给百分比与等级，不报 Token 数/账单。
  const card = client.slice(client.indexOf('const cache = injections.cache'), client.indexOf('// ------------------------------------------- 目录指纹'))
  assert.match(card, /上下文缓存命中（只读）/)
  assert.match(card, /healthy: '命中良好', degraded: '命中偏低', broken: '命中塌陷', unknown: '无数据'/)
  assert.match(card, /'平均 ' \+ cache\.avgHit \+ '%'/)
  assert.match(card, /cache\.collapsed/)
  // 缓存卡收进溯源匣（数据不删、降视觉权重）；能力地图已提为主线一级卡，不在匣内
  assert.match(client, /rulesCard, injectionsCard, cacheCard, sharedCard, pluginCard\)/)
  // 不得把 Token 数/账单字段塞进这张卡
  assert.equal(/cache\.[a-zA-Z]*[Tt]okens?\b/.test(card), false)
  assert.equal(/账单|余额|额度/.test(card), false)
})

test('面板：成本卡「哪里在省成本」段也带注入体量/重复主题只读条目', () => {
  const card = client.slice(client.indexOf('const coopCard'), client.indexOf('const globalView'))
  const sec = card.slice(card.indexOf('哪里在省成本'), card.indexOf('state.installPreview'))
  assert.match(sec, /注入体量：' \+ budgetLabel/)
  assert.match(sec, /auditVerdict === 'yes'/)
  assert.match(sec, /只读等级，不报 Token 数/)
})
