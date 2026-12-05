# Design — dsh-cost-view

## Goal

Answer one question inside the session it is about: **what did this session cost, and what
would the same tokens cost on another price table?** The numbers must agree with the token
columns DSH already shows, and changing a price must not require a rebuild.

## Scope: L0 only

This release is the read-only layer.

| layer | content | status |
|---|---|---|
| L0 | cost tab: price table + four ¥ buckets + per-step / per-turn / hit-rate cards + same-usage compare + footer | **shipped** |
| L1 | gap buckets (30s / 5m / 30m), pause-loss column, keep-alive advice, counterfactual TTL selector | not started; needs host-side gap derivation |
| L2 | budget gate, automatic TTL tier selection, pre-request interception | **out of reach for a plugin**: needs a provider middleware hook in DSH core |

L1 is deliberately absent rather than half-built: pause loss requires per-step timestamps and
a TTL model, neither of which the two projections expose. Guessing them client-side would put
a second, disagreeing number next to the Statistics tab's own gap column.

## Why a new tab instead of extending Statistics

The Statistics tab is rendered by `@deepseek-ai/dsh-experimental-client-ui-stats`, which
contributes one `conversation.view` entry and draws its own columns and rows. A third-party
plugin cannot add a column to it; the only ways in are forking that package (upgrade
conflicts on every DSH release) or registering a second `conversation.view` entry, which DSH
explicitly supports. Order `50` places the tab after Statistics (`40`) and before the
trajectory view.

The tab renders through `useProjection`, so it shows what the host already computed. No
second accounting path, no drift.

## Why the price table is served, not embedded

Two alternatives were rejected:

- **Embed prices in the client bundle.** Every price edit becomes a bundle rebuild plus a
  reload, and the same numbers would exist twice (bundle and `prices.json`), which is exactly
  the drift this plugin exists to avoid.
- **Let the client fetch a public price table.** Vendor pages change without notice, have no
  schema, and would make a session's ¥ depend on someone else's marketing copy.

So: `prices.json` in the package, served by `GET /cost-view/api/prices` on each request
(`Cache-Control: no-store`). The view offers a reload button, and an invalid table renders as
an explicit error with the validation messages — never as ¥0.

## Why projections and not raw events

The four buckets are provider-reported and disjoint; the host already normalizes them into
`tokenUsage`, which survives client paging. Recomputing them from events would mean
re-implementing compaction, subagent fan-out, and provider quirks — and any disagreement
would be a bug report against the wrong number. Pricing what the host reports is the only
version-proof choice.

## Adversarial notes

| situation | behaviour | why it is acceptable |
|---|---|---|
| `prices.json` edited while the tab is open | nothing changes until **Reload** | no surprise re-price mid-read; the button is in the toolbar |
| `prices.json` broken | error card with validation messages, retry button | failing loudly beats a plausible wrong ¥ |
| session used several models | one price table prices all four buckets | the projection carries no per-model split; stated as a limitation in USAGE |
| `cacheWriteTokens` not reported (DeepSeek merges writes into miss) | row shows `0` | matches the provider's own billing semantics |
| zero steps or zero turns | per-step / per-turn cards show `—` | avoids `Infinity` |
| no `tokenUsage` projection yet | empty state | a fresh session has nothing to price |
| peak boundary at exactly 12:00 | half-open window: 12:00 is off-peak | one rule, no double counting |
| public holiday inside a peak window | priced as peak | holidays are not modelled; stated in the note under the tables |
| two DSH builds with different projection names | `useProjection` returns `undefined` → empty state | degrades to "no data", not to a crash |

## Risks

| risk | mitigation |
|---|---|
| price table drifts from reality | `version` chip + footer source line; editing is a file change, reviewed like code |
| DSH renames a projection | the view degrades to empty, not wrong; `stats` contract is stable across 0.2.2-rc.x |
| a second copy of the table appears | `prices.json` is the only one; the client has no literals |
| tab ordering surprises users | `order: 50`, after Statistics, before trajectory |
