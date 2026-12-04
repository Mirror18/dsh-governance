// dsh-governance 设置面板（浏览器侧）。
// 手写在 dsh 模块加载器格式里；整文件包在 try 里，出错也不会拖垮宿主 web。
try {
  window.__ModuleLoader__.load({
    id: 'dsh-governance',
    factory(require) {
      const React = require('react')
      const h = React.createElement

      const STYLE_ID = 'dsh-governance-style'
      const ROUTE = '/dsh-governance'

      const CSS = `
.govx-root { display: flex; flex-direction: column; gap: 14px; color: var(--dsw-alias-label-primary, #e6e8ee); font-size: 13px; line-height: 1.5; max-width: 720px; }
.govx-title { margin: 0; font-size: 14px; font-weight: 600; }
.govx-sub { margin: 0; color: var(--dsw-alias-label-tertiary, #9aa3b2); font-size: 12px; }
.govx-card { display: flex; flex-direction: column; gap: 10px; padding: 12px; border: 1px solid var(--dsw-alias-border-l2, #34384a); border-radius: 8px; background: var(--dsw-alias-bg-layer-3, #22242f); }
.govx-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.govx-label { font-weight: 600; }
.govx-hint { color: var(--dsw-alias-label-tertiary, #9aa3b2); font-size: 12px; margin: 0; }
.govx-btn { appearance: none; flex: none; cursor: pointer; font: inherit; font-size: 12px; padding: 5px 11px; border-radius: 8px; color: inherit; border: 1px solid var(--dsw-alias-border-l2, #34384a); background: var(--dsw-alias-bg-layer-2, #2b2e3b); }
.govx-btn:hover:not(:disabled) { border-color: var(--dsw-alias-state-business-primary, #4a7dff); }
.govx-btn:disabled { opacity: .55; cursor: default; }
.govx-pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 9px; border-radius: 999px; font-size: 12px; border: 1px solid var(--dsw-alias-border-l2, #34384a); }
.govx-pill[data-on=true] { color: var(--dsw-alias-state-success-primary, #3fa86a); border-color: currentColor; }
.govx-pill[data-on=false] { color: var(--dsw-alias-label-tertiary, #9aa3b2); }
.govx-err { padding: 8px 10px; border-radius: 8px; font-size: 12px; border: 1px solid var(--dsw-alias-state-error-primary, #b4443f); background: rgba(180,68,63,.12); }
.govx-list { margin: 0; padding-left: 18px; color: var(--dsw-alias-label-secondary, #b9c0cd); font-size: 12px; }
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

      async function callApi(method, body) {
        const response = await fetch(ROUTE, {
          method,
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: body === undefined ? undefined : JSON.stringify(body),
          credentials: 'same-origin',
        })
        let payload = null
        try { payload = await response.json() } catch { payload = null }
        if (!response.ok || !payload || payload.ok !== true) {
          throw new Error(payload && payload.message ? payload.message : ('HTTP ' + response.status))
        }
        return payload
      }

      function Panel() {
        const [state, setState] = React.useState({ phase: 'loading', status: null, error: null, busy: false })

        const load = React.useCallback(async () => {
          setState((s) => ({ ...s, phase: 'loading', error: null }))
          try {
            const data = await callApi('GET')
            setState({ phase: 'ready', status: data, error: null, busy: false })
          } catch (error) {
            setState({ phase: 'error', status: null, error: error.message, busy: false })
          }
        }, [])

        React.useEffect(() => { load() }, [load])

        const toggle = React.useCallback(async () => {
          const current = state.status && state.status.askEnabled === true
          setState((s) => ({ ...s, busy: true, error: null }))
          try {
            const data = await callApi('POST', { action: 'set', askEnabled: !current })
            setState({ phase: 'ready', status: data, error: null, busy: false })
          } catch (error) {
            setState((s) => ({ ...s, busy: false, error: error.message }))
          }
        }, [state.status])

        if (state.phase === 'loading') {
          return h('div', { className: 'govx-root' },
            h('p', { className: 'govx-hint' }, '正在读取治理环设置…'))
        }
        if (state.phase === 'error') {
          return h('div', { className: 'govx-root' },
            h('div', { className: 'govx-err' }, '读取失败：' + state.error),
            h('div', { className: 'govx-row' },
              h('button', { className: 'govx-btn', onClick: load }, '重试')))
        }

        const status = state.status || {}
        const on = status.askEnabled === true

        return h('div', { className: 'govx-root' },
          h('div', null,
            h('h3', { className: 'govx-title' }, '治理环'),
            h('p', { className: 'govx-sub' }, '结构强制层 · 高危操作升级人审（ask）· 不含自动拒绝与 verdict 放行')),
          state.error ? h('div', { className: 'govx-err' }, state.error) : null,
          h('div', { className: 'govx-card' },
            h('div', { className: 'govx-row' },
              h('div', null,
                h('div', { className: 'govx-label' }, '高危操作人审提醒'),
                h('p', { className: 'govx-hint' }, on
                  ? '命中高危模式（如改全局配置、重启服务、全局安装）时会请求你批准。'
                  : '当前关闭：所有工具调用直接放行，不打断工作流。')),
              h('div', { className: 'govx-row' },
                h('span', { className: 'govx-pill', 'data-on': String(on) }, on ? '已开启' : '已关闭'),
                h('button', {
                  className: 'govx-btn',
                  disabled: state.busy,
                  onClick: toggle,
                }, state.busy ? '处理中…' : (on ? '关闭' : '开启')))),
            h('p', { className: 'govx-hint' },
              '版本 ' + (status.version || '?') + ' · 开关会持久化到本机状态文件，重启后仍生效。')),
          h('div', { className: 'govx-card' },
            h('div', { className: 'govx-label' }, '它会提醒哪些操作'),
            h('ul', { className: 'govx-list' },
              h('li', null, '改全局配置（cordis.patch.yml 等 profile 补丁文件）'),
              h('li', null, '重启或停止 systemd 服务'),
              h('li', null, '全局安装 / 卸载 npm 包（-g / --global）'),
              h('li', null, '收尾提交时缺项（若配置了收尾三件状态）')),
            h('p', { className: 'govx-hint' },
              '文本匹配为提醒层，不是安全边界：漏匹配不会多问，也不会误拦——最终由你批准。')))
      }

      return {
        inject: ['slots'],
        apply(ctx) {
          ensureStyle()
          ctx.slots.inject('settings.plugins.tab', () => ctx.slots.register(
            { name: 'settings.plugins.tab', id: 'governance', order: 61, label: () => '治理环' },
            Panel,
          ))
        },
      }
    },
  })
} catch (error) {
  try { console.error('[dsh-governance] client bundle failed:', error) } catch {}
}
