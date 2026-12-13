# Usage — dsh-cost-view

What the **Cost** tab (「成本」) shows, how to read each number, and where the numbers stop
being true. Wire details live in [CONTRACT.md](CONTRACT.md); rationale in
[DESIGN.md](DESIGN.md).

## Requirements

| item | value |
|---|---|
| DSH | targets `0.2.2-rc.5` (contract checked against that build, and the tab opened in the Desktop GUI on 2026-12-05 — see Status in [README](../README.md)); no `engines.dsh` and no DSH peer dependency, so other releases are untested |
| UI surface | Web GUI (including the Desktop app window); no terminal or headless rendering |
| Node.js | `>= 22` for the repository and its tests. The insight cards need zstd in the *DSH host* runtime (`zlib.zstdDecompressSync`, Node ≥ 22.15; DSH 0.2.2-rc.5 ships Node 24.21). Without it the ledger route answers `ledger-unavailable` and only the insight area degrades |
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

Each row also carries a **break-even note**: the hit rate at which it would tie the cheapest
row, holding the prompt and output counts fixed and moving only the miss/hit split. A row that
says "cheaper above 88% hit" is not cheaper today — it becomes cheaper if your workload caches
better than 88%. The note is tinted once your own hit rate is already past that line. Rows whose
lines never cross inside 0–100% say so explicitly ("dearer at any hit rate"), so a silent row
never reads as a missing feature.

### Price table

Every row is one model at one tier: input (miss), input (hit), cache write (5m / 1h where the
table defines `writeTiers`), output, the read discount — `input ÷ cacheRead`, i.e. how many
cache hits one miss is worth — and the **effective input** at your current hit rate
(`input × (1 − r) + cacheRead × r`). The sticker price is what you pay at 0% hit; the effective
column is what this session actually pays per prompt token. The row currently applied to the cards is tinted, so a typo in the
selected tier is visible rather than inferred.

This panel is the denominator behind the compare card: every `N.N×` there is one division in
this table. Nothing here is computed — it is `prices.json` rendered. Model and tier names follow
the UI language when the table supplies both; tier ids fall back to `Off-peak` / `Peak` /
`Standard`.

### Insight cards

Below the compare table, these panels answer a sharper question than "what did it cost": **which
part of the bill bought nothing, and what would the alternatives have cost?**

They read the session log (`session.v4.jsonl.zstd`) through `GET /cost-view/api/ledger`, so
they need the log to be on this machine. The bill above never depends on them: if the ledger is
missing, only this area shows a note.

**Cache waste (缓存浪费).** The big number is the money spent re-sending prompt tokens that a
cache hit should have covered. A step's *new* material is its prompt minus the previous prompt
and the previous output; any miss above that is avoidable. Two causes are split:

- **TTL pause (停顿)** — the gap before the step outlived the model's cache lifetime, so the
  prefix was gone. Priced against `models[].cache.ttlMinutes`, else the selected write tier's
  lifetime, else an hour.
- **Prefix change (前缀变化)** — the gap was short, yet the prefix still missed. Usual suspects:
  the tool schema changed, the working directory moved, a timestamp or UUID sits early in the
  system prompt, an earlier message was edited, or a compaction rewrote the prefix.

The first step of a session has nothing to hit, so its miss is never counted here. The small
line underneath — *if every miss had hit* — is the ceiling: every prompt token at the hit price.
The distance between the big number and the ceiling is the part no cache could have saved.

**Gap ledger (间隔账本).** Every start-to-previous-end gap, bucketed `< 30 s`,
`30 s – 5 min`, `5 – 30 min`, `> 30 min`, with the avoidable tokens and ¥ that bucket caused —
whatever the cause. That is the useful reading in practice: a session can be 99% cached and still
spend most of its regret inside `< 30 s`, which is prefix churn, not idle time.

The TTL select re-splits the causes (5 minutes / 15 minutes / 1 hour / never) and re-prices the
summary line: a gap longer than the TTL is a *pause*, shorter is a *prefix change*. Treat it as a
what-if — the ledger's tokens do not change, only who gets blamed. **Never** is the floor: with an
immortal cache no pause costs anything, so the summary reads ¥0 rather than "unknown".

**Top leaks (最贵的几次未命中).** The five steps with the largest avoidable rebuild, each with
turn, step, clock time, the gap before it, missed tokens, ¥, and a cause chip. This is the list
to look at when you want one concrete thing to fix.

**Efficiency profile (效率画像).** The harness knobs behind the bill, all measured from this
session: first prompt size `F` (system prompt + tool schema + first message), median growth per
step `g`, the context exponent `α`, tool schema bytes and tool count, tool-result characters
per step, calls and retries per step, and compactions with the tokens they shadowed. `α` near 1
means compaction holds the context flat; near 2 means every step re-reads the whole history.

