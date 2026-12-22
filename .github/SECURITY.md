# Security policy

Zod is a **local-first, single-user app**: it stores its data in files on your
computer and, by default, its server listens only on `127.0.0.1`. There is no sign-in
by design — whoever can reach the server is treated as the owner.

## Supported versions

| Version | Supported |
| --- | --- |
| 2.0.x | yes |
| < 2.0 | no |

## Reporting a vulnerability

Please do **not** open a public issue for something you believe is exploitable.

Email **electro.electra@gmail.com** with:

- a description of the issue and its impact,
- the steps to reproduce (a minimal script or request is ideal),
- the version (`package.json`) and platform.

You will get an acknowledgement within a few days and a follow-up as the fix
progresses. Credit in the release notes is yours unless you prefer otherwise.

## Scope notes

Worth reporting:

- Anything that lets the server be reached or changed from another machine when
  `ZOD_WAN` is not set (the server must bind to loopback only).
- Anything that lets the on-network, read-only guarantee of `/mcp` be bypassed
  (a remote MCP connection must never be able to change your data).
- The model provider's API key being written anywhere it should not be (logs,
  chat transcripts, decision log, backups).
- Path traversal or code injection through connector installation or a
  connector's own pages.
- A destructive action (post, cancel, delete, reconfigure) that runs without
  its Allow / Deny prompt.
- **Actor identity**: a request that signs an event or a change as a person,
  another agent or another company; a sub-agent that exceeds its parent's
  grants; a remote caller treated as the owner.
- **The event ledger**: an update or delete that succeeds; an event or
  projection read across companies; a restricted event that appears in a list,
  count, timeline or dork; a projection that guesses from a truncated history.
- **Grants**: `eventAccess.grants` readable or writable by a non-owner; a grant
  that grants more than its fields say; a saved grant that is not the state the
  server enforces.
- **Sensitive operations at the data boundary**: a write that bypasses the
  authorized service and reaches the ledger directly, or a route that trusts its
  caller because the UI is local.
- **The marketplace**: a listing that runs code, skips the Allow / Deny card, or
  is presented as a security guarantee rather than reviewed metadata.
- **Backup and restore**: a credential written into a backup file; a restore
  that updates or deletes an existing event instead of refusing; a remote caller
  taking a backup, restoring one, or reading the workspace or
  anything in the private folder.

Not considered vulnerabilities:

- "There is no login" — that is the product's design for a single-owner,
  loopbound app. `ZOD_WAN=1` is documented as trusted-network-only.
- A connector that misbehaves: connectors are third-party programs you chose to
  install. Report malicious connectors to their source repository and, if they
  were shared through Zod's own catalog, here as well — the Connector report
  issue template is for a broken, dishonest or unsafe listing, never for a
  vulnerability.

## Data location

Everything lives under `~/.zodagent/` by default (`ZOD_DATA_DIR`; `ZOD_AGENT_DB`
overrides the agent's own storage). Keys, tokens and MCP credentials are one file each in
the private config folder, never in `workspace/` or `state/`, which a backup takes whole. There are no secrets in the
repository; if you ever find one, treat it as a vulnerability and report it.

The event ledger is append-only by design. There is no supported way to delete a
single event; a correction is a new event that supersedes the old one. A test
must use its own temporary data — `src/server/core/test-guard.js` refuses a path
inside the real data directory.

**Backup and restore are local only.** The Git backup routes (`/api/backup/git/...`) refuse a
caller that is not at this computer, because a backup spans every company's
events, including restricted ones. The file carries no credentials: the model
provider key, GitHub token, browser token and MCP server credentials are left
out (they live in the private config folder (`~/.config/zod`), which a restore never touches), and restoring keeps the keys the install already has. The ledger is
imported append-only — an event already present is skipped, and a row that would
change it stops the restore. Restoring is not a delete: nothing is removed to
make room.

**A caller that is not at this computer is read-only** unless the deployment
authenticated it (`ZOD_ACCESS_PASSWORD`) or treats it as the desktop shell
(`ZOD_REMOTE_DESKTOP`). Without that, it may boot and chat; it cannot write
state, run server tools, read the workspace, exports
or imports, take a backup, or read anything in the private folder. `/api/state` gives
it the settings it needs with the model key redacted. `ZOD_WAN=1` alone does not
lift this boundary.

See also: [[CONTRIBUTING]], [[README]].
