# dsh-cost-view

A **Cost** tab for the [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) Web
GUI: it prices the session you are looking at — four token buckets × a price table you can
edit — and re-prices the very same tokens on every other price table, so "which model is
cheaper" becomes a subtraction instead of an argument. Below the bill it answers the sharper
question: **which part of the bill bought nothing?** — cache waste split into TTL pauses and
prefix changes, the five most expensive misses, and the harness profile behind them.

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
dsh plugin --profile desktop add github:flyer103/dsh-cost-view#v0.4.1

# local checkout (records a link: dependency)
cd /path/to/dsh-cost-view
dsh plugin --profile desktop add "$(pwd)"

# tarball built with `npm pack`
dsh plugin --profile desktop add /absolute/path/flyer103-dsh-cost-view-0.4.1.tgz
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
- **Break-even notes** — the hit rate at which a row would overtake the cheapest one, so a
  "cheaper in theory" row says what it needs from your cache, not just what it costs today.
- **Price table panel** — every model × tier row with its unit prices and read discount, so each
  `N.N×` above has a visible denominator; the row currently being applied is highlighted. The **effective input** column blends the miss and hit prices at this session's
  hit rate, which is the number the bill actually pays per prompt token.
- **Peak-aware tiers** — DeepSeek's off-peak windows (Mon–Fri 09:00–12:00, 14:00–18:00
  Asia/Shanghai) resolve automatically, or pin a tier by hand.
- **Cache-write tiers** — Kimi's 5m / 1h write prices change only the cache-write row, so you
  can see what a longer TTL costs without re-running anything.
- **What-if lab** — replay this session's own trajectory under another price table, another
  cache lifetime, or a context cap, and see the ¥ delta against the recorded bill.
- **Scorecard** — the comparable numbers ($/step, $/turn, steps/turn, context/step, miss
  concentration, prefix churn) plus a $/delivered-task grid at 4 / 8 / 16 turns and three
  success rates, so two harnesses can be compared without arguing about totals.
- **Report export** — one Markdown file with the bill, the waste, the gap ledger, the scenario
  and the scorecard.
- **Editable prices, no rebuild** — `prices.json` is served by the host half; edit it, press
  Reload.

### Insight cards

These cards read the session log (through `GET /cost-view/api/ledger`) and price only what the
ledger can prove. If the log is not on this machine, this area says so and the bill is
untouched.

- **Cache waste** — the ¥ spent re-sending prompt tokens a cache hit should have covered.
  A step's new material is its prompt minus the previous prompt and output; a miss above that
  could have been a hit. Split by cause: **TTL pause** (the gap outlived the cache) versus
  **prefix change** (short gap, still missed — schema, cwd, timestamp, edited history,
  compaction).
- **Gap ledger** — every start-to-previous-end gap in four buckets (`< 30 s`, `30 s – 5 min`,
  `5 – 30 min`, `> 30 min`) with the rebuild tokens and ¥ that band caused, whatever the cause.
  A 99%-cached session can still spend most of its regret under 30 s — that is prefix churn, not
  idle time, and the table makes the difference visible. The TTL selector (5m / 15m / 1h / never)
  re-splits pause versus prefix change and re-prices the summary line.
- **Mixed models** — when a session switched models, a card prices each step at its own model
  and shows the per-step total against the selected table; unknown models are flagged, never
  dropped.
- **Top leaks** — the five most expensive avoidable misses, with turn, step, clock time, gap,
  missed tokens and cause. One concrete thing to fix instead of a percentage.
- **Efficiency profile** — first prompt size `F`, median growth per step `g`, context exponent
  `α`, tool schema bytes, tool-result characters per step, calls and retries per step, and
  compactions with shadowed tokens. This is the harness fingerprint behind the bill.
- **What-if lab** — `Recorded` is the provider's own bill; `Scenario` re-prices the same ledger
  under three independent levers: another price table (exact), another cache lifetime (only the
  gaps that cross the two lifetimes change), and a context cap (every step's prompt truncated —
  a **billing floor**, not a behaviour forecast: a real cap changes what the agent does next).
  The Δ column is the answer to “what would this session have cost if”.
- **Scorecard** — the shape of the workload, normalised so two harnesses can be compared:
  $/step, $/turn, steps/turn, context/step, growth/step, miss concentration (the top 5% of steps
  carry what share of all misses), prefix breaks per 100 steps, pause share of the waste, output
  share of the bill, and a $/delivered-task grid (`perTurn × turns ÷ success rate`). Task
  success is an input, never an assumption: failed attempts are already inside the success rate.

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

- **No per-turn split of the bill.** The ¥ cards are whole-session; DSH's projection has no
  per-turn breakdown. The insight cards read per-step timestamps from the session log, which is
  a different source and is labelled as such.
- **No mixed-model accounting on the cards.** The four cards price a mixed session with the
  selected table; the Mixed models card prices its ledger per step, as an insight.
