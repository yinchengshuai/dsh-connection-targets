/**
 * Connection targets — Host half.
 *
 * A selector, not a client: it records servers, databases, and RDS endpoints
 * (address, user, database, jump relationship) and keeps their passwords in
 * the DSH credential store. When an agent needs to log in, `targets_use`
 * materializes the credentials into a 0600 temporary env file and returns only
 * the path plus usage. The plugin never runs SQL, never opens tunnels, and
 * never returns a secret in a tool result.
 *
 * SSH targets additionally support a read-only basic-information probe.
 */

import { randomUUID } from 'node:crypto'
import { chmod, lstat, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

export const name = 'connection-targets'

/** Required Host services: the panel route, SSH subprocesses, and the credential store. */
export const inject = ['connection', 'subprocess', 'credentials', 'commands']

const ROUTE = '/api/connection-targets'
const CREDENTIAL_SCOPE = 'connection-targets'
const DEFAULT_TIMEOUT_MS = 20000
const MAX_TARGETS = 200
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{2,39}$/
const USE_TTL_MS = 60 * 60 * 1000

/** Kinds this registry describes; the plugin stores metadata only, never a driver. */
const KINDS = {
  ssh: { label: 'SSH', port: 22, database: false, jump: false },
  mysql: { label: 'MySQL', port: 3306, database: true, jump: true },
  postgres: { label: 'PostgreSQL', port: 5432, database: true, jump: true },
  redis: { label: 'Redis', port: 6379, database: false, jump: true },
  mongodb: { label: 'MongoDB', port: 27017, database: true, jump: true },
  sqlserver: { label: 'SQL Server', port: 1433, database: true, jump: true },
}

/**
 * Remote probe for SSH targets. POSIX sh, read-only, no sudo: hostname, OS,
 * kernel, arch, CPU, memory, root filesystem, uptime, and addresses, one
 * `key=value` per line on stdout.
 */
const SSH_SCRIPT = [
  'host=$(hostname 2>/dev/null || uname -n)',
  'os=$( (. /etc/os-release 2>/dev/null; printf \'%s\' "$PRETTY_NAME") )',
  '[ -n "$os" ] || os=$(uname -sr)',
  "cpu=$(awk -F': ' '/model name|^Model/ {print $2; exit}' /proc/cpuinfo 2>/dev/null)",
  '[ -n "$cpu" ] || cpu=$(sysctl -n machdep.cpu.brand_string 2>/dev/null)',
  'cores=$(getconf _NPROCESSORS_ONLN 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null)',
  "memkb=$(awk '/MemTotal/ {print $2; exit}' /proc/meminfo 2>/dev/null)",
  'memb=$(sysctl -n hw.memsize 2>/dev/null)',
  '[ -z "$memkb" ] && [ -n "$memb" ] && memkb=$((memb / 1024))',
  "dfout=$(df -kP / 2>/dev/null | awk 'NR==2 {print $2\" \"$3}')",
  "dt=$(printf '%s' \"$dfout\" | cut -d' ' -f1)",
  "du=$(printf '%s' \"$dfout\" | cut -d' ' -f2)",
  "up=$(uptime 2>/dev/null | sed 's/^ *[0-9][0-9]*:[0-9][0-9]*:[0-9][0-9] *//; s/^ *//')",
  "ips=$( (hostname -I 2>/dev/null || ip -4 -o addr show scope global 2>/dev/null | awk '{print $4}' | cut -d/ -f1) | tr '\\n' ' ' )",
  "ips=$(printf '%s' \"$ips\" | sed 's/  */ /g; s/^ //; s/ $//')",
  'echo "hostname=$host"',
  'echo "os=$os"',
  'echo "kernel=$(uname -sr)"',
  'echo "arch=$(uname -m)"',
  'echo "cpu_model=$cpu"',
  'echo "cpu_cores=$cores"',
  'echo "mem_total_kb=$memkb"',
  'echo "disk_total_kb=$dt"',
  'echo "disk_used_kb=$du"',
  'echo "uptime=$up"',
  'echo "addresses=$ips"',
].join('\n')

/**
 * Mount the registry: load persisted state, serve the panel route, and register
 * the agent tools.
 * @param ctx - Host context.
 * @param config - row config (`dataFile`, `sshTimeoutMs`, `seed`).
 */
export async function apply(ctx, config = {}) {
  const settings = config !== null && typeof config === 'object' ? config : {}
  const dataFile = typeof settings.dataFile === 'string' && settings.dataFile.trim() !== ''
    ? settings.dataFile
    : join(process.env.DSH_HOME || join(homedir(), '.dsh'), 'connection-targets', 'targets.json')
  const timeoutMs = Number.isFinite(settings.sshTimeoutMs) && settings.sshTimeoutMs > 0
    ? settings.sshTimeoutMs
    : DEFAULT_TIMEOUT_MS
  const credentials = ctx.credentials
  const subprocess = ctx.subprocess
  const logger = ctx.logger
  const useDir = await mkdtemp(join(tmpdir(), 'dsh-ct-'))
  await chmod(useDir, 0o700).catch(() => undefined)
  ctx.effect(() => () => { void rm(useDir, { recursive: true, force: true }) })
  const store = createStore(dataFile, { logger })
  await store.load()
  await sweepUseDir()

  let sshpassChecked

  const keyOf = id => `${CREDENTIAL_SCOPE}/${id}`

  const hasSshpass = () => {
    if (sshpassChecked === undefined) {
      sshpassChecked = subprocess.resolveExecutable('sshpass').then(() => true, () => false)
    }
    return sshpassChecked
  }

  const readPassword = async (id) => {
    let record
    try {
      record = await credentials.readRecord(keyOf(id))
    } catch (error) {
      throw new Error(`无法读取凭据库：${messageOf(error)}`)
    }
    if (record === undefined || record.kind !== 'grant') return undefined
    const password = record.payload !== null && typeof record.payload === 'object'
      ? record.payload.password
      : undefined
    return typeof password === 'string' && password !== '' ? password : undefined
  }

  const writePassword = async (id, password) => {
    await credentials.modifyRecord(keyOf(id), async () => ({
      kind: 'grant',
      payload: { password },
    }))
  }

  const clearPassword = async (id) => {
    await credentials.deleteRecord(keyOf(id)).catch(() => undefined)
  }

  const viewOf = async (target) => {
    const jump = target.jumpTargetId === undefined || target.jumpTargetId === null
      ? null
      : store.get(target.jumpTargetId)
    return {
      ...target,
      hasPassword: (await credentials.readRecord(keyOf(target.id)).catch(() => undefined)) !== undefined,
      jump: jump === undefined || jump === null
        ? null
        : { id: jump.id, name: jump.name, host: jump.host, port: jump.port, user: jump.user },
    }
  }

  const viewAll = async () => {
    const views = []
    for (const target of store.list()) views.push(await viewOf(target))
    return views
  }

  const save = async (input) => {
    const source = input !== null && typeof input === 'object' ? input : {}
    const existing = typeof source.id === 'string' && source.id !== '' ? store.get(source.id) : undefined
    if (typeof source.id === 'string' && source.id !== '' && existing === undefined) {
      throw new Error(`找不到目标：${source.id}`)
    }
    const kind = pickKind(source.kind, existing?.kind)
    const def = KINDS[kind]
    const id = existing?.id ?? newId()
    const jumpTargetId = pickJump(source.jumpTargetId, existing?.jumpTargetId, id, kind, store)
    const now = new Date().toISOString()
    const target = {
      id,
      kind,
      name: pickText(source.name, existing?.name, '名称', 80, true),
      host: pickHost(source.host, existing?.host),
      port: pickPort(source.port, existing?.port, def.port),
      user: pickUser(source.user, existing?.user ?? defaultUser(kind), kind),
      database: def.database
        ? pickText(source.database, existing?.database ?? '', '数据库名', 120, false)
        : '',
      jumpTargetId,
      role: pickText(source.role, existing?.role ?? '', '用途', 120, false),
      note: pickText(source.note, existing?.note ?? '', '备注', 500, false),
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      checkedAt: existing?.checkedAt ?? null,
      lastError: existing?.lastError ?? null,
      info: kind === 'ssh' ? existing?.info ?? null : null,
    }
    await store.put(target)

    let password = typeof source.password === 'string' ? source.password : ''
    if (password === '' && typeof source.passwordFile === 'string' && source.passwordFile !== '') {
      password = await readSecretFile(source.passwordFile)
    }
    if (password !== '' && source.clearPassword === true) {
      throw new Error('不能同时设置新密码和清除密码')
    }
    if (password !== '') await writePassword(target.id, password)
    if (source.clearPassword === true) await clearPassword(target.id)
    return viewOf(target)
  }

  const remove = async (id) => {
    const target = store.get(String(id))
    if (target === undefined) throw new Error(`找不到目标：${String(id)}`)
    await store.remove(target.id)
    await clearPassword(target.id)
    try {
      for (const name of await readdir(useDir)) {
        if (name.startsWith(`${target.id}-`)) await unlink(join(useDir, name)).catch(() => undefined)
      }
    } catch {
      // The private directory is removed on unload.
    }
    return { id: target.id, name: target.name }
  }

  const collect = async (id, overridePassword, signal) => {
    const target = store.get(String(id))
    if (target === undefined) throw new Error(`找不到目标：${String(id)}`)
    if (target.kind !== 'ssh') throw new Error('只有 SSH 目标可以采集基础信息；数据库目标只登记连接信息。')
    const password = overridePassword !== undefined ? overridePassword : await readPassword(target.id)
    const attemptAt = new Date().toISOString()
    try {
      const info = await gather(target, { password, timeoutMs, subprocess, hasSshpass, signal })
      if (store.get(target.id) === undefined) throw new Error('目标已被删除，采集结果已丢弃')
      const updated = await store.put({
        ...target,
        info,
        checkedAt: attemptAt,
        lastError: null,
        updatedAt: attemptAt,
      })
      return { target: await viewOf(updated), error: null }
    } catch (error) {
      const message = messageOf(error)
      const updated = await store.put({
        ...target,
        lastError: message,
        updatedAt: attemptAt,
      })
      return { target: await viewOf(updated), error: message }
    }
  }

  /** Write one 0600 env file and answer with its path, variable names, and usage only. */
  const materialize = async (id) => {
    const target = store.get(String(id))
    if (target === undefined) throw new Error(`找不到目标：${String(id)}`)
    const password = await readPassword(target.id)
    await sweepUseDir()
    const file = join(useDir, `${target.id}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}.env`)
    const lines = [
      '# Generated by dsh-connection-targets for one connection. Contains a secret; mode 0600.',
      `TARGET_ID=${quote(target.id)}`,
      `TARGET_KIND=${quote(target.kind)}`,
      `TARGET_NAME=${quote(target.name)}`,
      `TARGET_HOST=${quote(target.host)}`,
      `TARGET_PORT=${quote(String(target.port))}`,
      `TARGET_USER=${quote(target.user)}`,
      `TARGET_DATABASE=${quote(target.database)}`,
      ...(password === undefined ? [] : [`TARGET_PASSWORD=${quote(password)}`]),
      ...jumpLines(target, store),
    ]
    await writeFile(file, `${lines.join('\n')}\n`, { mode: 0o600, flag: 'wx' })
    await chmod(file, 0o600).catch(() => undefined)
    const view = await viewOf(target)
    return {
      target: view,
      file,
      vars: lines.filter(line => !line.startsWith('#')).map(line => line.slice(0, line.indexOf('='))),
      hasPassword: password !== undefined,
      usage: usageFor(view, file, password !== undefined),
      note: '密码只写在 0600 文件里，没有返回；用 `set -a; . 文件; set +a` 加载，用完 `rm` 掉。',
    }
  }

  const json = (value, status = 200) => new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  })

  const handleAction = async (body) => {
    const action = typeof body.action === 'string' ? body.action : ''
    switch (action) {
      case 'save':
        return json({ ok: true, target: await save(body.target) })
      case 'remove': {
        const removed = await remove(body.id)
        return json({ ok: true, removed })
      }
      case 'collect': {
        const password = typeof body.passwordFile === 'string' && body.passwordFile !== ''
          ? await readSecretFile(body.passwordFile)
          : typeof body.password === 'string' && body.password !== ''
            ? body.password
            : undefined
        const result = await collect(body.id, password)
        return json({ ok: result.error === null, target: result.target, error: result.error })
      }
      default:
        return json({ ok: false, error: `未知操作：${action || '(空)'}` }, 400)
    }
  }

  const disposeRoute = await ctx.connection.fetch.register({
    path: ROUTE,
    methods: ['GET', 'POST'],
    requestBody: 'buffered',
    fetch: async (request) => {
      try {
        if (request.method === 'GET') {
          await sweepUseDir()
          return json({
            ok: true,
            targets: await viewAll(),
            meta: { sshpass: await hasSshpass() },
          })
        }
        let body = {}
        try {
          body = await request.json()
        } catch {
          return json({ ok: false, error: '请求体不是合法 JSON' }, 400)
        }
        return await handleAction(body)
      } catch (error) {
        logger?.warn?.('connection-targets: panel request failed', error)
        return json({ ok: false, error: messageOf(error) })
      }
    },
  })
  ctx.effect(() => () => { void disposeRoute() })

  const commands = ctx.get('commands')
  if (commands === undefined) {
    logger?.warn?.('connection-targets: commands service unavailable; /target is not registered')
  } else {
    ctx.effect(() => commands.register({
      name: 'target',
      description: '选择连接目标：/target 打开目标选择器；/target <id 或名称> 直接选中并交给智能体',
      input: { hint: '目标 id 或名称，例如 srv-xiancha-prod 或 生产；Web 端直接回车可打开选择器' },
      handler: async (invocation) => {
        const targets = await viewAll()
        const raw = invocation.rawInput.trim()
        if (raw === '') {
          return {
            kind: 'success',
            text: ['可用连接目标：', formatTargetList(targets), '', '用法：/target <id 或名称>'].join('\n'),
          }
        }
        const matches = matchTargets(targets, raw)
        if (matches.length === 0) {
          return { kind: 'error', text: `没有匹配「${raw}」的目标。\n\n${formatTargetList(targets)}` }
        }
        if (matches.length > 1) {
          return {
            kind: 'error',
            text: `「${raw}」匹配多个目标，请用 id 指定：\n${matches.map(formatTargetLine).join('\n')}`,
          }
        }
        const target = matches[0]
        invocation.agent.followup({
          id: randomUUID(),
          role: 'user',
          content: [{
            type: 'text',
            text: `使用连接目标 ${target.id}（${target.name}，${target.user || '—'}@${target.host}:${target.port}${target.database ? `/${target.database}` : ''}）。先调用 targets_use 获取凭据文件，再按返回的用法登录；不要重复询问地址和密码。`,
          }],
          source: { kind: 'user' },
        })
        return {
          kind: 'success',
          text: `已选择：${formatTargetLine(target)}\n已交给智能体，接下来它会取凭据并登录。`,
        }
      },
    }))
  }

  const tools = ctx.get('tools')
  if (tools === undefined) {
    logger?.warn?.('connection-targets: tools service unavailable; panel stays available without agent tools')
  } else {
    const register = (definition) => ctx.effect(() => tools.register(definition))

    register({
      name: 'targets_list',
      description: 'List recorded connection targets: servers (SSH) and databases/RDS (MySQL, PostgreSQL, Redis, MongoDB, SQL Server). Returns address, port, user, database, jump target, whether a password is saved, and the SSH basic-information status — never a password. Pick a target id here, then call its matching tool.',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { targets: { type: 'array', items: { type: 'object', additionalProperties: true } } },
        },
        render: (_args, value) => [{ type: 'text', text: formatTargetList(value.targets) }],
      },
      execute: async () => ({ targets: await viewAll() }),
    })

    register({
      name: 'targets_save',
      description: 'Create or update one connection target. Pass id to update; omit it to add. Only fields you pass change. kind is one of ssh, mysql, postgres, redis, mongodb, sqlserver. A password is stored in the DSH credential store, never in the registry file: pass passwordFile (a readable file whose trimmed content is the password) to keep the secret out of these arguments, or clearPassword to remove a saved one. Database targets may name an SSH jump target; the registry stores the relationship only and opens no tunnel.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Existing target id to update; omit to add.' },
          kind: { type: 'string', enum: ['ssh', 'mysql', 'postgres', 'redis', 'mongodb', 'sqlserver'], description: 'Target kind.' },
          name: { type: 'string', description: 'Display name.' },
          host: { type: 'string', description: 'Hostname or IP address.' },
          port: { type: 'integer', description: 'Port; defaults to the kind default (SSH 22, MySQL 3306, PostgreSQL 5432, Redis 6379, MongoDB 27017, SQL Server 1433).' },
          user: { type: 'string', description: 'Login user; defaults to root for SSH and empty for databases.' },
          database: { type: 'string', description: 'Database name, for database kinds.' },
          jumpTargetId: { type: 'string', description: 'Id of an SSH target used as the jump host; metadata only.' },
          role: { type: 'string', description: 'Environment or purpose.' },
          note: { type: 'string', description: 'Free-form note.' },
          passwordFile: { type: 'string', description: 'Path to a file holding the password; read once and stored, never echoed.' },
          clearPassword: { type: 'boolean', description: 'Remove any saved password for this target.' },
        },
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { target: { type: 'object', additionalProperties: true } },
        },
        render: (_args, value) => [{ type: 'text', text: formatTargetLine(value.target) }],
      },
      execute: async (args) => ({ target: await save(args) }),
    })

    register({
      name: 'targets_use',
      description: 'Materialize one target\'s connection details and saved password into a 0600 temporary env file, and return its path plus ready-to-run usage. The password itself is not in the result. Load the file in a bash call (`set -a; . <file>; set +a`), run the login command, then delete the file. Use this after targets_list when the user asks to log in, query, or inspect a server or database.',
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Target id from targets_list.' },
        },
        required: ['id'],
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            target: { type: 'object', additionalProperties: true },
            file: { type: 'string' },
            vars: { type: 'array', items: { type: 'string' } },
            hasPassword: { type: 'boolean' },
            usage: { type: 'string' },
            note: { type: 'string' },
          },
        },
        render: (_args, value) => [{
          type: 'text',
          text: [
            `目标：${formatTargetLine(value.target)}`,
            `凭据文件：${value.file}`,
            `变量：${value.vars.join(' ')}`,
            value.hasPassword ? '' : '（该目标没有保存密码，使用公钥或交互输入）',
            '',
            '用法：',
            value.usage,
            '',
            value.note,
          ].filter(line => line !== '').join('\n'),
        }],
      },
      execute: async (args) => materialize(args.id),
    })

    register({
      name: 'targets_collect',
      description: 'Collect basic information for an SSH target over read-only SSH commands: hostname, OS, kernel, architecture, CPU model and cores, memory, root filesystem usage, uptime, and global addresses. Only SSH targets support this; database targets are connection metadata. Uses the saved password or the SSH key; pass passwordFile for a one-off password that is not stored.',
      parameters: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string', description: 'SSH target id from targets_list.' },
          passwordFile: { type: 'string', description: 'Optional path to a file holding a one-off SSH password; not stored.' },
        },
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: {
            target: { type: 'object', additionalProperties: true },
            collected: { type: 'boolean' },
            error: { oneOf: [{ type: 'string' }, { type: 'null' }] },
          },
        },
        render: (_args, value) => [{
          type: 'text',
          text: value.collected
            ? `采集完成\n${formatTargetDetail(value.target)}`
            : `采集失败：${value.error ?? '未知错误'}\n目标：${formatTargetLine(value.target)}`,
        }],
      },
      execute: async (args, exec) => {
        const password = typeof args.passwordFile === 'string' && args.passwordFile !== ''
          ? await readSecretFile(args.passwordFile)
          : undefined
        const result = await collect(args.id, password, exec.signal)
        if (exec.signal?.aborted) {
          const error = new Error('采集已取消')
          error.name = 'AbortError'
          throw error
        }
        return { target: result.target, collected: result.error === null, error: result.error }
      },
    })

    register({
      name: 'targets_remove',
      description: 'Remove one recorded target and any saved password for it. The registry file and the credential record are the only things changed; nothing on the server is touched.',
      parameters: {
        type: 'object',
        required: ['id'],
        properties: {
          id: { type: 'string', description: 'Target id from targets_list.' },
        },
        additionalProperties: false,
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { removed: { type: 'object', additionalProperties: true } },
        },
        render: (_args, value) => [{ type: 'text', text: `已移除：${value.removed?.name ?? ''}（${value.removed?.id ?? ''}）` }],
      },
      execute: async (args) => ({ removed: await remove(args.id) }),
    })
  }

  async function sweepUseDir() {
    let entries
    try {
      entries = await readdir(useDir)
    } catch {
      return
    }
    const now = Date.now()
    await Promise.all(entries.map(async (name) => {
      const path = join(useDir, name)
      try {
        const info = await stat(path)
        if (now - info.mtimeMs > USE_TTL_MS) await unlink(path)
      } catch {
        // A concurrent sweep or a caller's own cleanup removed it.
      }
    }))
  }
}

