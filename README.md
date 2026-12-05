# dsh-cost-view

A **Cost** tab for the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) Web
GUI: it prices the session you are looking at — four token buckets × a price table you can
edit — and re-prices the very same tokens on every other price table, so "which model is
cheaper" becomes a subtraction instead of an argument.

English | [中文](README.zh.md)

[![CI](https://github.com/flyer103/dsh-cost-view/actions/workflows/test.yml/badge.svg)](https://github.com/flyer103/dsh-cost-view/actions/workflows/test.yml)
[![Release](https://img.shields.io/github/v/release/flyer103/dsh-cost-view)](https://github.com/flyer103/dsh-cost-view/releases)
[![npm](https://img.shields.io/npm/v/@flyer103/dsh-cost-view)](https://www.npmjs.com/package/@flyer103/dsh-cost-view)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

## Quick start

```bash
# npm (recommended)
dsh plugin --profile desktop add @flyer103/dsh-cost-view

# GitHub, default branch or a pinned tag
dsh plugin --profile desktop add github:flyer103/dsh-cost-view
dsh plugin --profile desktop add github:flyer103/dsh-cost-view#v0.1.1

# local checkout (records a link: dependency)
cd /path/to/dsh-cost-view
dsh plugin --profile desktop add "$(pwd)"

# tarball built with `npm pack`
dsh plugin --profile desktop add /absolute/path/flyer103-dsh-cost-view-0.1.1.tgz
```

Use the profile you actually run: `desktop` for the Desktop app, `web` for a web profile.
Prefer quitting the Desktop app before installing into `desktop` (the CLI waits on the profile
write lock) and reopen it afterwards; either way a restart is required. `add` also appends the
bundle to the profile's `dsh.profile.bundles`; you do not edit the profile's `cordis.patch.yml`
by hand. Re-running is safe.

Alternatively, from a local checkout:

```bash
node scripts/install.mjs --profile desktop            # idempotent; never restarts DSH
node scripts/install.mjs --profile desktop --dry-run  # show the plan only
```

Then **restart DSH**, open a session, and pick **Cost** (「成本」) in the view tab row, right after
**Statistics**.

## What it does

- **Prices the four buckets** DSH already reports — miss input, cache-read input, cache write,
  output — with a price table you own (`prices.json`). No re-accounting, no second source of
  truth: the token columns are the Statistics tab's own.
- **Four cards and a donut** — total ¥, ¥ per step, ¥ per turn, prompt cache-hit rate; the donut draws the same four buckets to scale, so the shape of the bill is visible before reading a number.
- **Bucket table** — tokens, unit price, ¥, and a share bar per bucket, which is the fastest
  way to see whether a bill is dominated by re-reading history or by output.
- **Same-usage compare** — every model in the table priced on this session's exact tokens,
  cheapest marked as the baseline, others shown as `N.N×`. Holds the workload fixed and varies
  only the price.
- **Price table panel** — every model × tier row with its unit prices and read discount, so each
  `N.N×` above has a visible denominator; the row currently being applied is highlighted.
- **Peak-aware tiers** — DeepSeek's off-peak windows (Mon–Fri 09:00–12:00, 14:00–18:00
  Asia/Shanghai) resolve automatically, or pin a tier by hand.
- **Cache-write tiers** — Kimi's 5m / 1h write prices change only the cache-write row, so you
  can see what a longer TTL costs without re-running anything.
- **Editable prices, no rebuild** — `prices.json` is served by the host half; edit it, press
  Reload.

## Tiers

A tier is a **billing time slice**, not a model capability and not a cache TTL.

| label | meaning | who has it |
|---|---|---|
| Off-peak (空闲) | the non-peak unit prices | DeepSeek-Flash, DeepSeek-V4-Pro |
| Peak (高峰) | 2× off-peak, inside the model's peak windows | same |
| Standard (标准) | one price all day, no time split | Kimi-K3.1-Pro, Kimi-K3 |

Peak windows are weekdays 09:00–12:00 and 14:00–18:00 Asia/Shanghai; weekends and every other
hour are off-peak. Public holidays are not modelled, so a holiday is priced as peak (an
over-estimate). The toolbar's `Auto` resolves the tier from the clock; picking a tier pins it for
a what-if. The labels come from `prices.json` (`tiers[].label`), so a table can rename them — a
missing label falls back to the tier id (`offpeak` / `peak` / `standard`).

## What it does not do

- **No per-turn or per-step split.** Every figure is whole-session; DSH's projection has no
  per-turn breakdown.
- **No mixed-model accounting.** A session that used several models is priced with the
  selected table only.
- **No subscription maths.** Plans billed per quota window have no ¥ per token.
- **No budget gate, no TTL auto-selection.** Intercepting a request before it is sent needs a
  provider middleware, which a plugin cannot reach. See [docs/DESIGN.md](docs/DESIGN.md).

## Editing prices

`prices.json` is the only price list in the repository. Add a model, add a tier, fix a number,
bump `version`; the view shows the version chip and the footer source line so a stale table is
visible at a glance. An invalid file renders as an error card with the validation messages —
never as ¥0.

```jsonc
{
  "version": "2026-12-05",
  "defaultModel": "deepseek-flash",
  "models": [
    {
      "id": "deepseek-flash",
      "label": { "zh": "DeepSeek-Flash", "en": "DeepSeek-Flash" },
      "peak": {
        "timezone": "Asia/Shanghai",
        "weekdaysOnly": true,
        "windows": [["09:00", "12:00"], ["14:00", "18:00"]]
      },
      "tiers": [
        { "id": "offpeak", "prices": { "input": 1, "cacheRead": 0.02, "cacheWrite": 1, "output": 4 } },
        { "id": "peak",    "prices": { "input": 2, "cacheRead": 0.04, "cacheWrite": 2, "output": 8 } }
      ]
    }
  ]
}
```

## Status

| level | what is verified |
|---|---|
| L1 unit / contract | `npm test` — 29 tests (18 client, 11 host): price-table validation, cost arithmetic, tier/peak resolution, write-tier override, slot registration, bundle identity, donut geometry, bar widths, token sums, unit formatting, bilingual labels, remembered selection |
| L2 host | `npm run check`; the host route is a plain `webServer` registration with no state |
| L3 end-to-end | **verified 2026-12-05** on DSH `0.2.2-rc.5` Desktop (`desktop` profile, dark theme, English UI): after `Cmd+R`, the **Cost** tab rendered the cards, donut, bucket table, compare list and price table from live `tokenUsage` / `sessionStats`; switching the price table through the native select to Kimi-K3.1-Pro re-priced the same session at ¥129.28 and revealed the write-tier select. Still unclicked: write tier `1h` on a session with non-zero cache writes, and a manual `Peak` override |

## Repository shape

| path | role |
|---|---|
| `lib/index.js` | host half: `GET /cost-view/api/prices` + `prices.json` validation |
| `lib/client.js` | client half: hand-written ModuleLoader bundle, the `conversation.view` tab |
| `prices.json` | price tables (single source of truth) |
| `tests/host.test.mjs`, `tests/client.test.mjs` | `node --test`; the client suite loads the real bundle with stub React and fetch |
| `docs/CONTRACT.md` | routes, `prices.json` schema, arithmetic, states |
| `docs/DESIGN.md` | scope (L0/L1/L2), rejected alternatives, adversarial notes |
| `docs/USAGE.md` | how to read each number and where it stops being true |
| `scripts/install.mjs` | idempotent local installer |

## Compatibility

Targets DSH `0.2.2-rc.5`. The plugin imports nothing from `@deepseek-ai/*` and has no runtime
dependencies, so there is no build step; what it does depend on is two projection names
(`tokenUsage`, `sessionStats`) and the `conversation.view` slot contract. If a future DSH
renames them, the tab degrades to an empty state instead of showing wrong numbers.

## License

MIT.
