# dsh-connection-targets

A connection-target registry for DeepSeek Harness. It records the servers,
databases, and RDS endpoints a session may log in to, keeps their passwords in
the local DSH credential store, and hands an agent a short-lived `0600` env file
on demand. It is deliberately **not** an SSH client, SQL client, or tunnel:
the agent decides which tool to use after reading the target.

## What it does

- **Panel** — “连接目标 / Connection targets” at the sidebar foot, just above
  Settings. Add, edit, remove, and (for SSH) refresh basic host information.
- **Composer picker** — `/target` opens a searchable target list in the Web
  composer; picking a row hands that target to the agent (see below).
- **Kinds** — `ssh`, `mysql`, `postgres`, `redis`, `mongodb`, `sqlserver`.
  Database targets may name an SSH jump target; the relationship is stored as
  metadata and the plugin opens no tunnel.
- **Agent tools**
  - `targets_list` — metadata only, never a password.
  - `targets_use` — writes host, port, user, database, jump values, and the
    saved password into `$TMPDIR/dsh-target-credentials/<id>-<random>.env`
    (directory `0700`, file `0600`), and returns only the path, variable names,
    and ready-to-run usage.
  - `targets_save`, `targets_collect`, `targets_remove`.
- **Registry** — `$DSH_HOME/connection-targets/targets.json` (or the row’s
  `dataFile`). Passwords live under `connection-targets/<id>` in the credential
  store, never in the JSON.

## Choosing a target in a conversation

Type `/target` in the Web composer: the command opens a picker that lists every
recorded target — servers first, then databases — with the login address,
purpose, and saved-credential state. Typing filters by name, address, or id, and
choosing a row submits `/target <id>`, which hands the choice to the agent: it
calls `targets_use`, receives the 0600 file, and continues with the login.

`/target <id or name>` still selects directly (for example `/target 生产` or
`/target orders`); an ambiguous name answers with the matching ids so you can
retype one. Clients without the picker — the CLI, for instance — get the same
catalog as text from a bare `/target`. Natural language works too — “use the
production server”, “connect to the orders RDS” — the agent then calls
`targets_list` itself.

## Security model

The password never appears in a tool result, the session log, or the usage
text; it exists only in the credential store and in the materialized file.
Files are deleted explicitly by the caller, and stale files are swept on the
next `targets_use` or panel read after one hour. Treat the file as a secret:
`set -a; . <file>; set +a`, run the command, then `rm` it. The registry trusts
the local user; the web route is owner-only and served over the authenticated
`/api` channel.

## Plugin market index

- Index: <https://yinchengshuai.github.io/dsh-connection-targets/market/index.json>
- In DSH: **Plugins → Experimental → Custom plugin index**, add that URL, then install from **Discover**.

The index points at the Git commit; once the package is published to npm, switch
`source` in `market/index.json` to `{ "type": "npm" }`.

## Install

From npm, in a profile:

```sh
dsh plugin --profile <name> add dsh-connection-targets
```

Or use the plugin market: enable **Plugins → Experimental → Custom plugin
index**, add the index URL that lists this package, and install from the
discovered card. This repository’s `market/index.json` is a ready template;
host it and `market/icons/` together on any HTTPS static host.

## Configuration

Row config keys: `dataFile` (registry path), `sshTimeoutMs` (default `20000`).
`engines.dsh` is `>=0.2.2-rc.3 <0.3.0`.

## Limitations

- No SQL execution, no tunnel, no driver: the agent composes `ssh`, `mysql`,
  `psql`, `redis-cli`, `mongosh`, or `sqlcmd` itself.
- Collection is read-only and SSH-only; no sudo.
- Password login needs `sshpass` on the host; an SSH key works without it.
- The materialized file is the only place a password is readable; anything
  that can read that file can read the secret. The file lives in a private,
  per-activation directory removed when the plugin unloads, so do not source it
  across a restart.
- Jump relationships are one level and metadata only; the plugin opens no
  tunnel.
- `mongosh` can only receive a password through argv, so multi-user hosts
  should use `~/.mongoshrc.js` or an interactive login instead.
- The registry file is a single JSON document serialized inside this process.
  Do not edit it concurrently from another `dsh` process.