/* ------------------------------- storage -------------------------------- */

function createStore(file, { logger }) {
  let state = { version: 2, targets: [] }
  let tail = Promise.resolve()

  const persist = () => {
    const snapshot = `${JSON.stringify(state, null, 2)}\n`
    const run = async () => {
      await mkdir(dirname(file), { recursive: true })
      const temporary = `${file}.${process.pid}.tmp`
      await writeFile(temporary, snapshot, 'utf8')
      await rename(temporary, file)
    }
    tail = tail.then(run, run)
    return tail
  }

  return {
    async load() {
      try {
        const text = await readFile(file, 'utf8')
        const parsed = JSON.parse(text)
        state = normalize(parsed)
        if (parsed?.version !== 2 || Array.isArray(parsed?.servers)) await persist()
      } catch (error) {
        if (error?.code === 'ENOENT') {
          state = normalize({ version: 2, targets: [] })
          await persist()
          return
        }
        if (error instanceof SyntaxError) {
          logger?.warn?.(`connection-targets: 无法解析 ${file}，将备份并新建清单`, error)
          await rename(file, `${file}.corrupt-${Date.now()}`).catch(() => undefined)
          state = normalize({ version: 2, targets: [] })
          await persist()
          return
        }
        throw error
      }
    },
    list() {
      return [...state.targets].sort((left, right) => left.name.localeCompare(right.name, 'zh-Hans-CN'))
    },
    get(id) {
      return state.targets.find(target => target.id === id)
    },
    async put(target) {
      const index = state.targets.findIndex(entry => entry.id === target.id)
      if (index === -1) {
        if (state.targets.length >= MAX_TARGETS) throw new Error(`目标数量已达上限 ${MAX_TARGETS}`)
        state.targets.push(target)
      } else {
        state.targets[index] = target
      }
      await persist()
      return target
    },
    async remove(id) {
      const next = state.targets.filter(target => target.id !== id)
      if (next.length === state.targets.length) return false
      state.targets = next.map(target => target.jumpTargetId === id ? { ...target, jumpTargetId: null } : target)
      await persist()
      return true
    },
  }
}

