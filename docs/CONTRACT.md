# Contract — dsh-cost-view (v0.4.1)

Two halves, two surfaces. The host half is a plain ESM Cordis plugin serving two read-only
JSON routes; the client half is a browser ModuleLoader bundle that registers one Conversation
View tab. They share no imports — only the routes below.

## Plugin identity

| item | value |
|---|---|
| package name | `@flyer103/dsh-cost-view` |
| host module | `lib/index.js` (`export const name`, `export const inject`, `export function apply(ctx)`) |
| client bundle | `lib/client.js`, loader id = package name |
| bundle patch | `cordis.patch.yml` → `insert: [{ id: dsh-cost-view, name: '@flyer103/dsh-cost-view' }]` |
| host service used | `webServer` (required) |
| view slot | `conversation.view` entry `id: 'cost'`, `order: 50` |
| UI surface | Web GUI only (`dsh.client.platform: web`) |
| CSS prefix | `cv-`, style tag `<style data-dsh-cost-view>` |
| locale namespace | `cost-view`, dictionaries `zh` and `en` |

## Host route

| path | method | request | response |
|---|---|---|---|
| `/cost-view/api/prices` | GET | — (no body, no query) | `{ ok: true, prices }` \| `{ ok: false, code: 'prices-unavailable', message }` |
| `/cost-view/api/ledger` | GET | `?session=<session id>` | `{ ok: true, ledger }` \| `{ ok: false, code: 'invalid-session' \| 'session-not-found' \| 'ledger-unavailable', message }` |

Always HTTP `200` with `Content-Type: application/json; charset=utf-8` and
`Cache-Control: no-store`; an unreadable or invalid table is reported in the body, not as a
4xx/5xx. The handler re-reads `prices.json` on every call, so editing prices never needs a
rebuild — only the view's reload button.

Registration is skipped, with one `warn` log line, when `ctx.webServer` is missing or has no
`register` function; `apply` never throws for that case.

`code: 'prices-unavailable'` is what the view renders as its error state. The three causes
are: file unreadable (`ENOENT` and friends), not JSON (`prices file is not valid JSON: …`),
structurally invalid (`prices file is invalid: <problems joined by '; '>`).

### Ledger route

The ledger is the per-step timeline behind the four buckets: one column per step, read from
the durable session log at `$DSH_HOME/sessions/<project>/<session id>/session.v4.jsonl.zstd`.
The browser cannot derive it — `tokenUsage` is already summed, and raw events are not shipped
to the client — so the host reads the log and answers a compact, columnar payload.

- `session` must be a UUID, optionally prefixed by `session-`:
  `^(session-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`. Subagent
  sessions are recorded under a bare UUID, top-level ones under `session-<uuid>`. Anything else
  is refused before the filesystem is touched.
- An id with no log on disk is `session-not-found` — a normal state for a session that has not
  flushed yet, or one recorded on another machine.
- An unreadable or corrupt log is `ledger-unavailable` with the underlying message.
- The parsed ledger is memoized per session, keyed on the log's `mtime` and size (8 entries), so
  a reload is cheap and an appended step invalidates it.
- At most 20,000 steps are returned (the tail), which bounds the payload for marathon sessions.

Payload shape (`version: 1`):

| field | meaning |
|---|---|
| `session` | `{ id, createdAt, turns, steps, startedAt, endedAt }` |
| `models[]` | `{ provider, model, toolBytes, toolCount }`, one entry per distinct request header |
| `compactions` | `{ count, prunes, shadowedTokens, miss, read, write, out }`; summary calls bill outside the four buckets |
| `steps.turn`, `steps.step` | the step's position |
| `steps.start`, `steps.end` | epoch ms; `end` is the `step/end` time, or the last event seen |
| `steps.miss`, `read`, `write`, `out` | provider-reported usage, summed over the step's assistant messages |
| `steps.chars`, `toolMs`, `calls`, `retries` | tool result text length, tool wall time, tool calls, `llm/retry*` count |
| `steps.model` | index into `models[]` |

