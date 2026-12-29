window.__ModuleLoader__.load({
  id: '@local/dsh-generative-ui',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const ns = 'local.generative-ui'

    // Hosts a page may reach under each network setting; index.js describes them to the model.
    // Plain http stays blocked in all of them: that is where this app and other local services listen.
    const SOURCES = {
      open: 'https: wss:',
      cdn: 'https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com https://esm.sh https://fonts.googleapis.com https://fonts.gstatic.com',
      offline: '',
    }
    const policy = network => `default-src ${SOURCES[network]} data: blob: 'unsafe-inline' 'unsafe-eval'; frame-src 'none'; form-action 'none'`
    // Never add allow-same-origin: it would give pages the app's origin.
    const SANDBOX = 'allow-scripts allow-forms allow-downloads'
    const ALLOW = 'clipboard-write *; fullscreen *'
    // Browsers pause rendering in a frame without height, and the page could then never grow again.
    const MIN_HEIGHT = 24
    const MAX_HEIGHT = 4000
    // A click keeps a page activated for up to 5 s in Chromium, so this pause limits it to one message per click.
    const SEND_PAUSE = 5000

    // CSS variables offered to pages and the host tokens they follow.
    const THEME = {
      bg: '--dsw-alias-bg-base', surface: '--dsw-alias-interactive-bg-hover', border: '--dsw-alias-border-l2',
      text: '--dsw-alias-label-primary', muted: '--dsw-alias-label-secondary', accent: '--dsw-alias-state-business-primary',
      good: '--dsw-alias-state-success-primary', warn: '--dsw-alias-state-warn-primary', bad: '--dsw-alias-state-error-primary',
      font: '--dsw-font-family', mono: '--ds-font-family-code', size: '--dsh-content-font-size',
    }

    // shellScript and pageScript run inside the frames as source text, so they use nothing from this scope.

    // Outer frame: holds the network policy and relays messages. The page lives one frame deeper, where
    // frame-src also stops it from navigating itself to another site.
    function shellScript(sandbox, allow) {
      let page, preview
      addEventListener('message', ({ source, data }) => {
        if (source === parent) {
          if (data.type === 'theme') document.documentElement.style.colorScheme = data.scheme
          if (data.type === 'preview') preview = data
          if (data.type !== 'page') return page?.contentWindow.postMessage(data, '*')
          preview = undefined
          page = document.createElement('iframe')
          page.sandbox = sandbox
          page.allow = allow
          page.style.visibility = 'hidden'
          page.srcdoc = data.html
          document.body.append(page)
        } else if (page && source === page.contentWindow) {
          if (data?.type === 'loaded') {
            // The previous page stays visible until its replacement has something to show.
            for (const frame of document.querySelectorAll('iframe')) if (frame !== page) frame.remove()
            page.style.visibility = ''
            if (preview) page.contentWindow.postMessage(preview, '*')
          }
          // Only a click inside the page activates this frame, so a page cannot do these on its own.
          if (['send', 'open'].includes(data?.type) && !navigator.userActivation.isActive) return
          parent.postMessage(data, '*')
        }
      })
      parent.postMessage({ type: 'ready' }, '*')
    }

    function pageScript() {
      const post = data => parent.postMessage(data, '*')
      const root = document.documentElement
      window.dsh = { send: text => post({ type: 'send', text: String(text) }) }

      let width = innerWidth
      let followsViewport = false
      const contentHeight = () => Math.ceil(Math.max(root.getBoundingClientRect().height, document.body.scrollHeight))
      const measure = () => { if (!followsViewport) post({ type: 'height', height: contentHeight() }) }
      addEventListener('resize', () => {
        // At an unchanged width only a vh-sized page overflows right after the host fits its frame.
        // Following it further would grow the frame forever.
        followsViewport = innerWidth === width && (followsViewport || contentHeight() > innerHeight)
        width = innerWidth
      })
      addEventListener('DOMContentLoaded', () => {
        post({ type: 'loaded' })
        measure()
        const observer = new ResizeObserver(measure)
        observer.observe(root)
        observer.observe(document.body)
      })
      addEventListener('load', measure)

      addEventListener('message', ({ source, data }) => {
        if (source !== parent) return
        if (data.type === 'theme') document.getElementById('dsh-theme').textContent = data.css
        // Scripts inserted through innerHTML do not run, so an unfinished page only shows its markup.
        if (data.type === 'preview') document.body.innerHTML = data.html
      })

      addEventListener('click', (event) => {
        const link = event.target.closest?.('a[href]')
        if (!link || event.defaultPrevented) return
        const href = link.getAttribute('href')
        // In a srcdoc document '#id' resolves against the app's URL.
        if (href.startsWith('#')) document.getElementById(href.slice(1))?.scrollIntoView()
        else if (/^https?:/i.test(href)) post({ type: 'open', url: href })
        else return
        event.preventDefault()
      })
      addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !event.defaultPrevented) post({ type: 'escape' })
      })

      const fail = text => post({ type: 'error', text })
      addEventListener('securitypolicyviolation', event => fail(`Blocked by the sandbox: ${event.blockedURI} (${event.effectiveDirective})`))
      addEventListener('unhandledrejection', ({ reason }) => fail(String(reason?.message ?? reason)))
      addEventListener('error', ({ message, target }) => {
        if (message?.startsWith('ResizeObserver loop')) return
        fail(message || `Could not load ${target.src || target.href || target.localName}`)
      }, true)
    }

    const shell = network => `<!doctype html><meta http-equiv="Content-Security-Policy" content="${policy(network)}">`
      + '<style>body{margin:0;overflow:hidden}iframe{position:absolute;inset:0;width:100%;height:max(100%,480px);border:0}</style>'
      + `<body><script>(${shellScript})('${SANDBOX}','${ALLOW}')</script>`

    const pageHtml = (source, css) => `<!doctype html><style id="dsh-theme">${css}</style><script>(${pageScript})()</script>`
      + source.replace(/^\s*<!doctype[^>]*>/i, '')

    function themeCss(element, scheme) {
      const style = getComputedStyle(element)
      const variables = Object.entries(THEME).map(([name, token]) => `--dsh-${name}:${style.getPropertyValue(token)}`)
      return `:root{color-scheme:${scheme};${variables.join(';')}}`
        + 'body{margin:0;color:var(--dsh-text);font:var(--dsh-size,14px)/1.6 var(--dsh-font)}'
    }

    const filePath = code => /^\s*([^<\n]+\.html?)\s*$/i.exec(code)?.[1]

    // Last known height per block, so reopening a session does not shift the transcript as pages load.
    const heights = new Map()

    const zh = {
      frame: '交互页面', building: '正在生成页面…', expand: '展开', collapse: '收起', code: '查看代码', hideCode: '隐藏代码',
      failed: '页面出错：', unreadable: '无法读取文件：', fix: '让模型修复', fixRequest: '你刚才生成的交互页面出错了，请修复：',
      sent: '已发送，几秒后可再次发送。', busy: '输入框正忙，请稍后再试。',
      network: '联网范围',
      open: '任何 HTTPS 地址', openHint: '地图、外部图片和公开接口都能用。页面里的数据可能被发到外部。',
      cdn: '只允许常用 CDN', cdnHint: '能加载 three.js、D3 这类库，用不了地图、外部图片和公开接口。',
      offline: '完全离线', offlineHint: '不能加载任何外部资源，复杂图表和 3D 会受限。',
      send: '页面里的点击怎么回到对话',
      direct: '点击后直接发送', directHint: '立即以你的名义发出，一次点击最多一条。',
      composer: '放进输入框', composerHint: '你确认或修改后，自己按发送。',
      live: '选择后立即生效。更改联网范围会重新载入已打开的页面。', saveFailed: '没有保存成功，请重试。',
    }
    const en = {
      frame: 'Interactive page', building: 'Building the page…', expand: 'Expand', collapse: 'Collapse', code: 'View code', hideCode: 'Hide code',
      failed: 'Page error: ', unreadable: 'Could not read the file: ', fix: 'Ask for a fix', fixRequest: 'The interactive page you just made failed. Please fix it: ',
      sent: 'Sent. You can send again in a few seconds.', busy: 'The message box is busy. Try again in a moment.',
      network: 'Network access',
      open: 'Any HTTPS address', openHint: 'Maps, remote images and public APIs work. Data in a page may leave this computer.',
      cdn: 'Common CDNs only', cdnHint: 'Libraries such as three.js and D3 load. Maps, remote images and public APIs do not.',
      offline: 'Offline', offlineHint: 'Nothing loads from other hosts, which limits complex charts and 3D.',
      send: 'How clicks in a page reach the chat',
      direct: 'Send right away', directHint: 'Goes out as your message at once, at most one per click.',
      composer: 'Put in the message box', composerHint: 'You review or edit the text, then send it yourself.',
      live: 'Changes apply right away. Changing network access reloads open pages.', saveFailed: 'Could not save. Try again.',
    }

    const styles = `
      .generative-ui-panel { position:static; display:flex; flex-direction:column; width:100%; height:auto; max-width:none; max-height:none; margin:0; padding:0; box-sizing:border-box; border:0; background:none; color:var(--dsw-alias-label-primary); }
      .generative-ui-panel > iframe { display:block; flex:none; width:100%; border:0; }
      .generative-ui-bar { display:flex; align-items:center; gap:12px; min-height:24px; font-size:12px; line-height:18px; color:var(--dsw-alias-label-tertiary); }
      .generative-ui-status { flex:1; min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
      .generative-ui-bar button { flex:none; padding:2px 0; border:0; background:none; font:inherit; color:inherit; cursor:pointer; }
      .generative-ui-bar button:hover { color:var(--dsw-alias-label-primary); }
      .generative-ui-panel:modal { position:fixed; inset:48px 24px 24px; width:auto; padding:12px 16px 8px; border:1px solid var(--dsw-alias-border-l2); border-radius:12px; background:var(--dsw-alias-bg-base); overflow:hidden; }
      .generative-ui-panel::backdrop { background:rgba(0,0,0,.4); }
      .generative-ui-panel:modal > iframe { flex:1; min-height:0; }
    `
    const settingsStyles = `
      .generative-ui-settings { display:flex; flex-direction:column; gap:20px; color:var(--dsw-alias-label-primary); font-size:14px; line-height:20px; }
      .generative-ui-settings fieldset { display:flex; flex-direction:column; gap:10px; min-width:0; margin:0; padding:0; border:0; }
      .generative-ui-settings legend { margin-bottom:10px; padding:0; font-weight:500; }
      .generative-ui-settings label { display:flex; gap:8px; cursor:pointer; }
      .generative-ui-settings fieldset:disabled label { opacity:.5; cursor:default; }
      .generative-ui-settings input { flex:none; width:14px; height:14px; margin:3px 0; accent-color:var(--dsw-alias-state-business-primary); }
      .generative-ui-settings small { display:block; color:var(--dsw-alias-label-secondary); font-size:12px; line-height:18px; }
      .generative-ui-settings p { margin:0; color:var(--dsw-alias-label-tertiary); font-size:12px; line-height:18px; }
      .generative-ui-settings [role=alert] { color:var(--dsw-alias-state-error-primary); }
    `

    return {
      inject: ['slots', 'locale', 'theme', 'sessions', 'configForms', 'remote', 'remote.workspaceFiles'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(ns, { en, zh }))

        const settings = ctx.configForms.get('generative-ui')
        const subscribe = listener => settings.subscribe(listener)
        const snapshot = () => settings.getSnapshot()
        const useSettings = () => React.useSyncExternalStore(subscribe, snapshot)

        // DSH reads files by absolute path, on the execution host when the session works on one.
        function locate(sessionId, path) {
          const { session } = ctx.sessions.binding(sessionId)
          const host = session.projections.faceOf('workingDirectoryHost').getSnapshot()
          const absolute = /^(\/|\\\\|[a-z]:[/\\])/i.test(path) ? path : `${session.executionWorkingDirectory()}/${path}`
          return host ? { path: absolute, hostId: host.id } : { path: absolute }
        }

        function Settings({ t }) {
          const { value, writable } = useSettings()
          const [failed, setFailed] = React.useState(false)
          if (!value) return null
          async function choose(field, option) {
            setFailed(false)
            setFailed(!await settings.set(field, option).catch(() => false))
          }
          const group = (field, options) => h('fieldset', { disabled: !writable },
            h('legend', null, t(field)),
            options.map(option => h('label', { key: option },
              h('input', { type: 'radio', name: `generative-ui-${field}`, checked: value[field] === option, onChange: () => choose(field, option) }),
              h('span', null, t(option), h('small', null, t(`${option}Hint`))))))
          return h('div', { className: 'generative-ui-settings' },
            h('style', null, settingsStyles),
            group('network', ['open', 'cdn', 'offline']),
            group('send', ['direct', 'composer']),
            failed ? h('p', { role: 'alert' }, t('saveFailed')) : h('p', null, t('live')))
        }

        function UiBlock({ code, streaming, children, sessionId, useTheme, t }) {
          // Undefined until DSH has read the settings; pages wait for it instead of starting with a wider policy.
          const options = useSettings().value
          const theme = useTheme(state => state.active)
          const scheme = theme.colorScheme
          const panel = React.useRef(null)
          const frame = React.useRef(null)
          const [near, setNear] = React.useState(streaming)
          const [ready, setReady] = React.useState(0)
          const [file, setFile] = React.useState()
          const [height, setHeight] = React.useState(() => heights.get(code) ?? 320)
          const [notice, setNotice] = React.useState()
          const [delivery, setDelivery] = React.useState()
          const sending = React.useRef(false)
          const [expanded, setExpanded] = React.useState(false)
          const [showCode, setShowCode] = React.useState(false)

          const path = filePath(code)
          const finished = !streaming || /<\/html>\s*$/i.test(code)
          const html = path ? file : code
          const hasMarkup = code.includes('<')
          const post = message => frame.current?.contentWindow.postMessage(message, '*')

          function send(text) {
            if (sending.current || !text.trim()) return
            setExpanded(false)
            const scope = ctx.sessions.scope(sessionId)
            const conversation = scope.get('conversation')
            if (options.send === 'composer') {
              const added = conversation.input.requestDraftInitialization(
                ctx.sessions.binding(sessionId), { prompt: text, whenDraftExists: 'append' }) === 'applied'
              setDelivery(added ? undefined : 'busy')
              if (added) conversation.input.for(scope).focus()
              return
            }
            sending.current = true
            setDelivery('sent')
            const release = () => {
              sending.current = false
              setDelivery(undefined)
            }
            // DSH shows the reason when the Host refuses a message; the page can then try again at once.
            conversation.send(text).then(() => setTimeout(release, SEND_PAUSE), release)
          }

          function receive(message) {
            switch (message?.type) {
              case 'ready': return setReady(count => count + 1)
              case 'escape': return setExpanded(false)
              case 'height': {
                // An expanded page has its own layout; the inline height waits for it to come back.
                if (expanded || !(message.height >= 0)) return
                const next = Math.min(Math.max(message.height, MIN_HEIGHT), MAX_HEIGHT)
                if (finished) heights.set(code, next)
                return setHeight(next)
              }
              case 'error':
                if (finished) setNotice(current => current ?? { text: t('failed') + message.text, error: String(message.text) })
                return
              case 'send': return send(String(message.text))
              case 'open':
                if (/^https?:/i.test(message.url)) window.open(message.url, '_blank', 'noopener')
            }
          }
          const latest = React.useRef()
          latest.current = { code, receive }

          React.useEffect(() => {
            const onMessage = ({ source, data }) => {
              if (frame.current && source === frame.current.contentWindow) latest.current.receive(data)
            }
            window.addEventListener('message', onMessage)
            return () => window.removeEventListener('message', onMessage)
          }, [])

          // Pages in a long transcript start when they come close to the viewport, then stay alive.
          React.useEffect(() => {
            if (near) return
            const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) setNear(true) }, { scrollMargin: '800px' })
            observer.observe(panel.current)
            return () => observer.disconnect()
          }, [near])

          React.useEffect(() => {
            if (!near || !finished || !path) return
            const abort = new AbortController()
            void ctx.remote.workspaceFiles.readBytes(sessionId, locate(sessionId, path), {}, abort.signal).then((result) => {
              if (abort.signal.aborted) return
              if (result.ok) setFile(new TextDecoder().decode(result.value.data))
              else setNotice({ text: t('unreadable') + result.error.message })
            })
            return () => abort.abort()
          }, [near, finished, path, sessionId])

          React.useEffect(() => {
            if (ready) post({ type: 'theme', scheme, css: themeCss(panel.current, scheme) })
          }, [ready, theme])

          React.useEffect(() => {
            if (!ready || !finished || html === undefined) return
            setNotice(undefined)
            post({ type: 'page', html: pageHtml(html, themeCss(panel.current, scheme)) })
          }, [ready, finished, html])

          React.useEffect(() => {
            if (!ready || finished || !hasMarkup) return
            post({ type: 'page', html: pageHtml('<body>', themeCss(panel.current, scheme)) })
            let shown
            const timer = setInterval(() => {
              if (shown === latest.current.code) return
              shown = latest.current.code
              post({ type: 'preview', html: shown })
            }, 250)
            return () => clearInterval(timer)
          }, [ready, finished, hasMarkup])

          // showModal moves the panel to the top layer without reparenting it, so the page keeps its state.
          React.useLayoutEffect(() => {
            if (!expanded) return
            const dialog = panel.current
            dialog.showModal()
            return () => dialog.close()
          }, [expanded])

          const status = delivery ? t(delivery) : finished ? notice?.text : t('building')
          return h('div', { style: expanded ? { height: height + 24 } : undefined },
            h('style', null, styles),
            // Inline, this is a closed dialog that the styles keep visible.
            h('dialog', { ref: panel, className: 'generative-ui-panel', closedby: 'any', onClose: () => setExpanded(false),
              role: expanded ? 'dialog' : 'group', 'aria-modal': expanded || undefined, 'aria-label': t('frame') },
              near && options ? h('iframe', { key: options.network, ref: frame, title: t('frame'), srcDoc: shell(options.network), sandbox: SANDBOX, allow: ALLOW,
                style: { height: expanded ? undefined : height, colorScheme: scheme } })
                : h('div', { style: { height } }),
              h('div', { className: 'generative-ui-bar' },
                h('span', { className: 'generative-ui-status', role: 'status', title: status }, status),
                notice?.error && h('button', { type: 'button', onClick: () => send(t('fixRequest') + notice.error) }, t('fix')),
                !expanded && h('button', { type: 'button', 'aria-expanded': showCode, onClick: () => setShowCode(!showCode) }, t(showCode ? 'hideCode' : 'code')),
                h('button', { type: 'button', 'aria-expanded': expanded, onClick: () => setExpanded(!expanded) }, t(expanded ? 'collapse' : 'expand')))),
            showCode && children)
        }

        ctx.slots.inject('conversation.chat.markdown.fence', () => ctx.slots.register({
          name: 'conversation.chat.markdown.fence', key: 'ui', id: 'generative-ui', locale: ns,
        }, UiBlock))
        ctx.slots.inject('plugins.bundle.config', () => ctx.slots.register({
          name: 'plugins.bundle.config', key: '@local/dsh-generative-ui', locale: ns,
        }, Settings))
      },
    }
  },
})
