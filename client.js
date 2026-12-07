/**
 * Connection targets — Client half.
 *
 * One sidebar-foot entry and a frame-wide panel that records servers, databases,
 * and RDS endpoints. The panel only edits registry metadata; an agent obtains
 * usable credentials through the `targets_use` tool, which writes a 0600 file.
 */

window.__ModuleLoader__.load({
  id: 'dsh-connection-targets',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const NS = 'connection-targets'
    const API = 'api/connection-targets'
    const h24 = (size) => size ?? 16

    const KINDS = {
      ssh: { label: 'SSH', badge: 'SSH', en: 'SSH', port: 22, database: false, jump: false },
      mysql: { label: 'MySQL / RDS', badge: 'MySQL', en: 'MySQL / RDS', port: 3306, database: true, jump: true },
      postgres: { label: 'PostgreSQL / RDS', badge: 'PG', en: 'PostgreSQL / RDS', port: 5432, database: true, jump: true },
      redis: { label: 'Redis', badge: 'Redis', en: 'Redis', port: 6379, database: false, jump: true },
      mongodb: { label: 'MongoDB', badge: 'Mongo', en: 'MongoDB', port: 27017, database: true, jump: true },
      sqlserver: { label: 'SQL Server', badge: 'MSSQL', en: 'SQL Server', port: 1433, database: true, jump: true },
    }
    const KIND_ORDER = ['ssh', 'mysql', 'postgres', 'redis', 'mongodb', 'sqlserver']

    const ZH = {
      title: '连接目标',
      subtitle: '服务器、数据库与 RDS 的登录信息；会话按需取用',
      trigger: '连接目标',
      add: '新增目标',
      refresh: '刷新',
      close: '关闭',
      collect: '采集信息',
      collecting: '采集中…',
      edit: '编辑',
      delete: '删除',
      confirmDelete: '确认删除',
      cancel: '取消',
      save: '保存',
      saving: '保存中…',
      loading: '正在读取…',
      loadFailed: '读取目标失败：{message}',
      empty: '还没有连接目标',
      emptyHint: '点击右上角「新增目标」登记一台服务器或一个数据库。',
      status: '状态',
      statusOk: '已采集',
      statusIdle: '未采集',
      statusError: '采集失败',
      passwordSaved: '已保存',
      passwordUnsaved: '未保存',
      kind: '类型',
      name: '名称',
      host: '地址',
      port: '端口',
      user: '登录用户',
      database: '数据库',
      jump: '跳板服务器',
      noJump: '不经过跳板',
      role: '用途',
      note: '备注',
      password: '登录密码',
      passwordKeep: '已保存密码，留空则不修改',
      passwordHint: '密码保存在本机 DSH 凭据库；会话用 targets_use 取 0600 临时文件，不会出现在结果里。',
      clearPassword: '清除已保存密码',
      basic: '基本信息',
      hostname: '主机名',
      os: '系统',
      kernel: '内核',
      arch: '架构',
      cpu: 'CPU',
      cores: '核',
      memory: '内存',
      disk: '根分区',
      uptime: '运行时长',
      addresses: '地址',
      checkedAt: '最后采集',
      lastError: '最近一次采集失败：{message}',
      collectHint: '采集通过 SSH 执行只读命令（hostname、uname、/proc、df），不需要 sudo；只对 SSH 目标可用。',
      sshpassMissing: '本机没有 sshpass，密码登录不可用；请安装 sshpass 或配置 SSH 公钥。',
      jumpHint: '跳板只登记关系，插件不建隧道；会话里用 ssh -J 或先取跳板凭据。',
      useHint: '给智能体用：targets_list → targets_use <id>，拿到 0600 凭据文件后再登录。',
      pickPlaceholder: '搜索名称、地址或 id…',
      pickEmpty: '还没有连接目标；先在「连接目标」面板登记一台服务器或数据库。',
      pickNoResults: '没有匹配的连接目标',
      pickNoSession: '当前会话还没有就绪，稍后再试一次。',
      pickNoCommand: '宿主没有注册 /target 命令，请重载 DSH 后再试。',
      pickFailed: '执行 /target 失败',
      groupServers: '服务器',
      groupDatabases: '数据库 / RDS',
      removeFailed: '删除失败：{message}',
      saveFailed: '保存失败：{message}',
      nameRequired: '名称和地址不能为空',
      portInvalid: '端口必须是 1–65535 的整数',
    }

    const EN = {
      title: 'Connection targets',
      subtitle: 'Login details for servers, databases, and RDS endpoints; sessions fetch them on demand',
      trigger: 'Targets',
      add: 'Add target',
      refresh: 'Refresh',
      close: 'Close',
      collect: 'Collect info',
      collecting: 'Collecting…',
      edit: 'Edit',
      delete: 'Delete',
      confirmDelete: 'Confirm delete',
      cancel: 'Cancel',
      save: 'Save',
      saving: 'Saving…',
      loading: 'Loading…',
      loadFailed: 'Could not read targets: {message}',
      empty: 'No connection targets yet',
      emptyHint: 'Use “Add target” to record a server or a database.',
      status: 'Status',
      statusOk: 'Collected',
      statusIdle: 'Not collected',
      statusError: 'Collection failed',
      passwordSaved: 'Saved',
      passwordUnsaved: 'Not saved',
      kind: 'Kind',
      name: 'Name',
      host: 'Address',
      port: 'Port',
      user: 'User',
      database: 'Database',
      jump: 'Jump server',
      noJump: 'No jump server',
      role: 'Purpose',
      note: 'Note',
      password: 'Password',
      passwordKeep: 'A password is saved; leave blank to keep it',
      passwordHint: 'Stored in the local DSH credential store; sessions materialize a 0600 file via targets_use, so it never appears in a result.',
      clearPassword: 'Remove saved password',
      basic: 'Basic information',
      hostname: 'Hostname',
      os: 'OS',
      kernel: 'Kernel',
      arch: 'Architecture',
      cpu: 'CPU',
      cores: 'cores',
      memory: 'Memory',
      disk: 'Root filesystem',
      uptime: 'Uptime',
      addresses: 'Addresses',
      checkedAt: 'Last collected',
      lastError: 'Last collection failed: {message}',
      collectHint: 'Collection runs read-only SSH commands (hostname, uname, /proc, df) with no sudo, for SSH targets only.',
      sshpassMissing: 'sshpass is not installed, so password login is unavailable; install sshpass or configure an SSH key.',
      jumpHint: 'The jump relationship is metadata only; the plugin opens no tunnel. Use ssh -J or materialize the jump target first.',
      useHint: 'For the agent: targets_list → targets_use <id>, then log in with the 0600 file.',
      pickPlaceholder: 'Search name, address, or id…',
      pickEmpty: 'No connection targets yet — record a server or database in the Targets panel first.',
      pickNoResults: 'No matching targets',
      pickNoSession: 'This session is not ready yet; try again in a moment.',
      pickNoCommand: 'The host does not register a /target command; reload DSH and try again.',
      pickFailed: 'Running /target failed',
      groupServers: 'Servers',
      groupDatabases: 'Databases & RDS',
      removeFailed: 'Delete failed: {message}',
      saveFailed: 'Save failed: {message}',
      nameRequired: 'Name and address are required',
      portInvalid: 'Port must be an integer from 1 to 65535',
    }

    const CSS = `
.sv-trigger{display:inline-flex;align-items:center;gap:8px;width:calc(100% + 4px);height:42px;margin:0 -2px;padding:0 10px 0 8px;border:0;border-radius:12px;background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:14px;cursor:pointer;overflow:hidden;text-align:left}
.sv-trigger:hover{background:var(--dsw-alias-bg-layer-2)}
.sv-trigger[aria-expanded="true"]{background:var(--dsw-alias-bg-layer-2)}
.sv-trigger-label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sv-trigger-count{margin-left:auto;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:16px;font-variant-numeric:tabular-nums}
.sv-trigger-rail{justify-content:center;width:36px;height:36px;margin:0;padding:0;border-radius:50%}
.sv-backdrop{position:fixed;inset:0;z-index:120;display:flex;align-items:center;justify-content:center;padding:24px;background:rgba(15,20,28,.42);box-sizing:border-box}
.sv-dialog{display:flex;flex-direction:column;width:min(980px,100%);height:min(650px,100%);background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:16px;box-shadow:0 24px 64px rgba(0,0,0,.3);overflow:hidden;color:var(--dsw-alias-label-primary);font-size:13px;line-height:20px}
.sv-header{flex:none;display:flex;align-items:flex-start;gap:16px;padding:18px 20px;border-bottom:1px solid var(--dsw-alias-border-l1)}
.sv-title{margin:0;font-size:16px;font-weight:600;line-height:24px}
.sv-subtitle{margin:2px 0 0;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.sv-header-actions{margin-left:auto;display:flex;align-items:center;gap:8px}
.sv-btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:30px;padding:0 12px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:12px;line-height:1;white-space:nowrap;cursor:pointer}
.sv-btn:hover{background:var(--dsw-alias-bg-layer-2)}
.sv-btn:disabled{opacity:.55;cursor:default}
.sv-btn-primary{background:var(--dsw-alias-brand-primary);color:#fff}
.sv-btn-primary:hover{background:var(--dsw-alias-brand-primary);opacity:.9}
.sv-btn-ghost{border-color:var(--dsw-alias-border-l1)}
.sv-btn-danger{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-border-l1)}
.sv-close{width:30px;padding:0;font-size:18px;line-height:1;color:var(--dsw-alias-label-secondary)}
.sv-body{display:flex;flex:1;min-height:0}
.sv-list{width:280px;flex:none;border-right:1px solid var(--dsw-alias-border-l1);overflow-y:auto;padding:8px;box-sizing:border-box}
.sv-row{display:flex;flex-direction:column;gap:3px;width:100%;padding:9px 10px;border:0;border-radius:10px;background:transparent;color:inherit;font:inherit;text-align:left;cursor:pointer}
.sv-row:hover{background:var(--dsw-alias-bg-layer-2)}
.sv-row[data-active]{background:var(--dsw-alias-bg-layer-2)}
.sv-row-top{display:flex;align-items:center;gap:8px;min-width:0}
.sv-row-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500}
.sv-row-host{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--dsw-alias-label-secondary);font-size:11px}
.sv-badge{flex:none;padding:0 6px;border-radius:6px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-label-secondary);font-size:10px;line-height:16px;font-weight:500}
.sv-dot{flex:none;display:inline-block;width:6px;height:6px;border-radius:50%}
.sv-dot-ok{background:var(--dsw-alias-state-success-primary)}
.sv-dot-idle{background:var(--dsw-alias-state-idle-primary,var(--dsw-alias-label-secondary))}
.sv-dot-error{background:var(--dsw-alias-state-error-primary)}
.sv-detail{flex:1;min-width:0;overflow-y:auto;padding:20px 24px;box-sizing:border-box}
.sv-loading{margin:8px;color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px}
.sv-detail-head{display:flex;align-items:flex-start;gap:10px;flex-wrap:wrap}
.sv-detail-title{margin:0;font-size:16px;font-weight:600;line-height:24px}
.sv-detail-host{margin-top:2px;color:var(--dsw-alias-label-secondary);font-size:12px;font-family:var(--dsh-font-mono,ui-monospace,monospace)}
.sv-detail-actions{margin-left:auto;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.sv-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px 24px;margin-top:16px}
.sv-field{display:flex;flex-direction:column;gap:4px;min-width:0}
.sv-field-label{color:var(--dsw-alias-label-secondary);font-size:11px;line-height:16px}
.sv-field-value{overflow-wrap:anywhere;font-size:13px}
.sv-section{margin-top:24px}
.sv-section-title{margin:0 0 4px;color:var(--dsw-alias-label-secondary);font-size:12px;font-weight:600;line-height:18px}
.sv-note{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:18px;margin:6px 0}
.sv-alert{margin:12px 0 0;padding:9px 12px;border:1px solid var(--dsw-alias-border-l1);border-radius:10px;background:var(--dsw-alias-bg-layer-2);color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px;overflow-wrap:anywhere}
.sv-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px 20px;max-width:680px;margin-top:16px}
.sv-form-full{grid-column:1/-1}
.sv-field input,.sv-field select,.sv-field textarea{width:100%;box-sizing:border-box;padding:6px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-base);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px}
.sv-field textarea{min-height:64px;resize:vertical}
.sv-field input:focus-visible,.sv-field select:focus-visible,.sv-field textarea:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.sv-check{display:flex;align-items:center;gap:8px;color:var(--dsw-alias-label-secondary);font-size:12px}
.sv-check input{width:auto}
.sv-form-actions{grid-column:1/-1;display:flex;align-items:center;gap:8px}
.sv-form-error{grid-column:1/-1;color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:18px}
.sv-empty{display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:4px;color:var(--dsw-alias-label-secondary);text-align:center}
.sv-empty-title{color:var(--dsw-alias-label-primary);font-size:14px;font-weight:500}
@media (max-width:760px){.sv-list{width:210px}.sv-grid,.sv-form{grid-template-columns:minmax(0,1fr)}.sv-backdrop{padding:12px}}
`

    /* ------------------------------ helpers ------------------------------- */

    const kindOf = kind => KINDS[kind] ?? KINDS.ssh
    const isSsh = target => target?.kind === 'ssh'

    const statusTone = target => (isSsh(target)
      ? target.lastError ? 'error' : target.checkedAt ? 'ok' : 'idle'
      : target.hasPassword ? 'ok' : 'idle')

    /**
     * One popupSelect row for one registry target. Badge carries the kind,
     * detail carries the login address plus role and saved status, and the
     * group keeps servers ahead of databases.
     */
    const targetOption = (target, t) => {
      const kind = kindOf(target.kind)
      const where = `${target.user || '—'}@${target.host}:${target.port}${target.database ? `/${target.database}` : ''}`
      const status = isSsh(target)
        ? target.lastError ? t('statusError') : target.checkedAt ? t('statusOk') : t('statusIdle')
        : target.hasPassword ? t('passwordSaved') : t('passwordUnsaved')
      const groupName = isSsh(target) ? 'servers' : 'databases'
      return {
        id: target.id,
        label: target.name,
        badge: kind.badge,
        detail: [where, target.role, status, target.id].filter(part => typeof part === 'string' && part !== '').join(' · '),
        group: { name: groupName, label: t(groupName === 'servers' ? 'groupServers' : 'groupDatabases') },
      }
    }

    /** Map registry rows to picker options, servers first, then by name. */
    const targetOptions = (targets, t) => targets
      .filter(target => target !== null && typeof target === 'object' && typeof target.id === 'string')
      .slice()
      .sort((a, b) => {
        const groupA = isSsh(a) ? 0 : 1
        const groupB = isSsh(b) ? 0 : 1
        return groupA - groupB || String(a.name).localeCompare(String(b.name))
      })
      .map(target => targetOption(target, t))

    const formatKb = (kb) => {
      if (!Number.isFinite(kb) || kb <= 0) return '—'
      const value = kb / 1024 / 1024
      return value >= 1024 ? `${(value / 1024).toFixed(1)} TiB` : `${value.toFixed(1)} GiB`
    }

    const formatDisk = (info) => {
      if (!info || !Number.isFinite(info.diskTotalKb) || info.diskTotalKb <= 0) return '—'
      const percent = Number.isFinite(info.diskUsedKb) && info.diskUsedKb > 0
        ? Math.round((info.diskUsedKb / info.diskTotalKb) * 100)
        : undefined
      return `${formatKb(info.diskUsedKb)} / ${formatKb(info.diskTotalKb)}${percent === undefined ? '' : `（${percent}%）`}`
    }

    const formatTime = (iso) => {
      if (!iso) return '—'
      const date = new Date(iso)
      return Number.isNaN(date.getTime()) ? String(iso) : date.toLocaleString()
    }

    async function api(path, init) {
      const response = await fetch(new URL(path, document.baseURI), {
        credentials: 'same-origin',
        ...init,
      })
      let data = null
      try {
        data = await response.json()
      } catch {
        data = null
      }
      if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`)
      return data
    }

    function mergeTarget(list, target) {
      if (target === null || typeof target !== 'object') return list
      const index = list.findIndex(entry => entry.id === target.id)
      if (index === -1) return [...list, target]
      const next = [...list]
      next[index] = target
      return next
    }

    /* ------------------------------- store -------------------------------- */

    function createStore() {
      let state = {
        open: false,
        targets: [],
        selectedId: null,
        editing: null,
        loading: false,
        error: null,
        actionError: null,
        busy: null,
        meta: null,
      }
      const listeners = new Set()
      return {
        get() {
          return state
        },
        subscribe(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        update(patch) {
          state = { ...state, ...patch }
          for (const listener of [...listeners]) listener()
        },
      }
    }

    const store = createStore()
    let refreshSeq = 0

    function useSnapshot() {
      const [snapshot, setSnapshot] = React.useState(store.get())
      React.useEffect(() => {
        const off = store.subscribe(() => { setSnapshot(store.get()) })
        setSnapshot(store.get())
        return () => { off() }
      }, [])
      return snapshot
    }

    async function refresh() {
      const seq = ++refreshSeq
      store.update({ loading: true, error: null })
      try {
        const data = await api(API, { method: 'GET' })
        if (seq !== refreshSeq) return
        const targets = Array.isArray(data?.targets) ? data.targets : []
        const selectedId = store.get().selectedId
        store.update({
          targets,
          loading: false,
          error: null,
          meta: data?.meta ?? null,
          selectedId: targets.some(target => target.id === selectedId)
            ? selectedId
            : targets[0]?.id ?? null,
        })
      } catch (error) {
        if (seq !== refreshSeq) return
        store.update({ loading: false, error: error.message })
      }
    }

    function togglePanel() {
      if (store.get().open) {
        store.update({ open: false, editing: null, actionError: null })
        return
      }
      store.update({ open: true, editing: null, actionError: null })
      void refresh()
    }

    function closePanel() {
      store.update({ open: false, editing: null, actionError: null })
    }

    async function saveTarget(draft) {
      refreshSeq += 1
      const data = await api(API, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'save', target: draft }),
      })
      if (!data?.ok) throw new Error(data?.error || 'save failed')
      store.update({
        targets: mergeTarget(store.get().targets, data.target),
        selectedId: data.target.id,
        editing: null,
        actionError: null,
      })
      return data.target
    }

    async function collectTarget(id) {
      refreshSeq += 1
      store.update({ busy: id, actionError: null })
      try {
        const data = await api(API, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'collect', id }),
        })
        store.update({
          targets: mergeTarget(store.get().targets, data?.target),
          busy: null,
          actionError: data?.ok ? null : (data?.error || 'collection failed'),
        })
        return data
      } catch (error) {
        store.update({ busy: null, actionError: error.message })
        throw error
      }
    }

    async function removeTarget(id) {
      refreshSeq += 1
      store.update({ busy: id, actionError: null })
      try {
        const data = await api(API, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ action: 'remove', id }),
        })
        if (!data?.ok) throw new Error(data?.error || 'remove failed')
        const targets = store.get().targets.filter(target => target.id !== id)
        store.update({
          targets,
          busy: null,
          editing: null,
          selectedId: targets[0]?.id ?? null,
        })
      } finally {
        store.update({ busy: null })
      }
    }

    function blankDraft(kind = 'ssh') {
      return {
        draftKey: `new-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        kind,
        name: '',
        host: '',
        port: String(kindOf(kind).port),
        user: kind === 'ssh' ? 'root' : '',
        database: '',
        jumpTargetId: '',
        role: '',
        note: '',
        password: '',
        clearPassword: false,
        hasPassword: false,
      }
    }

    function draftOf(target) {
      return {
        draftKey: `edit-${target.id}`,
        id: target.id,
        kind: target.kind,
        name: target.name,
        host: target.host,
        port: String(target.port ?? kindOf(target.kind).port),
        user: target.user ?? '',
        database: target.database ?? '',
        jumpTargetId: target.jump?.id ?? '',
        role: target.role ?? '',
        note: target.note ?? '',
        password: '',
        clearPassword: false,
        hasPassword: target.hasPassword === true,
      }
    }

    /* ----------------------------- components ----------------------------- */

    function ServerIcon({ size }) {
      return h('svg', {
        viewBox: '0 0 24 24',
        width: h24(size),
        height: h24(size),
        fill: 'none',
        stroke: 'currentColor',
        strokeWidth: 1.6,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        'aria-hidden': 'true',
        focusable: 'false',
      },
      h('rect', { x: 3.25, y: 4.75, width: 17.5, height: 6, rx: 1.6 }),
      h('rect', { x: 3.25, y: 13.25, width: 17.5, height: 6, rx: 1.6 }),
      h('circle', { cx: 6.8, cy: 7.75, r: 0.85, fill: 'currentColor', stroke: 'none' }),
      h('circle', { cx: 6.8, cy: 16.25, r: 0.85, fill: 'currentColor', stroke: 'none' }),
      h('path', { d: 'M10.4 7.75h6.6M10.4 16.25h6.6' }),
      )
    }

    function FooterAction({ wide, t }) {
      const state = useSnapshot()
      return h(React.Fragment, null,
        h('style', null, CSS),
        h('button', {
          type: 'button',
          className: wide ? 'sv-trigger' : 'sv-trigger sv-trigger-rail',
          'aria-label': t('trigger'),
          'aria-expanded': state.open ? 'true' : 'false',
          title: t('trigger'),
          onClick: togglePanel,
        },
          h(ServerIcon, { size: wide ? 16 : 18 }),
          wide ? h('span', { className: 'sv-trigger-label' }, t('trigger')) : null,
          wide && state.targets.length > 0 ? h('span', { className: 'sv-trigger-count' }, String(state.targets.length)) : null,
        ),
      )
    }

    function Field({ label, value, full }) {
      return h('div', { className: full ? 'sv-field sv-form-full' : 'sv-field' },
        h('span', { className: 'sv-field-label' }, label),
        h('span', { className: 'sv-field-value' }, value),
      )
    }

    function EmptyState({ t }) {
      return h('div', { className: 'sv-empty' },
        h(ServerIcon, { size: 28 }),
        h('span', { className: 'sv-empty-title' }, t('empty')),
        h('span', { className: 'sv-note' }, t('emptyHint')),
      )
    }

    function TargetDetail({ target, t, busy, meta }) {
      const [confirming, setConfirming] = React.useState(false)
      const info = target.info ?? {}
      const collecting = busy === target.id
      return h('div', null,
        h('div', { className: 'sv-detail-head' },
          h('div', null,
            h('h3', { className: 'sv-detail-title' }, target.name),
            h('div', { className: 'sv-detail-host' }, `${target.user || '—'}@${target.host}:${target.port}`),
          ),
          h('div', { className: 'sv-detail-actions' },
            isSsh(target)
              ? h('button', {
                type: 'button',
                className: 'sv-btn sv-btn-primary',
                disabled: collecting,
                onClick: () => { collectTarget(target.id).catch(() => {}) },
              }, collecting ? t('collecting') : t('collect'))
              : null,
            h('button', {
              type: 'button',
              className: 'sv-btn sv-btn-ghost',
              onClick: () => { store.update({ editing: draftOf(target), actionError: null }) },
            }, t('edit')),
            confirming
              ? h('button', {
                type: 'button',
                className: 'sv-btn sv-btn-danger',
                autoFocus: true,
                disabled: busy === target.id,
                onClick: () => {
                  removeTarget(target.id).catch(error => {
                    store.update({ actionError: t('removeFailed', { message: error.message }) })
                  })
                },
              }, t('confirmDelete'))
              : h('button', {
                type: 'button',
                className: 'sv-btn sv-btn-danger',
                onClick: () => { setConfirming(true) },
              }, t('delete')),
            confirming
              ? h('button', { type: 'button', className: 'sv-btn sv-btn-ghost', onClick: () => { setConfirming(false) } }, t('cancel'))
              : null,
          ),
        ),
        h('p', { className: 'sv-note' },
          `${t('status')}：${isSsh(target)
            ? (target.lastError ? t('statusError') : target.checkedAt ? t('statusOk') : t('statusIdle'))
            : (target.hasPassword ? t('passwordSaved') : t('passwordUnsaved'))}`
          + (isSsh(target) ? ` · ${t('checkedAt')}：${formatTime(target.checkedAt)}` : '')),
        target.lastError
          ? h('div', { className: 'sv-alert', role: 'alert' }, t('lastError', { message: target.lastError }))
          : null,
        h('div', { className: 'sv-grid' },
          h(Field, { label: t('kind'), value: kindOf(target.kind).label }),
          h(Field, { label: t('host'), value: `${target.host}:${target.port}` }),
          h(Field, { label: t('user'), value: target.user || '—' }),
          h(Field, { label: t('database'), value: target.database || '—' }),
          h(Field, { label: t('jump'), value: target.jump ? `${target.jump.name}（${target.jump.user}@${target.jump.host}:${target.jump.port}）` : '—' }),
          h(Field, { label: t('password'), value: target.hasPassword ? t('passwordSaved') : t('passwordUnsaved') }),
          h(Field, { label: t('role'), value: target.role || '—' }),
          h(Field, { label: t('note'), value: target.note || '—', full: true }),
        ),
        h('p', { className: 'sv-note', style: { marginTop: '12px' } }, t('useHint')),
        target.jump ? h('p', { className: 'sv-note' }, t('jumpHint')) : null,
        isSsh(target)
          ? h('div', { className: 'sv-section' },
            h('h4', { className: 'sv-section-title' }, t('basic')),
            info.hostname || info.os || info.kernel
              ? h('div', { className: 'sv-grid' },
                h(Field, { label: t('hostname'), value: info.hostname || '—' }),
                h(Field, { label: t('os'), value: info.os || '—' }),
                h(Field, { label: t('kernel'), value: info.kernel || '—' }),
                h(Field, { label: t('arch'), value: info.arch || '—' }),
                h(Field, { label: t('cpu'), value: `${info.cpuModel || '—'}${info.cpuCores ? `（${info.cpuCores} ${t('cores')}）` : ''}` }),
                h(Field, { label: t('memory'), value: formatKb(info.memoryTotalKb) }),
                h(Field, { label: t('disk'), value: formatDisk(info) }),
                h(Field, { label: t('uptime'), value: info.uptime || '—' }),
                h(Field, { label: t('addresses'), value: info.addresses || '—', full: true }),
              )
              : h('p', { className: 'sv-note' }, t('collectHint')),
          )
          : null,
        meta !== null && meta !== undefined && meta.sshpass === false
          ? h('p', { className: 'sv-note' }, t('sshpassMissing'))
          : null,
      )
    }

    function TargetForm({ draft, targets, t }) {
      const [form, setForm] = React.useState(draft)
      const [error, setError] = React.useState(null)
      const [saving, setSaving] = React.useState(false)
      const def = kindOf(form.kind)
      const jumpOptions = targets.filter(target => isSsh(target) && target.id !== form.id)
      const set = key => event => setForm({ ...form, [key]: event.target.value })
      const setKind = (event) => {
        const kind = event.target.value
        const next = kindOf(kind)
        setForm({
          ...form,
          kind,
          port: String(next.port),
          database: next.database ? form.database : '',
          jumpTargetId: next.jump ? form.jumpTargetId : '',
        })
      }
      const submit = async (event) => {
        event.preventDefault()
        if (form.name.trim() === '' || form.host.trim() === '') {
          setError(t('nameRequired'))
          return
        }
        const port = Number(form.port)
        if (!Number.isInteger(port) || port < 1 || port > 65535) {
          setError(t('portInvalid'))
          return
        }
        setSaving(true)
        setError(null)
        try {
          const payload = {
            kind: form.kind,
            name: form.name.trim(),
            host: form.host.trim(),
            port,
            user: form.user.trim(),
            database: def.database ? form.database.trim() : '',
            jumpTargetId: def.jump && form.jumpTargetId !== '' ? form.jumpTargetId : null,
            role: form.role.trim(),
            note: form.note.trim(),
          }
          if (form.id !== undefined) payload.id = form.id
          if (form.password !== '') payload.password = form.password
          if (form.clearPassword === true) payload.clearPassword = true
          await saveTarget(payload)
        } catch (submitError) {
          setError(t('saveFailed', { message: submitError.message }))
        } finally {
          setSaving(false)
        }
      }
      const input = (key, props) => h('input', {
        className: 'sv-input',
        value: form[key],
        onChange: set(key),
        ...props,
      })
      return h('form', { className: 'sv-form', onSubmit: submit },
        h('label', { className: 'sv-field' },
          h('span', { className: 'sv-field-label' }, t('kind')),
          h('select', { className: 'sv-input', value: form.kind, onChange: setKind },
            KIND_ORDER.map(kind => h('option', { key: kind, value: kind }, kindOf(kind).label)),
          ),
        ),
        h('label', { className: 'sv-field' }, h('span', { className: 'sv-field-label' }, `${t('name')} *`), input('name', { autoFocus: true })),
        h('label', { className: 'sv-field' }, h('span', { className: 'sv-field-label' }, `${t('host')} *`), input('host', { placeholder: '192.0.2.10' })),
        h('label', { className: 'sv-field' }, h('span', { className: 'sv-field-label' }, t('port')), input('port', { inputMode: 'numeric' })),
        h('label', { className: 'sv-field' }, h('span', { className: 'sv-field-label' }, t('user')), input('user', { placeholder: form.kind === 'ssh' ? 'root' : 'dbuser' })),
        def.database
          ? h('label', { className: 'sv-field' }, h('span', { className: 'sv-field-label' }, t('database')), input('database', { placeholder: 'app' }))
          : null,
        def.jump
          ? h('label', { className: 'sv-field' },
            h('span', { className: 'sv-field-label' }, t('jump')),
            h('select', { className: 'sv-input', value: form.jumpTargetId, onChange: set('jumpTargetId') },
              h('option', { value: '' }, t('noJump')),
              jumpOptions.map(target => h('option', { key: target.id, value: target.id }, `${target.name}（${target.host}）`)),
            ),
          )
          : null,
        h('label', { className: 'sv-field' }, h('span', { className: 'sv-field-label' }, t('role')), input('role')),
        h('label', { className: 'sv-field' }, h('span', { className: 'sv-field-label' }, t('password')), input('password', {
          type: 'password',
          autoComplete: 'new-password',
          placeholder: form.hasPassword ? t('passwordKeep') : '',
        })),
        h('label', { className: 'sv-field sv-form-full' },
          h('span', { className: 'sv-field-label' }, t('note')),
          h('textarea', { className: 'sv-input', value: form.note, onChange: set('note') }),
        ),
        h('div', { className: 'sv-field sv-form-full' },
          h('span', { className: 'sv-field-label' }, t('passwordHint')),
          form.hasPassword
            ? h('label', { className: 'sv-check' },
              h('input', {
                type: 'checkbox',
                checked: form.clearPassword,
                onChange: event => setForm({ ...form, clearPassword: event.target.checked }),
              }),
              t('clearPassword'),
            )
            : null,
        ),
        error !== null ? h('div', { className: 'sv-form-error', role: 'alert' }, error) : null,
        h('div', { className: 'sv-form-actions' },
          h('button', { type: 'submit', className: 'sv-btn sv-btn-primary', disabled: saving }, saving ? t('saving') : t('save')),
          h('button', {
            type: 'button',
            className: 'sv-btn sv-btn-ghost',
            onClick: () => { store.update({ editing: null, actionError: null }) },
          }, t('cancel')),
        ),
      )
    }

    function TargetsDialog({ t }) {
      const state = useSnapshot()
      const closeRef = React.useRef(null)
      const dialogRef = React.useRef(null)
      React.useEffect(() => {
        if (!state.open) return undefined
        const previousFocus = document.activeElement
        const previousOverflow = document.body.style.overflow
        document.body.style.overflow = 'hidden'
        const focusables = () => Array.from(dialogRef.current?.querySelectorAll('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), a[href]') ?? [])
        const onKeyDown = (event) => {
          if (event.key === 'Escape') {
            event.stopPropagation()
            if (store.get().editing !== null) store.update({ editing: null, actionError: null })
            else closePanel()
            return
          }
          if (event.key !== 'Tab') return
          const items = focusables()
          if (items.length === 0) return
          const first = items[0]
          const last = items[items.length - 1]
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
          }
        }
        document.addEventListener('keydown', onKeyDown)
        const timer = setTimeout(() => { closeRef.current?.focus?.() }, 0)
        return () => {
          document.removeEventListener('keydown', onKeyDown)
          clearTimeout(timer)
          document.body.style.overflow = previousOverflow
          if (previousFocus !== null && typeof previousFocus.focus === 'function') previousFocus.focus()
        }
      }, [state.open])
      if (!state.open) return null
      const selected = state.targets.find(target => target.id === state.selectedId) ?? null
      return h('div', {
        className: 'sv-backdrop',
        onMouseDown: (event) => { if (event.target === event.currentTarget) closePanel() },
      },
        h('div', { ref: dialogRef, className: 'sv-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sv-title', 'aria-describedby': 'sv-subtitle' },
          h('header', { className: 'sv-header' },
            h('div', null,
              h('h2', { className: 'sv-title', id: 'sv-title' }, t('title')),
              h('p', { className: 'sv-subtitle', id: 'sv-subtitle' }, t('subtitle')),
            ),
            h('div', { className: 'sv-header-actions' },
              h('button', {
                type: 'button',
                className: 'sv-btn sv-btn-primary',
                onClick: () => { store.update({ editing: blankDraft(), actionError: null }) },
              }, t('add')),
              h('button', {
                type: 'button',
                className: 'sv-btn sv-btn-ghost',
                disabled: state.loading,
                onClick: () => { void refresh() },
              }, t('refresh')),
              h('button', {
                type: 'button',
                ref: closeRef,
                className: 'sv-btn sv-close',
                'aria-label': t('close'),
                onClick: closePanel,
              }, '×'),
            ),
          ),
          h('div', { className: 'sv-body' },
            h('aside', { className: 'sv-list' },
              state.loading && state.targets.length === 0 ? h('p', { className: 'sv-loading' }, t('loading')) : null,
              state.error !== null ? h('p', { className: 'sv-alert', role: 'alert' }, t('loadFailed', { message: state.error })) : null,
              !state.loading && state.targets.length === 0 && state.error === null
                ? h('p', { className: 'sv-loading' }, t('emptyHint'))
                : null,
              state.targets.map(target => h('button', {
                key: target.id,
                type: 'button',
                className: 'sv-row',
                'data-active': target.id === state.selectedId ? '' : undefined,
                'aria-current': target.id === state.selectedId ? 'true' : undefined,
                onClick: () => { store.update({ selectedId: target.id, editing: null, actionError: null }) },
              },
                h('span', { className: 'sv-row-top' },
                  h('span', { className: 'sv-badge' }, kindOf(target.kind).label),
                  h('span', { className: 'sv-row-name' }, target.name),
                  h('span', {
                    className: `sv-dot sv-dot-${statusTone(target)}`,
                    role: 'img',
                    'aria-label': t(statusTone(target) === 'ok' ? 'statusOk' : statusTone(target) === 'error' ? 'statusError' : 'statusIdle'),
                  }),
                ),
                h('span', { className: 'sv-row-host' }, `${target.user || '—'}@${target.host}:${target.port}${target.database ? `/${target.database}` : ''}`),
              )),
            ),
            h('section', { className: 'sv-detail' },
              state.actionError !== null ? h('p', { className: 'sv-alert', role: 'alert' }, state.actionError) : null,
              state.editing !== null
                ? h(TargetForm, { key: state.editing.draftKey, draft: state.editing, targets: state.targets, t })
                : selected !== null
                  ? h(TargetDetail, { key: selected.id, target: selected, t, busy: state.busy, meta: state.meta })
                  : h(EmptyState, { t }),
            ),
          ),
        ),
      )
    }

    /* ------------------------------- plugin ------------------------------- */

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        const t = ctx.locale.bind(NS)
        ctx.effect(() => ctx.locale.register(NS, 'zh', ZH))
        ctx.effect(() => ctx.locale.register(NS, 'en', EN))
        // The host registers `/target`; this decoration replaces its BARE
        // invocation with a target picker. A pick submits `/target <id>`, so
        // the host handler stays the single authority for the hand-off to the
        // agent and for the argued form `/target <id or name>`.
        ctx.inject(['commandUi', 'sessions'], (scope) => {
          scope.effect(() => scope.commandUi.decorate({
            name: 'target',
            available: () => true,
            ui: {
              kind: 'popupSelect',
              searchLabels: () => ({
                placeholder: t('pickPlaceholder'),
                empty: t('pickEmpty'),
                noResults: t('pickNoResults'),
              }),
              options: async (_session, signal) => {
                const data = await api(API, { method: 'GET', signal })
                const targets = Array.isArray(data?.targets) ? data.targets : []
                return targetOptions(targets, t)
              },
              onSelect: async (option, session) => {
                const live = scope.sessions.binding(session.sessionId)?.session
                if (live === undefined) throw new Error(t('pickNoSession'))
                const result = await live.command(`/target ${option.id}`)
                if (!result.ok) throw new Error(result.error?.message || t('pickFailed'))
                if (result.value?.matched !== true) throw new Error(t('pickNoCommand'))
              },
            },
          }), 'connection-targets: /target picker')
        })
        ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
          name: 'sidebar.footer.action',
          id: 'connection-targets',
          order: 30,
          locale: NS,
        }, FooterAction))
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'connection-targets-dialog',
          order: 30,
          locale: NS,
        }, TargetsDialog))
        void refresh()
      },
    }
  },
})
