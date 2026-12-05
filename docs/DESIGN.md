# Design — dsh-cost-view

## Goal

Answer one question inside the session it is about: **what did this session cost, and what
would the same tokens cost on another price table?** The numbers must agree with the token
columns DSH already shows, and changing a price must not require a rebuild.

The economics behind these choices — why hit rate is a second-order metric, why the bill scales with steps rather than turns, and how a counterfactual TTL is bounded — are written up in *Agent 的 token 账单* (Feishu, Chinese): https://my.feishu.cn/wiki/RDdawoysHiHajPk6EESc1Dvunad. Its §4.5 opens one real session alongside this tab, so a claim in the note can be checked against the receipt.

## Scope: L0 + L1

This release is read-only: it prices what already happened, and it shows what could have been
cheaper without changing the run.

| layer | content | status |
|---|---|---|
| L0 | cost tab: price table + four ¥ buckets + per-step / per-turn / hit-rate cards + same-usage compare + footer | **shipped, L3 verified** |
| L1 | per-step ledger from the session log: avoidable-rebuild regret, cause split (TTL pause vs prefix change), gap ledger with a counterfactual TTL selector, top leaks, harness efficiency profile | **shipped; in-app L3 verified 2026-12-05 after a host restart** |
| L1+ | what-if lab (another price table / another cache lifetime / a context cap), harness scorecard with a $/delivered-task grid, Markdown report export | **shipped; 55 tests green; cap and export paths verified in-app 2026-12-05** |
| L2 | budget gate, automatic TTL tier selection, pre-request interception | **out of reach for a plugin**: needs a provider middleware hook in DSH core |

L1 reads the durable session log rather than adding a third projection, because the log is the
only place where a step's *timestamps* and its *provider usage* appear side by side. The
Statistics tab already shows a gap column; L1 does not duplicate it, it multiplies gaps by the
money a rebuild costs.

## Why a new tab instead of extending Statistics

The Statistics tab is rendered by `@deepseek-ai/dsh-experimental-client-ui-stats`, which
contributes one `conversation.view` entry and draws its own columns and rows. A third-party
plugin cannot add a column to it; the only ways in are forking that package (upgrade
conflicts on every DSH release) or registering a second `conversation.view` entry, which DSH
explicitly supports. Order `50` places the tab after Statistics (`40`) and before the
trajectory view.

The tab renders through `useProjection`, so it shows what the host already computed. No
second accounting path, no drift.

## Why the insight layer reads the session log

Three designs were on the table for "why was this miss avoidable?":

- **Derive it client-side from projections.** `tokenUsage` is already summed per session and
  the step projection carries no timestamps, so a gap could only be guessed — and guessed
  differently from the Statistics tab.
- **Add a host projection.** A new projection means a new fold over every event on every
  client, a new contract to keep stable, and the client would still have to page. Worse, the
  fold would re-derive usage the provider already reported.
- **Read the durable log once per session.** `session.v4.jsonl.zstd` already holds
  `step/start`, `step/end`, `assistant/message.usage`, `tool/call|result` and
  `request/header`. One read answers every card, the arithmetic runs on the client so a price
  table switch never re-reads the disk, and a corrupt log degrades only the insight area.

The log is compressed with zstd in independent frames; the host runtime only guarantees a
sync single-frame decoder, so `lib/ledger.js` splits on the frame magic and decodes each
frame, dropping a trailing partial frame (the file may be appended to mid-read). The parsed
ledger is memoized on `mtime` + size, so a session that is still running invalidates naturally.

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

## What-if is a re-pricing, not a replay

The what-if lab never re-runs a model. It anchors on the provider's bill and re-prices the same
ledger, so its absolute numbers inherit the ledger's completeness and its deltas isolate one
assumption at a time. Three levers, three different kinds of claim:

- **Price table** is exact — the same tokens times another table.
- **TTL** is interval arithmetic: only gaps in `(from, to]` change hands between pause and hit.
  Lengthening saves, shortening adds, and `never` is the floor where the pause side is ¥0. It
  cannot model a provider's write premium or an early eviction.
- **Context cap** is a floor, not a forecast: prompts are truncated, outputs are held fixed.

Because the bill can be truncated by the ledger's 20,000-step tail while the anchor comes from the
projection, the lab reports `Recorded` and `Scenario` side by side rather than claiming the ledger
reproduces the bill. The recorded side is the provider's number; the scenario side is what the same
trajectory would cost under the assumption.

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
| session log absent (other machine, still flushing) | `session-not-found` → dashed card in the insight area only | the bill is derived from the projection and stays correct |
| log truncated mid-frame while being appended | trailing partial frame dropped; the rest parses | a read never fails because a write was in flight |
| log corrupt in the middle | `ledger-unavailable` with the decoder message | insight area degrades; no invented numbers |
| marathon session (100k+ steps) | tail of 20,000 steps | bounds payload and render cost; the tail is where the money is |
| cache assumed immortal under **Never** | every pause becomes free | it is a counterfactual floor, labelled as such, not a claim |
| what-if cap truncates a prompt | each step keeps its recorded hit/miss ratio; write merges into miss | it is a **billing floor** — a real cap changes behaviour, and the UI says so next to the table |
| what-if changes both model and TTL | the two deltas are computed independently and added | price changes and gap changes are orthogonal; the ledger is re-priced once per lever |
| exported report drifts from the screen | `buildReport` takes the same values the cards render, no re-query | one source; the unit test pins the seven sections |

## Risks

| risk | mitigation |
|---|---|
| price table drifts from reality | `version` chip + footer source line; editing is a file change, reviewed like code |
| DSH renames a projection | the view degrades to empty, not wrong; `stats` contract is stable across 0.2.2-rc.x |
| a second copy of the table appears | `prices.json` is the only one; the client has no literals |
| tab ordering surprises users | `order: 50`, after Statistics, before trajectory |
| "avoidable" is contested by a re-read | definition is explicit in CONTRACT (growth = prompt − prev prompt − prev output); the order of magnitude, not the last digit |
| ledger read cost on huge logs | memoized on mtime + size, decoded once per reload, 8 entries retained |
