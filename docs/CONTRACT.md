# Contract — dsh-cost-view (v0.1.1)

Two halves, two surfaces. The host half is a plain ESM Cordis plugin serving one read-only
JSON route; the client half is a browser ModuleLoader bundle that registers one Conversation
View tab. They share no imports — only the route below.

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

Always HTTP `200` with `Content-Type: application/json; charset=utf-8` and
`Cache-Control: no-store`; an unreadable or invalid table is reported in the body, not as a
4xx/5xx. The handler re-reads `prices.json` on every call, so editing prices never needs a
rebuild — only the view's reload button.

Registration is skipped, with one `warn` log line, when `ctx.webServer` is missing or has no
`register` function; `apply` never throws for that case.

`code: 'prices-unavailable'` is what the view renders as its error state. The three causes
are: file unreadable (`ENOENT` and friends), not JSON (`prices file is not valid JSON: …`),
structurally invalid (`prices file is invalid: <problems joined by '; '>`).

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
| `models[].writeTiers[]` | array, optional | `{ id, label?, cacheWrite }`; overrides `tiers[].prices.cacheWrite` |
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
}, CostView)
```

Base Conversation View props used: `t` (bound translator) and `useProjection`. The view reads
two host projections and nothing else:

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
- Price table: each model × tier row renders `prices.json` as-is — unit prices, `writeTiers` as
  `5m / 1h`, and the read discount `input / cacheRead`; the row matching the selected model and
  tier is tinted. Labels use `label[lang]` when present, else the id.
- Display: ¥ above 1000 → integer with thousands separators, ≥1 → two decimals, ≥0.01 →
  three, ≥0.0001 → four, else two significant digits. Tokens: `517 / 12.2K / 517K / 1.20M`.
  Percentages: one decimal below 10%, none above.

## States

| state | rendered when |
|---|---|
| `loading` | first fetch in flight |
| `error` | fetch failed or `ok !== true`; shows the message and a retry button |
| `empty` | the table loaded, but the session has no `tokenUsage` projection or the total is `null` |
| `ready` | toolbar + four cards + bucket table with donut + compare table + price table + notes + footer |

## Not in this contract

No other routes, no writes, no host state, no timers, no cross-session aggregation. Anything
about budgets, cache TTL selection, or intercepting a request before it is sent belongs to a
provider middleware, not to this plugin (see [DESIGN.md](DESIGN.md)).