function normalize(value) {
  const list = Array.isArray(value?.targets) ? value.targets : Array.isArray(value?.servers) ? value.servers : []
  const seen = new Set()
  const targets = []
  for (const target of list) {
    if (targets.length >= MAX_TARGETS) break
    if (target === null || typeof target !== 'object' || !ID_PATTERN.test(String(target.id))) continue
    const id = String(target.id)
    if (seen.has(id)) continue
    seen.add(id)
    const kind = KINDS[target.kind] === undefined ? 'ssh' : target.kind
    targets.push({
      id,
      kind,
      name: text(target.name),
      host: text(target.host),
      port: Number.isInteger(target.port) ? target.port : KINDS[kind].port,
      user: normalizeUser(target.user, kind),
      database: KINDS[kind].database ? text(target.database) : '',
      jumpTargetId: KINDS[kind].jump ? text(target.jumpTargetId) || null : null,
      role: text(target.role),
      note: text(target.note),
      createdAt: text(target.createdAt) || new Date().toISOString(),
      updatedAt: text(target.updatedAt) || new Date().toISOString(),
      checkedAt: text(target.checkedAt) || text(target.collectedAt) || null,
      lastError: text(target.lastError) || null,
      info: target.info !== null && typeof target.info === 'object' ? target.info : null,
    })
  }
  return { version: 2, targets }
}

