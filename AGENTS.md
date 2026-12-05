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
| `lib/index.js` | host half: the read-only price and ledger routes + `prices.json` validation |
| `lib/ledger.js` | host half: zstd frame reader + session-log parser, memoized on `mtime` + size |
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
- Reading `app.asar` by hand: the header is a pickle — the JSON starts at byte 16 and the file
  data starts at `base = 16 + headerStringSize`. Using the commonly cited `12 + size` silently
  drops four bytes from the front of every file (an SVG then fails with "Unexpected characters
  outside the root element"). The helper used here is `/tmp/mk/asar.js`.
- The session log (`$DSH_HOME/sessions/<project>/<session id>/session.v4.jsonl.zstd`) is
  **multiple independent zstd frames**. `zlib.zstdDecompressSync` decodes only the first frame
  and `createZstdDecompress` rejects the stream ("Unknown frame descriptor"), so split on the
  magic `28 b5 2f fd` and decode each frame, dropping a trailing partial one. zstd exists only
  in the DSH runtime (Node ≥ 22.15); the system Node may be older, so run zstd-touching scripts
  with `ELECTRON_RUN_AS_NODE=1 '/Applications/DeepSeek Harness.app/Contents/MacOS/DeepSeek Harness' script.mjs`.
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

- L1: `npm test` must stay green (55 tests: 36 client, 19 host); every new pricing rule gets a
  test that would fail if the rule were inverted. The what-if and scorecard arithmetic is pure
  client code over a synthetic ledger — cover cap truncation, both TTL directions, `never`, and
  the `$/task` grid there rather than in the GUI.
- L2: `node scripts/install.mjs --profile <name> --dry-run` prints a plan without touching the
  profile; the price route is stateless and the ledger route only memoizes, so a manual `curl`
  against a running DSH confirms both — e.g.
  `curl 'http://127.0.0.1:<port>/cost-view/api/ledger?session=session-<uuid>'`. A **new route
  needs a host restart**; `Cmd+R` only reloads the client bundle, so a 404 after `Cmd+R` means
  the host half is still the old process.
- L3: the tab must be opened once in a real GUI after touching slot registration, props usage,
  or CSS. A green unit suite alone does not prove the tab renders — say "not verified" in the
  delivery report when you have not looked at it. Last done 2026-12-05 on the Desktop app
  (`desktop` profile, dark theme, English UI): `Cmd+R` hot-reloads `lib/client.js` into the
  running GUI, so a CSS/markup change needs no restart; activate the app before any click, and
  remember the native `<select>` opens as a separate window — click the option in that window,
  not in the main one. The toolbar selection is persisted in `localStorage`; it survived both a
  tab round-trip and a full `Cmd+R` reload there. Unverified there: write tier `1h` with
  non-zero cache writes, manual `Peak` override.
- P2 (what-if lab, scorecard, report export) verified in the same tab on 2026-12-05: `Recorded`
  ¥7.47 vs `Scenario · 1 h` Δ ¥0; typing `120000` into *Context cap* re-priced it to ¥6.30
  (Δ −¥1.34, per step ¥0.0078 → ¥0.0064, per turn ¥0.306 → ¥0.252); `Export report` wrote a
  2 KB Markdown file to `~/Downloads` whose sections matched the page; the scorecard rendered
  eight metrics plus the 3 × 3 task grid.
- GUI driving lessons from that run: **click coordinates depend on the scroll position** — an
  old screenshot's y-value silently hits a different card, so measure against a fresh capture
  before every click. Native `<select>` popups cannot be driven here at all (clicks do not open
  them, ArrowDown and type-ahead are ignored, and window-scoped keyboard input is unsupported),
  so their wiring is asserted in unit tests by invoking `onChange`. A focused text input *can* be
  driven: after clicking the **Cost** tab, Tab goes Reload ×4 → Assume TTL ×2 → *Context cap*,
  then `app.typeText(...)` lands. Saving a screenshot: `fs.writeFileSync('/tmp/x.webp', shot.bytes)`.