The ledger carries tokens only. Money is the client's job: the same ledger is re-priced by the
selected table, so switching models never re-reads the log.

## prices.json

Single source of truth for money. The client embeds no price list.

| field | type | rule |
|---|---|---|
| `version` | string | non-empty; shown as the version chip and in the footer |
| `source` | string, optional | free-form provenance line; shown in the footer when present |
| `unit` | string | documentation only; every bucket is priced per million tokens |
| `defaultModel` | string, optional | id of the model selected on first open; falls back to the first entry |
| `models[]` | array | at least one entry; `id` unique and non-empty |
| `models[].label` | `{ zh, en }`, optional | display name; falls back to `id` |
| `models[].tiers[]` | array | at least one entry; every tier carries `id` and `prices` |
| `models[].tiers[].prices` | object | `input`, `cacheRead`, `cacheWrite`, `output`: non-negative finite numbers, CNY per million tokens |
| `models[].writeTiers[]` | array, optional | `{ id, label?, cacheWrite, ttlMinutes? }`; overrides `tiers[].prices.cacheWrite`; `ttlMinutes` is the lifetime that write price buys |
| `models[].cache` | object, optional | `{ ttlMinutes }` (non-negative number or `null`) — how long the provider keeps this model's prompt cache; the insight cards price pauses against it. `null` means "no expiry modelled" |
| `models[].tokensPerText` | number, optional | positive finite; relative token fertility of this tokenizer against the reference one. Defaults to `1`. Scales only the Compare table (same text, not same tokens) and never the recorded bill |
| `models[].peak` | object, optional | `{ timezone, weekdaysOnly, windows: [[start, end], …] }` |

`peak` requires a tier with `id === 'peak'` (the off-peak tier is the one named `offpeak`,
or else the first tier). Windows are `HH:MM` clock strings in `peak.timezone`, half-open:
`start <= t < end`. `weekdaysOnly: true` skips Saturday and Sunday. Public holidays are not
modelled.

Validation (`validatePrices`) reports one message per problem and `loadPrices` rejects the
whole file when any problem exists. A malformed table must fail loudly: a missing bucket would
silently under-report the bill.

## Client bundle

`window.__ModuleLoader__.load({ id: '@flyer103/dsh-cost-view', factory: (require) => … })`;
only seed-table modules are required (`react`). Registration:

```
ctx.slots.register({
  name: 'conversation.view',
  id: 'cost',
  order: 50,
  locale: 'cost-view',
  label: () => t('view.cost'),
  inject: (sessionId) => ({ costSessionId: String(sessionId) }),
}, CostView)
```