function normalizeUser(value, kind) {
  const candidate = text(value)
  const pattern = kind === 'ssh'
    ? /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$/
    : /^[A-Za-z0-9_][A-Za-z0-9._@-]{0,63}$/
  return pattern.test(candidate) ? candidate : defaultUser(kind)
}

/* ------------------------------ collection ------------------------------ */

async function gather(target, { password, timeoutMs, subprocess, hasSshpass, signal }) {
  assertSshTarget(target)
  const sshArgs = [
    '-o', 'ConnectTimeout=8',
    '-o', 'StrictHostKeyChecking=accept-new',
    '-o', 'LogLevel=ERROR',
    '-p', String(target.port || 22),
  ]
  if (password === undefined) sshArgs.push('-o', 'BatchMode=yes')
  sshArgs.push(`${target.user || 'root'}@${target.host}`, 'sh', '-s')

  let argv = ['ssh', ...sshArgs]
  let env
  if (password !== undefined) {
    if (!(await hasSshpass())) {
      throw new Error('该目标使用密码登录，但本机没有 sshpass；请安装 sshpass（brew install sshpass）或改用 SSH 公钥。')
    }
    argv = ['sshpass', '-e', ...argv]
    env = { SSHPASS: password }
  }

  const controller = new AbortController()
  const timer = setTimeout(() => { controller.abort() }, timeoutMs)
  const merged = signal === undefined ? controller.signal : AbortSignal.any([signal, controller.signal])
  try {
    let handle
    try {
      handle = subprocess.spawn({
        argv,
        cwd: process.cwd(),
        stdio: {
          stdin: { data: SSH_SCRIPT },
          stdout: { maxBytes: 262144 },
          stderr: { maxBytes: 65536 },
        },
        graceMs: 3000,
        signal: merged,
        ...(env === undefined ? {} : { env }),
      })
    } catch (error) {
      throw new Error(describeSpawnError(error, argv[0]))
    }
    let outcome
    try {
      outcome = await handle.done
    } catch (error) {
      if (signal?.aborted) throw abortError()
      if (controller.signal.aborted) throw new Error(`SSH 采集超时（${timeoutMs} ms）`)
      throw new Error(describeSpawnError(error, argv[0]))
    }
    const stdout = sanitize(handle.collected.stdout?.readFrom(0).text ?? '')
    const stderr = sanitize(handle.collected.stderr?.readFrom(0).text ?? '')
    if (signal?.aborted) throw abortError()
    if (controller.signal.aborted) throw new Error(`SSH 采集超时（${timeoutMs} ms）`)
    if (outcome.exitCode !== 0) {
      const detail = stderr.trim() || stdout.trim() || `ssh 退出码 ${outcome.exitCode ?? `信号 ${outcome.signal ?? ''}`}`
      throw new Error(trim(detail, 600))
    }
    return parseInfo(stdout)
  } finally {
    clearTimeout(timer)
  }
}

