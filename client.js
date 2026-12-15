// dsh-governance 设置面板（浏览器侧）：侧栏、页标题、设置页签都叫「治理环」。
// 手写在 dsh 模块加载器格式里；整文件包在 try 里，出错也不会拖垮宿主 web。
//
// 这个插件的事情：缝合 DSH 里的各个插件，管它们怎么配合，管人怎么管理这套配合，
// 并在聚合能力时省成本。全局视图按主线排：三问（盘能力/定工作流）→ 插件配合 → 看落点。
// 同一件事只让一个插件做，不把每个插件的注入都叠进每个会话。
// 成本只写仓库里已有的省法，不写数字，不新造计费。
//
// 约束怎么划（不是插件的目的）：
//  - 记忆体 / Wiki 规则 / CLI / 看板是本机一份、全项目共享的设施，只读体检，没有勾选框；
//  - 「全局说明」把各工作区里重复且不可更改的说明上提成一份可调文字；
//    定位、插件联动、验收说明在面板里分段改，JSON 只是高级入口；
//  - 「交付动作人审提醒」与宿主 DSH 原生 approval/policy 重复 → 已删除（不再有 toggle）；
//  - 闸门「验收通过条件」：未锁定时本区自定义可改；锁定后保存和新增都拒绝，不写盘。确认批准不看这把锁；
//  - 文档方法可由程序按 docs/ 目录分级判断（只读 fingerprint 体检：声明 vs 实况，
//    用通用型目录关键字宽松识别，声明永远优先，不改写 docs.method）；
//  - 每个项目只定「文档按哪套知识库方法搭」：选预设只影响第一次搭建，跑过会话即锁定，
//    之后靠派发整理任务到该工作区，由它自己的 agent 去改；
//  - D-39（m02544）：共有且各区改不了的内容只在「全局配合」节点显示，工作区视图不显示；
//    识别规则内置只读、人类可读；闸门分「通用（根目录总表，只读）+ 本区自定义（未锁定可编辑）」；
//    全局 AGENTS.md / skills 只读展示，它们的调整会实际影响项目。
try {
  window.__ModuleLoader__.load({
    id: 'dsh-governance',
    factory(require) {
      const React = require('react')
      const h = React.createElement

      const STYLE_ID = 'dsh-governance-style'
      const ROUTE = '/dsh-governance'
      const PANEL_KEY = 'dsh-governance'
      const PANEL_ORDER = 70
      // 左列顶部那个「多一层」节点：本机一份、全项目共用、可调。
      const GLOBAL_NODE = '__global__'

      const CSS = `
.govx-root { display: flex; flex-direction: column; gap: 14px; height: 100%; min-height: 0; overflow: hidden; color: var(--dsw-alias-label-primary, #e6e8ee); font-size: 13px; line-height: 1.5; }
.govx-page {
  display: flex; flex-direction: column; gap: 16px;
  box-sizing: border-box; height: 100%; min-height: 0;
  /* 宿主把主面板塞进 overflow:hidden 的 centerCol，页面根必须自己滚动，否则内容被裁。 */
  overflow-y: auto; overscroll-behavior-y: contain;
  padding: 18px 22px 44px;
  color: var(--dsw-alias-label-primary, #e6e8ee); font-size: 13px; line-height: 1.5;
}
.govx-header { display: flex; flex-direction: column; gap: 12px; }
.govx-header-top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.govx-h2 { margin: 0; font-size: 20px; font-weight: 600; letter-spacing: 0; }
.govx-lead { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 10px; }
.govx-lead-item {
  display: flex; flex-direction: column; gap: 6px; min-width: 0;
  padding: 12px 14px; border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2, #34384a);
  background: var(--dsw-alias-bg-layer-3, #22242f);
}
.govx-lead-item .govx-hint { color: var(--dsw-alias-label-secondary, #b9c0cd); }
.govx-kicker { margin: 0; font-size: 11px; font-weight: 600; letter-spacing: .04em; color: var(--dsw-alias-label-tertiary, #9aa3b2); }
.govx-lead-item .govx-kicker { color: var(--dsw-alias-state-business-primary, #4a7dff); }
.govx-sec { display: flex; flex-direction: column; gap: 4px; }
.govx-gates { display: flex; flex-direction: column; gap: 12px; }
.govx-gate { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2, #2b2e3b); border: 1px solid var(--dsw-alias-border-l2, #34384a); }
.govx-gate-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.govx-gate-name { font-family: ui-monospace, monospace; font-size: 12px; }
.govx-gate-hash { margin-left: auto; font-family: ui-monospace, monospace; font-size: 11px; color: var(--dsw-alias-label-tertiary, #9aa3b2); }
.govx-pre { margin: 0; padding: 10px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2, #2b2e3b); font-size: 12px; overflow-x: auto; white-space: pre-wrap; word-break: break-word; max-height: 260px; }
.govx-title { margin: 0; font-size: 14px; font-weight: 600; }
.govx-sub { margin: 0; color: var(--dsw-alias-label-tertiary, #9aa3b2); font-size: 12px; }
.govx-card { display: flex; flex-direction: column; gap: 12px; padding: 16px; border: 1px solid var(--dsw-alias-border-l2, #34384a); border-radius: 8px; background: var(--dsw-alias-bg-layer-3, #22242f); }
.govx-card[data-accent=true] { border-color: var(--dsw-alias-state-business-primary, #4a7dff); box-shadow: inset 3px 0 0 var(--dsw-alias-state-business-primary, #4a7dff); }
.govx-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.govx-label { font-weight: 600; font-size: 14px; }
.govx-hint { color: var(--dsw-alias-label-tertiary, #9aa3b2); font-size: 12px; margin: 0; }
.govx-nav { display: flex; align-items: flex-start; gap: 8px; flex-wrap: wrap; padding: 7px 10px; border-radius: 6px; background: var(--dsw-alias-bg-layer-3, #22242f); box-shadow: inset 3px 0 0 var(--dsw-alias-state-business-primary, #4a7dff); }
.govx-nav-label { flex: none; padding: 1px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; color: var(--dsw-alias-state-business-primary, #4a7dff); border: 1px solid currentColor; }
.govx-nav-text { flex: 1; min-width: 180px; color: var(--dsw-alias-label-secondary, #b9c0cd); font-size: 12px; line-height: 1.5; }
.govx-btn { appearance: none; flex: none; cursor: pointer; font: inherit; font-size: 12px; padding: 5px 11px; border-radius: 8px; color: inherit; border: 1px solid var(--dsw-alias-border-l2, #34384a); background: var(--dsw-alias-bg-layer-2, #2b2e3b); }
.govx-btn:hover:not(:disabled) { border-color: var(--dsw-alias-state-business-primary, #4a7dff); }
.govx-btn[data-primary=true] { border-color: var(--dsw-alias-state-business-primary, #4a7dff); font-weight: 600; }
.govx-btn:disabled { opacity: .55; cursor: default; }
.govx-pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 999px; font-size: 12px; border: 1px solid var(--dsw-alias-border-l2, #34384a); }
.govx-pill[data-on=true] { color: var(--dsw-alias-state-success-primary, #3fa86a); border-color: currentColor; }
.govx-pill[data-on=false] { color: var(--dsw-alias-label-tertiary, #9aa3b2); }
.govx-pill[data-warn=true] { color: var(--dsw-alias-state-warning-primary, #c9822f); border-color: currentColor; }
.govx-err { padding: 8px 10px; border-radius: 8px; font-size: 12px; border: 1px solid var(--dsw-alias-state-error-primary, #b4443f); background: rgba(180,68,63,.12); }
.govx-list { margin: 0; padding-left: 18px; color: var(--dsw-alias-label-secondary, #b9c0cd); font-size: 12px; }
.govx-hint code, .govx-gate code { font-family: ui-monospace, monospace; font-size: 12px; padding: 1px 5px; border-radius: 4px; background: var(--dsw-alias-bg-layer-2, #2b2e3b); }
.govx-input { flex: 1; min-width: 160px; font: inherit; font-size: 12px; padding: 5px 10px; border-radius: 8px; color: inherit; border: 1px solid var(--dsw-alias-border-l2, #34384a); background: var(--dsw-alias-bg-layer-2, #2b2e3b); }
.govx-input:focus { outline: none; border-color: var(--dsw-alias-state-business-primary, #4a7dff); }
.govx-textarea { width: 100%; box-sizing: border-box; min-height: 190px; resize: vertical; font: inherit; font-size: 13px; line-height: 1.6; padding: 9px 10px; border-radius: 8px; color: inherit; border: 1px solid var(--dsw-alias-border-l2, #34384a); background: var(--dsw-alias-bg-layer-2, #2b2e3b); }
.govx-textarea:focus { outline: none; border-color: var(--dsw-alias-state-business-primary, #4a7dff); }
.govx-textarea-code { font-family: ui-monospace, monospace; font-size: 11px; line-height: 1.45; }
.govx-refresh-note { color: var(--dsw-alias-state-success-primary, #3fa86a); font-size: 12px; white-space: nowrap; }
.govx-split { display: grid; grid-template-columns: 240px minmax(0, 1fr); gap: 14px; align-items: start; }
.govx-wslist { display: flex; flex-direction: column; gap: 4px; padding: 8px; border: 1px solid var(--dsw-alias-border-l2, #34384a); border-radius: 8px; background: var(--dsw-alias-bg-layer-3, #22242f); max-height: 620px; overflow-y: auto; }
.govx-ws { appearance: none; cursor: pointer; font: inherit; text-align: left; display: flex; flex-direction: column; gap: 3px; padding: 7px 9px; border-radius: 6px; border: 1px solid transparent; background: transparent; color: inherit; }
.govx-ws:hover { background: var(--dsw-alias-bg-layer-2, #2b2e3b); }
.govx-ws[data-active=true] { border-color: var(--dsw-alias-state-business-primary, #4a7dff); background: var(--dsw-alias-bg-layer-2, #2b2e3b); box-shadow: inset 3px 0 0 var(--dsw-alias-state-business-primary, #4a7dff); }
.govx-ws-name { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.govx-ws-meta { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--dsw-alias-label-tertiary, #9aa3b2); }
.govx-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; flex: none; }
.govx-dot[data-ok=true] { background: var(--dsw-alias-state-success-primary, #3fa86a); }
.govx-dot[data-ok=false] { background: var(--dsw-alias-state-warning-primary, #c9822f); }
.govx-cap { display: flex; flex-direction: column; gap: 8px; padding: 12px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2, #2b2e3b); }
.govx-cost { border-left: 3px solid var(--dsw-alias-border-l2, #34384a); }
.govx-cost[data-stacked=yes], .govx-cost[data-stacked=possible] { border-left-color: var(--dsw-alias-state-warning-primary, #c9822f); }
.govx-cost[data-stacked=no] { border-left-color: var(--dsw-alias-state-success-primary, #3fa86a); }
.govx-cap-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.govx-cap-title { font-weight: 600; font-size: 13px; }
.govx-src { font-size: 11px; padding: 1px 6px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2, #34384a); color: var(--dsw-alias-label-tertiary, #9aa3b2); }
.govx-src[data-layer=project] { color: var(--dsw-alias-state-business-primary, #4a7dff); border-color: currentColor; }
.govx-src[data-layer=global] { color: var(--dsw-alias-label-secondary, #b9c0cd); }
.govx-new { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; padding-top: 8px; border-top: 1px dashed var(--dsw-alias-border-l2, #34384a); }
.govx-plug { display: flex; flex-direction: column; gap: 2px; padding: 7px 9px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2, #2b2e3b); }
.govx-plug-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.govx-plug-name { font-family: ui-monospace, monospace; font-size: 12px; font-weight: 600; }
.govx-steps { margin: 0; padding-left: 18px; font-size: 12px; color: var(--dsw-alias-label-secondary, #b9c0cd); }
.govx-coop { display: flex; flex-direction: column; gap: 3px; padding: 9px 10px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2, #2b2e3b); }
.govx-coop-title { font-weight: 600; font-size: 12px; }
.govx-kv { display: grid; grid-template-columns: 76px minmax(0, 1fr); gap: 3px 8px; font-size: 12px; }
.govx-kv dt { color: var(--dsw-alias-label-tertiary, #9aa3b2); }
.govx-kv dd { margin: 0; color: var(--dsw-alias-label-secondary, #b9c0cd); word-break: break-word; }
.govx-lanes { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 0; }
.govx-lane { min-width: 0; padding: 8px 10px; border-radius: 8px; background: var(--dsw-alias-bg-layer-3, #22242f); }
.govx-lane dt { font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-tertiary, #9aa3b2); }
.govx-lane dd { margin: 2px 0 0; font-size: 12px; color: var(--dsw-alias-label-secondary, #b9c0cd); word-break: break-word; }
.govx-lane[data-cost=true] { box-shadow: inset 3px 0 0 var(--dsw-alias-state-business-primary, #4a7dff); }
.govx-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding-top: 8px; border-top: 1px solid var(--dsw-alias-border-l2, #34384a); }
.govx-review { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; padding: 8px 10px; border-radius: 8px; background: var(--dsw-alias-bg-layer-3, #22242f); border: 1px solid var(--dsw-alias-state-warning-primary, #c9822f); }
.govx-review .govx-hint { flex: 1; min-width: 180px; color: var(--dsw-alias-label-secondary, #b9c0cd); }
.govx-banner { display: flex; flex-direction: column; gap: 10px; padding: 14px 16px; border-radius: 8px; border: 1px solid var(--dsw-alias-state-warning-primary, #c9822f); background: rgba(201,130,47,.10); box-shadow: inset 3px 0 0 var(--dsw-alias-state-warning-primary, #c9822f); }
.govx-banner-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.govx-banner-title { font-size: 15px; font-weight: 600; color: var(--dsw-alias-state-warning-primary, #c9822f); }
.govx-banner-list { display: flex; flex-direction: column; gap: 6px; }
.govx-banner-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 7px 10px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2, #2b2e3b); }
.govx-banner-row .govx-gate-hash { margin-left: auto; }
.govx-marks { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.govx-mark { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; min-width: 0; padding: 8px 10px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2, #2b2e3b); }
.govx-mark .govx-pill { white-space: normal; }
.govx-side-label { font-size: 11px; font-weight: 600; letter-spacing: .04em; color: var(--dsw-alias-label-tertiary, #9aa3b2); }
.govx-fp { display: flex; flex-wrap: wrap; gap: 6px; }
.govx-fp-item { font-size: 11px; padding: 2px 7px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2, #2b2e3b); border: 1px solid var(--dsw-alias-border-l2, #34384a); }
.govx-topo { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; margin-top: 8px; }
.govx-topo-node { display: flex; flex-direction: column; gap: 4px; padding: 10px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2, #2b2e3b); border: 1px solid var(--dsw-alias-border-l2, #34384a); }
.govx-topo-num { font-size: 11px; font-weight: 700; color: var(--dsw-alias-state-business-primary, #4a7dff); }
.govx-topo-title { font-size: 13px; font-weight: 600; }
.govx-topo-sub { font-size: 11px; color: var(--dsw-alias-label-tertiary, #9aa3b2); }
.govx-topo-flow { font-size: 11px; color: var(--dsw-alias-state-success-primary, #3fa86a); margin-top: 2px; }
.govx-pill[data-bad=true] { color: var(--dsw-alias-state-error-primary, #b4443f); border-color: currentColor; }
.govx-dot[data-bad=true] { background: var(--dsw-alias-state-error-primary, #b4443f); }
.govx-status { display: flex; flex-direction: column; align-items: stretch; gap: 8px; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l2, #34384a); border-radius: 8px; background: var(--dsw-alias-bg-layer-3, #22242f); }
.govx-status-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.govx-field { display: flex; flex-direction: column; gap: 3px; }
.govx-field-label { font-size: 12px; color: var(--dsw-alias-label-tertiary, #9aa3b2); }
.govx-textarea-s { min-height: 52px; }
.govx-details > summary { cursor: pointer; color: var(--dsw-alias-label-tertiary, #9aa3b2); font-size: 12px; }
.govx-details[open] > summary { margin-bottom: 6px; }
@media (max-width: 760px) {
  .govx-split { grid-template-columns: 1fr; }
  .govx-lead, .govx-lanes { grid-template-columns: 1fr; }
  .govx-marks { grid-template-columns: 1fr 1fr; }
}
`

      function ensureStyle() {
        if (typeof document === 'undefined') return
        if (document.querySelector('style[data-plugin-css="' + STYLE_ID + '"]')) return
        const tag = document.createElement('style')
        tag.dataset.plugin = 'dsh-governance'
        tag.dataset.pluginCss = STYLE_ID
        tag.textContent = CSS
        document.head.appendChild(tag)
      }

      // 返回 payload（即使 ok:false 也返回，供首次搭建/派发这类动作显示 steps 与部分结果）。
      async function callApiRaw(method, body) {
        const response = await fetch(ROUTE, {
          method,
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
          credentials: 'same-origin',
        })
        let payload = null
        try { payload = await response.json() } catch { payload = null }
        if (!payload) return { ok: false, message: 'HTTP ' + response.status }
        return payload
      }

      async function callApi(method, body) {
        const payload = await callApiRaw(method, body)
        if (!payload.ok) throw new Error(payload.message || '请求失败')
        return payload
      }

      function SidebarIcon() {
        return h('svg', {
          viewBox: '0 0 16 16', width: 16, height: 16, fill: 'none',
          stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round',
          'aria-hidden': 'true', focusable: 'false',
        },
        h('path', { d: 'M8 1.6 13 3.6v4.2c0 3-2.1 5.4-5 6.6-2.9-1.2-5-3.6-5-6.6V3.6z' }),
        h('path', { d: 'M5.6 7.9 7.3 9.6l3.1-3.2' }))
      }

      // 面板挂「外面」，宿主不会给 main 插槽传 workspaceId；唯一稳定可见的是路由里的工作区分段。
      const WS_STORE_KEY = 'dsh-governance.workspace'

      function readWorkspaceFromRoute() {
        try {
          const hash = window.location.hash || ''
          const m = /#\/workspace\/([^/]+)\//.exec(hash)
          if (m) return decodeURIComponent(m[1])
          const link = document.querySelector('a[href*="#/workspace/"][href*="/session/"]')
          if (link) {
            const m2 = /#\/workspace\/([^/]+)\//.exec(link.getAttribute('href') || '')
            if (m2) return decodeURIComponent(m2[1])
          }
        } catch {}
        return null
      }

      function readWorkspaceIdentity(props) {
        try {
          const fromProps = props && (props.workspaceId || (props.session && props.session.workspaceId))
          if (typeof fromProps === 'string' && fromProps !== '') return fromProps
        } catch {}
        let stored = null
        try { stored = window.localStorage.getItem(WS_STORE_KEY) } catch {}
        return readWorkspaceFromRoute() || stored || null
      }

      function editableArchObject(ga) {
        const src = ga && typeof ga === 'object' ? ga : {}
        let out
        try { out = JSON.parse(JSON.stringify(src)) } catch { out = {} }
        delete out.fingerprints
        delete out.present
        delete out.display
        return out
      }

      function formatWhen(iso) {
        if (!iso) return ''
        const d = new Date(iso)
        if (Number.isNaN(d.getTime())) return String(iso)
        const p = (n) => String(n).padStart(2, '0')
        return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes())
      }

      function PluginsField(props) {
        const [text, setText] = React.useState(props.initial || '')
        return h('input', {
          className: 'govx-input',
          value: text,
          placeholder: '插件名，顿号或逗号分隔',
          onChange: (e) => {
            const next = e.target.value
            setText(next)
            props.onCommit(next.split(/[、,，]/).map((s) => s.trim()).filter(Boolean))
          },
        })
      }

      function Panel(props) {
        const [state, setState] = React.useState({
          phase: 'loading', status: null, info: null, error: null, busy: false,
          last: null, selected: '', preset: '', newPath: '', newTitle: '',
          globalJson: '', globalDraft: null, globalDirty: false, globalJsonError: null, globalEpoch: 0, gateDraft: {},
          // D-39：新增一条「本区自定义闸门」的小表单（通用闸门是只读的，不在这里改）。
          newGate: { name: '', script: '', pass: '' },
          coopDiag: null, coopSnippetId: '', coopSnippet: '', applyPreview: null, installPreview: null,
          coopRefreshedAt: null,
          capability: null, capabilityError: null,
        })

        // D-39（用户 m02544）：识别规则 fingerprints 是内置只读的，不进可编辑 JSON。
        // 服务端 writeGlobalArch 也会强制回填，这里先把它从文本框里剔掉，避免「看着能改」。
        const workspaceId = React.useMemo(() => readWorkspaceIdentity(props), [])

        const load = React.useCallback(async (which, opts) => {
          // silent=true（动作后局部刷新）：不切 phase、不清空 info，保持 .govx-page 节点与原滚动位置，
          // 避免「点批准 → 组件早退成 loading 小页 → 滚动容器卸载重建 → scrollTop 归零跳回顶部」。
          const silent = Boolean(opts && opts.silent)
          setState((s) => (silent ? { ...s, error: null } : { ...s, phase: 'loading', error: null }))
          try {
            const status = await callApi('GET')
            const info = await callApi('POST', { action: 'arch', workspaceId: which || workspaceId || undefined })
            // 能力地图是只读附属能力、全机一份：和 arch 一起取，取不到只让它自己显示错误，不拖垮主面板。
            let capability = null
            let capabilityError = null
            try { capability = await callApi('POST', { action: 'capability-map' }) } catch (e) { capabilityError = e.message }
            const list = Array.isArray(info.workspaces) ? info.workspaces : []
            const chosen = which || workspaceId || (list[0] && list[0].title) || ''
            const draft = editableArchObject(info.globalArch || {})
            setState((s) => ({
              ...s, phase: 'ready', status, info, busy: false, last: null,
              capability, capabilityError,
              selected: s.selected || chosen,
              preset: s.preset || (Array.isArray(info.presets) && info.presets[0] ? info.presets[0].name : ''),
              globalJson: JSON.stringify(draft, null, 2),
              globalDraft: draft,
              globalDirty: false,
              globalJsonError: null,
              globalEpoch: (s.globalEpoch || 0) + 1,
              gateDraft: {},
              newGate: { name: '', script: '', pass: '' },
              coopDiag: null,
            }))
          } catch (error) {
            setState((s) => (silent
              ? { ...s, busy: false, error: error.message }
              : { ...s, phase: 'error', status: null, info: null, error: error.message, busy: false }))
          }
        }, [workspaceId])

        React.useEffect(() => { load() }, [load])

        // 选节点：GLOBAL_NODE 是「全局配合」，其余是工作区标题。
        const select = React.useCallback((node) => {
          if (node !== GLOBAL_NODE) {
            try { window.localStorage.setItem(WS_STORE_KEY, node) } catch {}
          }
          setState((s) => ({ ...s, selected: node, busy: true, last: null, error: null }))
          const wsId = node === GLOBAL_NODE ? undefined : node
          callApi('POST', { action: 'arch', workspaceId: wsId }).then(
            (info) => setState((s) => {
              const draft = editableArchObject(info.globalArch)
              return {
                ...s, info, busy: false,
                globalJson: JSON.stringify(draft, null, 2),
                globalDraft: draft,
                globalDirty: false,
                globalJsonError: null,
                globalEpoch: (s.globalEpoch || 0) + 1,
                gateDraft: {},
                newGate: { name: '', script: '', pass: '' },
                coopDiag: null,
              }
            }),
            (error) => setState((s) => ({ ...s, busy: false, error: error.message })),
          )
        }, [])

        const setPreset = React.useCallback((name) => setState((s) => ({ ...s, preset: name })), [])

        const applyArch = React.useCallback(async () => {
          if (!state.selected || !state.preset) return
          setState((s) => ({ ...s, busy: true, error: null, last: null }))
          const result = await callApiRaw('POST', {
            action: 'arch-apply', workspaceId: state.selected, preset: state.preset,
          })
          setState((s) => ({ ...s, busy: false, last: result }))
          await load(state.selected, { silent: true })
          setState((s) => ({ ...s, last: result }))
        }, [state.selected, state.preset, load])

        const dispatchArch = React.useCallback(async () => {
          if (!state.selected || !state.preset) return
          setState((s) => ({ ...s, busy: true, error: null, last: null }))
          const result = await callApiRaw('POST', {
            action: 'arch-dispatch', workspaceId: state.selected, preset: state.preset,
          })
          setState((s) => ({ ...s, busy: false, last: result }))
        }, [state.selected, state.preset])

        const createWs = React.useCallback(async () => {
          if (!state.newPath) return
          setState((s) => ({ ...s, busy: true, error: null, last: null }))
          const result = await callApiRaw('POST', {
            action: 'arch-new', path: state.newPath, title: state.newTitle,
          })
          setState((s) => ({ ...s, busy: false, last: result, newPath: '', newTitle: '' }))
          if (result.ok) await load(result.title || undefined, { silent: true })
        }, [state.newPath, state.newTitle, load])

        const runGate = React.useCallback(async (gate) => {
          if (!state.selected) return
          setState((s) => ({ ...s, busy: true, last: null, error: null }))
          const payload = await callApiRaw('POST', {
            action: 'gate', gate: 'gate', args: [gate], workspaceId: state.selected,
          })
          setState((s) => ({ ...s, busy: false, last: payload }))
          await load(state.selected, { silent: true })
          setState((s) => ({ ...s, last: payload }))
        }, [state.selected, load])

        const approveGate = React.useCallback(async (name) => {
          if (!state.selected || !name) return
          setState((s) => ({ ...s, busy: true, last: null, error: null }))
          const result = await callApiRaw('POST', {
            action: 'gate-approve', workspaceId: state.selected, gate: name, confirm: true,
          })
          setState((s) => ({ ...s, busy: false, last: result }))
          await load(state.selected, { silent: true })
          setState((s) => ({ ...s, last: result }))
        }, [state.selected, load])

        // ------------------------------------------------ 全局说明：分段文字是主入口，JSON 只是高级入口
        const patchDraft = React.useCallback((fn) => {
          setState((s) => {
            const base = s.globalDraft && typeof s.globalDraft === 'object' ? s.globalDraft : {}
            let next
            try { next = fn(JSON.parse(JSON.stringify(base))) } catch { next = fn({}) }
            return {
              ...s,
              globalDraft: next,
              globalJson: JSON.stringify(next, null, 2),
              globalDirty: true,
              globalJsonError: null,
            }
          })
        }, [])

        const editGlobalJson = React.useCallback((text) => {
          setState((s) => {
            let draft = s.globalDraft
            let err = null
            let epoch = s.globalEpoch || 0
            try {
              const parsed = JSON.parse(text)
              if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('必须是 JSON 对象')
              draft = editableArchObject(parsed)
              epoch += 1
            } catch (e) {
              err = e.message
            }
            return {
              ...s,
              globalJson: text,
              globalDirty: true,
              globalDraft: draft,
              globalJsonError: err,
              globalEpoch: epoch,
            }
          })
        }, [])

        const saveGlobal = React.useCallback(async () => {
          let content
          try { content = JSON.parse(state.globalJson) } catch (e) {
            setState((s) => ({ ...s, last: { ok: false, message: 'JSON 解析失败：' + e.message } }))
            return
          }
          setState((s) => ({ ...s, busy: true, error: null, last: null }))
          // fingerprints 不在可编辑 JSON 里；服务端 writeGlobalArch 也会强制回填内置值，
          // 所以这里不补、也不带客户端自造的识别规则。
          const result = await callApiRaw('POST', { action: 'global-set', content })
          setState((s) => ({ ...s, busy: false, last: result, globalDirty: result.ok !== true }))
          if (result.ok) await load(state.selected, { silent: true })
        }, [state.globalJson, state.selected, load])

        // ------------------------------------------------ 闸门验收通过条件：编辑 + 保存
        const editGate = React.useCallback((name, field, value) => {
          setState((s) => ({
            ...s,
            gateDraft: { ...s.gateDraft, [name]: { ...(s.gateDraft[name] || {}), [field]: value } },
          }))
        }, [])

        const saveGate = React.useCallback(async (gate) => {
          const list = state.info && Array.isArray(state.info.workspaces) ? state.info.workspaces : []
          const row = list.find((w) => w.title === state.selected || w.id === state.selected)
          if (row && row.arch && row.arch.locked === true) {
            setState((s) => ({
              ...s,
              last: { ok: false, written: false, locked: true, message: '架构已锁定，不能从面板改自定义闸门。这次没有写盘。' },
            }))
            return
          }
          const draft = state.gateDraft[gate.name] || {}
          const pass = draft.pass !== undefined ? draft.pass : (gate.pass || '')
          const body = {
            action: 'gate-set', workspaceId: state.selected,
            gate: { name: gate.name, script: gate.script, pass, why: gate.why || '' },
          }
          setState((s) => ({ ...s, busy: true, error: null, last: null }))
          const result = await callApiRaw('POST', body)
          setState((s) => ({ ...s, busy: false, last: result }))
          if (result.ok) await load(state.selected, { silent: true })
        }, [state.gateDraft, state.info, state.selected, load])

        const editNewGate = React.useCallback((field, value) => {
          setState((s) => ({ ...s, newGate: { ...s.newGate, [field]: value } }))
        }, [])

        // D-39：本区自定义闸门新增。只有「自定义」那一栏能写；通用闸门（与根目录总表一致）
        // 只读，不经过这个入口。
        const refreshCoop = React.useCallback(async () => {
          setState((s) => ({ ...s, busy: true, error: null }))
          const result = await callApiRaw('POST', { action: 'stitch-diagnose' })
          const ok = result && result.ok === true
          setState((s) => ({
            ...s,
            busy: false,
            coopDiag: ok ? result : s.coopDiag,
            coopRefreshedAt: ok ? Date.now() : s.coopRefreshedAt,
            error: ok ? null : ((result && result.message) || '配合状态没读到'),
          }))
        }, [])

        const previewApply = React.useCallback(async (pluginId) => {
          setState((s) => ({ ...s, busy: true, error: null }))
          const result = await callApiRaw('POST', { action: 'stitch-apply-preview', pluginId })
          setState((s) => ({
            ...s,
            busy: false,
            applyPreview: result && result.ok === true ? result : null,
            error: result && result.ok === true ? null : ((result && result.message) || '预览没读到'),
          }))
        }, [])

        const confirmApply = React.useCallback(async () => {
          const pluginId = state.applyPreview && state.applyPreview.pluginId
          if (!pluginId) return
          setState((s) => ({ ...s, busy: true, error: null }))
          const result = await callApiRaw('POST', { action: 'stitch-apply', pluginId, confirm: true })
          let coopDiag = null
          if (result && result.ok === true) {
            const diag = await callApiRaw('POST', { action: 'stitch-diagnose' })
            if (diag && diag.ok === true) coopDiag = diag
          }
          setState((s) => ({
            ...s,
            busy: false,
            applyPreview: null,
            coopDiag: coopDiag || s.coopDiag,
            last: result,
            error: result && result.ok === true ? null : ((result && result.message) || '没有写入'),
          }))
        }, [state.applyPreview])

        const cancelApply = React.useCallback(() => {
          setState((s) => ({ ...s, applyPreview: null }))
        }, [])

        const previewInstall = React.useCallback(async (pluginIds) => {
          setState((s) => ({ ...s, busy: true, error: null }))
          const result = await callApiRaw('POST', { action: 'stitch-install-preview', pluginIds })
          setState((s) => ({
            ...s,
            busy: false,
            installPreview: result && result.ok === true ? result : null,
            error: result && result.ok === true ? null : ((result && result.message) || '安装预览没读到'),
          }))
        }, [])

        const confirmInstall = React.useCallback(async () => {
          const items = state.installPreview && Array.isArray(state.installPreview.items) ? state.installPreview.items : []
          const pluginIds = items.filter((item) => item && item.installable === true).map((item) => item.id)
          if (pluginIds.length === 0) return
          setState((s) => ({ ...s, busy: true, error: null }))
          const result = await callApiRaw('POST', { action: 'stitch-install', pluginIds, confirm: true })
          let coopDiag = null
          if (result && result.diagnose && result.diagnose.ok === true) coopDiag = result.diagnose
          else {
            const diag = await callApiRaw('POST', { action: 'stitch-diagnose' })
            if (diag && diag.ok === true) coopDiag = diag
          }
          setState((s) => ({
            ...s,
            busy: false,
            installPreview: null,
            coopDiag: coopDiag || s.coopDiag,
            last: result,
            error: result && result.ok === true ? null : ((result && result.message) || '没有装上'),
          }))
        }, [state.installPreview])

        const cancelInstall = React.useCallback(() => {
          setState((s) => ({ ...s, installPreview: null }))
        }, [])

        const showSnippet = React.useCallback(async (pluginId) => {
          setState((s) => ({ ...s, busy: true, error: null }))
          const result = await callApiRaw('POST', { action: 'stitch-snippet', pluginId })
          setState((s) => ({
            ...s,
            busy: false,
            coopSnippetId: pluginId,
            coopSnippet: result && result.ok === true ? (result.snippet || '') : '',
            error: result && result.ok === true ? null : ((result && result.message) || '片段没读到'),
          }))
        }, [])

        const addCustomGate = React.useCallback(async () => {
          const g = state.newGate
          if (!g.name || !g.script) return
          const list = state.info && Array.isArray(state.info.workspaces) ? state.info.workspaces : []
          const row = list.find((w) => w.title === state.selected || w.id === state.selected)
          if (row && row.arch && row.arch.locked === true) {
            setState((s) => ({
              ...s,
              last: { ok: false, written: false, locked: true, message: '架构已锁定，不能从面板改自定义闸门。这次没有写盘。' },
            }))
            return
          }
          setState((s) => ({ ...s, busy: true, error: null, last: null }))
          const result = await callApiRaw('POST', {
            action: 'gate-set', workspaceId: state.selected,
            gate: { name: g.name, script: g.script, pass: g.pass || '' },
          })
          setState((s) => ({
            ...s, busy: false, last: result,
            newGate: result.ok ? { name: '', script: '', pass: '' } : s.newGate,
          }))
          if (result.ok) await load(state.selected, { silent: true })
        }, [state.info, state.newGate, state.selected, load])

        if (state.phase === 'loading') {
          return h('div', { className: 'govx-page' },
            h('p', { className: 'govx-hint' }, '正在读取治理环…'))
        }
        if (state.phase === 'error') {
          return h('div', { className: 'govx-page' },
            h('div', { className: 'govx-err' }, '读取失败：' + state.error),
            h('div', { className: 'govx-row' },
              h('button', { className: 'govx-btn', onClick: () => load() }, '重试')))
        }

        const status = state.status || {}
        const info = state.info || {}
        const shared = Array.isArray(info.shared) ? info.shared : []
        const plugins = info.plugins || {}
        const presets = Array.isArray(info.presets) ? info.presets : []
        const workspaces = Array.isArray(info.workspaces) ? info.workspaces : []
        const gateInfo = info.gateInfo || {}
        const gates = Array.isArray(gateInfo.gates) ? gateInfo.gates : []
        const pending = Array.isArray(gateInfo.pending) ? gateInfo.pending : []
        const approved = gateInfo.approved || {}
        const effectiveGates = Array.isArray(info.effectiveGates) ? info.effectiveGates : []
        const ga = info.globalArch || {}
        const coop = Array.isArray(ga.cooperation) ? ga.cooperation : []
        const gatePasses = ga.gatePasses || {}
        const fingerprints = Array.isArray(ga.fingerprints) ? ga.fingerprints : []
        // D-39：通用闸门（根目录总表，与项目一致）/ 全局注入 / 目录指纹规则。
        const commonGates = Array.isArray(info.commonGates) ? info.commonGates : []
        const injections = info.injections || {}
        const fp = info.fingerprint || null
        // D-39：生效闸门按来源分两组——source==='project' 是本区自定义（可编辑），
        // 其余（default/global/preset）是通用闸门（只读，与根目录总表一致）。
        const customGates = effectiveGates.filter((g) => g.source === 'project')
        const inheritedGates = effectiveGates.filter((g) => g.source !== 'project')
        const last = state.last
        const selected = state.selected || ''
        const isGlobal = selected === GLOBAL_NODE
        const chosen = workspaces.find((w) => w.title === selected || w.id === selected) || null
        const preset = presets.find((p) => p.name === state.preset) || presets[0] || null
        const presetName = preset ? preset.name : ''

        // 阶段徽标（2026-12-13 S0–S3）：stage/label 来自 lib/lifecycle.js 的派生事实，
        // 后端 archInfo 挂在 workspaces[].arch 上。旧 fallback 对象可能没有 stage，容错显示 '—'。
        // 必须声明在 archCard（下方）之前：archCard 的徽标也用 stageText，晚声明会撞 const TDZ。
        const archStage = chosen && chosen.arch ? (chosen.arch.stage || '') : ''
        const archLabel = chosen && chosen.arch ? (chosen.arch.label || '') : ''
        const stageText = archStage ? (archStage + (archLabel ? ' ' + archLabel : '')) : '—'
        const stageBadge = (extra) => h('span', {
          className: 'govx-pill', 'data-on': String(Boolean(chosen && chosen.arch && chosen.arch.locked)),
        }, stageText + (extra ? ' · ' + extra : ''))

        // -------------------------------------------------------------- 左列
        const globalNode = h('button', {
          className: 'govx-ws', 'data-active': String(isGlobal),
          onClick: () => select(GLOBAL_NODE),
        },
        h('span', { className: 'govx-ws-name' }, '全局配合（本机一份）'),
        h('span', { className: 'govx-ws-meta' },
          h('span', { className: 'govx-dot', 'data-ok': true }),
          h('span', null, '本机一份 · 可调')))

        const wsColumn = h('aside', { className: 'govx-wslist' },
          h('div', { className: 'govx-label govx-side-label', style: { padding: '2px 9px 6px' } }, '配合与工作区'),
          globalNode,
          h('div', { className: 'govx-label govx-side-label', style: { padding: '8px 9px 6px' } },
            '工作区（' + workspaces.length + '）'),
          workspaces.map((w) => {
            const method = w.present === false
              ? '目录不在了'
              : (w.methodLabel ? w.methodLabel : (w.scheme ? '自有方案' : '未定方法'))
            return h('button', {
              key: w.id, className: 'govx-ws',
              'data-active': String(!isGlobal && w.title === selected),
              disabled: w.present === false,
              onClick: () => select(w.title),
            },
            h('span', { className: 'govx-ws-name' }, w.title),
            h('span', { className: 'govx-ws-meta' }, method))
          }),
          h('div', { className: 'govx-new' },
            h('div', { className: 'govx-label' }, '新建工作区'),
            h('p', { className: 'govx-hint' }, '填家目录内已存在的目录；建好后选预设做首次搭建。'),
            h('input', {
              className: 'govx-input', placeholder: '绝对路径，如 ~/notes',
              value: state.newPath,
              onChange: (e) => setState((s) => ({ ...s, newPath: e.target.value })),
            }),
            h('input', {
              className: 'govx-input', placeholder: '名称（可留空，用目录名）',
              value: state.newTitle,
              onChange: (e) => setState((s) => ({ ...s, newTitle: e.target.value })),
            }),
            h('button', {
              className: 'govx-btn', disabled: state.busy || !state.newPath, onClick: createWs,
            }, state.busy ? '处理中…' : '注册工作区')))

        // ------------------------------------------- 共享设施（只读）
        const sharedCard = h('section', { className: 'govx-card' },
          h('div', { className: 'govx-row' },
            h('div', null,
              h('div', { className: 'govx-label' }, '共享设施（全项目一份，只读）'),
              h('p', { className: 'govx-hint' }, '本机一份，只显示在不在位。'),
              h('details', { className: 'govx-details' },
                h('summary', null, '为什么没有按区开关'),
                h('p', { className: 'govx-hint' },
                  '记忆体、Wiki 规则、验证 CLI、看板、联网检索不按工作区隔离，各区改不了。'))),
            h('span', { className: 'govx-pill', 'data-on': String(shared.every((x) => x.ok === true)) },
              shared.filter((x) => x.ok === true).length + '/' + shared.length + ' 在位')),
          h('div', { className: 'govx-gates' },
            shared.map((item) => h('div', { className: 'govx-cap', key: item.id },
              h('div', { className: 'govx-cap-head' },
                h('span', { className: 'govx-pill', 'data-on': String(item.ok === true) },
                  item.ok === true ? '在位' : '缺失'),
                h('span', { className: 'govx-cap-title' }, item.label)),
              h('p', { className: 'govx-hint' }, item.hint),
              h('p', { className: 'govx-hint' }, item.detail || '—')))))

        // ------------------------------------------- 工作流插件（只读）
        const wfPlugins = Array.isArray(plugins.workflowPlugins) ? plugins.workflowPlugins : []
        const others = Array.isArray(plugins.others) ? plugins.others : []
        const disabled = Array.isArray(plugins.disabled) ? plugins.disabled : []
        const patched = Array.isArray(plugins.patched) ? plugins.patched : []
        const config = Array.isArray(plugins.config) ? plugins.config : []
        const plugRow = (p) => h('div', { className: 'govx-plug', key: p.name },
          h('div', { className: 'govx-plug-head' },
            h('span', { className: 'govx-plug-name' }, p.name),
            h('span', { className: 'govx-hint' }, p.version || ''),
            p.role ? h('span', { className: 'govx-src' }, p.role) : null,
            p.adjust && p.adjust !== '原样'
              ? h('span', { className: 'govx-pill', 'data-warn': String(p.disabled === true), 'data-on': String(p.disabled !== true) }, p.adjust)
              : null,
            p.disabled === true ? h('span', { className: 'govx-pill', 'data-warn': true }, '已停用') : null),
          p.note ? h('p', { className: 'govx-hint' }, p.note) : null)
        const pluginCard = h('section', { className: 'govx-card' },
          h('div', { className: 'govx-row' },
            h('div', null,
              h('div', { className: 'govx-label' }, '工作流相关插件（进程级共享，只读）'),
              h('p', { className: 'govx-hint' }, '三方插件进程级共享，不能按区启用。'),
              h('details', { className: 'govx-details' },
                h('summary', null, '这列在看什么'),
                h('p', { className: 'govx-hint' }, '启用了哪些、被调成什么样、配置由谁写。各区改不了这份名单。'))),
            h('span', { className: 'govx-pill', 'data-on': String(plugins.perWorkspace === false) },
              plugins.perWorkspace === false ? '不能按区启用' : '按区启用')),
          h('div', { className: 'govx-cap' }, h('p', { className: 'govx-hint' }, plugins.perWorkspaceWhy || '—')),
          h('div', { className: 'govx-label' }, '已启用（' + wfPlugins.length + ' 个工作流相关，共 ' + (plugins.total || 0) + ' 个依赖）'),
          wfPlugins.map(plugRow),
          others.length > 0
            ? h('details', null,
              h('summary', { className: 'govx-hint', style: { cursor: 'pointer' } }, '其余 ' + others.length + ' 个依赖（非工作流相关）'),
              others.map(plugRow))
            : null,
          (disabled.length > 0 || patched.length > 0)
            ? h('div', { className: 'govx-cap' },
              h('div', { className: 'govx-cap-head' }, h('span', { className: 'govx-cap-title' }, '被调整过的地方')),
              disabled.length > 0 ? h('p', { className: 'govx-hint' }, 'patch 停用 ' + disabled.length + ' 行：' + disabled.map((d) => d.name || d.id).join('、')) : null,
              patched.length > 0 ? h('p', { className: 'govx-hint' }, '站点补丁 ' + patched.length + ' 处：' + patched.map((p) => p.pkg).join('、')) : null)
            : null,
          h('div', { className: 'govx-cap' },
            h('div', { className: 'govx-cap-head' }, h('span', { className: 'govx-cap-title' }, '配置由谁确定')),
            config.map((c, i) => h('p', { className: 'govx-hint', key: i },
              h('code', null, c.file),
              ' — ' + c.role + '（' + c.by + '）'))))

        // ------------------------------------------- 全局说明：定位 / 联动 / 验收说明可编辑，JSON 是高级入口
        const draft = state.globalDraft && typeof state.globalDraft === 'object' ? state.globalDraft : {}
        const draftCoop = Array.isArray(draft.cooperation) ? draft.cooperation : coop
        const draftPasses = draft.gatePasses && typeof draft.gatePasses === 'object' && !Array.isArray(draft.gatePasses)
          ? draft.gatePasses
          : gatePasses
        const draftStitch = typeof draft.stitch === 'string' ? draft.stitch : (ga.stitch || '')
        const draftNote = typeof draft.note === 'string' ? draft.note : (ga.note || '')
        const patchCoop = (index, field, value) => {
          patchDraft((d) => {
            const list = Array.isArray(d.cooperation) ? d.cooperation.slice() : []
            const item = { ...(list[index] || {}) }
            item[field] = value
            list[index] = item
            return { ...d, cooperation: list }
          })
        }
        const textField = (label, value, onChange, short) => h('label', { className: 'govx-field' },
          h('span', { className: 'govx-field-label' }, label),
          h('textarea', {
            className: short ? 'govx-textarea govx-textarea-s' : 'govx-textarea',
            value: value || '',
            spellCheck: false,
            onChange: (e) => onChange(e.target.value),
          }))

        const globalCard = h('section', { className: 'govx-card', 'data-accent': isGlobal },
          h('div', { className: 'govx-row' },
            h('div', null,
              h('div', { className: 'govx-label' }, '全局说明（本机一份，可调）'),
              h('p', { className: 'govx-hint' },
                '上面那张「插件配合」才是在管配合。这里的说明不会去改别的插件。要写入推荐配置，用那张卡里的确认。这里不改判定。'
                + (ga.display ? (' 文件：' + ga.display) : ''))),
            h('span', { className: 'govx-pill', 'data-on': String(ga.present === true) },
              ga.present === true ? '已保存' : '内置默认')),
          h('div', { className: 'govx-label' }, '定位'),
          textField('这个插件做什么', draftStitch, (value) => patchDraft((d) => ({ ...d, stitch: value })), false),
          textField('给所有区看的一句说明', draftNote, (value) => patchDraft((d) => ({ ...d, note: value })), true),
          h('div', { className: 'govx-row' },
            h('div', { className: 'govx-label' }, '插件联动（' + draftCoop.length + '）'),
            h('button', {
              className: 'govx-btn',
              onClick: () => patchDraft((d) => {
                const list = Array.isArray(d.cooperation) ? d.cooperation.slice() : []
                list.push({ id: 'c' + Date.now(), title: '', plugins: [], config: '', effect: '', gap: '', stitch: '' })
                return { ...d, cooperation: list }
              }),
            }, '新增一条')),
          h('p', { className: 'govx-hint' }, '插件升级后某条缺口补上了，就改掉或删掉。'),
          h('div', { className: 'govx-gates' }, draftCoop.map((c, i) => h('div', { className: 'govx-cap', key: (c && c.id) || i },
            h('div', { className: 'govx-row' },
              h('input', {
                className: 'govx-input',
                value: (c && c.title) || '',
                placeholder: '这条联动叫什么',
                onChange: (e) => patchCoop(i, 'title', e.target.value),
              }),
              h('button', {
                className: 'govx-btn',
                onClick: () => patchDraft((d) => {
                  const list = Array.isArray(d.cooperation) ? d.cooperation.slice() : []
                  list.splice(i, 1)
                  return { ...d, cooperation: list }
                }),
              }, '删除')),
            h('label', { className: 'govx-field' },
              h('span', { className: 'govx-field-label' }, '插件'),
              h(PluginsField, {
                key: state.globalEpoch + '-' + i + '-' + ((c && c.id) || ''),
                initial: Array.isArray(c && c.plugins) ? c.plugins.join('、') : '',
                onCommit: (parts) => patchCoop(i, 'plugins', parts),
              })),
            textField('配置', c && c.config, (value) => patchCoop(i, 'config', value), true),
            textField('效果', c && c.effect, (value) => patchCoop(i, 'effect', value), true),
            textField('还差', c && c.gap, (value) => patchCoop(i, 'gap', value), true),
            textField('缝合', c && c.stitch, (value) => patchCoop(i, 'stitch', value), true)))),
          h('div', { className: 'govx-label' }, '验收说明'),
          h('p', { className: 'govx-hint' }, '给人看的通过条件。各区闸门卡里还能再写本区的一句。'),
          Object.keys(draftPasses).length === 0
            ? h('p', { className: 'govx-hint' }, '还没有验收说明。')
            : h('div', { className: 'govx-gates' }, Object.entries(draftPasses).map(([k, v]) =>
              h('div', { className: 'govx-cap', key: k },
                h('div', { className: 'govx-row' },
                  h('code', { className: 'govx-gate-name' }, k),
                  h('button', {
                    className: 'govx-btn',
                    onClick: () => patchDraft((d) => {
                      const prev = d.gatePasses && typeof d.gatePasses === 'object' && !Array.isArray(d.gatePasses) ? { ...d.gatePasses } : {}
                      delete prev[k]
                      return { ...d, gatePasses: prev }
                    }),
                  }, '删除')),
                h('textarea', {
                  className: 'govx-textarea govx-textarea-s',
                  value: typeof v === 'string' ? v : '',
                  spellCheck: false,
                  onChange: (e) => patchDraft((d) => {
                    const prev = d.gatePasses && typeof d.gatePasses === 'object' && !Array.isArray(d.gatePasses) ? { ...d.gatePasses } : {}
                    prev[k] = e.target.value
                    return { ...d, gatePasses: prev }
                  }),
                })))),
          h('div', { className: 'govx-row' },
            h('input', {
              className: 'govx-input',
              placeholder: '新的闸门名，如 my-check',
              value: state.newPassKey || '',
              onChange: (e) => setState((s) => ({ ...s, newPassKey: e.target.value })),
            }),
            h('button', {
              className: 'govx-btn',
              disabled: !(state.newPassKey || '').trim(),
              onClick: () => {
                const key = (state.newPassKey || '').trim()
                if (!key) return
                patchDraft((d) => {
                  const prev = d.gatePasses && typeof d.gatePasses === 'object' && !Array.isArray(d.gatePasses) ? { ...d.gatePasses } : {}
                  if (!Object.prototype.hasOwnProperty.call(prev, key)) prev[key] = ''
                  return { ...d, gatePasses: prev }
                })
                setState((s) => ({ ...s, newPassKey: '' }))
              },
            }, '添加验收说明')),
          h('details', { className: 'govx-details' },
            h('summary', null, '高级：自由 JSON'),
            h('p', { className: 'govx-hint' }, '识别规则不在这段 JSON 里。保存后重新读取。'),
            state.globalJsonError ? h('div', { className: 'govx-err' }, 'JSON 解析失败：' + state.globalJsonError) : null,
            h('textarea', {
              className: 'govx-textarea govx-textarea-code', value: state.globalJson, spellCheck: false,
              onChange: (e) => editGlobalJson(e.target.value),
            })),
          h('div', { className: 'govx-row' },
            h('button', {
              className: 'govx-btn', 'data-primary': true,
              disabled: state.busy || !state.globalDirty || !!state.globalJsonError, onClick: saveGlobal,
            }, state.busy ? '保存中…' : '保存全局说明'),
            state.globalDirty ? h('span', { className: 'govx-pill', 'data-warn': true }, '未保存') : null))

        // ------------------------------------------- 识别规则（内置只读，人类可读）
        // D-39（m02544）：「知识库架构识别的，就不让改了，只让能看，格式是适合人类阅读的」。
        // 这里把内置规则渲染成散文式清单，不给任何输入框/保存按钮。
        const rulesCard = h('section', { className: 'govx-card' },
          h('div', { className: 'govx-row' },
            h('div', null,
              h('div', { className: 'govx-label' }, '知识库架构识别规则（内置只读）'),
              h('p', { className: 'govx-hint' }, '按目录分级识别方法，只读，不改写声明。'),
              h('details', { className: 'govx-details' },
                h('summary', null, '为什么不能改识别条件'),
                h('p', { className: 'govx-hint' },
                  '规则随本仓知识库架构内置。改条件不会让声明变掉，所以这里只让看。'))),
            h('span', { className: 'govx-pill', 'data-on': 'true' }, '只读')),
          fingerprints.length === 0
            ? h('p', { className: 'govx-hint' }, '—')
            : h('div', { className: 'govx-gates' }, fingerprints.map((r) =>
              h('div', { className: 'govx-cap', key: r.method },
                h('div', { className: 'govx-cap-head' },
                  h('span', { className: 'govx-cap-title' }, r.label || r.method),
                  r.minHits ? h('span', { className: 'govx-src' }, '至少 ' + r.minHits + ' 处目录') : null),
                h('p', { className: 'govx-hint' }, '认这些目录名：' + (r.dirs || []).join('、')),
                (r.files && r.files.length) || (r.exts && r.exts.length)
                  ? h('p', { className: 'govx-hint' },
                    '辅助文件：' + (r.files || []).join('、')
                    + ((r.exts || []).length ? ' · 后缀：' + r.exts.join('、') : ''))
                  : null,
                r.note ? h('p', { className: 'govx-hint' }, r.note) : null))))

        // ------------------------------------------- 全局注入：AGENTS.md / skills（只读）
        // D-39（m02544）：「也可以展示 agents.md 和 skills 的。这里的调整，都能影响实际的项目。」
        const globalAgents = injections.globalAgents || {}
        const skills = Array.isArray(injections.skills) ? injections.skills : []
        const wsAgents = Array.isArray(injections.workspaces) ? injections.workspaces : []
        const audit = injections.audit || {}
        const repeated = Array.isArray(audit.repeated) ? audit.repeated : []
        const auditVerdict = audit.verdict === 'yes' || audit.verdict === 'possible' ? audit.verdict : 'no'
        const auditPartial = Number.isInteger(audit.partial) && audit.partial > 0 ? audit.partial : 0
        const budgetLevel = audit.budget && audit.budget.level ? audit.budget.level : 'light'
        const budgetLabel = { light: '轻量', medium: '中等', heavy: '偏重' }[budgetLevel] || '轻量'
        const injectionsCard = h('section', { className: 'govx-card' },
          h('div', { className: 'govx-row' },
            h('div', null,
              h('div', { className: 'govx-label' }, '全局注入（AGENTS.md / skills，只读）'),
              h('p', { className: 'govx-hint' }, '每会话注入，调整会实际影响项目。'),
              injections.note
                ? h('details', { className: 'govx-details' },
                  h('summary', null, '注入说明'),
                  h('p', { className: 'govx-hint' }, injections.note))
                : null),
            h('span', { className: 'govx-pill', 'data-on': 'true' }, '只读')),
          // 重复注入审查 + 注入体量（只读，只标等级不报数字）
          h('div', { className: 'govx-sec' },
            h('p', { className: 'govx-kicker' }, '重复注入审查'),
            h('div', { className: 'govx-row' },
              h('span', {
                className: 'govx-pill',
                'data-warn': String(auditVerdict !== 'no'),
              }, auditVerdict === 'yes' ? '有重复主题'
                : (auditVerdict === 'possible' ? '可能有重复' : '未见重复')),
              h('span', { className: 'govx-pill' }, '注入体量：' + budgetLabel)),
            repeated.length === 0
              ? h('p', { className: 'govx-hint' },
                auditVerdict === 'possible'
                  ? (auditPartial > 0
                    ? '有 ' + auditPartial + ' 个源只读到开头（超长），没读到的部分无法排除重复；只报等级，不报 Token 数。'
                    : '有注入源读不到，无法排除重复；只报等级，不报 Token 数。')
                  : '各注入源没有命中重复主题。只报等级，不报 Token 数。')
              : h('div', { className: 'govx-gates' },
                auditPartial > 0
                  ? h('p', { className: 'govx-hint' },
                    '另有 ' + auditPartial + ' 个源只读到开头，可能还有未读到的重复。')
                  : null,
                repeated.map((r) =>
                  h('div', { className: 'govx-cap', key: r.id },
                    h('div', { className: 'govx-cap-head' },
                      h('span', { className: 'govx-cap-title' }, r.label || r.id),
                      h('span', { className: 'govx-pill', 'data-warn': 'true' }, '重复')),
                    h('p', { className: 'govx-hint' }, '同时注入于：' + (r.sources || []).join('、')))))),
          h('div', { className: 'govx-cap' },
            h('div', { className: 'govx-cap-head' },
              h('span', { className: 'govx-cap-title' }, '全局 AGENTS.md'),
              h('span', { className: 'govx-pill', 'data-on': String(globalAgents.present === true) },
                globalAgents.present === true ? '在位' : '缺失')),
            h('p', { className: 'govx-hint' },
              h('code', null, globalAgents.path || '~/.dsh/AGENTS.md'),
              globalAgents.bytes ? '（' + globalAgents.bytes + ' 字节）' : ''),
            globalAgents.preview
              ? h('pre', { className: 'govx-pre', style: { maxHeight: '120px' } }, globalAgents.preview)
              : h('p', { className: 'govx-hint' }, globalAgents.note || '—')),
          h('div', { className: 'govx-label' }, '全局 skills（' + skills.length + ' 个）'),
          h('div', { className: 'govx-gates' }, skills.length === 0
            ? h('p', { className: 'govx-hint' }, '—')
            : skills.map((s) => h('div', { className: 'govx-cap', key: s.name },
              h('div', { className: 'govx-cap-head' },
                h('span', { className: 'govx-cap-title' }, s.name),
                h('code', { className: 'govx-hint' }, s.dir)),
              h('p', { className: 'govx-hint' }, s.description || '（无描述）')))),
          h('div', { className: 'govx-label' }, '各工作区自己的 AGENTS.md'),
          h('div', { className: 'govx-fp' }, wsAgents.map((w) =>
            h('span', {
              className: 'govx-fp-item', key: w.title,
              title: w.agents && w.agents.preview ? w.agents.preview : (w.agents && w.agents.note) || w.path || '',
            },
            w.title + '：' + (w.agents && w.agents.present ? '有' : '无')))))
        // 上下文缓存命中（只读，用户 m02234）：命中率塌陷要能在面板看见，不必翻 bili.log。
        // 只给百分比与等级，不报 Token 数/账单，也不参与判定。
        const cache = injections.cache || {}
        const cacheGrade = ['healthy', 'degraded', 'broken'].includes(cache.grade) ? cache.grade : 'unknown'
        const cacheLabel = { healthy: '命中良好', degraded: '命中偏低', broken: '命中塌陷', unknown: '无数据' }[cacheGrade]
        const cacheCard = h('section', { className: 'govx-card' },
          h('div', { className: 'govx-row' },
            h('div', null,
              h('div', { className: 'govx-label' }, '上下文缓存命中（只读）'),
              h('p', { className: 'govx-hint' }, '最近若干次请求的命中率，取 bili 日志尾部；不参与任何判定。')),
            h('span', {
              className: 'govx-pill',
              'data-on': String(cacheGrade === 'healthy'),
              'data-warn': String(cacheGrade === 'broken' || cacheGrade === 'degraded'),
            }, cacheLabel)),
          Number.isInteger(cache.avgHit)
            ? h('div', { className: 'govx-row' },
              h('span', { className: 'govx-pill' }, '样本 ' + cache.samples + ' 次'
                + (Number.isInteger(cache.coldStarts) && cache.coldStarts > 0
                  ? '（含 ' + cache.coldStarts + ' 次冷启动，已剔除）' : '')),
              h('span', { className: 'govx-pill' }, '平均 ' + cache.avgHit + '%'),
              h('span', { className: 'govx-pill' }, '最差 ' + cache.worstHit + '%'))
            : null,
          h('p', { className: 'govx-hint' },
            cacheGrade === 'unknown'
              ? (cache.note || '没有读到缓存用量记录。')
              : (cache.collapsed
                ? 'cached 纹丝不动而 input 在涨——通常是一次覆盖了历史头部的压缩把前缀作废了。'
                : '') + '健康线约 96–99%。'),
          cache.source ? h('p', { className: 'govx-hint' }, '来源：' + cache.source) : null)


        // ------------------------------------------- 目录指纹（只读体检）
        const presetPicker = h('select', {
          className: 'govx-input', value: presetName, disabled: state.busy,
          onChange: (e) => setPreset(e.target.value),
        }, presets.map((p) => h('option', { key: p.name, value: p.name }, p.label || p.name)))
        const dispatchBtn = h('button', {
          className: 'govx-btn', 'data-primary': true,
          disabled: state.busy || !presetName, onClick: dispatchArch,
        }, state.busy ? '派发中…' : '派发整理任务')

        const fpCard = h('section', { className: 'govx-card' },
          h('div', { className: 'govx-row' },
            h('div', null,
              h('div', { className: 'govx-label' }, '目录指纹：声明 vs 实况'),
              h('p', { className: 'govx-hint' }, '声明优先。指纹只对照，不改写 docs.method。')),
            fp && fp.mismatch
              ? h('span', { className: 'govx-pill', 'data-warn': true }, '声明与实况不一致')
              : h('span', { className: 'govx-pill', 'data-on': 'true' }, '一致 / 仅供参考')),
          fp && fp.mismatch && chosen && chosen.arch && !chosen.arch.locked
            ? h('p', { className: 'govx-hint' }, '尚未锁定。要定方法，用上面的首次搭建。')
            : null,
          !fp || fp.ok === false
            ? h('p', { className: 'govx-hint' }, '这个区暂时没法做目录体检。')
            : h('div', { className: 'govx-gates' },
              h('div', { className: 'govx-cap' },
                h('div', { className: 'govx-cap-head' },
                  h('span', { className: 'govx-cap-title' },
                    '识别：' + (fp.inferred || '未识别') + '（' + (fp.confidence || '—') + '）'),
                  h('span', { className: 'govx-pill', 'data-on': String(fp.mismatch !== true) },
                    fp.declared ? ('声明：' + fp.declared) : '未声明')),
                h('p', { className: 'govx-hint' }, fp.note || '—')),
              Array.isArray(fp.candidates) && fp.candidates.length > 0
                ? h('div', { className: 'govx-cap' },
                  h('span', { className: 'govx-cap-title' }, '候选（命中目录数 / 分数）'),
                  h('div', { className: 'govx-fp' }, fp.candidates.map((c) => h('span', { className: 'govx-fp-item', key: c.method },
                    (c.label || c.method) + ' ' + c.hits + '/' + c.score))))
                : null,
              Array.isArray(fp.structure) && fp.structure.length > 0
                ? h('p', { className: 'govx-hint' }, '扫到的目录分级：' + fp.structure.slice(0, 14).join(' · '))
                : null))

        // ------------------------------------------- 本区架构（首次搭建 / 锁定后派整理任务）
        let archCard
        if (isGlobal) {
          archCard = h('section', { className: 'govx-card' },
            h('p', { className: 'govx-hint' },
              '当前看的是全局配合（左侧第一个节点）。选一个工作区，就能看到它的首次搭建 / 锁定状态、闸门与目录指纹。'))
        } else if (!chosen || chosen.present === false) {
          archCard = h('section', { className: 'govx-card' },
            h('p', { className: 'govx-hint' },
              workspaces.length === 0 ? '读不到宿主工作区台账。' : '请在左侧选一个工作区。'))
        } else if (!chosen.arch.locked) {
          archCard = h('section', { className: 'govx-card', 'data-accent': true },
            h('div', { className: 'govx-row' },
              h('div', null,
                h('div', { className: 'govx-label' }, '首次搭建：' + chosen.title),
                h('p', { className: 'govx-hint' }, chosen.arch.reason || '还没跑过会话，可以在这里搭第一次骨架。')),
              h('span', { className: 'govx-pill', 'data-on': false }, stageText + ' · 未锁定')),
            h('p', { className: 'govx-hint' }, '选预设只影响这一次搭建，第一次会话之后锁定。'),
            h('details', { className: 'govx-details' },
              h('summary', null, '搭建时会写什么'),
              h('p', { className: 'govx-hint' },
                '写 agent/workflow.json，幂等生成 VERIFY.md 与 agent/ 骨架，并落文档入口桩。')),
            h('div', { className: 'govx-row' },
              presetPicker,
              h('button', {
                className: 'govx-btn', 'data-primary': true,
                disabled: state.busy || !presetName, onClick: applyArch,
              }, state.busy ? '搭建中…' : '搭建架构')),
            preset
              ? h('div', { className: 'govx-cap' },
                h('p', { className: 'govx-hint' }, preset.description || ''),
                h('p', { className: 'govx-hint' },
                  '方法 ' + (preset.docs && preset.docs.method ? preset.docs.method : '—')
                  + ' · 入口 ' + (preset.docs && preset.docs.entry ? preset.docs.entry : '—')))
              : null)
        } else {
          archCard = h('section', { className: 'govx-card' },
            h('div', { className: 'govx-row' },
              h('div', null,
                h('div', { className: 'govx-label' }, '架构已锁定：' + chosen.title),
                h('p', { className: 'govx-hint' }, chosen.arch.reason || '跑过会话，架构不能在这里改。')),
              h('span', { className: 'govx-pill', 'data-on': true }, stageText + ' · 已锁定')),
            h('p', { className: 'govx-hint' },
              '当前方法：' + (chosen.methodLabel || chosen.method || '未声明')
              + (chosen.entry ? ' · 入口 ' + chosen.entry : '')
              + '。锁定区不在这里改文件。'),
            fp && fp.mismatch
              ? h('p', { className: 'govx-hint' }, '目录和声明不一致。整理用这张卡上的「派发整理任务」，不在面板里改文件。')
              : null,
            h('div', { className: 'govx-row' },
              presetPicker,
              dispatchBtn))
        }

        // ------------------------------------------- 闸门分层：通用（只读）+ 本区自定义（可编辑）
        // D-39（m02544）：「闸门的编写，可以参考 agents.md 的写法，项目一份，根目录有一份总的分层的，
        // 并且跟项目的是一致的。也就是分通用性和各自项目自定义的。」
        // 通用闸门＝根目录总表（DEFAULT_GATES），与项目里的一致，这里只读；
        // 本区自定义＝docs.gates.add（source==='project'）。未锁定可编辑、可新增。
        // 锁定（有会话，或骨架已齐）时这两处都不写；确认批准不看这把锁。
        const gatesLocked = Boolean(chosen && chosen.arch && chosen.arch.locked === true)
        const gateRow = (gate, editable) => {
          const p = pending.find((x) => x.gate === gate.name)
          const gateDraft = state.gateDraft[gate.name] || {}
          const passValue = gateDraft.pass !== undefined ? gateDraft.pass : (gate.pass || '')
          const latest = info.latestVerdicts && info.latestVerdicts[gate.name]
          const latestNode = !latest || !latest.verdict || latest.verdict === 'UNKNOWN'
            ? h('span', { className: 'govx-hint' }, '尚无判定')
            : h('span', {
              className: 'govx-pill',
              'data-bad': latest.verdict === 'FAIL' ? 'true' : undefined,
              'data-on': latest.verdict === 'PASS' ? 'true' : undefined,
            }, (latest.verdict === 'PASS' ? '通过' : (latest.verdict === 'FAIL' ? '红灯' : latest.verdict))
              + (latest.startedAt ? (' · ' + formatWhen(latest.startedAt)) : ''))
          return h('div', { className: 'govx-gate', key: gate.name },
            h('div', { className: 'govx-gate-head' },
              h('code', { className: 'govx-gate-name' }, gate.name),
              latestNode,
              h('span', { className: 'govx-src', 'data-layer': editable ? 'project' : 'global' },
                editable ? '本区自定义' : '通用'),
              h('span', { className: 'govx-pill', 'data-on': String(gate.ok === true) },
                gate.ok === true ? '脚本/声明齐全' : '有欠账'),
              h('span', {
                className: 'govx-pill',
                'data-warn': p ? 'true' : undefined,
                'data-on': !p && approved[gate.name] ? 'true' : undefined,
              }, p ? '待审' : (approved[gate.name] ? '已批准' : '无脚本哈希')),
              h('span', { className: 'govx-gate-hash' }, p ? p.hash : (approved[gate.name] || '—'))),
            p
              ? h('div', { className: 'govx-review' },
                h('p', { className: 'govx-hint' }, '待审：' + gate.name + '，当前脚本哈希 ' + p.hash + '。点「确认批准」才写入本区 agent/gate-approvals.json。'),
                h('button', {
                  className: 'govx-btn', 'data-primary': true,
                  disabled: state.busy || isGlobal,
                  onClick: () => approveGate(gate.name),
                }, '确认批准'))
              : null,
            h('p', { className: 'govx-hint' }, '脚本：' + (gate.script || '—') + (gate.detail && !gate.ok ? '（' + gate.detail + '）' : '')),
            h('label', { className: 'govx-hint' }, '验收通过条件' + (editable ? '（可编辑）' : '（只读）')),
            editable
              ? h('textarea', {
                className: 'govx-textarea', style: { minHeight: '64px' },
                value: passValue, spellCheck: false,
                onChange: (e) => editGate(gate.name, 'pass', e.target.value),
              })
              : h('p', { className: 'govx-hint' }, (gate.pass || gatePasses[gate.name] || '—')),
            gate.why ? h('p', { className: 'govx-hint' }, '为什么：' + gate.why) : null,
            h('div', { className: 'govx-row' },
              editable
                ? h('button', {
                  className: 'govx-btn', 'data-primary': true,
                  disabled: state.busy || isGlobal, onClick: () => saveGate(gate),
                }, '保存验收条件')
                : null,
              h('button', {
                className: 'govx-btn', disabled: state.busy,
                onClick: () => runGate(gate.name),
              }, state.busy ? '运行中…' : '运行闸门')))
        }

        const gateCard = h('section', { className: 'govx-card' },
          h('div', { className: 'govx-row' },
            h('div', null,
              h('div', { className: 'govx-label' }, '闸门：通用 + 本区自定义'),
              h('p', { className: 'govx-hint' }, '人怎么管这一区的闸门：待审行上点「确认批准」，写入本区 agent/gate-approvals.json。打开面板不会写入。'),
              h('p', { className: 'govx-hint' }, gatesLocked
                ? '架构已锁定。保存验收条件和添加自定义闸门在这里拒绝，不写盘。确认批准仍可点。'
                : '通用闸门只读。本区自定义的验收条件可改。'),
              h('p', { className: 'govx-hint' }, '这一列的「通过 / 红灯 / 尚无判定」看该闸门最新一份 verdict（pass 与 exit），不按 6 小时变色。交付前询问另看 6 小时内仍可用的合格 verdict。'),
              h('details', { className: 'govx-details' },
                h('summary', null, '分层是怎么来的'),
                h('p', { className: 'govx-hint' },
                  '根目录一份总表，项目里一份且跟总表一致，再叠本区自定义。判定仍由 dsh-gate 做。'))),
            h('span', { className: 'govx-pill', 'data-on': 'true' },
              commonGates.length + ' 通用 / ' + customGates.length + ' 自定义')),
          gateInfo.ok !== true
            ? h('p', { className: 'govx-hint' }, '读不到本区闸门：' + (gateInfo.message || '未初始化'))
            : h('div', { className: 'govx-gates' },
              // ① 通用闸门：以根目录总表为准展示（面板拿到的生效清单里非 project 的部分）。
              h('div', { className: 'govx-label' }, '通用闸门（根目录总表，与项目一致 · 只读）'),
              inheritedGates.length === 0
                ? h('p', { className: 'govx-hint' },
                  commonGates.length
                    ? '总表：' + commonGates.map((g) => g.name).join('、') + '（本区 VERIFY.md 尚未逐条声明）'
                    : '本区还没有声明通用闸门。')
                : inheritedGates.map((g) => gateRow(g, false)),
              // ② 本区自定义闸门：未锁定可编辑验收通过条件；锁定后只读。
              h('div', { className: 'govx-label' }, gatesLocked
                ? '本区自定义闸门（docs.gates.add · 已锁定，面板不改）'
                : '本区自定义闸门（docs.gates.add · 可编辑）'),
              customGates.length === 0
                ? h('p', { className: 'govx-hint' }, '暂无自定义闸门。')
                : customGates.map((g) => gateRow(g, !gatesLocked)),
              // 新增自定义闸门的小表单。锁定时不放这张表，避免从面板写入。
              gatesLocked
                ? h('p', { className: 'govx-hint' }, '添加自定义闸门在锁定区拒绝，不写盘。')
                : h('div', { className: 'govx-cap' },
                h('div', { className: 'govx-cap-head' }, h('span', { className: 'govx-cap-title' }, '新增一条本区自定义闸门')),
                h('div', { className: 'govx-row' },
                  h('input', {
                    className: 'govx-input', placeholder: '名称，如 my-check',
                    value: state.newGate.name,
                    onChange: (e) => editNewGate('name', e.target.value),
                  }),
                  h('input', {
                    className: 'govx-input', placeholder: '脚本（本区相对路径，如 agent/gates/x.mjs）',
                    value: state.newGate.script,
                    onChange: (e) => editNewGate('script', e.target.value),
                  })),
                h('input', {
                  className: 'govx-input', style: { marginTop: '6px' }, placeholder: '验收通过条件（给人看的描述）',
                  value: state.newGate.pass,
                  onChange: (e) => editNewGate('pass', e.target.value),
                }),
                h('div', { className: 'govx-row', style: { marginTop: '6px' } },
                  h('button', {
                    className: 'govx-btn', disabled: state.busy || !state.newGate.name || !state.newGate.script,
                    onClick: addCustomGate,
                  }, '添加自定义闸门'))),
              // ③ VERIFY.md 里声明、但不在生效清单里的「清单外」闸门（只读）。
              gates.filter((g) => !effectiveGates.some((e) => e.name === g)).length > 0
                ? h('div', { className: 'govx-cap' },
                  h('span', { className: 'govx-cap-title' }, '清单外（VERIFY.md 有、生效清单无，仍可手动跑）'),
                  h('div', { className: 'govx-gates' }, gates.filter((g) => !effectiveGates.some((e) => e.name === g)).map((g) => {
                    const extraPending = pending.find((x) => x.gate === g)
                    return h('div', { className: 'govx-gate', key: 'extra-' + g },
                      h('div', { className: 'govx-row' },
                        h('code', { className: 'govx-gate-name' }, g),
                        extraPending
                          ? h('span', { className: 'govx-pill', 'data-warn': 'true' }, '待审')
                          : (approved[g] ? h('span', { className: 'govx-pill', 'data-on': 'true' }, '已批准') : null),
                        h('span', { className: 'govx-gate-hash' }, extraPending ? extraPending.hash : (approved[g] || '—')),
                        h('button', { className: 'govx-btn', disabled: state.busy, onClick: () => runGate(g) }, '运行闸门')),
                      extraPending
                        ? h('div', { className: 'govx-review' },
                          h('p', { className: 'govx-hint' }, '待审：' + g + '，当前脚本哈希 ' + extraPending.hash + '。点「确认批准」才写入。'),
                          h('button', {
                            className: 'govx-btn', 'data-primary': true,
                            disabled: state.busy || isGlobal, onClick: () => approveGate(g),
                          }, '确认批准'))
                        : null)
                  })))
                : null),
          pending.length > 0
            ? h('p', { className: 'govx-hint' },
              '待审 ' + pending.length + ' 个。每一行写出闸门名和当前脚本的 16 位哈希。点「确认批准」才写入。打开面板不会写入。')
            : null)

        // ------------------------------------------- 上次动作结果
        const lastCard = last
          ? h('section', { className: 'govx-card' },
            h('div', { className: 'govx-label' }, last.ok === true ? '上次动作：成功' : '上次动作：未成功 / 部分完成'),
            Array.isArray(last.steps) && last.steps.length > 0
              ? h('ul', { className: 'govx-steps' }, last.steps.map((s, i) => h('li', { key: i }, s)))
              : null,
            h('pre', { className: 'govx-pre' },
              [last.message, last.stdout, last.stderr, last.title ? ('任务：' + last.title + (last.taskId ? '（' + last.taskId + '）' : '')) : null]
                .filter(Boolean).join('\n')))
          : null

        // 面板里**不再有**「交付动作人审提醒」开关：宿主 DSH 原生 approval/policy 是唯一开关，
        // 第二套 toggle 会造成「面板显示关、宿主仍弹窗」的判断分叉（0.11.0 删除）。
        // D-39（m02544）：视图分离。
        //  - 共享且各区改不了的（共享设施 / 工作流插件 / 全局架构 / 识别规则 / 全局注入）
        //    只在「全局配合」节点显示；
        //  - 工作区视图只显示本区的东西：状态栏、首次搭建/锁定与派发、目录指纹、闸门。
        //    记忆热身、跨区信封不在面板上画；对应 POST action 仍由 lib/route.js 挂着。
        // 配合管理面读 stitch-diagnose：installed、dataReady、hasDrift、driftCount、summary.ready。
        const diagLive = state.coopDiag && state.coopDiag.ok === true
          ? state.coopDiag
          : (info.stitchDiagnose && info.stitchDiagnose.ok === true ? info.stitchDiagnose : null)
        const summary = diagLive && diagLive.summary ? diagLive.summary : null
        const readyCount = summary && typeof summary.ready === 'number' ? summary.ready : null
        const driftCount = diagLive && typeof diagLive.driftCount === 'number' ? diagLive.driftCount : null
        const coopRows = diagLive && Array.isArray(diagLive.diagnoses) ? diagLive.diagnoses : []
        const refreshedLabel = state.coopRefreshedAt
          ? '刚刚读取 ' + new Date(state.coopRefreshedAt).toLocaleTimeString('zh-CN', { hour12: false })
          : null
        const coopCard = h('section', { className: 'govx-card', 'data-accent': true },
          h('div', { className: 'govx-row' },
            h('div', null,
              h('div', { className: 'govx-label' }, '插件配合'),
              h('p', { className: 'govx-hint' },
                '主线入口。每一行是一个被缝进来的插件：在不在位、配置有没有漂移、贡献哪条能力、交给谁、缺口是什么、这条能力怎么省成本。')),
            h('div', { className: 'govx-row' },
              h('button', {
                className: 'govx-btn', 'data-primary': true,
                disabled: state.busy, onClick: refreshCoop,
              }, state.busy ? '读取中…' : '刷新配合'),
              refreshedLabel
                ? h('span', { className: 'govx-refresh-note' }, refreshedLabel)
                : null,
              coopRows.some((row) => row.installed !== true && String(row.installCmd || '').indexOf('dsh plugin --profile web add ') === 0)
                ? h('button', {
                  className: 'govx-btn',
                  disabled: state.busy,
                  onClick: () => previewInstall(coopRows.filter((row) => row.installed !== true && String(row.installCmd || '').indexOf('dsh plugin --profile web add ') === 0).map((row) => row.id)),
                }, '准备补齐缺失')
                : null)),
          h('p', { className: 'govx-hint' },
            '聚合能力时，同一件事只让一个插件做，不把每个插件的注入都叠进每个会话。成本挂在这一行上，只写已有的省法，不写数字。'),
          readyCount === null
            ? h('p', { className: 'govx-hint' }, '配合状态还没读到。点「刷新配合」。')
            : h('div', { className: 'govx-status-row' },
              h('span', {
                className: 'govx-pill',
                'data-on': String(summary.ready === summary.total),
              }, '就绪 ' + summary.ready + '/' + summary.total),
              h('span', {
                className: 'govx-pill',
                'data-warn': driftCount > 0 ? 'true' : undefined,
                'data-on': driftCount === 0 ? 'true' : undefined,
              }, '漂移 ' + driftCount)),
          h('details', { className: 'govx-details' },
            h('summary', null, '就绪和漂移怎么数'),
            h('p', { className: 'govx-hint' },
              '就绪 = summary.ready，要求 installed 且 dataReady。漂移 = driftCount。cordis.patch.yml 里的键按嵌套值比。看板台账、补丁是否登记、CLI 是否在探测路径上，能读到就比，比不上就写在这一行。人审哈希不对某一区做比对。没装上本身不算漂移。')),
          diagLive && diagLive.profileReadable === false
            ? h('p', { className: 'govx-hint' }, diagLive.profileNote || '读不到 profile 的 cordis.patch.yml，不能按值判断漂移，也不能写入。')
            : null,
          h('div', { className: 'govx-sec' },
            h('p', { className: 'govx-kicker' }, '哪里在省成本'),
            h('div', { className: 'govx-label' }, '成本叠注入'),
            h('p', { className: 'govx-hint' },
              '看已在位的插件会不会把上下文、Token 或配额叠进同一次会话。只写仓库里已有的省法，不报 Token 数、剩余额度或账单。'),
            h('p', { className: 'govx-hint' },
              '注入体量：' + budgetLabel + '；重复主题：'
              + (auditVerdict === 'yes' ? '有' : (auditVerdict === 'possible' ? '可能有' : '未见'))
              + (auditPartial > 0 ? '（有 ' + auditPartial + ' 个源只读到开头）' : '')
              + '。只读等级，不报 Token 数。')),
          !diagLive
            ? null
            : ((diagLive.costOverlap && Array.isArray(diagLive.costOverlap.findings) && diagLive.costOverlap.findings.length > 0)
              ? h('div', { className: 'govx-gates' }, diagLive.costOverlap.findings.map((finding) => h('div', {
                className: 'govx-cap govx-cost',
                key: finding.id,
                'data-stacked': finding.stacked === 'yes' || finding.stacked === 'no' ? finding.stacked : 'possible',
              },
                h('div', { className: 'govx-cap-head' },
                  h('span', { className: 'govx-cap-title' }, finding.title || finding.id),
                  h('span', {
                    className: 'govx-pill',
                    'data-warn': String(finding.stacked === 'yes' || finding.stacked === 'possible'),
                    'data-on': String(finding.stacked === 'no'),
                  }, finding.stacked === 'yes' ? '会叠上' : (finding.stacked === 'no' ? '未叠上' : '可能叠上'))),
                h('p', { className: 'govx-hint' }, finding.detail || ''),
                h('p', { className: 'govx-hint' }, '可以改：' + (finding.change || '')))))
              : h('p', { className: 'govx-hint' }, '当前在位的插件里，没有读到会叠进会话的上下文或配额。')),
          state.installPreview
            ? h('div', { className: 'govx-cap' },
              h('p', { className: 'govx-hint' }, state.installPreview.message || '确认后才会安装。这次还没有装。'),
              Array.isArray(state.installPreview.items)
                ? state.installPreview.items.map((item) => h('p', { className: 'govx-hint', key: item.id },
                  (item.title || item.id) + '：' + (item.command || ''),
                  item.installable === true ? '。将安装。' : '。' + (item.message || '不安装。')))
                : null,
              state.installPreview.costOverlap && Array.isArray(state.installPreview.costOverlap.findings)
                ? state.installPreview.costOverlap.findings.filter((finding) => finding.stacked !== 'no').map((finding) => h('p', { className: 'govx-hint', key: 'cost-' + finding.id },
                  (finding.stacked === 'yes' ? '会叠上' : '可能叠上') + '：' + (finding.title || '') + '。' + (finding.change || '')))
                : null,
              h('div', { className: 'govx-actions' },
                h('span', { className: 'govx-kicker' }, '人来确认'),
                Array.isArray(state.installPreview.items) && state.installPreview.items.some((item) => item.installable === true)
                  ? h('button', {
                    className: 'govx-btn',
                    'data-primary': true,
                    disabled: state.busy,
                    onClick: confirmInstall,
                  }, '确认安装')
                  : null,
                h('button', {
                  className: 'govx-btn',
                  disabled: state.busy,
                  onClick: cancelInstall,
                }, '取消')))
            : null,
          h('div', { className: 'govx-sec' },
            h('p', { className: 'govx-kicker' }, '这些插件怎么配合'),
            h('p', { className: 'govx-hint' }, '人怎么管理这套配合：每一行末尾先准备，再确认写入或确认安装。看推荐片段不写入 profile。')),
          coopRows.length === 0
            ? null
            : h('div', { className: 'govx-gates' }, coopRows.map((d) => {
              const axisName = { context: '上下文', token: 'Token', quota: '配额' }
              const handoff = d.handoff || {}
              const cost = d.cost || {}
              const axes = Array.isArray(cost.axes) ? cost.axes : []
              const showVal = (value) => {
                if (value === null || value === undefined) return '没有这个键'
                try { return JSON.stringify(value) } catch { return String(value) }
              }
              const canApply = Array.isArray(d.configs) && d.configs.some((c) => c && c.writable === true)
              const preview = state.applyPreview && state.applyPreview.pluginId === d.id ? state.applyPreview : null
              return h('div', { className: 'govx-cap', key: d.id, id: 'govx-coop-' + d.id },
                h('div', { className: 'govx-cap-head' },
                  h('span', { className: 'govx-cap-title' }, d.title || d.id),
                  h('span', {
                    className: 'govx-pill',
                    'data-on': String(d.installed === true && d.dataReady === true),
                    'data-bad': String(d.installed !== true),
                    'data-warn': String(d.installed === true && d.dataReady !== true),
                  }, d.installed === true ? (d.dataReady === true ? '在位' : '已装，数据未就绪') : '不在位'),
                  h('span', {
                    className: 'govx-pill',
                    'data-warn': String(d.hasDrift === true),
                    'data-on': String(d.hasDrift !== true),
                  }, d.hasDrift === true ? '有漂移' : '无漂移')),
                d.detail ? h('p', { className: 'govx-hint' }, d.detail) : null,
                h('dl', { className: 'govx-lanes' },
                  h('div', { className: 'govx-lane' },
                    h('dt', null, '能力'),
                    h('dd', null, d.capability || d.role || '—')),
                  h('div', { className: 'govx-lane' },
                    h('dt', null, '交接'),
                    h('dd', null, (handoff.plugin || '—') + (handoff.gap ? '。缺口：' + handoff.gap : ''))),
                  h('div', { className: 'govx-lane', 'data-cost': 'true' },
                    h('dt', null, '成本'),
                    h('dd', null,
                      (axes.map((a) => axisName[a] || a).join(' / ') || '—')
                      + (cost.posture ? '。' + cost.posture : '')
                      + (cost.sole ? ' 独占：' + cost.sole : '')))),
                d.installed !== true && d.installCmd
                  ? h('p', { className: 'govx-hint' },
                    '将安装：', h('code', null, d.installCmd),
                    String(d.installCmd).indexOf('dsh plugin --profile web add ') === 0
                      ? '。确认后才执行。'
                      : '。随插件的安装程序会把 dsh-gate 链到探测路径。不执行 npm install -g。已有文件不覆盖。')
                  : null,
                Array.isArray(d.configs) && d.configs.length > 0
                  ? h('div', null, d.configs.map((c) => h('div', { key: c.key },
                    h('p', { className: 'govx-hint' },
                      h('code', null, c.key),
                      ' 在 ' + (c.livesAt || c.targetFile || '—'),
                      c.matches === true ? '。与推荐一致。' : '',
                      c.matches === false ? '。现在 ' + showVal(c.actual) + '，推荐 ' + showVal(c.recommended) + '。' : '',
                      c.matches == null ? '。' + (c.note || '不能比对。') : '',
                      c.writable === true ? '' : (c.writeBlock ? ' 不写入：' + c.writeBlock : '')),
                    c.navigate
                      ? h('div', { className: 'govx-nav' },
                        h('span', { className: 'govx-nav-label' }, c.navigate.label || '去哪改'),
                        h('span', { className: 'govx-nav-text' }, c.navigate.text))
                      : null)))
                  : null,
                Array.isArray(d.patches) && d.patches.length > 0
                  ? h('div', null, d.patches.map((p) => h('div', { key: p.id },
                    h('p', { className: 'govx-hint' },
                      h('code', null, p.file),
                      ' 在 ' + (p.livesAt || p.file),
                      p.matches === true ? '。已登记。' : '。还没同时满足「文件在、且已登记」。',
                      ' 不写入：' + (p.writeBlock || '面板不生成补丁。')),
                    p.navigate
                      ? h('div', { className: 'govx-nav' },
                        h('span', { className: 'govx-nav-label' }, p.navigate.label || '去哪改'),
                        h('span', { className: 'govx-nav-text' }, p.navigate.text))
                      : null)))
                  : null,
                h('div', { className: 'govx-actions' },
                  h('span', { className: 'govx-kicker' }, '人来确认'),
                  h('button', {
                    className: 'govx-btn',
                    disabled: state.busy,
                    onClick: () => showSnippet(d.id),
                  }, '看推荐片段'),
                  canApply
                    ? h('button', {
                      className: 'govx-btn',
                      disabled: state.busy,
                      onClick: () => previewApply(d.id),
                    }, '准备写入')
                    : null,
                  d.installed !== true
                    ? h('button', {
                      className: 'govx-btn',
                      disabled: state.busy,
                      onClick: () => previewInstall([d.id]),
                    }, '准备安装')
                    : null),
                preview
                  ? h('div', { className: 'govx-cap' },
                    h('p', { className: 'govx-hint' }, preview.message || '下面是将要写入的差异。还没有写入。'),
                    Array.isArray(preview.changes) && preview.changes.length > 0
                      ? h('div', null, preview.changes.map((change) => h('p', { className: 'govx-hint', key: change.key },
                        h('code', null, change.key),
                        ' ' + showVal(change.before) + ' → ' + showVal(change.after))))
                      : null,
                    h('div', { className: 'govx-actions' },
                      preview.writable === true && Array.isArray(preview.changes) && preview.changes.length > 0
                        ? h('button', {
                          className: 'govx-btn',
                          'data-primary': true,
                          disabled: state.busy,
                          onClick: confirmApply,
                        }, '确认写入')
                        : null,
                      h('button', {
                        className: 'govx-btn',
                        disabled: state.busy,
                        onClick: cancelApply,
                      }, '取消')))
                  : null,
                state.coopSnippetId === d.id && state.coopSnippet
                  ? h('pre', { className: 'govx-pre' }, state.coopSnippet)
                  : null,
                state.coopSnippetId === d.id
                  ? h('p', { className: 'govx-hint' }, '片段只展示，不写入 profile。')
                  : null)
            })))
        // 能力地图（附属能力，只读）：三问——① DSH 内置 ② 插件六域 ③ 最终需要与预设选型。
        // 数据来自 capability-map 接口；取不到只在卡内显示一行提示，不影响主面板。
        const cap = state.capability && state.capability.ok === true ? state.capability : null
        const capDomainRow = (d) => h('details', { className: 'govx-details', key: d.id },
          h('summary', null,
            d.label + '（' + (d.installed || []).length + ' 装在位）'),
          h('p', { className: 'govx-hint' }, d.focus || ''),
          (d.installed || []).length > 0
            ? h('ul', { className: 'govx-steps' }, (d.installed || []).map((r, i) =>
              h('li', { key: i },
                (r.name || '?') + (r.version ? ' (' + r.version + ')' : '')
                + (r.adjust && r.adjust !== '原样' ? ' · ' + r.adjust : '')
                + (r.disabled ? ' · 已停用' : ''))))
            : h('p', { className: 'govx-hint' }, '本域暂无在位的流程插件（静态目录见下）。'))
        // 缺口项「定位」：纯 DOM 滚动到「插件配合」卡里对应插件行，不写入、不调后端。
        // 配合行带 id='govx-coop-<插件名>'（见下方 coopRows 渲染）。
        const locateCoop = (targetId) => {
          if (!targetId || typeof document === 'undefined') return
          const el = document.getElementById('govx-coop-' + targetId)
          if (el && typeof el.scrollIntoView === 'function') {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' })
          }
        }
        const gapKindLabel = { conflict: '多主人', missing: '能力缺位', unmodeled: '未建模' }
        const capabilityCard = h('section', { className: 'govx-card', 'data-accent': true },
          h('p', { className: 'govx-kicker' }, '主线第 ① 步 · 盘能力 / 定工作流'),
          h('div', { className: 'govx-label' }, '能力地图：三问盘点'),
          h('p', { className: 'govx-hint' },
            '只读盘点，回答三个问题：DSH 已有哪些能力、插件能提供哪些能力、最终需要哪些能力。'
            + '不写任何文件，也不按区开关插件（宿主是进程级）。'),
          !cap
            ? h('p', { className: 'govx-err' },
              '能力地图读取失败：' + (state.capabilityError || '接口未返回') + '。主面板其余部分不受影响。')
            : h('div', null,
              h('p', { className: 'govx-kicker' }, '① DSH 已内置（底座，不用装）'),
              h('div', { className: 'govx-lanes' }, (cap.builtin || []).map((g) =>
                h('div', { className: 'govx-lead-item', key: g.id },
                  h('p', { className: 'govx-kicker' }, g.label),
                  h('p', { className: 'govx-hint' }, (g.modules || []).join('、')),
                  h('p', { className: 'govx-hint' }, g.role)))),
              h('p', { className: 'govx-kicker' }, '② 插件可提供（六域 · 实时在位的 + 静态目录）'),
              h('p', { className: 'govx-hint' },
                '进程级加载，共 ' + (cap.plugins.total || 0) + ' 个插件；' + (cap.plugins.perWorkspaceWhy || '')),
              h('div', { className: 'govx-lanes' }, (cap.plugins.domains || []).map(capDomainRow)),
              h('p', { className: 'govx-kicker' }, '③ 最终需要（决策 + 按项目类型的预设）'),
              h('p', { className: 'govx-hint' },
                (cap.needed.decisions || []).map((d) => d.id + ' ' + d.topic + '=' + d.choice).join('；')),
              h('div', { className: 'govx-lanes' }, (cap.needed.presets || []).map((p) =>
                h('div', { className: 'govx-lead-item', key: p.name },
                  h('p', { className: 'govx-kicker' }, p.label || p.name),
                  h('p', { className: 'govx-hint' }, p.projectType || '—'),
                  h('p', { className: 'govx-hint' }, (p.method || '—') + (p.entry ? ' · ' + p.entry : ''))))),
              h('p', { className: 'govx-hint' }, cap.needed.conclusion || ''),
              // 实时缺口段：逐项列出，点「定位」滚到插件配合卡对应行（纯 DOM，不写入）。
              h('p', { className: 'govx-kicker' },
                '能力缺口 · ' + (cap.needed.gap || 0) + ' 处（' + (cap.needed.gapBasis || '') + '）'),
              Array.isArray(cap.needed.gaps) && cap.needed.gaps.length > 0
                ? h('div', { className: 'govx-gates' }, cap.needed.gaps.map((g, i) =>
                  h('div', { className: 'govx-cap', key: (g.kind || 'gap') + '-' + i },
                    h('div', { className: 'govx-cap-head' },
                      h('span', { className: 'govx-pill', 'data-warn': 'true' }, gapKindLabel[g.kind] || g.kind || '缺口'),
                      h('span', { className: 'govx-cap-title' }, g.title || '—')),
                    h('p', { className: 'govx-hint' }, g.detail || ''),
                    g.targetId
                      ? h('button', {
                        className: 'govx-btn',
                        onClick: () => locateCoop(g.targetId),
                      }, '定位到配合行')
                      : null)))
                : h('p', { className: 'govx-hint' },
                  (Array.isArray(cap.needed.gaps) ? '当前无缺口；' : '未探测；') + '口径见上。'),
              Array.isArray(cap.shared) && cap.shared.length > 0
                ? h('div', null,
                  h('p', { className: 'govx-kicker' }, '共享设施（进程级，各区共用）'),
                  h('p', { className: 'govx-hint' }, cap.shared.map((s) =>
                    s.label + (s.ok === true ? '（就绪）' : '（欠账：' + (s.detail || '未就绪') + '）')).join('；')))
                : null,
              h('p', { className: 'govx-hint' }, '盘点底稿：' + cap.source)))

        // ============================================================ 信息架构重排（2026-12-15）
        // 四区不是四张平铺卡，而是回答治理环的四个真问题。数据全部来自既有接口，
        // 对齐动作全部复用既有 handler——不新增后端写/跑脚本能力，判据来自文件（见 lib/baseline.js）。

        // UI 侧 fix 白名单（与后端 lib/baseline.js 的 FIX_ACTIONS 同口径），先声明避免 TDZ。
        const FIX_ACTIONS_UI = ['arch-apply', 'arch-dispatch', 'gate-approve', 'gate', 'stitch-diagnose']

        // ---- 定盘星：治理环是什么 + 基线对齐（drift 驱动）+ 新环境一键搭建 ----
        const alignment = info.alignment || {}
        const drift = Array.isArray(alignment.drift) ? alignment.drift : []
        const alignSummary = alignment.summary || {}
        // 对齐 = 定位到能处理这件事的地方，不替人拍板：批准（人审）与跑闸（执行）
        // 仍由人在对应工作区里点。避免在全局视图对非当前区误触动作（旧 state.selected 闭包）。
        const alignFix = (d) => {
          const fix = d.fix || {}
          const wid = fix.workspaceId
          const target = wid ? (workspaces.find((w) => w.id === wid || w.title === wid) || null) : null
          if (fix.action === 'stitch-diagnose') {
            refreshCoop()
            return
          }
          if (target) {
            select(target.title)
            if (fix.action === 'arch-apply') {
              setState((s) => ({ ...s, preset: s.preset || (Array.isArray(info.presets) && info.presets[0] ? info.presets[0].name : '') }))
            }
          }
        }
        const severityPill = (sev) => h('span', {
          className: 'govx-pill',
          'data-bad': String(sev === 'bad'),
          'data-warn': String(sev === 'warn'),
          'data-on': String(sev === 'info'),
        }, sev === 'bad' ? '红灯' : (sev === 'warn' ? '偏移' : '待办'))
        const northStar = h('section', { className: 'govx-card', 'data-accent': true },
          h('div', { className: 'govx-row' },
            h('div', null,
              h('div', { className: 'govx-label' }, '定盘星 · 治理环是什么'),
              h('p', { className: 'govx-hint' },
                '把纪律焊进程序，让低智模型也跑不歪。判定在 CLI（dsh-gate），触发在插件（只读 + posture），执行在 agent（bash）。'
                + '一条规则问「模型不配合会怎样」——停摆/红灯才算结构强制。')),
            h('span', { className: 'govx-pill', 'data-on': String(drift.length === 0) },
              drift.length === 0 ? '对齐' : ((alignSummary.total || drift.length) + ' 处待对齐'))),
          h('details', { className: 'govx-details' },
            h('summary', null, '新环境：一键搭起这套护栏'),
            h('p', { className: 'govx-hint' },
              '在左侧选一个未搭建的工作区（S0），选预设搭一次骨架。判据来自各区文件，不写死在面板里。')),
          h('div', { className: 'govx-label govx-sec' }, '基线对齐 · 当前偏离（数据驱动）'),
          drift.length === 0
            ? h('p', { className: 'govx-hint' }, '各区护栏与基线一致，没有需要对齐的偏移。')
            : h('div', { className: 'govx-gates' }, drift.map((d) =>
              h('div', { className: 'govx-cap', key: d.id },
                h('div', { className: 'govx-cap-head' },
                  h('span', { className: 'govx-cap-title' }, d.title || d.id),
                  severityPill(d.severity)),
                h('p', { className: 'govx-hint' }, '基线：' + (d.baseline || '—')),
                h('p', { className: 'govx-hint' }, '实况：' + (d.actual || '—')),
                h('p', { className: 'govx-hint' }, '锚点：' + (d.anchor || '—')),
                d.fix && d.fix.action && FIX_ACTIONS_UI.indexOf(d.fix.action) >= 0
                  ? h('button', {
                    className: 'govx-btn', 'data-primary': d.severity === 'bad', disabled: state.busy,
                    onClick: () => alignFix(d),
                  }, d.fix.label || '去对齐')
                  : null))),
          h('p', { className: 'govx-hint' }, alignment.source || ''))

        // ---- 人与关口：审批姿态 + 谁来拍板 ----
        const approval = info.approval || {}
        const postureRows = approval.postures || {}
        const postureOrder = ['cooperative', 'deterministic', 'unsupported']
        const postureCard = h('section', { className: 'govx-card' },
          h('div', { className: 'govx-row' },
            h('div', null,
              h('div', { className: 'govx-label' }, '人与关口 · 谁来拍板'),
              h('p', { className: 'govx-hint' },
                '交付动作（commit / 移 in_review / 执行报告）由人把关；never 策略下 ask 无放行路径，'
                + '治理环按 posture 改成自动跑闸或如实标记，绝不制造死锁。')),
            h('span', { className: 'govx-pill' },
              '宿主默认策略：' + (approval.configuredPolicy || '未读到'))),
          h('div', { className: 'govx-gates' }, postureOrder.map((key) => {
            const p = postureRows[key] || {}
            return h('details', { className: 'govx-details', key },
              h('summary', null, (p.label || key)),
              h('p', { className: 'govx-hint' }, p.behavior || '—'),
              h('p', { className: 'govx-hint' }, p.rule || '—'))
          })),
          h('p', { className: 'govx-hint' }, '当前会话实际姿态还取决于本区 VERIFY.md 与近 6 小时 verdict。'),
          h('p', { className: 'govx-hint' }, '口径底稿：', h('code', null,
            approval.constitution || 'docs/解释/治理环概念宪法-2026-12-14.md')))

        // ---- 全景护栏图：每区一行的矩阵 ----
        const guardMatrix = h('section', { className: 'govx-card' },
          h('div', { className: 'govx-row' },
            h('div', null,
              h('div', { className: 'govx-label' }, '全景护栏图 · 各区到哪一步'),
              h('p', { className: 'govx-hint' }, '一行一个工作区：阶段 / 方法 / 闸门 / 待审 / 红灯。点行进入该区详情。')),
            h('span', { className: 'govx-pill' }, workspaces.length + ' 区')),
          h('div', { className: 'govx-fp' }, workspaces.map((w) => {
            const s = (w && w.signals) || {}
            const st = (w && w.arch) || {}
            return h('button', {
              key: w.id, className: 'govx-ws',
              'data-active': String(!isGlobal && w.title === selected),
              disabled: w.present === false, onClick: () => select(w.title),
            },
              h('span', { className: 'govx-ws-name' },
                w.title + ' · ' + (st.stage || 'S0') + (st.locked ? ' 已锁定' : ' 未搭建')),
              h('span', { className: 'govx-ws-meta' },
                (w.methodLabel || w.method || '未定方法')
                + ' · 待审 ' + (s.pending || 0)
                + ' · 红灯 ' + (s.red || 0)
                + (s.mismatch ? ' · 方法偏移' : '')))
          })))

        // ---- 溯源匣：把低权重诊断收拢，不删数据 ----
        const traceBox = h('details', { className: 'govx-details' },
          h('summary', null, '溯源匣 · 识别规则 / 全局注入 / 缓存 / 共享设施与插件清单'),
          rulesCard, injectionsCard, cacheCard, sharedCard, pluginCard)

        // 主线排序（2026-12-15）：盘能力/定工作流（三问）→ 配插件（配合）→ 定盘星（基线）→
        // 人与关口（审批）→ 看落点（护栏矩阵）。三问是主线第一问，从溯源匣提到一级卡，仍只读。
        const globalView = h('div', { className: 'govx-gates' },
          capabilityCard,   // 主线 ① 盘能力 / 定工作流：三问（只读）
          coopCard,         // 主线 ③ 配插件：插件配合 + 冲突检测 + 省成本
          northStar,        // 定盘星：定位 + 基线对齐 + 新环境搭建
          postureCard,      // 人与关口：审批姿态（待审闸门具体项在工作区视图与人审横幅里）
          guardMatrix,      // 看落点：全景护栏图，每区一行矩阵
          globalCard,       // 全局说明（可编辑，保留治理能力）
          lastCard,
          traceBox,         // 溯源匣：低权重诊断收拢（能力地图已提为一级卡，不在此）
          h('p', { className: 'govx-hint' },
            '判定层 CLI: ' + (gateInfo.cli || '—')
            + '。跑闸仍只由 dsh-gate 做，不在宿主进程里再跑一遍。'))

        const sig = (chosen && chosen.signals) || {}
        const pendingCount = gateInfo && gateInfo.ok === true ? pending.length : (sig.pending || 0)
        const redCount = typeof sig.red === 'number'
          ? sig.red
          : Object.values(info.latestVerdicts || {}).filter((v) => v && v.verdict === 'FAIL').length
        const methodMismatch = Boolean(fp && fp.ok !== false && fp.mismatch)
        const methodMark = !fp || fp.ok === false
          ? h('span', { className: 'govx-pill' }, '目录未体检')
          : (methodMismatch
            ? h('span', { className: 'govx-pill', 'data-warn': 'true' },
              '声明 ' + (fp.declared || '—') + ' · 目录 ' + (fp.inferred || '—'))
            : (!fp.declared
              ? h('span', { className: 'govx-pill' }, fp.inferred ? ('未声明 · 目录像 ' + fp.inferred) : '未声明方法')
              : h('span', { className: 'govx-pill', 'data-on': 'true' }, '声明与目录一致')))
        const statusBar = chosen && chosen.present !== false
          ? h('section', { className: 'govx-status' },
            h('div', { className: 'govx-marks' },
              h('div', { className: 'govx-mark' },
                h('span', { className: 'govx-kicker' }, '架构'),
                stageBadge(chosen.arch && chosen.arch.locked ? '已锁定' : '可首次搭建')),
              h('div', { className: 'govx-mark' },
                h('span', { className: 'govx-kicker' }, '文档方法'),
                methodMark),
              h('div', { className: 'govx-mark' },
                h('span', { className: 'govx-kicker' }, '人审'),
                h('span', { className: 'govx-pill', 'data-warn': pendingCount > 0 ? 'true' : undefined, 'data-on': pendingCount > 0 ? undefined : 'true' },
                  pendingCount > 0 ? ('待审 ' + pendingCount) : '无待审')),
              h('div', { className: 'govx-mark' },
                h('span', { className: 'govx-kicker' }, '闸门'),
                h('span', { className: 'govx-pill', 'data-bad': redCount > 0 ? 'true' : undefined, 'data-on': redCount > 0 ? undefined : 'true' },
                  redCount > 0 ? ('红灯 ' + redCount) : '无红灯'))),
            h('p', { className: 'govx-hint' },
              '这四个标记只描述当前区。「红灯」按每个闸门最新一份 verdict 计：pass 为 false，或 exit 不是 0，不看 6 小时。「待审」是人审记录里的哈希还没对上当前脚本。点闸门行上的「确认批准」才写入。交付前询问另看 6 小时内仍可用的合格 verdict，不在这四个标记里。'))
          : null

        // 待审审批横幅：打开工作区视图即见，直接列出待审闸门名 + 哈希 + 批准按钮，
        // 不必翻到下方闸门行去找「确认批准」。
        const reviewBanner = !isGlobal && pending.length > 0
          ? h('section', { className: 'govx-banner' },
            h('div', { className: 'govx-banner-head' },
              h('span', { className: 'govx-banner-title' }, '待你批准的闸门 · ' + pending.length + ' 个'),
              h('span', { className: 'govx-hint' }, '批准后写入本区 agent/gate-approvals.json，刷新不会跳回顶部')),
            h('div', { className: 'govx-banner-list' }, pending.map((p) =>
              h('div', { className: 'govx-banner-row', key: p.gate },
                h('code', { className: 'govx-gate-name' }, p.gate),
                h('span', { className: 'govx-pill', 'data-warn': 'true' }, '待审'),
                h('span', { className: 'govx-gate-hash' }, p.hash),
                h('button', {
                  className: 'govx-btn', 'data-primary': true,
                  disabled: state.busy, onClick: () => approveGate(p.gate),
                }, state.busy ? '批准中…' : '批准')))))
          : null

        const workspaceView = h('div', { className: 'govx-gates' },
          reviewBanner,
          statusBar,
          h('p', { className: 'govx-kicker' }, '这一区的文档方法'),
          archCard,
          fpCard,
          h('p', { className: 'govx-kicker' }, '人审这一区的闸门'),
          gateCard,
          lastCard)

        return h('div', { className: 'govx-page' },
          h('header', { className: 'govx-header' },
            h('div', { className: 'govx-header-top' },
              h('h2', { className: 'govx-h2' }, '治理环'),
              h('span', { className: 'govx-pill', 'data-on': 'true' },
                '版本 ' + (status.version || '?') + ' · 人审归宿主')),
            h('div', { className: 'govx-lead' },
              h('div', { className: 'govx-lead-item' },
                h('p', { className: 'govx-kicker' }, '主线 ① 盘能力 · 定工作流'),
                h('p', { className: 'govx-hint' }, '三问盘点：DSH 已有、插件可提供、最终需要。只读不写盘。')),
              h('div', { className: 'govx-lead-item' },
                h('p', { className: 'govx-kicker' }, '主线 ② 配插件 · 管配合'),
                h('p', { className: 'govx-hint' }, '同一件事只让一个插件做。写入、安装、批准都先准备再由人确认。')),
              h('div', { className: 'govx-lead-item' },
                h('p', { className: 'govx-kicker' }, '主线 ③ 看落点 · 基线对齐'),
                h('p', { className: 'govx-hint' }, '全景护栏一行一区：阶段 / 方法 / 闸门 / 待审 / 红灯。偏了就点「对齐」。'))),
            h('p', { className: 'govx-sub' },
              isGlobal
                ? '主线导览：盘能力与定工作流（三问）→ 配插件与管配合 → 看落点与基线对齐。定盘星、人与关口、全景护栏依次在下方；低权重诊断收在溯源匣。'
                : '现在看的是这一区。未锁定可首次搭建，锁定后只派发整理任务。待审闸门在下面点「确认批准」。'),
            h('details', { className: 'govx-details' },
              h('summary', null, '共享设施为什么不在各区里改'),
              h('p', { className: 'govx-hint' },
                '记忆体、Wiki 规则、验证 CLI、看板全项目一份，各区改不了。它们在左侧「全局配合」。'))),

          state.error ? h('div', { className: 'govx-err' }, state.error) : null,

          h('div', { className: 'govx-split' },
            wsColumn,
            isGlobal ? globalView : workspaceView))
      }

      return {
        inject: ['slots'],
        apply(ctx) {
          ensureStyle()
          const disposers = []
          disposers.push(ctx.slots.inject('main', () => ctx.slots.register(
            { name: 'main', key: PANEL_KEY }, Panel,
          )))
          disposers.push(ctx.slots.inject('sidebar.panellist', () => ctx.slots.register(
            { name: 'sidebar.panellist', id: PANEL_KEY, order: PANEL_ORDER, label: () => '治理环' },
            SidebarIcon,
          )))
          disposers.push(ctx.slots.inject('settings.plugins.tab', () => ctx.slots.register(
            { name: 'settings.plugins.tab', id: 'governance', order: 61, label: () => '治理环' },
            Panel,
          )))
          return () => { for (const d of disposers.reverse()) { try { d() } catch {} } }
        },
      }
    },
  })
} catch (error) {
  try { console.error('[dsh-governance] client bundle failed:', error) } catch {}
}
