# Usage — dsh-cost-view

What the **Cost** tab (「成本」) shows, how to read each number, and where the numbers stop
being true. Wire details live in [CONTRACT.md](CONTRACT.md); rationale in
[DESIGN.md](DESIGN.md).

## Requirements

| item | value |
|---|---|
| DSH | targets `0.2.2-rc.5` (contract checked against that build, and the tab opened in the Desktop GUI on 2026-12-05 — see Status in [README](../README.md)); no `engines.dsh` and no DSH peer dependency, so other releases are untested |
| UI surface | Web GUI (including the Desktop app window); no terminal or headless rendering |
| Node.js | `>= 22` for the repository and its tests; the plugin has no runtime dependencies |
| services | `webServer` (host half). The client half needs the `conversation.view` slot and `useProjection` |
| profile | any DSH profile you actually run, e.g. `desktop` or `web` |

## Install

```bash
dsh plugin --profile <name> add <path-to-this-repo>     # local checkout
dsh plugin --profile <name> add @flyer103/dsh-cost-view  # once published
```

Or from a checkout: `node scripts/install.mjs --profile <name> [--dry-run]`. Restart DSH,
open a session, and the tab row gains **Cost** / 「成本」 after **Statistics**.

Prices live in `prices.json` at the package root. Edit it, then press **Reload** (刷新) in the
tab toolbar. No rebuild, no restart.

## Reading the tab

### Toolbar

| control | meaning |
|---|---|
| Price table (价目) | which model's prices to apply; defaults to `defaultModel`, and the last pick is remembered in this browser (it survives switching tabs) |
| Tier (档位) | `Auto` follows the model's peak windows; picking a tier prices at that tier permanently. DeepSeek's peak is Mon–Fri 09:00–12:00 and 14:00–18:00 Asia/Shanghai; `Standard` is a model with one all-day price |
| Cache write (缓存写入) | only for tables that define `writeTiers` (e.g. Kimi 5m / 1h); changes `cacheWriteTokens` only |
| version chip | `prices.json` `version`; a number you do not recognise means the table is stale |
| Reload (刷新) | re-fetch the price table |

### Cards

| card | formula | how to read it |
|---|---|---|
| Total (总成本) | ¥ of the four buckets | the number to compare between sessions and between price tables |
| Per step (每步) | total ÷ steps | one model call; the unit that scales with harness efficiency |
| Per turn (每轮) | total ÷ turns | one user request and everything it triggered; ~40 steps on a long agent session |
| Hit rate (缓存命中率) | `cacheRead / (miss + read + write)` | *prompt* hit rate, not a cost rate: 98% hit can still be expensive if the remaining 2% is hundreds of thousands of tokens |

### Bucket table

One row per billing bucket: tokens, unit price, ¥, and a share bar. The donut beside it is the
same four buckets drawn as a ring; its centre repeats the total, so the shape of the bill is
visible before any row is read.

- **Input (miss)** — new prompt tokens, billed at full price; also what the provider stores
  as cache.
- **Input (hit)** — prompt tokens served from cache, billed at the cache-read price.
- **Cache write** — explicitly written cache. Providers differ: Anthropic and Kimi have a
  write premium (1.25× / 2×), DeepSeek has none and reports `0` (writes are folded into miss).
- **Output** — generated tokens, including thinking; usually the most expensive per token.

A share bar dominated by **Input (hit)** is normal and not the problem: the discount is what
makes it cheap. A share bar dominated by **Output** means verbosity, or a price table with a
shallow cache discount.

### Compare table

The same four buckets priced on every model in the table, at the currently selected tier and
write tier — a pure re-multiply, with no trajectory change. The cheapest row is the baseline
(基准); every other row shows how many times more expensive it is.

This is the honest form of "which model is cheaper": it holds the workload fixed and varies
only the price table. It does **not** model the fact that a cheaper model may need more
steps, or a stronger one fewer.

### Price table

Every row is one model at one tier: input (miss), input (hit), cache write (5m / 1h where the
table defines `writeTiers`), output, and the read discount — `input ÷ cacheRead`, i.e. how many
cache hits one miss is worth. The row currently applied to the cards is tinted, so a typo in the
selected tier is visible rather than inferred.

This panel is the denominator behind the compare card: every `N.N×` there is one division in
this table. Nothing here is computed — it is `prices.json` rendered. Model and tier names follow
the UI language when the table supplies both; tier ids fall back to `Off-peak` / `Peak` /
`Standard`.

## Where the numbers stop being true

1. **Whole-session projection.** Every number is for the whole session, not for one turn or
   one step. There is no per-turn split, so you cannot price "just this last turn".
2. **One model at a time.** If the session used several models, the selected price table is
   applied to all four buckets. DSH's projection carries no per-model split, so a mixed
   session's ¥ is an upper or lower bound, not a measurement.
3. **Counterfactual, not billed.** The tab prices the projection with the table you selected.
   Actual invoices come from the provider; a gateway that bills differently (or a subscription
   that bills nothing per token) will not match.
4. **Subscriptions have no unit price.** Claude Code, Codex, and similar plans are billed per
   quota window. For those, ¥ per token is undefined; this tab cannot express it.
5. **Peak windows are calendar-blind.** Only weekday and clock time are modelled; public
   holidays are priced as peak.
6. **Cache write of 0 is a provider fact, not a bug.** DeepSeek merges writes into the miss
   bucket, so that row stays `0` and the miss share looks larger than on Anthropic or Kimi.
7. **Hit rate is prompt-only.** It excludes output tokens, so it will not match a
   "tokens saved overall" figure computed a different way.

## Troubleshooting

| symptom | cause | fix |
|---|---|---|
| no **Cost** tab | plugin not installed into the profile you run, or DSH not restarted | check `dsh plugin --profile <name> list`; restart |
| error card "价目表读取失败" | `prices.json` unreadable or invalid | the card prints the validation messages; fix the file, press retry |
| every ¥ is `—` | the table resolved to no usable price, or the session has no usage yet | check the tier select; send one message |
| per-step / per-turn show `—` | `sessionStats` reports zero steps | normal on a session that has not run a model step |
| ¥ looks far too low | miss-heavy early session, or a shallow-discount table | check the bucket shares; switch price table |
| ¥ changed after pressing Reload | `prices.json` was edited | expected; the version chip tells you which table you are looking at |