function parseInfo(stdout) {
  const fields = new Map()
  for (const raw of stdout.split('\n')) {
    const line = raw.trim()
    const at = line.indexOf('=')
    if (at > 0) fields.set(line.slice(0, at).trim(), line.slice(at + 1).trim())
  }
  const number = (key) => {
    const value = Number(fields.get(key))
    return Number.isFinite(value) && value > 0 ? Math.round(value) : undefined
  }
  const info = {
    hostname: field(fields.get('hostname'), 200),
    os: field(fields.get('os'), 200),
    kernel: field(fields.get('kernel'), 200),
    arch: field(fields.get('arch'), 80),
    cpuModel: field(fields.get('cpu_model'), 200),
    cpuCores: number('cpu_cores'),
    memoryTotalKb: number('mem_total_kb'),
    diskTotalKb: number('disk_total_kb'),
    diskUsedKb: number('disk_used_kb'),
    uptime: field(fields.get('uptime'), 200),
    addresses: field(fields.get('addresses'), 200),
  }
  if (info.hostname === '' && info.os === '' && info.kernel === '') {
    throw new Error('远端没有返回主机信息；请确认该地址可用 SSH 登录且是 POSIX 系统。')
  }
  return info
}

function assertSshTarget(target) {
  if (!/^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$/.test(target.user ?? '')) {
    throw new Error('SSH 登录用户不合法；请重新保存该目标')
  }
  if (!/^[A-Za-z0-9_\[][A-Za-z0-9._:\[\]-]*$/.test(target.host ?? '')) {
    throw new Error('SSH 地址不合法；请重新保存该目标')
  }
  const port = Number(target.port)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('SSH 端口不合法；请重新保存该目标')
}

function abortError() {
  const error = new Error('采集已取消')
  error.name = 'AbortError'
  return error
}

function sanitize(value) {
  return String(value)
    .replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g, '')
}