- **No subscription maths.** Plans billed per quota window have no ¥ per token.
- **No budget gate, no keep-alive, no TTL auto-selection.** Those change what is sent, so they
  need a provider middleware, which a plugin cannot reach. What a plugin *can* do — price the
  trajectory, attribute the waste, replay a counterfactual TTL — is in the insight cards. See
  [docs/DESIGN.md](docs/DESIGN.md).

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
      "cache": { "ttlMinutes": 60 },
      "tiers": [
        { "id": "offpeak", "prices": { "input": 1, "cacheRead": 0.02, "cacheWrite": 1, "output": 4 } },
        { "id": "peak",    "prices": { "input": 2, "cacheRead": 0.04, "cacheWrite": 2, "output": 8 } }
      ]
    },
    {
      "id": "kimi-k3.1-pro",
      "tiers": [
        { "id": "standard", "prices": { "input": 13, "cacheRead": 1.3, "cacheWrite": 13, "output": 68 } }
      ],
      "writeTiers": [
        { "id": "5m", "cacheWrite": 13, "ttlMinutes": 5 },
        { "id": "1h", "cacheWrite": 26, "ttlMinutes": 60 }
      ]
    }
  ]
}
```

`cache.ttlMinutes` is how long the provider keeps this model's prompt cache (a conservative
60 for DeepSeek, which has no TTL knob but clears caches after hours); `writeTiers[].ttlMinutes`
is the lifetime a specific write price buys. Both are optional. The insight cards use the model
value first, the selected write tier second, and an hour as the fallback.

## Method and theory

The numbers here are not a new accounting of usage: the four buckets are DSH's own, the price
table is the only input, and every derived figure has a formula in
[docs/CONTRACT.md](docs/CONTRACT.md#insight-arithmetic) (`avoidable rebuild` = a miss that a
live cache would have served; `regret` = what those tokens cost above the cache-read price;
`ceiling` = the bill if every miss had hit; a TTL change only moves the pauses that fall
between the two lifetimes, so it cannot predict behaviour).

The why behind those formulas — why hit rate is a second-order metric, why the bill scales with
steps rather than turns, what a 5-minute TTL costs a coding session, and how to compare two
harnesses without a benchmark — is written up in *Agent 的 token 账单*:
[theory note (Feishu, Chinese)](https://my.feishu.cn/wiki/RDdawoysHiHajPk6EESc1Dvunad).
Its §4.5 walks through one real session with this tab open, so the doc and the plugin can be
read against each other; the doc's 234-session corpus is the cross-session evidence, this tab is
the single-session receipt.

## Status

| level | what is verified |
|---|---|
| L1 unit / contract | `npm test` — 55 tests (36 client, 19 host): price-table validation (including `cache.ttlMinutes` and `writeTiers[].ttlMinutes`), cost arithmetic, tier/peak resolution, write-tier override, slot registration, bundle identity, donut geometry, bar widths, token sums, unit formatting, bilingual labels, remembered selection; insight maths (growth, avoidable rebuild, gap buckets, regret split, pause loss under 5m/60m/never, top leaks, profile, TTL precedence); what-if maths (capped re-pricing, TTL interval shifts in both directions and to `never`, model swap, delta signs) and the scorecard (per-step/per-turn, miss concentration, churn, task grid) and the exported report's sections; the ledger route's id validation / error codes |
| L2 host | `npm run check`; both routes are plain `webServer` registrations — prices is stateless, ledger memoizes the parsed log on `mtime` + size |
| L3 end-to-end | **verified 2026-12-05** on DSH `0.2.2-rc.5` Desktop (`desktop` profile, dark theme, English UI): after `Cmd+R`, the **Cost** tab rendered the cards, donut, bucket table, compare list and price table from live `tokenUsage` / `sessionStats`; switching the price table through the native select to Kimi-K3.1-Pro re-priced the same session at ¥129.28 and revealed the write-tier select; a broken `prices.json` showed the error card instead of ¥0. **Insight cards verified after a full host restart**: the same tab then rendered *Cache waste* (¥0.647 avoidable, 9% of the bill, ceiling ¥1.32), the *Gap ledger* with a `1 h` assumption, *The priciest misses* and *Efficiency profile* from the live ledger route; totals matched `curl /cost-view/api/ledger` for the same session (24 turns / 890 steps / 1.36M miss / 138M hit). **What-if and scorecard verified 2026-12-05** in the same tab: the lab rendered `Recorded` ¥7.47 against `Scenario · 1 h` with Δ ¥0 at 25 turns / 943 steps; typing `120000` into *Context cap* (reached by keyboard focus — clicks land on the header tabs but not on the card's form controls in this window position) re-priced the scenario live to ¥6.30, Δ −¥1.34, per step ¥0.0078 → ¥0.0064, per turn ¥0.306 → ¥0.252; *Export report* downloaded `cost-report-session-cf543.md` (2 KB) whose bill, waste, gap ledger, scenario and scorecard sections matched the page. The scorecard rendered 8 metrics plus the 3 × 3 task grid (4 turns ¥1.18/¥1.31/¥1.57 at 100/90/75%). Still unclicked in-app: the card's native model and TTL selects (same system-popup limitation as the header selects; wiring is covered by unit tests, and the header select was switched successfully in an earlier run), the write tier `1h` on a session with cache writes, and a manual `Peak` override |

## Repository shape

| path | role |
|---|---|
| `lib/index.js` | host half: `GET /cost-view/api/prices`, `GET /cost-view/api/ledger` + `prices.json` validation |
| `lib/ledger.js` | host half: zstd frame reader + session-log parser (columnar, memoized) |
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
