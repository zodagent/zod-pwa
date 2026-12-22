# Contributing

Zod is open source (MIT) and small on purpose. **The best change removes code.** A pull request that deletes a feature nobody needs, a page, a setting or a
step is as welcome as one that fixes a bug. Before adding something, ask whether the daemon, the decision model or an existing screen already does it.

## Run it

```bash
bun install
bun run dev      # builds the site and serves it on http://127.0.0.1:8790
bun run check    # lint, size, safety and type ratchets, knip, then the unit tests
```

## Where things live

- `src/client/runtime/browser-hub/` answers the page's own `/api/...` calls in the browser: files (IndexedDB), the chat run, the decision harness, settings.
- `src/client/three/canvas/` the screens (one canvas); `src/shared/` code both sides use.
- The daemon and the Chrome extension are their own repositories (MIT).

## Ground rules

- Plain JS (ESM). No new framework and no state library. Comments say why, not what.
- Files stay under 600 lines. The ratchets (`check:size`, `check:safety`, `check:types`) may not get worse.
- Every change comes with a test that fails without it. No live model calls in tests: use a fake provider.
- Keys and tokens live only in `localStorage`; never log, commit or send them anywhere but the provider the person linked.
- No new dependency without a reason in the pull request.

## Pull requests

Small, one purpose, with *what* and *why*. Say how many lines the change adds or removes. By contributing you agree your work is released under the MIT license.

Everyone taking part follows the [Code of Conduct](CODE_OF_CONDUCT.md). Security problems go to [SECURITY.md](SECURITY.md), never to a public issue.