function field(value, max) {
  return trim(sanitize(text(value)), max)
}

function describeSpawnError(error, program) {
  if (error?.code === 'ENOENT') return `找不到命令 ${program}；请确认本机已安装 SSH 客户端。`
  return messageOf(error)
}

/* -------------------------------- helpers -------------------------------- */

function newId() {
  return `tgt-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`.toLowerCase()
}

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function trim(value, max) {
  return value.length > max ? `${value.slice(0, max - 1)}…` : value
}

function messageOf(error) {
  if (error instanceof Error) return error.message
  return String(error)
}

function defaultUser(kind) {
  return kind === 'ssh' ? 'root' : ''
}

function pickKind(value, fallback) {
  if (value === undefined) return fallback ?? 'ssh'
  if (KINDS[value] === undefined) throw new Error(`未知类型：${String(value)}`)
  return value
}

function pickUser(value, fallback, kind) {
  const candidate = value === undefined ? text(fallback) : text(value)
  if (candidate === '') return ''
  const pattern = kind === 'ssh'
    ? /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$/
    : /^[A-Za-z0-9_][A-Za-z0-9._@-]{0,63}$/
  if (!pattern.test(candidate)) throw new Error('登录用户只能是字母、数字、点、下划线、连字符（数据库可含 @），且不能以 - 开头')
  return candidate
}