Base Conversation View props used: `t` (bound translator), `useProjection`, and `costSessionId`
(the slot's own binding key, handed in through `inject`). The view reads two host projections
and nothing else for the bill:

| projection | fields read |
|---|---|
| `tokenUsage` | `uncachedInputTokens`, `cacheReadTokens`, `cacheWriteTokens`, `outputTokens` (four disjoint buckets) |
| `sessionStats` | `steps`, `turns` |

It never parses raw events, never re-derives the trajectory, and never depends on the
Statistics tab's target. That is what keeps its four buckets identical to the token columns
of the Statistics tab, and makes a price change a pure re-multiply.

Browser storage: `localStorage['dsh-cost-view:selection']` holds `{ modelId, mode, writeId }`,
written on every toolbar change and read on mount so a tab switch does not reset the table.
Storage that is unavailable, throws, or holds malformed JSON is treated as "no stored
choice"; a stored model id that the table no longer contains falls back to `defaultModel`. It
never changes any arithmetic.

## Arithmetic

- Per bucket: `cost = tokens × price / 1e6`.
- Total: sum of the four buckets, or `null` if any bucket has no usable price (the view then
  shows `—` instead of a partial number).
- Hit rate: `cacheReadTokens / (uncachedInputTokens + cacheReadTokens + cacheWriteTokens)`,
  i.e. prompt tokens only, with writes counted in the denominator; `null` when that
  denominator is zero.
- Per step / per turn: `total / steps` and `total / turns`, shown only when the count is
  positive.
- Compare table: every model in the table is priced at the currently selected tier and write
  tier with the same usage; the ratio is `total / cheapest`, and a ratio within 0.05 of 1 is
  marked as the baseline (基线).
- Effective input price: `input × (1 − r) + cacheRead × r` at the session's hit rate `r`;
  `null` without both prices. The price table shows it beside the sticker input price.
- Compare scaling: a model whose `tokensPerText` is not 1 prices `usage × tokensPerText`
  (prompt and output), so its row answers "the same text", not "the same tokens". The recorded
  bill never scales.
- Break-even hit rate: for rows A and B with prompt `I` and output `O`,
  `r* = −(I(in_A − in_B) + O(out_A − out_B)) / (I((hit_A − in_A) − (hit_B − in_B)))`. It is
  reported only when the sign of `C_A − C_B` differs at `r = 0` and `r = 1` and
  `0 < r* < 1`; `aCheaperAbove` is that sign at `r = 1`. The Compare row prints it as
  "cheaper above / below {rate} hit", tinted when the session's own `r` is already past it. When
  the sign does not flip, the row prints a muted "dearer at any hit rate" instead of nothing.
- Mixed models: when the ledger lists more than one *distinct* model name, each step is priced at its own model
  (resolved at the selected tier, default write tier) instead of the selected table. Unknown
  models fall back to the selected prices and are flagged `未入表`. The card reports
  `total` (per step), `single` (the same ledger under the selected table), `delta` and the
  switch count. It is an insight, not a replacement for the projection's recorded bill.
- Price table: each model × tier row renders `prices.json` as-is — unit prices, `writeTiers` as
  `5m / 1h`, and the read discount `input / cacheRead`; the row matching the selected model and
  tier is tinted. Labels use `label[lang]` when present, else the id.

### Insight arithmetic

The insight cards are computed from the ledger, never from the projection, and are priced with
the same resolved table as the cards above. Let `P_i = miss_i + read_i + write_i`, `O_i` the
step's output, and `delta = input − cacheRead` (money per rebuilt million tokens; `null` when
the table prices a miss no dearer than a hit, which switches the money columns off).

- **New material:** `G_0 = P_0`; `G_i = max(0, P_i − P_{i−1} − O_{i−1})`, capped at `P_i`. This
  is what the step added; everything else it re-read could have been a hit.
- **Avoidable rebuild:** `A_i = max(0, miss_i − G_i)`. Step 0 is never avoidable — nothing could
  have been cached yet — so it is excluded from the regret instead of inflating it.