**What-if lab (反事实实验台).** `Recorded` is the provider's own bill for the live projection;
`Scenario` re-prices the same ledger under whatever the three controls say, and `Δ` is the
difference. The three levers are independent:

- **Price table** — exact: same tokens, another table (and the tier follows the toolbar, so a
  pinned `Peak` sticks).
- **Assume TTL** — only gaps that cross the two lifetimes move. A longer TTL turns pauses into
  hits (money saved); a shorter one turns previously-hit gaps into rebuilds (money added).
  `never` means the cache never expires: lengthening to it can only save.
- **Context cap** — every step's prompt is truncated to N tokens, keeping that step's original
  hit/miss ratio. This is a **billing floor**, not a behaviour forecast: a real cap would change
  what the agent does next, and the floor ignores that. Read it as "the same trajectory, with the
  history trimmed".

**Scorecard (记分卡).** The shape of the workload, normalised so two harnesses can be compared:
$/step, $/turn, steps/turn, context/step, growth/step, miss concentration (share of all misses
carried by the most expensive 5% of steps), prefix breaks per 100 steps, pause share of the
waste, output share of the bill. Under it, a **cost per delivered task** grid: 4 / 8 / 16 turns at
100% / 90% / 75% success, computed as `per-turn × turns ÷ success rate`. Success is an input, not
an assumption — retries and failures are already inside the rate you type in.

**Export report (导出报告).** One button, one Markdown file: the bill by bucket, the waste and its
ceiling, the gap ledger under the current TTL, the scenario table and the scorecard. It is built
from the same numbers on screen, so it can be pasted into a review without re-deriving anything.

### Mixed models

A session that switched models is not one price table: every step bills at the model that served
it, and a switch also resets the provider's prefix cache. When the ledger lists more than one
distinct model, a **Mixed models** card prices each step at its own model and shows the per-step total,
the same ledger under the selected table, and the gap. Models missing from `prices.json` are
priced with the selected table and tagged 未入表. The four cards above stay on the selected
table; the card is a measurement of the ledger, not a second bill.

## Where the numbers stop being true

1. **Whole-session projection.** Every number is for the whole session, not for one turn or
   one step. There is no per-turn split, so you cannot price "just this last turn".
2. **One model at a time, on the cards.** The four cards price the whole session with the
   selected table; DSH's projection carries no per-model split. A mixed session still gets a
   per-step total from its ledger in the Mixed models card, but the cards above it remain a
   single-table figure.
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
8. **The insight cards are an estimate, not an invoice.** "Avoidable" is defined against the
   previous step's prompt and output; a step that legitimately re-sends a large body (a re-read
   file, a long tool result) can look like a leak if the harness re-emits more than it grew. The
   order of magnitude is trustworthy; the last digit is not.
9. **Compaction is charged to prefix change.** A rewritten prefix after compaction is reported
   as a prefix break, not as "the price of not compacting" — the two are different decisions.
10. **The ledger is local.** A session recorded on another machine, or one still in memory, has
    no log here: the insight area degrades, the bill does not.
11. **One TTL per reading.** The pause ledger attributes every step to the model currently
    selected in the toolbar; a session that switched models mid-flight is split by the selected
    table only.
12. **A context cap is a floor, not a forecast.** The what-if cap truncates each recorded prompt
    and keeps that step's hit/miss ratio. A real cap changes the agent's next step, so the true
    bill could land on either side; the number shown is the cheapest the same trajectory could
    have been at that cap.
13. **A TTL what-if is a re-pricing, not a replay.** The ledger's tokens and gaps are fixed; only
    the pause/prefix split and the ¥ of the affected steps move. It cannot model a provider that
    charges a write premium, a cache that was cleared early, or a retry that never happened.

## Troubleshooting

| symptom | cause | fix |
|---|---|---|
| no **Cost** tab | plugin not installed into the profile you run, or DSH not restarted | check `dsh plugin --profile <name> list`; restart |
| error card "价目表读取失败" | `prices.json` unreadable or invalid | the card prints the validation messages; fix the file, press retry |
| every ¥ is `—` | the table resolved to no usable price, or the session has no usage yet | check the tier select; send one message |
| per-step / per-turn show `—` | `sessionStats` reports zero steps | normal on a session that has not run a model step |
| ¥ looks far too low | miss-heavy early session, or a shallow-discount table | check the bucket shares; switch price table |
| ¥ changed after pressing Reload | `prices.json` was edited | expected; the version chip tells you which table you are looking at |