function pickText(value, fallback, label, max, required) {
  if (value === undefined) return fallback ?? ''
  const candidate = text(value)
  if (required && candidate === '') throw new Error(`${label}不能为空`)
  if (candidate.length > max) throw new Error(`${label}过长（最多 ${max} 字）`)
  return candidate
}

function pickHost(value, fallback) {
  const candidate = value === undefined ? text(fallback) : text(value)
  if (candidate === '') throw new Error('地址不能为空')
  if (!/^[A-Za-z0-9._:\[\]-]+$/.test(candidate)) throw new Error('地址只能是主机名或 IP，不含空格和协议前缀')
  return candidate
}

function pickPort(value, fallback, kindDefault) {
  if (value === undefined) {
    if (Number.isInteger(fallback) && fallback > 0) return fallback
    return kindDefault
  }
  const port = Number(value)
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('端口必须是 1–65535 的整数')
  return port
}

function pickJump(value, fallback, selfId, kind, store) {
  if (value === undefined) {
    if (!KINDS[kind].jump) return null
    if (fallback === null || fallback === undefined || fallback === '') return null
    const existing = store.get(fallback)
    return existing !== undefined && existing.kind === 'ssh' && fallback !== selfId ? fallback : null
  }
  if (value === null || value === '') return null
  if (!KINDS[kind].jump) throw new Error('该目标类型不支持跳板')
  const id = text(value)
  if (id === selfId) throw new Error('跳板不能指向自己')
  const jump = store.get(id)
  if (jump === undefined) throw new Error(`找不到跳板目标：${id}`)
  if (jump.kind !== 'ssh') throw new Error('跳板目标必须是 SSH 类型')
  return id
}

async function readSecretFile(path) {
  const info = await lstat(path)
  if (!info.isFile()) throw new Error(`密码文件不是普通文件：${path}`)
  if (info.size > 4096) throw new Error(`密码文件过大（最多 4 KiB）：${path}`)
  const content = await readFile(path, 'utf8')
  const secret = content.replace(/\r?\n$/, '')
  if (secret === '') throw new Error(`密码文件为空：${path}`)
  return secret
}

function quote(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`
}

function jumpLines(target, store) {
  if (target.jumpTargetId === null || target.jumpTargetId === undefined) return []
  const jump = store.get(target.jumpTargetId)
  if (jump === undefined) return []
  return [
    `TARGET_JUMP_ID=${quote(jump.id)}`,
    `TARGET_JUMP_HOST=${quote(jump.host)}`,
    `TARGET_JUMP_PORT=${quote(String(jump.port))}`,
    `TARGET_JUMP_USER=${quote(jump.user)}`,
  ]
}

function usageFor(target, file, hasPassword) {
  const load = `set -a; . ${quote(file)}; set +a`
  const jumpNote = target.jump === null || target.jump === undefined
    ? ''
    : `# 该目标登记了跳板 ${target.jump.name}（${target.jump.user}@${target.jump.host}:${target.jump.port}），插件不建隧道；需要时先 targets_use ${target.jump.id} 取得跳板凭据。`
  const db = target.database ? ' "$TARGET_DATABASE"' : ''
  switch (target.kind) {
    case 'ssh':
      return [
        load,
        hasPassword
          ? 'SSHPASS="$TARGET_PASSWORD" sshpass -e ssh -p "$TARGET_PORT" "$TARGET_USER@$TARGET_HOST"'
          : 'ssh -p "$TARGET_PORT" "$TARGET_USER@$TARGET_HOST"',
        jumpNote,
      ].filter(Boolean).join('\n')
    case 'mysql':
      return [
        load,
        hasPassword
          ? `MYSQL_PWD="$TARGET_PASSWORD" mysql -h "$TARGET_HOST" -P "$TARGET_PORT" -u "$TARGET_USER"${db}`
          : `mysql -h "$TARGET_HOST" -P "$TARGET_PORT" -u "$TARGET_USER" -p${db}`,
        '# 只读查询建议加 --safe-updates；RDS 内网实例先经跳板转发。',
        jumpNote,
      ].filter(Boolean).join('\n')
    case 'postgres':
      return [
        load,
        hasPassword
          ? `PGPASSWORD="$TARGET_PASSWORD" psql -h "$TARGET_HOST" -p "$TARGET_PORT" -U "$TARGET_USER"${db}`
          : `psql -h "$TARGET_HOST" -p "$TARGET_PORT" -U "$TARGET_USER" -W${db}`,
        '# 只读会话可加 SET default_transaction_read_only = on;',
        jumpNote,
      ].filter(Boolean).join('\n')
    case 'redis':
      return [
        load,
        hasPassword
          ? 'REDISCLI_AUTH="$TARGET_PASSWORD" redis-cli -h "$TARGET_HOST" -p "$TARGET_PORT"'
          : 'redis-cli -h "$TARGET_HOST" -p "$TARGET_PORT"',
        hasPassword ? '' : '# 需要认证时先执行 AUTH，或把密码保存到目标。',
        jumpNote,
      ].filter(Boolean).join('\n')
    case 'mongodb':
      return [
        load,
        hasPassword
          ? `mongosh --host "$TARGET_HOST" --port "$TARGET_PORT" -u "$TARGET_USER" -p "$TARGET_PASSWORD"${db}`
          : `mongosh --host "$TARGET_HOST" --port "$TARGET_PORT" -u "$TARGET_USER"${db}`,
        '# mongosh 只能通过命令行参数接收密码；多用户主机请改用 ~/.mongoshrc.js 或交互输入。',
        jumpNote,
      ].filter(Boolean).join('\n')
    case 'sqlserver':
      return [
        load,
        hasPassword
          ? `SQLCMDPASSWORD="$TARGET_PASSWORD" sqlcmd -S "$TARGET_HOST,$TARGET_PORT" -U "$TARGET_USER"${db}`
          : `sqlcmd -S "$TARGET_HOST,$TARGET_PORT" -U "$TARGET_USER"${db}`,
        jumpNote,
      ].filter(Boolean).join('\n')
    default:
      return load
  }
}