- **Regret:** `Σ A_i × delta / 1e6`, split by cause: `pause` when the gap exceeded the model's
  cache TTL (`models[].cache.ttlMinutes`, else the selected write tier's, else 60), `break`
  otherwise (a short gap whose prefix still missed: tool schema, cwd, timestamp, edited history,
  compaction rewrite).
- **Gap ledger:** four gap buckets (`< 30 s`, `30 s – 5 min`, `5 – 30 min`, `> 30 min`) over
  every step's start-to-previous-end gap; the row's ¥ is that bucket's avoidable rebuilds × delta,
  regardless of cause (a short gap that rebuilt a prefix is still a row). The TTL select re-splits
  pause vs break and re-prices the summary line; **Never** (`null`) makes every pause free by
  construction.
- **Ceiling:** `Σ miss_i × delta / 1e6` over every step, including step 0 — what the prompt side
  would have cost if every miss had been a hit. The gap between regret and ceiling is the part
  no cache could have saved (new material, output-heavy steps).
- **Pause loss:** `Σ A_i` over gaps longer than the chosen TTL × delta / 1e6, with the count.
  `Never` (`null`) is ¥0, not "unknown": a cache that does not expire cannot lose a pause.
- **Top leaks:** the five largest `A_i` (excluding step 0), each with turn, step, clock time, gap,
  miss tokens and cause.
- **Profile:** `F = P_0` (fixed prefix), `g = median(G_i, i ≥ 1)`, `α = ln(P_last / P_0) / ln(n)`,
  tool schema size and tool count from the request header, mean tool-result characters per step,
  calls per step, retries per step, and the compaction count with shadowed tokens.
- Display: ¥ above 1000 → integer with thousands separators, ≥1 → two decimals, ≥0.01 →
  three, ≥0.0001 → four, else two significant digits. Tokens: `517 / 12.2K / 517K / 1.20M`.
  Percentages: one decimal below 10%, none above.

### What-if arithmetic

The lab re-prices the same ledger; the recorded bill stays the projection's number, never the
ledger's, so a truncated ledger cannot move the anchor.

- **Capped step:** when `P_i ≤ cap` the step is unchanged; otherwise
  `keptRead = min(read_i, floor(read_i × cap / P_i))` and
  `miss = min(miss_i + write_i, cap − keptRead)`, `write = 0`. The step keeps its recorded
  hit/miss ratio; a cap of `null` means no cap.
- **Scenario bill:** `Σ (capped step under the scenario table) + Σ out_i × p_out`, compared with
  `bill = recorded total`. `tableDelta`, `capDelta` and `ttlCost` are computed independently and
  summed: `scenario = bill + tableDelta + capDelta + ttlCost`.
- **TTL shift:** with `from` and `to` lifetimes, only steps whose gap lands in `(min, max]` and
  whose `A_i > 0` move: lengthening adds their `A_i` to `saved`, shortening adds them to `extra`.
  `from = null` (never → N) puts every `gap > to` in `extra`; `to = null` (N → never) puts every
  `gap > from` in `saved`. `cost = (extra − saved) × delta / 1e6`, positive meaning dearer.
- **Scorecard:** `perStep = bill / steps`, `perTurn = bill / turns`, `stepsPerTurn = steps / turns`,
  `promptPerStep = Σ P_i / count`, `missConcentration = miss carried by the top 5% of steps
  (ranked by `miss_i`, at least one) ÷ Σ miss_i`, `churnPer100 = 100 × breaks / count` where
  `breaks` counts steps with `A_i > 0` whose gap is not a pause under the chosen TTL,
  `pauseShare = pause regret tokens ÷ regret tokens`, `outputShare = Σ out_i × p_out ÷ bill`.
  Task grid: `perTurn × turns ÷ success` for `turns ∈ {4, 8, 16}` and `success ∈ {1, 0.9, 0.75}`.
- **Report:** seven `##` sections — Bill, Cache waste, Gap ledger, Scenario, Scorecard, Caveats
  (plus the `# Cost report — <id>` title). Values are the same ones the cards render.

## States

| state | rendered when |
|---|---|
| `loading` | first fetch in flight |
| `error` | fetch failed or `ok !== true`; shows the message and a retry button |
| `empty` | the table loaded, but the session has no `tokenUsage` projection or the total is `null` |
| `ready` | toolbar + four cards + bucket table with donut + compare table + insight cards (when the ledger loaded) + price table + notes + footer |
| `ledger loading` | the bill renders immediately; the insight area shows one note until the ledger arrives, so a slow log never blocks the ¥ figures |
| `ledger error` | the bill is untouched; the insight area shows a dashed card with the route's message. A missing ledger (new session, another machine) is this state, not an empty bill |

## Not in this contract

No other routes, no writes, no host state, no timers, no cross-session aggregation. Anything
about budgets, cache TTL selection, or intercepting a request before it is sent belongs to a
provider middleware, not to this plugin (see [DESIGN.md](DESIGN.md)).
