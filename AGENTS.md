# AGENTS.md（dsh-cost-view）

Project-level instructions for this repository. The global `~/.agents/AGENTS.md` still
applies; this file only adds project-specific rules.

## Commands

```bash
npm run check   # node --check for host, client, and the installer
npm test        # node --test (host + client)
```

There is no build step, no linter beyond `--check`, and the plugin is dependency-free ESM with
no `@deepseek-ai/*` imports. Do not add a bundler, a framework, or runtime deps for a change
that can be written by hand.

## Repository shape

| path | role |
|---|---|
| `lib/index.js` | host half: the read-only price route + `prices.json` validation |
| `lib/client.js` | client half: hand-written `window.__ModuleLoader__` bundle, the `conversation.view` tab |
| `prices.json` | price tables — the single source of truth for money |
| `tests/host.test.mjs`, `tests/client.test.mjs` | `node --test`; the client suite loads the real bundle with stub React/fetch |
| `docs/CONTRACT.md` | authoritative route, schema, arithmetic, and state contract |
| `docs/DESIGN.md` | scope (L0/L1/L2), rejected alternatives, adversarial notes |
| `docs/USAGE.md` | user semantics and known limitations |
| `README.md` / `README.zh.md` | positioning, quick start, feature summary |

A change that alters a route, the `prices.json` schema, the arithmetic, or a user-visible
number must update CONTRACT and/or USAGE, and both READMEs when the summary changes.
README bullets must not restate semantics that belong to CONTRACT/USAGE.

## Money and numbers

- The client embeds **no** price literals. Every number comes from `prices.json` through the
  host route; a second copy is the drift this plugin exists to prevent.
- A malformed table must fail loudly (error card with validation messages), never render `¥0`.
- Arithmetic lives in one place per rule: `computeCost`, `hitRate`, `resolveTier`,
  `resolvePrices`. Do not re-derive a figure in a component.
- Rounding is display-only; never round before summing.

## DSH coupling

- Target: DSH `0.2.2-rc.5`. No `engines.dsh` and no DSH peer dependency, so other releases are
  untested. Read the installed build out of `app.asar` before trusting any source path.
- The client bundle may only `require` modules in the shell's platform seed table (`react`,
  `react/jsx-runtime`, `@deepseek-ai/dsh-client-ui-primitives`, …). Never import
  `@deepseek-ai/*` from this repository.
- Relied-upon contract, checked against the installed build:
  `conversation.view` is a `kind: 'list'` slot (`dsh-client-ui-conversation/src/client/contract/slots.ts`);
  the View base props carry `useProjection` and `t`;
  `tokenUsage` = `{ uncachedInputTokens, cacheReadTokens, cacheWriteTokens, outputTokens }`
  (`dsh-token-meter`); `sessionStats` carries `steps` and `turns`.
- The reference package to imitate is `../dsh-side-chat` (same bundle model, same install
  mechanics). When in doubt about a DSH API, read its `lib/*.js` and `docs/CONTRACT.md` first.

## Verification

- L1: `npm test` must stay green; every new pricing rule gets a test that would fail if the
  rule were inverted.
- L2: `node scripts/install.mjs --profile <name> --dry-run` prints a plan without touching the
  profile; the host route is stateless, so a manual `curl` against a running DSH is enough to
  confirm it.
- L3: the tab must be opened once in a real GUI after touching slot registration, props usage,
  or CSS. A green unit suite alone does not prove the tab renders — say "not verified" in the
  delivery report when you have not looked at it. Last done 2026-12-05 on the Desktop app
  (`desktop` profile, dark theme, English UI): `Cmd+R` hot-reloads `lib/client.js` into the
  running GUI, so a CSS/markup change needs no restart; activate the app before any click, and
  remember the native `<select>` opens as a separate window — click the option in that window,
  not in the main one. The toolbar selection is persisted in `localStorage`; it survived both a
  tab round-trip and a full `Cmd+R` reload there. Unverified there: write tier `1h` with
  non-zero cache writes, manual `Peak` override.