/* -------------------------------- rendering ------------------------------ */

function gib(kb) {
  if (!Number.isFinite(kb) || kb <= 0) return '—'
  const value = kb / 1024 / 1024
  return value >= 1024 ? `${(value / 1024).toFixed(1)} TiB` : `${value.toFixed(1)} GiB`
}

function formatDisk(info) {
  if (!info || !info.diskTotalKb) return '—'
  const percent = info.diskUsedKb ? Math.round((info.diskUsedKb / info.diskTotalKb) * 100) : undefined
  return `${gib(info.diskUsedKb)} / ${gib(info.diskTotalKb)}${percent === undefined ? '' : `（${percent}%）`}`
}

function statusOf(target) {
  if (target.kind !== 'ssh') return target.hasPassword ? '有密码' : '无密码'
  if (target.lastError) return '采集失败'
  if (target.checkedAt) return '已采集'
  return '未采集'
}

function matchTargets(targets, raw) {
  const exact = targets.find(target => target.id === raw)
  if (exact !== undefined) return [exact]
  const query = raw.toLowerCase()
  return targets.filter(target =>
    target.name.toLowerCase().includes(query)
    || target.id.toLowerCase().includes(query)
    || target.host.toLowerCase().includes(query))
}

function formatTargetLine(target) {
  if (target === null || typeof target !== 'object') return ''
  const kind = KINDS[target.kind]?.label ?? target.kind
  const where = `${target.user || '—'}@${target.host}:${target.port}`
  const jump = target.jump ? ` · 跳板=${target.jump.name}` : ''
  return `${target.id} · ${kind} · ${target.name} · ${where}${target.database ? ` · 库=${target.database}` : ''}${jump} · ${statusOf(target)}`
}

function formatTargetList(targets) {
  if (!Array.isArray(targets) || targets.length === 0) return '目标清单为空。用 targets_save 新增一台服务器或数据库。'
  return targets.map((target) => {
    const info = target.info ?? {}
    const parts = [formatTargetLine(target)]
    if (target.kind === 'ssh' && info.os) parts.push(`系统=${info.os}`)
    if (target.kind === 'ssh' && info.cpuCores) parts.push(`CPU=${info.cpuCores} 核`)
    if (target.kind === 'ssh' && info.memoryTotalKb) parts.push(`内存=${gib(info.memoryTotalKb)}`)
    if (target.lastError) parts.push(`错误=${target.lastError}`)
    return `- ${parts.join('；')}`
  }).join('\n')
}

function formatTargetDetail(target) {
  if (target === null || typeof target !== 'object') return ''
  const info = target.info ?? {}
  const lines = [
    `${target.name}（${target.id}）· ${KINDS[target.kind]?.label ?? target.kind}`,
    `地址：${target.user || '—'}@${target.host}:${target.port}`,
    target.database ? `数据库：${target.database}` : undefined,
    target.jump ? `跳板：${target.jump.name}（${target.jump.user}@${target.jump.host}:${target.jump.port}）` : undefined,
    target.role ? `用途：${target.role}` : undefined,
    `主机名：${info.hostname || '—'}`,
    `系统：${info.os || '—'}`,
    `内核：${info.kernel || '—'}`,
    `架构：${info.arch || '—'}`,
    `CPU：${info.cpuModel || '—'}${info.cpuCores ? `（${info.cpuCores} 核）` : ''}`,
    `内存：${gib(info.memoryTotalKb)}`,
    `根分区：${formatDisk(info)}`,
    `运行时长：${info.uptime || '—'}`,
    `地址：${info.addresses || '—'}`,
    `采集时间：${target.checkedAt || '未采集'}`,
  ].filter(line => line !== undefined)
  return lines.join('\n')
}
