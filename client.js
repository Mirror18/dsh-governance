// dsh-governance 设置面板（浏览器侧）：**项目整体架构看板**（2026-12-06 D-37 / D-38 / D-39）。
// 手写在 dsh 模块加载器格式里；整文件包在 try 里，出错也不会拖垮宿主 web。
//
// 用户定调（m01099 / m01214 / m01814 / m01846 / m02023）：
//  - 记忆体 / Wiki 规则 / CLI / 看板 / 工作流插件是**本机一份、全项目共享**的设施，
//    面板只做「它在不在位 / 被调成什么样 / 配置由谁写」的只读体检，没有勾选框；
//  - 「多一层目录」＝全局架构层：把各工作区里重复且不可更改的内容上提到一份可调的配置，
//    展示「DSH 用哪些工作流搭起来、插件之间怎么联动、本插件缝合了什么、能达到什么效果」；
//    这套描述不固定：定位、插件联动、验收说明在面板里分段改，JSON 只是高级入口；
//    插件升级后某条 gap 被填上就改掉或删掉；
//  - 「交付动作人审提醒」与宿主 DSH 原生 approval/policy 重复 → 已删除（不再有 toggle）；
//  - 闸门「验收通过条件」可在页面修改（写进本区 docs.gates.add 的 pass 描述）；
//  - 项目架构可由程序按 docs/ 目录分级判断（只读 fingerprint 体检：声明 vs 实况，
//    用通用型目录关键字宽松识别，声明永远优先，不改写 docs.method）；
//  - 每个项目只定「文档按哪套知识库方法搭」：选预设只影响第一次搭建，跑过会话即锁定，
//    之后靠派发整理任务到该工作区，由它自己的 agent 去改；
//  - D-39（m02544）：共有且各区改不了的内容只在「全局架构层」节点显示，工作区视图不显示；
//    识别规则内置只读、人类可读；闸门分「通用（根目录总表，只读）+ 本区自定义（可编辑）」；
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
  display: flex; flex-direction: column; gap: 14px;
  box-sizing: border-box; height: 100%; min-height: 0;
  /* 宿主把主面板塞进 overflow:hidden 的 centerCol，页面根必须自己滚动，否则内容被裁。 */
  overflow-y: auto; overscroll-behavior-y: contain;
  padding: 20px 24px 40px;
  color: var(--dsw-alias-label-primary, #e6e8ee); font-size: 13px; line-height: 1.5;
}
.govx-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.govx-h2 { margin: 0; font-size: 18px; font-weight: 600; }
.govx-gates { display: flex; flex-direction: column; gap: 10px; }
.govx-gate { display: flex; flex-direction: column; gap: 6px; padding: 10px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2, #2b2e3b); }
.govx-gate-head { display: flex; align-items: center; gap: 8px; }
.govx-gate-name { font-family: ui-monospace, monospace; font-size: 12px; }
.govx-gate-hash { margin-left: auto; font-family: ui-monospace, monospace; font-size: 11px; color: var(--dsw-alias-label-tertiary, #9aa3b2); }
.govx-pre { margin: 0; padding: 10px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2, #2b2e3b); font-size: 12px; overflow-x: auto; white-space: pre-wrap; word-break: break-word; max-height: 260px; }
.govx-title { margin: 0; font-size: 14px; font-weight: 600; }
.govx-sub { margin: 0; color: var(--dsw-alias-label-tertiary, #9aa3b2); font-size: 12px; }
.govx-card { display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--dsw-alias-border-l2, #34384a); border-radius: 8px; background: var(--dsw-alias-bg-layer-3, #22242f); }
.govx-card[data-accent=true] { border-color: var(--dsw-alias-state-business-primary, #4a7dff); }
.govx-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.govx-label { font-weight: 600; }
.govx-hint { color: var(--dsw-alias-label-tertiary, #9aa3b2); font-size: 12px; margin: 0; }
.govx-btn { appearance: none; flex: none; cursor: pointer; font: inherit; font-size: 12px; padding: 5px 11px; border-radius: 8px; color: inherit; border: 1px solid var(--dsw-alias-border-l2, #34384a); background: var(--dsw-alias-bg-layer-2, #2b2e3b); }
.govx-btn:hover:not(:disabled) { border-color: var(--dsw-alias-state-business-primary, #4a7dff); }
.govx-btn[data-primary=true] { border-color: var(--dsw-alias-state-business-primary, #4a7dff); }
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
.govx-textarea { width: 100%; box-sizing: border-box; min-height: 190px; resize: vertical; font-family: ui-monospace, monospace; font-size: 11px; line-height: 1.45; padding: 9px 10px; border-radius: 8px; color: inherit; border: 1px solid var(--dsw-alias-border-l2, #34384a); background: var(--dsw-alias-bg-layer-2, #2b2e3b); }
.govx-textarea:focus { outline: none; border-color: var(--dsw-alias-state-business-primary, #4a7dff); }
.govx-split { display: grid; grid-template-columns: 240px minmax(0, 1fr); gap: 14px; align-items: start; }
@media (max-width: 760px) { .govx-split { grid-template-columns: 1fr; } }
.govx-wslist { display: flex; flex-direction: column; gap: 4px; padding: 8px; border: 1px solid var(--dsw-alias-border-l2, #34384a); border-radius: 8px; background: var(--dsw-alias-bg-layer-3, #22242f); max-height: 620px; overflow-y: auto; }
.govx-ws { appearance: none; cursor: pointer; font: inherit; text-align: left; display: flex; flex-direction: column; gap: 3px; padding: 7px 9px; border-radius: 6px; border: 1px solid transparent; background: transparent; color: inherit; }
.govx-ws:hover { background: var(--dsw-alias-bg-layer-2, #2b2e3b); }
.govx-ws[data-active=true] { border-color: var(--dsw-alias-state-business-primary, #4a7dff); background: var(--dsw-alias-bg-layer-2, #2b2e3b); }
.govx-ws-name { font-size: 13px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.govx-ws-meta { display: flex; align-items: center; gap: 6px; font-size: 11px; color: var(--dsw-alias-label-tertiary, #9aa3b2); }
.govx-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; flex: none; }
.govx-dot[data-ok=true] { background: var(--dsw-alias-state-success-primary, #3fa86a); }
.govx-dot[data-ok=false] { background: var(--dsw-alias-state-warning-primary, #c9822f); }
.govx-cap { display: flex; flex-direction: column; gap: 4px; padding: 9px 10px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2, #2b2e3b); }
.govx-cap-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.govx-cap-title { font-weight: 600; font-size: 12px; }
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
.govx-stitch { padding: 10px 12px; border-radius: 8px; border: 1px solid var(--dsw-alias-state-business-primary, #4a7dff); background: rgba(74,125,255,.08); font-size: 12px; }
.govx-fp { display: flex; flex-wrap: wrap; gap: 6px; }
.govx-fp-item { font-size: 11px; padding: 2px 7px; border-radius: 6px; background: var(--dsw-alias-bg-layer-2, #2b2e3b); border: 1px solid var(--dsw-alias-border-l2, #34384a); }
.govx-topo { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 10px; margin-top: 8px; }
.govx-topo-node { display: flex; flex-direction: column; gap: 4px; padding: 10px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2, #2b2e3b); border: 1px solid var(--dsw-alias-border-l2, #34384a); }
.govx-topo-num { font-size: 11px; font-weight: 700; color: var(--dsw-alias-state-business-primary, #4a7dff); }
.govx-topo-title { font-size: 13px; font-weight: 600; }
.govx-topo-sub { font-size: 11px; color: var(--dsw-alias-label-tertiary, #9aa3b2); }
.govx-topo-flow { font-size: 11px; color: var(--dsw-alias-state-success-primary, #3fa86a); margin-top: 2px; }
.govx-score-badge { display: inline-flex; align-items: center; gap: 8px; padding: 4px 10px; border-radius: 8px; font-size: 12px; font-weight: 600; }
.govx-score-badge[data-level=high] { border: 1px solid var(--dsw-alias-state-success-primary, #3fa86a); color: var(--dsw-alias-state-success-primary, #3fa86a); }
.govx-score-badge[data-level=mid] { border: 1px solid var(--dsw-alias-state-warning-primary, #c9822f); color: var(--dsw-alias-state-warning-primary, #c9822f); }
.govx-score-badge[data-level=low] { border: 1px solid var(--dsw-alias-state-error-primary, #b4443f); color: var(--dsw-alias-state-error-primary, #b4443f); }
.govx-pill[data-bad=true] { color: var(--dsw-alias-state-error-primary, #b4443f); border-color: currentColor; }
.govx-dot[data-bad=true] { background: var(--dsw-alias-state-error-primary, #b4443f); }
.govx-status { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l2, #34384a); border-radius: 8px; background: var(--dsw-alias-bg-layer-3, #22242f); }
.govx-ws-flags { display: flex; flex-wrap: wrap; gap: 4px; }
.govx-flag { padding: 0 6px; font-size: 10px; }
.govx-line { display: flex; align-items: stretch; gap: 0; overflow-x: auto; padding: 2px 0 4px; }
.govx-line-node { flex: 1 1 0; min-width: 108px; display: flex; flex-direction: column; gap: 2px; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2, #34384a); background: var(--dsw-alias-bg-layer-2, #2b2e3b); }
.govx-line-node[data-state=ok] { border-color: var(--dsw-alias-state-success-primary, #3fa86a); }
.govx-line-node[data-state=warn] { border-color: var(--dsw-alias-state-warning-primary, #c9822f); }
.govx-line-node[data-state=bad] { border-color: var(--dsw-alias-state-error-primary, #b4443f); }
.govx-line-num { font-size: 11px; font-weight: 700; color: var(--dsw-alias-state-business-primary, #4a7dff); }
.govx-line-node[data-state=bad] .govx-line-num,
.govx-line-node[data-state=bad] .govx-line-title { color: var(--dsw-alias-state-error-primary, #b4443f); }
.govx-line-title { font-size: 12px; font-weight: 600; }
.govx-line-sub { font-size: 11px; color: var(--dsw-alias-label-tertiary, #9aa3b2); }
.govx-line-seg { flex: 0 0 16px; align-self: center; height: 2px; background: var(--dsw-alias-border-l2, #34384a); }
.govx-line-seg[data-state=ok] { background: var(--dsw-alias-state-success-primary, #3fa86a); }
.govx-line-seg[data-state=warn] { background: var(--dsw-alias-state-warning-primary, #c9822f); }
.govx-line-seg[data-state=bad] { background: var(--dsw-alias-state-error-primary, #b4443f); }
.govx-field { display: flex; flex-direction: column; gap: 3px; }
.govx-field-label { font-size: 12px; color: var(--dsw-alias-label-tertiary, #9aa3b2); }
.govx-textarea-s { min-height: 52px; }
.govx-details > summary { cursor: pointer; color: var(--dsw-alias-label-tertiary, #9aa3b2); font-size: 12px; }
.govx-details[open] > summary { margin-bottom: 6px; }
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

      // 五阶流水线的结构说明。工作区视图另有一条带红绿的实时线，这里只讲结构，不假装在体检。
      const ARCH_PIPELINE = [
        { id: 'memory', num: '01', title: '长期记忆', sub: 'Mnemon', state: 'idle', detail: '工作区物理隔离的记忆库，把经验和硬规则交给下一程。' },
        { id: 'task', num: '02', title: '任务协作', sub: 'Taskboard', state: 'idle', detail: '状态机推进、任务认领、验收清单。' },
        { id: 'run', num: '03', title: '执行环境', sub: 'Session', state: 'idle', detail: '在会话里做完，交付动作才会碰到门禁。' },
        { id: 'gate', num: '04', title: '独立裁决', sub: 'dsh-gate', state: 'idle', detail: '独立子进程跑闸门。通过放行，红灯留下。' },
        { id: 'reflow', num: '05', title: '失败沉淀', sub: 'Reflow', state: 'idle', detail: '红灯写进记忆回流，再回到长期记忆。' },
      ]

      function pipelineLine(stages) {
        if (!Array.isArray(stages) || stages.length === 0) return null
        const kids = []
        for (let i = 0; i < stages.length; i++) {
          const st = stages[i] || {}
          if (i > 0) {
            kids.push(h('span', {
              key: 'seg-' + (st.id || i),
              className: 'govx-line-seg',
              'data-state': st.state || 'idle',
              'aria-hidden': 'true',
            }))
          }
          kids.push(h('div', {
            key: st.id || ('n' + i),
            className: 'govx-line-node',
            'data-state': st.state || 'idle',
          },
          h('span', { className: 'govx-line-num' }, st.num || ''),
          h('span', { className: 'govx-line-title' }, st.title || ''),
          st.sub ? h('span', { className: 'govx-line-sub' }, st.sub) : null))
        }
        return h('div', { className: 'govx-line' }, kids)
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

      function matchGateNames(result) {
        if (!result) return []
        const list = Array.isArray(result.recommendedGates)
          ? result.recommendedGates
          : (Array.isArray(result.requiredGates) ? result.requiredGates : [])
        return list.map((g) => (typeof g === 'string' ? g : (g && g.name) || '')).filter(Boolean)
      }

      function matchChecklist(result) {
        if (!result) return []
        const list = Array.isArray(result.checklist)
          ? result.checklist
          : (Array.isArray(result.recommendedDoD) ? result.recommendedDoD : [])
        return list.filter((x) => typeof x === 'string' && x !== '')
      }

      function copyText(text) {
        let copied = false
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text)
            copied = true
          }
        } catch {}
        if (!copied) {
          try {
            const ta = document.createElement('textarea')
            ta.value = text
            document.body.appendChild(ta)
            ta.select()
            copied = document.execCommand('copy')
            ta.remove()
          } catch {}
        }
        return copied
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
          // 0.12.0 工作流生态插件与缝合蓝图交互状态
          activeSnippet: null,
          snippetLoading: false,
          diagnoseResult: null,
          fullPatch: null,
          fullPatchLoading: false,
          taskMatchTitle: '',
          taskMatchResult: null,
          taskMatchLoading: false,
          reflowMessage: null,
          memWarmupLoading: false,
          memWarmupMsg: null,
          crossTargetWs: '',
          crossTaskTitle: '',
          crossTaskDesc: '',
          crossTaskUrgency: 'normal',
          crossEnvelope: null,
          crossLoading: false,
          crossError: null,
        })

        // D-39（用户 m02544）：识别规则 fingerprints 是内置只读的，不进可编辑 JSON。
        // 服务端 writeGlobalArch 也会强制回填，这里先把它从文本框里剔掉，避免「看着能改」。
        const workspaceId = React.useMemo(() => readWorkspaceIdentity(props), [])

        const load = React.useCallback(async (which) => {
          setState((s) => ({ ...s, phase: 'loading', error: null }))
          try {
            const status = await callApi('GET')
            const info = await callApi('POST', { action: 'arch', workspaceId: which || workspaceId || undefined })
            const list = Array.isArray(info.workspaces) ? info.workspaces : []
            const chosen = which || workspaceId || (list[0] && list[0].title) || ''
            const draft = editableArchObject(info.globalArch || {})
            setState((s) => ({
              ...s, phase: 'ready', status, info, busy: false, last: null,
              selected: s.selected || chosen,
              preset: s.preset || (Array.isArray(info.presets) && info.presets[0] ? info.presets[0].name : ''),
              globalJson: JSON.stringify(draft, null, 2),
              globalDraft: draft,
              globalDirty: false,
              globalJsonError: null,
              globalEpoch: (s.globalEpoch || 0) + 1,
              gateDraft: {},
              newGate: { name: '', script: '', pass: '' },
            }))
          } catch (error) {
            setState((s) => ({ ...s, phase: 'error', status: null, info: null, error: error.message, busy: false }))
          }
        }, [workspaceId])

        React.useEffect(() => { load() }, [load])

        // 选节点：GLOBAL_NODE 是「全局架构层」，其余是工作区标题。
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
          await load(state.selected)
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
          if (result.ok) await load(result.title || undefined)
        }, [state.newPath, state.newTitle, load])

        const runGate = React.useCallback(async (gate) => {
          if (!state.selected) return
          setState((s) => ({ ...s, busy: true, last: null, error: null }))
          const payload = await callApiRaw('POST', {
            action: 'gate', gate: 'gate', args: [gate], workspaceId: state.selected,
          })
          setState((s) => ({ ...s, busy: false, last: payload }))
        }, [state.selected])

        const copyApprove = React.useCallback((item) => {
          const cmd = 'dsh-gate approve ' + item.gate
          const copied = copyText(cmd)
          setState((s) => ({ ...s, last: { ok: true, message: copied ? ('已复制：' + cmd) : ('请手动执行：' + cmd) } }))
        }, [])

        // ------------------------------------------------ 全局架构层：分段文字是主入口，JSON 只是高级入口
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
          if (result.ok) await load(state.selected)
        }, [state.globalJson, state.selected, load])

        // ------------------------------------------------ 闸门验收通过条件：编辑 + 保存
        const editGate = React.useCallback((name, field, value) => {
          setState((s) => ({
            ...s,
            gateDraft: { ...s.gateDraft, [name]: { ...(s.gateDraft[name] || {}), [field]: value } },
          }))
        }, [])

        const saveGate = React.useCallback(async (gate) => {
          const draft = state.gateDraft[gate.name] || {}
          const pass = draft.pass !== undefined ? draft.pass : (gate.pass || '')
          const body = {
            action: 'gate-set', workspaceId: state.selected,
            gate: { name: gate.name, script: gate.script, pass, why: gate.why || '' },
          }
          setState((s) => ({ ...s, busy: true, error: null, last: null }))
          const result = await callApiRaw('POST', body)
          setState((s) => ({ ...s, busy: false, last: result }))
          if (result.ok) await load(state.selected)
        }, [state.gateDraft, state.selected, load])

        const editNewGate = React.useCallback((field, value) => {
          setState((s) => ({ ...s, newGate: { ...s.newGate, [field]: value } }))
        }, [])

        // D-39：本区自定义闸门新增。只有「自定义」那一栏能写；通用闸门（与根目录总表一致）
        // 只读，不经过这个入口。
        const addCustomGate = React.useCallback(async () => {
          const g = state.newGate
          if (!g.name || !g.script) return
          setState((s) => ({ ...s, busy: true, error: null, last: null }))
          const result = await callApiRaw('POST', {
            action: 'gate-set', workspaceId: state.selected,
            gate: { name: g.name, script: g.script, pass: g.pass || '' },
          })
          setState((s) => ({
            ...s, busy: false, last: result,
            newGate: result.ok ? { name: '', script: '', pass: '' } : s.newGate,
          }))
          if (result.ok) await load(state.selected)
        }, [state.newGate, state.selected, load])

        const loadSnippet = React.useCallback(async (pluginId) => {
          setState((s) => ({ ...s, snippetLoading: true, activeSnippet: null }))
          const res = await callApiRaw('POST', { action: 'stitch-snippet', pluginId })
          setState((s) => ({ ...s, snippetLoading: false, activeSnippet: { pluginId, ...res } }))
        }, [])

        const runDiagnosis = React.useCallback(async () => {
          setState((s) => ({ ...s, busy: true, diagnoseResult: null }))
          const res = await callApiRaw('POST', { action: 'stitch-diagnose' })
          setState((s) => ({ ...s, busy: false, diagnoseResult: res }))
        }, [])

        const loadFullPatch = React.useCallback(async () => {
          setState((s) => ({ ...s, fullPatchLoading: true }))
          const res = await callApiRaw('POST', { action: 'full-stitch-config' })
          setState((s) => ({ ...s, fullPatchLoading: false, fullPatch: res.config || null }))
        }, [])

        const runAutoReflow = React.useCallback(async () => {
          if (!state.selected) return
          setState((s) => ({ ...s, busy: true, reflowMessage: null }))
          const res = await callApiRaw('POST', { action: 'auto-reflow', workspaceId: state.selected })
          setState((s) => ({
            ...s, busy: false,
            reflowMessage: res.ok ? (res.message || '红灯已自动回流') : ('回流失败：' + (res.error || res.message)),
          }))
          if (res.ok) await load(state.selected)
        }, [state.selected, load])

        const runTaskMatch = React.useCallback(async () => {
          if (!state.selected || !state.taskMatchTitle) return
          setState((s) => ({ ...s, taskMatchLoading: true, taskMatchResult: null }))
          const res = await callApiRaw('POST', {
            action: 'match-task',
            workspaceId: state.selected,
            task: { title: state.taskMatchTitle },
          })
          setState((s) => ({ ...s, taskMatchLoading: false, taskMatchResult: res.ok ? res : null }))
        }, [state.selected, state.taskMatchTitle])

        const runMemoryWarmup = React.useCallback(async () => {
          setState((s) => ({ ...s, memWarmupLoading: true, memWarmupMsg: null }))
          try {
            const res = await callApiRaw('POST', { action: 'memory-warmup', workspaceId: state.selected })
            if (res.ok) {
              setState((s) => ({
                ...s,
                memWarmupLoading: false,
                memWarmupMsg: `成功注入 ${res.injectedLength} 字符的核心架构规则至 MEMORY.md！`,
              }))
              await load(state.selected)
            } else {
              setState((s) => ({ ...s, memWarmupLoading: false, memWarmupMsg: `热身失败: ${res.message}` }))
            }
          } catch (err) {
            setState((s) => ({ ...s, memWarmupLoading: false, memWarmupMsg: `热身异常: ${err.message}` }))
          }
        }, [state.selected, load])

        const runCrossTaskPrepare = React.useCallback(async () => {
          if (!state.crossTargetWs || !state.crossTaskTitle) return
          setState((s) => ({ ...s, crossLoading: true, crossEnvelope: null, crossError: null }))
          try {
            const res = await callApiRaw('POST', {
              action: 'cross-task-prepare',
              sourceWorkspaceId: state.selected,
              targetWorkspaceId: state.crossTargetWs,
              title: state.crossTaskTitle,
              description: state.crossTaskDesc,
              urgency: state.crossTaskUrgency
            })
            if (res.ok) {
              setState((s) => ({ ...s, crossLoading: false, crossEnvelope: res.envelope, crossError: null }))
            } else {
              setState((s) => ({
                ...s,
                crossLoading: false,
                crossError: '生成跨区信封失败：' + (res.message || '请求未成功'),
              }))
            }
          } catch (err) {
            setState((s) => ({
              ...s,
              crossLoading: false,
              crossError: '生成跨区信封失败：' + (err && err.message ? err.message : '请求异常'),
            }))
          }
        }, [state.selected, state.crossTargetWs, state.crossTaskTitle, state.crossTaskDesc, state.crossTaskUrgency])

        const copyMatch = React.useCallback(() => {
          const result = state.taskMatchResult
          if (!result) return
          const gates = matchGateNames(result)
          const dod = matchChecklist(result)
          const text = [
            gates.length ? ('需通过闸门：' + gates.join('、')) : '',
            result.pipelineAdvice || '',
            dod.length ? ('推荐验收清单：\n' + dod.map((d) => '- ' + d).join('\n')) : '',
          ].filter(Boolean).join('\n')
          const copied = copyText(text)
          setState((s) => ({ ...s, last: { ok: true, message: copied ? '已复制推演结果' : '复制失败，请手动选择文字' } }))
        }, [state.taskMatchResult])

        const fillCrossFromMatch = React.useCallback(() => {
          const result = state.taskMatchResult
          if (!result) return
          const gates = matchGateNames(result)
          const dod = matchChecklist(result)
          const block = [
            result.pipelineAdvice || '',
            gates.length ? ('需通过闸门：' + gates.join('、')) : '',
            dod.length ? ('推荐验收清单：\n' + dod.map((d) => '- ' + d).join('\n')) : '',
          ].filter(Boolean).join('\n')
          setState((s) => ({
            ...s,
            crossTaskTitle: s.crossTaskTitle || s.taskMatchTitle,
            crossTaskDesc: s.crossTaskDesc ? (s.crossTaskDesc + '\n\n' + block) : block,
            crossError: null,
            last: { ok: true, message: '已填入跨区任务信封。生成前可以再改标题和说明。' },
          }))
        }, [state.taskMatchResult, state.taskMatchTitle])

        if (state.phase === 'loading') {
          return h('div', { className: 'govx-page' },
            h('p', { className: 'govx-hint' }, '正在读取项目整体架构…'))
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
        const stitch = info.stitch || { items: [], summary: {} }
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

        // -------------------------------------------------------------- 左列
        const globalNode = h('button', {
          className: 'govx-ws', 'data-active': String(isGlobal),
          onClick: () => select(GLOBAL_NODE),
        },
        h('span', { className: 'govx-ws-name' }, '全局架构层（本机一份）'),
        h('span', { className: 'govx-ws-meta' },
          h('span', { className: 'govx-dot', 'data-ok': true }),
          h('span', null, '本机一份 · 可调')))

        const wsColumn = h('aside', { className: 'govx-wslist' },
          h('div', { className: 'govx-label', style: { padding: '2px 9px 6px' } }, '架构节点'),
          globalNode,
          h('div', { className: 'govx-label', style: { padding: '8px 9px 6px' } },
            '工作区（' + workspaces.length + '）'),
          workspaces.map((w) => {
            const arch = w.arch || {}
            const sig = w.signals || {}
            const meta = [
              arch.locked ? '已锁定' : '可首次搭建',
              w.methodLabel ? w.methodLabel : (w.scheme ? '自有方案' : '未定方法'),
            ].join(' · ')
            const flags = []
            if (w.present !== false && sig.mismatch) flags.push(h('span', { key: 'mm', className: 'govx-pill govx-flag', 'data-warn': 'true' }, '不一致'))
            if (w.present !== false && sig.pending > 0) flags.push(h('span', { key: 'pd', className: 'govx-pill govx-flag', 'data-warn': 'true' }, sig.pending > 1 ? ('待审 ' + sig.pending) : '待审'))
            if (w.present !== false && sig.red > 0) flags.push(h('span', { key: 'rd', className: 'govx-pill govx-flag', 'data-bad': 'true' }, sig.red > 1 ? ('红灯 ' + sig.red) : '红灯'))
            const bad = w.present !== false && sig.red > 0
            const warn = !bad && (arch.locked !== true || sig.mismatch || sig.pending > 0)
            return h('button', {
              key: w.id, className: 'govx-ws',
              'data-active': String(!isGlobal && w.title === selected),
              disabled: w.present === false,
              onClick: () => select(w.title),
            },
            h('span', { className: 'govx-ws-name' }, w.title),
            h('span', { className: 'govx-ws-meta' },
              h('span', {
                className: 'govx-dot',
                'data-bad': bad ? 'true' : undefined,
                'data-ok': bad ? undefined : String(!warn),
              }),
              h('span', null, w.present === false ? '目录不在了' : meta)),
            flags.length > 0 ? h('span', { className: 'govx-ws-flags' }, flags) : null)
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

        // ------------------------------------------- 工作流生态插件与缝合全景（Stitch Ecosystem）
        const stitchItems = Array.isArray(stitch.items) ? stitch.items : []
        const stitchSummary = stitch.summary || {}
        const stitchCard = h('section', { className: 'govx-card', 'data-accent': true },
          h('div', { className: 'govx-row' },
            h('div', null,
              h('div', { className: 'govx-label' }, '工作流插件缝合'),
              h('p', { className: 'govx-hint' }, '五个插件怎么接成一条工作流。')),
            h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' } },
              h('span', { className: 'govx-pill', 'data-on': 'true' },
                (stitchSummary.total || 0) + ' 核心组件 / ' + (stitchSummary.configured || 0) + ' 处调优 / ' + (stitchSummary.patched || 0) + ' 补丁'),
              h('button', {
                className: 'govx-btn', 'data-primary': true, disabled: state.busy,
                onClick: runDiagnosis,
              }, state.busy ? '诊断中…' : '一键生态体检'),
              h('button', {
                className: 'govx-btn', disabled: state.fullPatchLoading,
                onClick: state.fullPatch ? () => setState((s) => ({ ...s, fullPatch: null })) : loadFullPatch,
              }, state.fullPatch ? '收起完整补丁' : '查看推荐配置补丁'))),
          h('div', { className: 'govx-cap' },
            h('div', { className: 'govx-cap-head' },
              h('span', { className: 'govx-cap-title' }, '五阶流水线')),
            h('p', { className: 'govx-hint' }, '结构说明。某个工作区哪一段红了，看那个工作区里的实时线。'),
            pipelineLine(ARCH_PIPELINE),
            h('details', { className: 'govx-details' },
              h('summary', null, '每一段在做什么'),
              h('div', { className: 'govx-gates' }, ARCH_PIPELINE.map((st) =>
                h('p', { className: 'govx-hint', key: st.id }, st.num + ' ' + st.title + '（' + st.sub + '）：' + st.detail))))),
          state.fullPatch
            ? h('div', { className: 'govx-cap' },
              h('div', { className: 'govx-cap-head' },
                h('span', { className: 'govx-cap-title' }, '全平台推荐生态配置补丁（cordis.patch.yml）'),
                h('span', { className: 'govx-pill', 'data-on': 'true' }, '覆盖 5 大插件')),
              h('p', { className: 'govx-hint' }, '可将以下配置片段合入 ~/.dsh/profiles/web/cordis.patch.yml 以对齐各插件核心调优：'),
              h('pre', { className: 'govx-pre', style: { maxHeight: '280px' } }, state.fullPatch))
            : null,
          state.diagnoseResult
            ? h('div', { className: 'govx-cap' },
              h('div', { className: 'govx-cap-head' },
                h('span', { className: 'govx-cap-title' }, '生态配置对齐体检结果'),
                h('span', { className: 'govx-pill', 'data-on': String(state.diagnoseResult.overallAligned === true) },
                  state.diagnoseResult.overallAligned ? '完全对齐' : '存在待调优项')),
              h('p', { className: 'govx-hint' }, state.diagnoseResult.recommendation),
              Array.isArray(state.diagnoseResult.diagnoses)
                ? h('div', { className: 'govx-gates', style: { marginTop: '6px' } },
                  state.diagnoseResult.diagnoses.map((d) => h('div', { className: 'govx-gate', key: d.id },
                    h('div', { className: 'govx-gate-head' },
                      h('span', { className: 'govx-label' }, d.name),
                      h('span', { className: 'govx-pill', 'data-on': String(d.aligned) }, d.aligned ? '已对齐' : '建议调整')),
                    Array.isArray(d.missingConfigs) && d.missingConfigs.length > 0
                      ? h('p', { className: 'govx-hint' }, '建议补充配置：' + d.missingConfigs.map((m) => m.key).join('、'))
                      : null)))
                : null)
            : null,
          h('div', { className: 'govx-gates' },
            stitchItems.map((item) => {
              const hasActiveSnippet = state.activeSnippet && state.activeSnippet.pluginId === item.id
              return h('div', { className: 'govx-gate', key: item.id },
                h('div', { className: 'govx-gate-head' },
                  h('span', { className: 'govx-label' }, item.name),
                  h('code', { className: 'govx-gate-name' }, item.id),
                  h('span', { className: 'govx-hint' }, item.status && item.status.version ? item.status.version : ''),
                  h('span', { className: 'govx-pill', 'data-on': String(item.status && item.status.installed === true) },
                    item.status && item.status.installed ? '已就绪' : '未检测到'),
                  Array.isArray(item.patches) && item.patches.length > 0
                    ? h('span', { className: 'govx-pill', 'data-warn': 'true' }, item.patches.length + ' 处补丁')
                    : null),
                h('p', { className: 'govx-hint', style: { fontWeight: '500', color: 'var(--dsw-alias-label-primary, #e6e8ee)' } },
                  '核心需求（Why）：' + item.why),
                h('div', { className: 'govx-cap' },
                  h('div', { className: 'govx-cap-head' },
                    h('span', { className: 'govx-cap-title' }, '关键配置调优与业务效果（Configs & Effects）')),
                  Array.isArray(item.configs)
                    ? item.configs.map((cfg) => h('div', { key: cfg.key, style: { marginBottom: '4px' } },
                      h('div', { style: { display: 'flex', gap: '6px', alignItems: 'center' } },
                        h('code', null, cfg.key + '=' + String(cfg.recommended)),
                        h('span', { className: 'govx-src', 'data-layer': 'project' }, cfg.why)),
                      h('p', { className: 'govx-hint', style: { marginLeft: '8px' } }, '效果：' + cfg.effect)))
                    : null),
                Array.isArray(item.patches) && item.patches.length > 0
                  ? h('div', { className: 'govx-cap' },
                    h('div', { className: 'govx-cap-head' },
                      h('span', { className: 'govx-cap-title' }, '定制补丁与故障防护（Patches）')),
                    item.patches.map((pat) => h('div', { key: pat.id },
                      h('span', { className: 'govx-label' }, pat.id + '：' + pat.desc),
                      h('p', { className: 'govx-hint' }, '防护效果：' + pat.effect))))
                  : null,
                h('div', { className: 'govx-stitch' },
                  h('span', { className: 'govx-label' }, '缝合目标与协同闭环（Stitch Synergy）：'),
                  h('p', { className: 'govx-hint' },
                    typeof item.stitch === 'object' && item.stitch
                      ? (item.stitch.role ? '【' + item.stitch.role + '】' : '') + (item.stitch.description || '')
                      : String(item.stitch || ''))),
                h('div', { className: 'govx-row', style: { marginTop: '4px' } },
                  h('button', {
                    className: 'govx-btn', disabled: state.snippetLoading,
                    onClick: () => loadSnippet(item.id),
                  }, state.snippetLoading && state.activeSnippet && state.activeSnippet.pluginId === item.id ? '生成中…' : '查看推荐配置补丁 (YAML/JSON)'),
                  hasActiveSnippet
                    ? h('button', {
                      className: 'govx-btn',
                      onClick: () => setState((s) => ({ ...s, activeSnippet: null })),
                    }, '收起')
                    : null),
                hasActiveSnippet && state.activeSnippet.ok
                  ? h('pre', { className: 'govx-pre', style: { marginTop: '8px' } }, state.activeSnippet.snippet)
                  : null)
            })))

        // ------------------------------------------- 全局架构层：定位 / 联动 / 验收说明可编辑，JSON 是高级入口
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
              h('div', { className: 'govx-label' }, '全局架构层（本机一份，可调）'),
              h('p', { className: 'govx-hint' },
                '改的是所有区看到的说明，不改判定。' + (ga.display ? (' 文件：' + ga.display) : ''))),
            h('span', { className: 'govx-pill', 'data-on': String(ga.present === true) },
              ga.present === true ? '已保存' : '内置默认')),
          h('div', { className: 'govx-label' }, '定位'),
          textField('本插件在缝什么', draftStitch, (value) => patchDraft((d) => ({ ...d, stitch: value })), false),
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
              className: 'govx-textarea', value: state.globalJson, spellCheck: false,
              onChange: (e) => editGlobalJson(e.target.value),
            })),
          h('div', { className: 'govx-row' },
            h('button', {
              className: 'govx-btn', 'data-primary': true,
              disabled: state.busy || !state.globalDirty || !!state.globalJsonError, onClick: saveGlobal,
            }, state.busy ? '保存中…' : '保存全局架构'),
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

        // ------------------------------------------- 目录指纹（只读体检）
        const presetPicker = h('select', {
          className: 'govx-input', value: presetName, disabled: state.busy,
          onChange: (e) => setPreset(e.target.value),
        }, presets.map((p) => h('option', { key: p.name, value: p.name }, p.label || p.name)))
        const dispatchBtn = h('button', {
          className: 'govx-btn', 'data-primary': true,
          disabled: state.busy || !presetName, onClick: dispatchArch,
        }, state.busy ? '派发中…' : '派发整理任务')
        const fpDispatch = Boolean(
          chosen && chosen.present !== false && chosen.arch && chosen.arch.locked && fp && fp.mismatch
        )

        const fpCard = h('section', { className: 'govx-card' },
          h('div', { className: 'govx-row' },
            h('div', null,
              h('div', { className: 'govx-label' }, '目录指纹：声明 vs 实况'),
              h('p', { className: 'govx-hint' }, '声明优先。指纹只对照，不改写 docs.method。')),
            fp && fp.mismatch
              ? h('span', { className: 'govx-pill', 'data-warn': true }, '声明与实况不一致')
              : h('span', { className: 'govx-pill', 'data-on': 'true' }, '一致 / 仅供参考')),
          fpDispatch
            ? h('div', { className: 'govx-row' }, presetPicker, dispatchBtn)
            : null,
          fp && fp.mismatch && chosen && chosen.arch && !chosen.arch.locked
            ? h('p', { className: 'govx-hint' }, '尚未锁定。要定方法，用下面的首次搭建。')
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
              '当前看的是全局架构层（左侧第一个节点）。选一个工作区，就能看到它的首次搭建 / 锁定状态、闸门与目录指纹。'))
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
              h('span', { className: 'govx-pill', 'data-on': false }, '未锁定')),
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
              h('span', { className: 'govx-pill', 'data-on': true }, '已锁定')),
            h('p', { className: 'govx-hint' },
              '当前方法：' + (chosen.methodLabel || chosen.method || '未声明')
              + (chosen.entry ? ' · 入口 ' + chosen.entry : '')
              + '。锁定区不在这里改文件。'),
            fp && fp.mismatch
              ? h('p', { className: 'govx-hint' }, '目录和声明不一致。派发整理任务在上面的目录指纹旁边。')
              : h('div', { className: 'govx-row' }, presetPicker, dispatchBtn))
        }

        // ------------------------------------------- 闸门分层：通用（只读）+ 本区自定义（可编辑）
        // D-39（m02544）：「闸门的编写，可以参考 agents.md 的写法，项目一份，根目录有一份总的分层的，
        // 并且跟项目的是一致的。也就是分通用性和各自项目自定义的。」
        // 通用闸门＝根目录总表（DEFAULT_GATES），与项目里的一致，这里只读；
        // 本区自定义＝docs.gates.add（source==='project'），验收通过条件可编辑、可新增。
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
              h('span', { className: 'govx-gate-hash' }, p ? p.hash : (approved[gate.name] || '—'))),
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
              }, state.busy ? '运行中…' : '运行闸门'),
              h('button', { className: 'govx-btn', onClick: () => copyApprove({ gate: gate.name }) }, '复制 approve 命令')))
        }

        const gateCard = h('section', { className: 'govx-card' },
          h('div', { className: 'govx-row' },
            h('div', null,
              h('div', { className: 'govx-label' }, '闸门：通用 + 本区自定义'),
              h('p', { className: 'govx-hint' }, '通用闸门只读。本区自定义的验收条件可改。'),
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
              // ② 本区自定义闸门：可编辑验收通过条件。
              h('div', { className: 'govx-label' }, '本区自定义闸门（docs.gates.add · 可编辑）'),
              customGates.length === 0
                ? h('p', { className: 'govx-hint' }, '暂无自定义闸门。')
                : customGates.map((g) => gateRow(g, true)),
              // 新增自定义闸门的小表单
              h('div', { className: 'govx-cap' },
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
                  h('div', { className: 'govx-gates' }, gates.filter((g) => !effectiveGates.some((e) => e.name === g)).map((g) =>
                    h('div', { className: 'govx-row', key: 'extra-' + g },
                      h('code', { className: 'govx-gate-name' }, g),
                      h('button', { className: 'govx-btn', disabled: state.busy, onClick: () => runGate(g) }, '运行闸门')))))
                : null),
          pending.length > 0
            ? h('p', { className: 'govx-hint' },
              '待审 ' + pending.length + ' 个：批准要由你在终端执行 dsh-gate approve <名称>，agent 不得自己批准。')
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
        //    只在「全局架构层」节点显示；
        //  - 工作区视图只显示本区的东西：首次搭建/锁定、目录指纹体检、闸门（通用只读 + 自定义可编辑）。
        const globalView = h('div', { className: 'govx-gates' },
          stitchCard,       // 0.12.0 工作流生态插件与缝合全景蓝图
          globalCard,       // 联动配合 / 缝合 / 可编辑 JSON
          rulesCard,        // 识别规则（内置只读，人类可读）
          injectionsCard,   // AGENTS.md / skills（只读）
          sharedCard,       // 共享设施（只读）
          pluginCard,       // 工作流插件（只读）
          lastCard,
          h('section', { className: 'govx-card' },
            h('div', { className: 'govx-row' },
              h('div', null,
                h('div', { className: 'govx-label' }, '判定分层'),
                h('p', { className: 'govx-hint' },
                  '判定层 CLI 在自己的进程里跑脚本，插件只 spawn 与弹 ask，agent 在 bash 里调用。'
                  + '本插件不重复实现记忆体 / Wiki / 看板，只把它们缝成一条不跑偏的工作流。')),
              h('span', { className: 'govx-pill' }, 'CLI: ' + (gateInfo.cli || '—')))))

        // ------------------------------------------- 本区流水线：一条线，红灯那一段标红
        const pipeView = info.pipelineView || {}
        const pipeScore = typeof pipeView.score === 'number' ? pipeView.score : null
        const scoreLevel = pipeScore == null ? null : (pipeScore >= 90 ? 'high' : (pipeScore >= 70 ? 'mid' : 'low'))
        const unreflowedCount = pipeView.unreflowedFailures || 0
        const pendingReflow = pipeView.pendingReflow || 0
        const liveStages = Array.isArray(pipeView.stages) ? pipeView.stages : []
        const matchedGates = matchGateNames(state.taskMatchResult)
        const matchedDod = matchChecklist(state.taskMatchResult)

        const synergyCard = h('section', { className: 'govx-card', 'data-accent': pendingReflow > 0 },
          h('div', { className: 'govx-row' },
            h('div', null,
              h('div', { className: 'govx-label' }, '流水线'),
              h('p', { className: 'govx-hint' }, '记忆、协作、执行、裁决、沉淀。红的是红灯。')),
            h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
              scoreLevel
                ? h('span', { className: 'govx-score-badge', 'data-level': scoreLevel }, '协同健康度 ' + pipeScore + '/100')
                : null,
              pendingReflow > 0
                ? h('span', { className: 'govx-pill', 'data-bad': 'true' }, pendingReflow + ' 处红灯待沉淀')
                : h('span', { className: 'govx-pill', 'data-on': 'true' }, '没有待沉淀的红灯'),
              unreflowedCount > 0
                ? h('button', {
                  className: 'govx-btn', disabled: state.busy,
                  onClick: runAutoReflow,
                }, state.busy ? '回流中…' : ('红灯回流 (' + unreflowedCount + ')'))
                : null)),
          state.reflowMessage
            ? h('div', { className: 'govx-pill', 'data-on': 'true', style: { padding: '6px 12px' } }, state.reflowMessage)
            : null,
          liveStages.length > 0 ? pipelineLine(liveStages) : h('p', { className: 'govx-hint' }, '还没有这条流水线的读数。'),
          h('details', { className: 'govx-details' },
            h('summary', null, '五阶分别是什么'),
            h('div', { className: 'govx-gates' }, ARCH_PIPELINE.map((st) =>
              h('p', { className: 'govx-hint', key: 'live-' + st.id }, st.num + ' ' + st.title + '：' + st.detail)))),
          h('div', { className: 'govx-cap' },
            h('div', { className: 'govx-cap-head' },
              h('span', { className: 'govx-cap-title' }, '推演联动门禁')),
            h('p', { className: 'govx-hint' }, '输入任务标题，看要过哪些闸门、验收清单写什么。'),
            h('div', { className: 'govx-row', style: { marginTop: '4px' } },
              h('input', {
                className: 'govx-input',
                placeholder: '输入任务标题，如：修改文档索引并提交代码',
                value: state.taskMatchTitle,
                onChange: (e) => setState((s) => ({ ...s, taskMatchTitle: e.target.value })),
                onKeyDown: (e) => { if (e.key === 'Enter') runTaskMatch() },
              }),
              h('button', {
                className: 'govx-btn', 'data-primary': true,
                disabled: state.taskMatchLoading || !state.taskMatchTitle,
                onClick: runTaskMatch,
              }, state.taskMatchLoading ? '推演中…' : '推演联动门禁')),
            state.taskMatchResult
              ? h('div', { className: 'govx-stitch', style: { marginTop: '8px' } },
                h('div', { className: 'govx-label' }, '需通过 ' + matchedGates.length + ' 项闸门'),
                state.taskMatchResult.pipelineAdvice
                  ? h('p', { className: 'govx-hint' }, state.taskMatchResult.pipelineAdvice)
                  : null,
                h('div', { className: 'govx-gates', style: { marginTop: '4px' } },
                  matchedGates.map((name) => h('div', { className: 'govx-row', key: name },
                    h('code', { className: 'govx-gate-name' }, name)))),
                h('div', { className: 'govx-label', style: { marginTop: '6px' } }, '推荐验收清单'),
                h('ul', { className: 'govx-steps' }, matchedDod.map((dod, i) => h('li', { key: i }, dod))),
                h('div', { className: 'govx-row', style: { marginTop: '8px' } },
                  h('button', { className: 'govx-btn', onClick: copyMatch }, '复制'),
                  h('button', { className: 'govx-btn', onClick: fillCrossFromMatch }, '填入跨区任务信封')))
              : null))

        const memStatus = info.memoryStatus || null
        const memoryGovernorCard = h('section', { className: 'govx-card' },
          h('div', { className: 'govx-cap-head' },
            h('span', { className: 'govx-cap-title' }, '记忆中枢'),
            memStatus
              ? h('span', { className: 'govx-pill', 'data-on': memStatus.healthScore >= 70, 'data-warn': memStatus.healthScore < 70 },
                  '健康分: ' + memStatus.healthScore + ' / 100')
              : null),
          h('p', { className: 'govx-hint' }, '看本区记忆库是否空转。'),
          h('details', { className: 'govx-details' },
            h('summary', null, '存在哪'),
            h('p', { className: 'govx-hint' }, '路径在 ~/.mnemon/workspaces/<sha256>。热记忆空了可以注入架构契约。')),
          memStatus ? h('div', { className: 'govx-stitch', style: { marginTop: '8px' } },
            h('div', { className: 'govx-gates' },
              h('div', { className: 'govx-row' },
                h('strong', null, '记忆存储路径:'),
                h('code', { className: 'govx-gate-name' }, memStatus.storageDir)),
              h('div', { className: 'govx-row' },
                h('span', null, '冷知识文档 (documents): ' + memStatus.documents.activeCount + ' 篇活跃'),
                h('span', null, '热记忆 ' + memStatus.runtime.memorySizeBytes + ' 字节'),
                h('span', { className: 'govx-pill', 'data-warn': memStatus.runtime.isEmpty ? 'true' : undefined, 'data-on': memStatus.runtime.isEmpty ? undefined : 'true' },
                  memStatus.runtime.isEmpty ? '空转' : '正常')),
              memStatus.warnings.length > 0
                ? h('div', { className: 'govx-err', style: { marginTop: '4px' } }, memStatus.warnings.join('；'))
                : null,
              state.memWarmupMsg
                ? h('div', { className: 'govx-pill', 'data-on': 'true', style: { marginTop: '4px' } }, state.memWarmupMsg)
                : null,
              h('div', { style: { marginTop: '8px' } },
                h('button', {
                  className: 'govx-btn', 'data-primary': true,
                  disabled: state.memWarmupLoading,
                  onClick: runMemoryWarmup
                }, state.memWarmupLoading ? '注入并热身中…' : '一键注入架构契约并热身记忆体')))) : null)

        const otherWorkspaces = (info.workspaces || []).filter((w) => w.id !== selected && w.present)
        const crossDispatchCard = h('section', { className: 'govx-card' },
          h('div', { className: 'govx-cap-head' },
            h('span', { className: 'govx-cap-title' }, '跨工作区任务')),
          h('p', { className: 'govx-hint' }, '把任务说明和验收清单装进信封，派到另一个工作区。'),
          state.crossError ? h('div', { className: 'govx-err' }, state.crossError) : null,
          h('div', { className: 'govx-gates', style: { marginTop: '8px' } },
            h('div', { className: 'govx-row' },
              h('span', { className: 'govx-label', style: { width: '80px' } }, '目标工作区:'),
              h('select', {
                className: 'govx-input',
                value: state.crossTargetWs,
                onChange: (e) => setState((s) => ({ ...s, crossTargetWs: e.target.value }))
              },
                h('option', { value: '' }, '-- 选择目标工作区 --'),
                otherWorkspaces.map((w) => h('option', { key: w.id, value: w.id }, w.title + ' (' + (w.method || '未声明') + ')')))),
            h('div', { className: 'govx-row' },
              h('span', { className: 'govx-label', style: { width: '80px' } }, '任务主题:'),
              h('input', {
                className: 'govx-input',
                placeholder: '简短祈使句，如：重写鉴权中间件并对齐新接口规范',
                value: state.crossTaskTitle,
                onChange: (e) => setState((s) => ({ ...s, crossTaskTitle: e.target.value }))
              })),
            h('label', { className: 'govx-field' },
              h('span', { className: 'govx-field-label' }, '协同说明'),
              h('textarea', {
                className: 'govx-textarea govx-textarea-s',
                placeholder: '背景要求、改动范围与交付约束',
                value: state.crossTaskDesc,
                onChange: (e) => setState((s) => ({ ...s, crossTaskDesc: e.target.value })),
              })),
            h('div', { className: 'govx-row' },
              h('span', { className: 'govx-label', style: { width: '80px' } }, '紧急度:'),
              h('select', {
                className: 'govx-input',
                style: { width: '130px' },
                value: state.crossTaskUrgency,
                onChange: (e) => setState((s) => ({ ...s, crossTaskUrgency: e.target.value }))
              },
                h('option', { value: 'normal' }, '普通 (normal)'),
                h('option', { value: 'urgent' }, '紧急 (urgent)'),
                h('option', { value: 'relaxed' }, '宽松 (relaxed)')),
              h('button', {
                className: 'govx-btn', 'data-primary': true,
                disabled: state.crossLoading || !state.crossTargetWs || !state.crossTaskTitle,
                onClick: runCrossTaskPrepare
              }, state.crossLoading ? '组装中…' : '生成跨区任务信封')),
            state.crossEnvelope ? h('div', { className: 'govx-stitch', style: { marginTop: '8px' } },
              h('div', { className: 'govx-label' }, '任务标题: ' + state.crossEnvelope.title),
              h('div', { className: 'govx-hint', style: { whiteSpace: 'pre-wrap', margin: '4px 0' } }, state.crossEnvelope.description),
              h('div', { className: 'govx-label', style: { marginTop: '6px' } }, '自动生成 DoD 验收清单：'),
              h('ul', { className: 'govx-steps' }, (state.crossEnvelope.checklist || []).map((c, i) => h('li', { key: i }, c)))) : null))

        const sig = (chosen && chosen.signals) || {}
        const pendingCount = gateInfo && gateInfo.ok === true ? pending.length : (sig.pending || 0)
        const redCount = typeof sig.red === 'number'
          ? sig.red
          : Object.values(info.latestVerdicts || {}).filter((v) => v && v.verdict === 'FAIL').length
        const methodMismatch = Boolean(fp && fp.ok !== false && fp.mismatch)
        const statusBar = chosen && chosen.present !== false
          ? h('section', { className: 'govx-status' },
            h('span', { className: 'govx-pill', 'data-on': String(Boolean(chosen.arch && chosen.arch.locked)) },
              chosen.arch && chosen.arch.locked ? '已锁定' : '可首次搭建'),
            !fp || fp.ok === false
              ? h('span', { className: 'govx-pill' }, '目录未体检')
              : (methodMismatch
                ? h('span', { className: 'govx-pill', 'data-warn': 'true' },
                  '声明 ' + (fp.declared || '—') + ' · 目录 ' + (fp.inferred || '—'))
                : (!fp.declared
                  ? h('span', { className: 'govx-pill' }, fp.inferred ? ('未声明 · 目录像 ' + fp.inferred) : '未声明方法')
                  : h('span', { className: 'govx-pill', 'data-on': 'true' }, '声明与目录一致'))),
            h('span', { className: 'govx-pill', 'data-warn': pendingCount > 0 ? 'true' : undefined, 'data-on': pendingCount > 0 ? undefined : 'true' },
              pendingCount > 0 ? ('待审 ' + pendingCount) : '无待审'),
            h('span', { className: 'govx-pill', 'data-bad': redCount > 0 ? 'true' : undefined, 'data-on': redCount > 0 ? undefined : 'true' },
              redCount > 0 ? ('红灯 ' + redCount) : '无红灯'))
          : null

        const workspaceView = h('div', { className: 'govx-gates' },
          statusBar,
          gateCard,
          fpCard,
          archCard,
          synergyCard,
          memoryGovernorCard,
          crossDispatchCard,
          lastCard)

        return h('div', { className: 'govx-page' },
          h('header', { className: 'govx-header' },
            h('div', null,
              h('h2', { className: 'govx-h2' }, '项目整体架构'),
              h('p', { className: 'govx-sub' },
                isGlobal
                  ? '本机一份可调的说明：插件怎么联动、缝合了什么、验收怎么写。'
                  : '本区只定文档方法。未锁定可首次搭建，锁定后只派发整理任务。'),
              h('details', { className: 'govx-details' },
                h('summary', null, '共享设施为什么不在各区里改'),
                h('p', { className: 'govx-hint' },
                  '记忆体、Wiki 规则、验证 CLI、看板全项目一份，各区改不了。它们在左侧「全局架构层」。'))),
            h('span', { className: 'govx-pill', 'data-on': 'true' },
              '版本 ' + (status.version || '?') + ' · 人审归宿主')),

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
            { name: 'sidebar.panellist', id: PANEL_KEY, order: PANEL_ORDER, label: () => '项目架构' },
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
