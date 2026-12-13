import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const bundlePath = path.join(here, '..', 'lib', 'client.js')
const bundleSource = fs.readFileSync(bundlePath, 'utf8')
const PACKAGE_NAME = '@flyer103/dsh-cost-view'

function createReactStub() {
  return {
    createElement: (type, props, ...children) => ({ type, props: props === null ? {} : props, children }),
    Fragment: 'Fragment',
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useMemo: (factory) => factory(),
    useCallback: (fn) => fn,
  }
}

function loadBundle() {
  let captured = null
  const sandboxWindow = {
    __ModuleLoader__: {
      load: (definition) => {
        captured = definition
      },
    },
  }
  const react = createReactStub()
  const require = (id) => {
    if (id === 'react' || id === 'react/jsx-runtime') return react
    throw new Error('unexpected require: ' + id)
  }
  const run = new Function('window', 'document', bundleSource)
  const styleElement = { textContent: '', setAttribute() {}, remove() {} }
  run(sandboxWindow, { head: { appendChild() {} }, querySelector: () => null, createElement: () => styleElement })
  assert.ok(captured !== null, 'the bundle did not call window.__ModuleLoader__.load')
  return { definition: captured, exports: captured.factory(require) }
}

function createCtx() {
  const registrations = []
  const dictionaries = new Map()
  const ctx = {
    effects: [],
    effect(factory) {
      const dispose = factory()
      ctx.effects.push(dispose)
      return dispose
    },
    slots: {
      inject(slotName, factory) {
        registrations.push({ slotName, definition: factory() })
      },
      register(definition) {
        return definition
      },
    },
    locale: {
      register(namespace, language, dictionary) {
        dictionaries.set(namespace + ':' + language, dictionary)
        return () => { dictionaries.delete(namespace + ':' + language) }
      },
      bind(namespace) {
        return (key) => {
          for (const language of ['zh', 'en']) {
            const dictionary = dictionaries.get(namespace + ':' + language)
            if (dictionary !== undefined && typeof dictionary[key] === 'string') return dictionary[key]
          }
          return key
        }
      },
    },
  }
  return { ctx, registrations }
}

test('the bundle announces the package name the module graph expects', () => {
  const { definition } = loadBundle()
  assert.equal(definition.id, PACKAGE_NAME)
})

test('the client half asks for the slots and locale services only', () => {
  const { exports } = loadBundle()
  assert.deepEqual(exports.inject, ['slots', 'locale'])
})

test('apply registers one Cost view beside the built-in ones', () => {
  const { exports } = loadBundle()
  const { ctx, registrations } = createCtx()
  exports.apply(ctx)
  assert.equal(registrations.length, 1)
  assert.equal(registrations[0].slotName, 'conversation.view')
  const definition = registrations[0].definition
  assert.equal(definition.name, 'conversation.view')
  assert.equal(definition.id, 'cost')
  assert.equal(definition.order, 50)
  assert.equal(definition.locale, 'cost-view')
  assert.equal(definition.label(), '成本')
})

test('pricing one million tokens per bucket matches the unit prices', () => {
  const { exports } = loadBundle()
  const usage = { uncachedInputTokens: 1e6, cacheReadTokens: 1e6, cacheWriteTokens: 0, outputTokens: 1e6 }
  const prices = { input: 1, cacheRead: 0.02, cacheWrite: 1, output: 4 }
  const cost = exports.__internals.computeCost(usage, prices)
  assert.equal(cost.total, 5.02)
  assert.deepEqual(cost.rows.map((row) => row.cost), [1, 0.02, 0, 4])
})

test('an unpriced bucket rejects the total instead of under-reporting', () => {
  const { exports } = loadBundle()
  const usage = { uncachedInputTokens: 1e6, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 1e6 }
  const cost = exports.__internals.computeCost(usage, { input: 1, cacheRead: null, cacheWrite: 1, output: 4 })
  assert.equal(cost.total, null)
})

test('the cache-write tier overrides only the write bucket', () => {
  const { exports } = loadBundle()
  const shipped = JSON.parse(fs.readFileSync(path.join(here, '..', 'prices.json'), 'utf8'))
  const kimi = shipped.models.find((model) => model.id === 'kimi-k3.1-pro')
  const fiveMinute = exports.__internals.resolvePrices(kimi, 'auto', '5m', Date.now())
  const oneHour = exports.__internals.resolvePrices(kimi, 'auto', '1h', Date.now())
  assert.equal(fiveMinute.prices.cacheWrite, 13)
  assert.equal(oneHour.prices.cacheWrite, 26)
  assert.equal(oneHour.prices.cacheRead, fiveMinute.prices.cacheRead)
  assert.equal(oneHour.prices.output, fiveMinute.prices.output)
})

test('auto picks the peak tier only inside the peak windows', () => {
  const { exports } = loadBundle()
  const shipped = JSON.parse(fs.readFileSync(path.join(here, '..', 'prices.json'), 'utf8'))
  const deepseek = shipped.models.find((model) => model.id === 'deepseek-flash')
  // 2026-12-07 is a Monday: 02:00Z = 10:00 Asia/Shanghai, 14:00Z = 22:00 Asia/Shanghai.
  const insideWindow = Date.UTC(2026, 11, 7, 2, 0, 0)
  const outsideWindow = Date.UTC(2026, 11, 7, 14, 0, 0)
  const weekend = Date.UTC(2026, 11, 5, 2, 0, 0)
  assert.equal(exports.__internals.peakNow(deepseek, insideWindow), true)
  assert.equal(exports.__internals.peakNow(deepseek, outsideWindow), false)
  assert.equal(exports.__internals.peakNow(deepseek, weekend), false)
  assert.equal(exports.__internals.resolvePrices(deepseek, 'auto', null, insideWindow).prices.input, 2)
  assert.equal(exports.__internals.resolvePrices(deepseek, 'auto', null, outsideWindow).prices.input, 1)
})

test('a tier id that the model does not own falls back to its first tier', () => {
  const { exports } = loadBundle()
  const shipped = JSON.parse(fs.readFileSync(path.join(here, '..', 'prices.json'), 'utf8'))
  const kimi = shipped.models.find((model) => model.id === 'kimi-k3.1-pro')
  const resolved = exports.__internals.resolvePrices(kimi, 'peak', null, Date.now())
  assert.equal(resolved.tier.id, 'standard')
})

test('hit rate counts cache writes as prompt tokens', () => {
  const { exports } = loadBundle()
  const usage = { uncachedInputTokens: 5000, cacheReadTokens: 20000, cacheWriteTokens: 5000, outputTokens: 100 }
  assert.equal(exports.__internals.hitRate(usage), 20000 / 30000)
  assert.equal(exports.__internals.hitRate({ uncachedInputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0 }), null)
})

test('money keeps small amounts readable instead of rounding to zero', () => {
  const { exports } = loadBundle()
  assert.equal(exports.__internals.money(0), '¥0')
  assert.equal(exports.__internals.money(0.0083), '¥0.0083')
  assert.equal(exports.__internals.money(1.5), '¥1.50')
  assert.equal(exports.__internals.money(1234.4), '¥1,234')
  assert.equal(exports.__internals.money(Number.NaN), '—')
})

test('donut arcs leave a gap and skip empty buckets', () => {
  const { exports } = loadBundle()
  const rows = [
    { key: 'miss', tone: 'cv-miss', cost: 25 },
    { key: 'read', tone: 'cv-read', cost: 0 },
    { key: 'write', tone: 'cv-write', cost: 25 },
    { key: 'output', tone: 'cv-output', cost: 50 },
  ]
  const arcs = exports.__internals.donutArcs(rows, 100)
  assert.deepEqual(arcs.map((arc) => arc.key), ['miss', 'write', 'output'])
  assert.ok(arcs.every((arc) => arc.len < 50))
  assert.ok(arcs[0].offset > arcs[1].offset && arcs[1].offset > arcs[2].offset)
  assert.deepEqual(exports.__internals.donutArcs(rows, null), [])
  assert.deepEqual(exports.__internals.donutArcs(rows, 0), [])
})

test('a single arc keeps its full sweep so the ring stays closed', () => {
  const { exports } = loadBundle()
  const arcs = exports.__internals.donutArcs([{ key: 'output', tone: 'cv-output', cost: 4 }], 4)
  assert.equal(arcs.length, 1)
  assert.equal(arcs[0].len, 100)
  assert.equal(arcs[0].offset, 125)
})

test('bar widths floor tiny shares and clamp the maximum', () => {
  const { exports } = loadBundle()
  const barWidth = exports.__internals.barWidth
  assert.equal(barWidth(0, 10), 0)
  assert.equal(barWidth(0.001, 10), 1.5)
  assert.equal(barWidth(5, 10), 50)
  assert.equal(barWidth(20, 10), 100)
  assert.equal(barWidth(Number.NaN, 10), 0)
})

test('prompt tokens add misses, cache reads and cache writes', () => {
  const { exports } = loadBundle()
  const usage = { uncachedInputTokens: 1000, cacheReadTokens: 2000, cacheWriteTokens: 3000, outputTokens: 99 }
  assert.equal(exports.__internals.promptTokens(usage), 6000)
  assert.equal(exports.__internals.promptTokens(undefined), null)
})

test('unit prices drop trailing zeros but keep sub-cent values', () => {
  const { exports } = loadBundle()
  const unitPrice = exports.__internals.unitPrice
  assert.equal(unitPrice(1), '1')
  assert.equal(unitPrice(13.5), '13.5')
  assert.equal(unitPrice(0.02), '0.02')
  assert.equal(unitPrice(0.0234), '0.023')
  assert.equal(unitPrice(null), '—')
})

test('the price-table choice survives a remount', () => {
  const { exports } = loadBundle()
  const store = new Map()
  globalThis.localStorage = {
    getItem: (key) => (store.has(key) ? store.get(key) : null),
    setItem: (key, value) => { store.set(key, String(value)) },
    removeItem: (key) => { store.delete(key) },
  }
  try {
    assert.equal(exports.__internals.readSelection(), null)
    exports.__internals.saveSelection({ modelId: 'kimi-k3.1-pro', mode: 'standard', writeId: '1h' })
    assert.deepEqual(exports.__internals.readSelection(), { modelId: 'kimi-k3.1-pro', mode: 'standard', writeId: '1h' })
    store.set('dsh-cost-view:selection', '{not json')
    assert.equal(exports.__internals.readSelection(), null)
    store.set('dsh-cost-view:selection', JSON.stringify({ mode: 'peak' }))
    assert.deepEqual(exports.__internals.readSelection(), { modelId: null, mode: 'peak', writeId: null })
  } finally {
    delete globalThis.localStorage
  }
})

test('persistence is optional when the browser refuses storage', () => {
  const { exports } = loadBundle()
  globalThis.localStorage = {
    getItem: () => { throw new Error('denied') },
    setItem: () => { throw new Error('denied') },
  }
  try {
    assert.equal(exports.__internals.readSelection(), null)
    assert.doesNotThrow(() => exports.__internals.saveSelection({ modelId: 'x', mode: 'auto', writeId: null }))
  } finally {
    delete globalThis.localStorage
  }
})

test('bilingual labels follow the locale the shell bound', () => {
  const { exports } = loadBundle()
  const pickLabel = exports.__internals.pickLabel
  const value = { zh: '空闲', en: 'Off-peak' }
  assert.equal(pickLabel(value, (key) => (key === 'view.cost' ? '成本' : key), 'fallback'), '空闲')
  assert.equal(pickLabel(value, (key) => (key === 'view.cost' ? 'Cost' : key), 'fallback'), 'Off-peak')
  assert.equal(pickLabel(undefined, () => 'Cost', 'fallback'), 'fallback')
  assert.equal(exports.__internals.modelLabel({ id: 'm', label: { en: 'Model M' } }, () => 'Cost'), 'Model M')
})

// --- insight layer: regret, pauses, leaks, profile -------------------------

function ledgerFixture() {
  return {
    version: 1,
    session: { id: 'session-00000000-0000-0000-0000-000000000001', turns: 2, steps: 4 },
    models: [{ provider: 'deepseek-official', model: 'deepseek-flash', toolBytes: 3200, toolCount: 1 }],
    compactions: { count: 1, prunes: 0, shadowedTokens: 5000, miss: 0, read: 0, write: 0, out: 0 },
    steps: {
      turn: [1, 1, 2, 2],
      step: [1, 2, 1, 2],
      start: [1000000, 1010000, 1460000, 1472000],
      end: [1008000, 1015000, 1465000, 1474000],
      miss: [1000, 200, 1500, 900],
      read: [0, 1800, 1500, 2200],
      write: [0, 0, 0, 0],
      out: [100, 100, 100, 100],
      chars: [0, 500, 0, 0],
      toolMs: [0, 900, 0, 0],
      calls: [0, 1, 0, 0],
      retries: [0, 0, 1, 0],
      model: [0, 0, 0, 0],
    },
  }
}

const FLASH_PRICES = { input: 1, cacheRead: 0.02, cacheWrite: 1, output: 4 }

test('growth is the part of the prompt no cache could have held', () => {
  const { exports } = loadBundle()
  const steps = ledgerFixture().steps
  assert.equal(exports.__internals.growthAt(steps, 0), 1000)
  assert.equal(exports.__internals.growthAt(steps, 1), 900)
  assert.equal(exports.__internals.growthAt(steps, 2), 900)
  // Step 3 is the same size as its predecessor: nothing new arrived, so a miss
  // there cannot be explained by the workload.
  assert.equal(exports.__internals.growthAt(steps, 3), 0)
})

test('avoidable misses exclude what the workload itself added', () => {
  const { exports } = loadBundle()
  const steps = ledgerFixture().steps
  assert.equal(exports.__internals.avoidableAt(steps, 0), 0)
  assert.equal(exports.__internals.avoidableAt(steps, 1), 0)
  assert.equal(exports.__internals.avoidableAt(steps, 2), 600)
  assert.equal(exports.__internals.avoidableAt(steps, 3), 900)
})

test('a gap is measured start-to-previous-end and bucketed', () => {
  const { exports } = loadBundle()
  const steps = ledgerFixture().steps
  assert.equal(exports.__internals.gapAt(steps, 0), null)
  assert.equal(exports.__internals.gapAt(steps, 1), 2)
  assert.equal(exports.__internals.gapAt(steps, 2), 445)
  assert.equal(exports.__internals.gapBucketOf(2), 'lt30s')
  assert.equal(exports.__internals.gapBucketOf(445), 'to30m')
  assert.equal(exports.__internals.gapBucketOf(null), null)
})

test('a pause inside the TTL is not blamed on the TTL', () => {
  const { exports } = loadBundle()
  const ledger = ledgerFixture()
  const short = exports.__internals.insightOf(ledger, FLASH_PRICES, 5)
  assert.equal(short.reasons.pause.tokens, 600)
  assert.equal(short.reasons.break.tokens, 900)
  assert.equal(short.regretTokens, 1500)
  assert.ok(Math.abs(short.regretCost - 1500 * 0.98 / 1e6) < 1e-12)
  const long = exports.__internals.insightOf(ledger, FLASH_PRICES, 60)
  assert.equal(long.reasons.pause.tokens, 0)
  assert.equal(long.reasons.break.tokens, 1500)
  const forever = exports.__internals.insightOf(ledger, FLASH_PRICES, null)
  assert.equal(forever.reasons.pause.tokens, 0)
  assert.equal(forever.regretTokens, long.regretTokens)
})

test('the first step can never be a regret: nothing could have been cached', () => {
  const { exports } = loadBundle()
  const ledger = ledgerFixture()
  ledger.steps.miss[0] = 5000
  const insight = exports.__internals.insightOf(ledger, FLASH_PRICES, 60)
  // Step 0 carries all of its prompt as new material, so it never leaks; the
  // later steps are unchanged by how big the cold start was.
  assert.equal(exports.__internals.avoidableAt(ledger.steps, 0), 0)
  assert.equal(insight.reasons.break.tokens + insight.reasons.pause.tokens, insight.regretTokens)
  assert.ok(exports.__internals.topLeaks(ledger, FLASH_PRICES, 60, 5).every((row) => row.index > 0))
})

test('the pause ledger prices only the gaps a TTL would have lost', () => {
  const { exports } = loadBundle()
  const ledger = ledgerFixture()
  const short = exports.__internals.pauseLoss(ledger, 5, 0.98)
  assert.equal(short.count, 1)
  assert.equal(short.tokens, 600)
  assert.ok(Math.abs(short.cost - 600 * 0.98 / 1e6) < 1e-12)
  assert.deepEqual(exports.__internals.pauseLoss(ledger, null, 0.98), { count: 0, tokens: 0, cost: 0 })
  assert.deepEqual(exports.__internals.pauseLoss(ledger, 60, 0.98), { count: 0, tokens: 0, cost: 0 })
})

test('leaks rank the avoidable rebuilds and skip the cold start', () => {
  const { exports } = loadBundle()
  const rows = exports.__internals.topLeaks(ledgerFixture(), FLASH_PRICES, 60, 5)
  assert.deepEqual(rows.map((row) => row.index), [3, 2])
  assert.deepEqual(rows.map((row) => row.reason), ['break', 'break'])
  assert.equal(rows[0].gap, 7)
  assert.equal(rows[0].cost, 900 * 0.98 / 1e6)
  assert.equal(exports.__internals.topLeaks(ledgerFixture(), { input: 1, cacheRead: 1 }, 60, 5).length, 0)
})

test('the profile reads the harness knobs off the ledger', () => {
  const { exports } = loadBundle()
  const profile = exports.__internals.profileOf(ledgerFixture())
  assert.equal(profile.first, 1000)
  assert.equal(profile.growth, 900)
  assert.equal(profile.toolCount, 1)
  assert.equal(profile.toolBytes, 3200)
  assert.equal(profile.calls, 0.25)
  assert.equal(profile.retries, 0.25)
  assert.equal(profile.compactions.count, 1)
  assert.ok(Math.abs(profile.alpha - Math.log(3100 / 1000) / Math.log(4)) < 1e-12)
})

test('a model TTL wins over the write tier, which wins over an hour', () => {
  const { exports } = loadBundle()
  const cacheTtlMinutes = exports.__internals.cacheTtlMinutes
  assert.equal(cacheTtlMinutes({ cache: { ttlMinutes: 30 } }, { writeTier: { ttlMinutes: 5 } }), 30)
  assert.equal(cacheTtlMinutes({}, { writeTier: { ttlMinutes: 5 } }), 5)
  assert.equal(cacheTtlMinutes({}, { writeTier: null }), 60)
  assert.equal(cacheTtlMinutes(null, null), 60)
  assert.equal(exports.__internals.ttlIdOf(5), '5')
  assert.equal(exports.__internals.ttlIdOf(45), '60')
  assert.equal(exports.__internals.ttlIdOf(null), 'never')
})

test('placeholders are filled and unknown ones survive', () => {
  const { exports } = loadBundle()
  const fill = exports.__internals.fill
  assert.equal(fill('at {ttl}, {count} pauses', { ttl: '5 min', count: 3 }), 'at 5 min, 3 pauses')
  assert.equal(fill('{missing}', {}), '{missing}')
})

function findNode(node, type) {
  if (node === null || typeof node !== 'object') return null
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findNode(child, type)
      if (found !== null) return found
    }
    return null
  }
  if (node.type === type) return node
  const kids = node.children === undefined
    ? (node.props === undefined ? null : node.props.children)
    : node.children
  return findNode(kids, type)
}

test('the insight cards render one subtree each', () => {
  const { exports } = loadBundle()
  const t = (key) => key
  const ledger = ledgerFixture()
  const insight = exports.__internals.insightOf(ledger, FLASH_PRICES, 5)
  const regret = exports.__internals.RegretCard({ t, insight, bill: 1 })
  assert.equal(regret.type, 'section')
  const pause = exports.__internals.PauseCard({
    t,
    insight,
    pause: exports.__internals.pauseLoss(ledger, 5, insight.delta),
    bill: 1,
    ttlId: '5',
    onTtl: () => {},
  })
  assert.ok(JSON.stringify(pause).includes('pause.summary'))
  const atHour = exports.__internals.PauseCard({
    t,
    insight,
    pause: exports.__internals.pauseLoss(ledger, 60, insight.delta),
    bill: 1,
    ttlId: '60',
    onTtl: () => {},
  })
  const select = findNode(atHour, 'select')
  assert.equal(select.props.value, '60')
  assert.equal(findNode(pause, 'select').props.value, '5')
  const chosen = []
  const wired = exports.__internals.PauseCard({
    t,
    insight,
    pause: exports.__internals.pauseLoss(ledger, 5, insight.delta),
    bill: 1,
    ttlId: '5',
    onTtl: (value) => chosen.push(value),
  })
  findNode(wired, 'select').props.onChange({ target: { value: 'never' } })
  assert.deepEqual(chosen, ['never'])
  assert.notEqual(JSON.stringify(pause), JSON.stringify(atHour))

  const leaks = exports.__internals.LeaksCard({ t, rows: exports.__internals.topLeaks(ledger, FLASH_PRICES, 5, 5) })
  assert.ok(JSON.stringify(leaks).includes('reason.break'))
  const profile = exports.__internals.ProfileCard({ t, profile: exports.__internals.profileOf(ledger) })
  assert.equal(profile.type, 'section')
  assert.equal(exports.__internals.ProfileCard({ t, profile: null }), null)
})


test('repricing the ledger matches a hand sum and the cap only lowers it', () => {
  const { exports } = loadBundle()
  const I = exports.__internals
  const ledger = ledgerFixture()
  const full = I.ledgerCost(ledger, FLASH_PRICES, null)
  assert.ok(Math.abs(full.total - 0.00531) < 1e-12)
  const capped = I.ledgerCost(ledger, FLASH_PRICES, 1000)
  assert.ok(capped.total < full.total)
  assert.ok(capped.total > 0)
  const loose = I.ledgerCost(ledger, FLASH_PRICES, 100000)
  assert.ok(Math.abs(loose.total - full.total) < 1e-12)
  assert.equal(I.ledgerCost(null, FLASH_PRICES, null), null)
  assert.equal(I.ledgerCost(ledger, null, null), null)
})

test('a TTL change bills only the gaps between the two lifetimes', () => {
  const { exports } = loadBundle()
  const I = exports.__internals
  const ledger = ledgerFixture()
  const widen = I.ttlShift(ledger, 5, 60, 0.98)
  assert.equal(widen.saved, 600)
  assert.equal(widen.extra, 0)
  assert.ok(widen.cost < 0)
  const narrow = I.ttlShift(ledger, 60, 5, 0.98)
  assert.equal(narrow.extra, 600)
  assert.equal(narrow.saved, 0)
  assert.ok(narrow.cost > 0)
  const forever = I.ttlShift(ledger, 5, null, 0.98)
  assert.equal(forever.saved, 600)
  const fromNever = I.ttlShift(ledger, null, 5, 0.98)
  assert.equal(fromNever.extra, 600)
  assert.equal(I.ttlShift(ledger, 5, 5, 0.98).cost, 0)
  assert.equal(I.ttlShift(ledger, 5, 60, null).cost, null)
})

test('the scenario is anchored on the recorded bill, not recomputed from scratch', () => {
  const { exports } = loadBundle()
  const I = exports.__internals
  const ledger = ledgerFixture()
  const same = I.whatIfOf(ledger, FLASH_PRICES, FLASH_PRICES, { bill: 1, ttlMinutes: 5, baseTtlMinutes: 5 })
  assert.equal(same.totalDelta, 0)
  assert.equal(same.bill, 1)
  const dear = I.whatIfOf(ledger, { input: 13, cacheRead: 1.3, cacheWrite: 13, output: 68 }, FLASH_PRICES, {
    bill: 1, steps: 4, turns: 2, ttlMinutes: 5, baseTtlMinutes: 5,
  })
  assert.ok(dear.totalDelta > 0)
  assert.ok(dear.perTurn > dear.bill / 2 - 1e-12)
  const capped = I.whatIfOf(ledger, FLASH_PRICES, FLASH_PRICES, {
    bill: 1, steps: 4, turns: 2, capTokens: 500, ttlMinutes: 5, baseTtlMinutes: 5,
  })
  assert.ok(capped.capDelta < 0)
  assert.ok(capped.totalDelta < 0)
  const wider = I.whatIfOf(ledger, FLASH_PRICES, FLASH_PRICES, {
    bill: 1, steps: 4, turns: 2, ttlMinutes: 60, baseTtlMinutes: 5,
  })
  assert.ok(wider.ttlCost < 0)
  assert.ok(wider.totalDelta < 0)
  assert.equal(I.whatIfOf(null, FLASH_PRICES, FLASH_PRICES, {}), null)
})

test('the scorecard normalises a workload without inventing task outcomes', () => {
  const { exports } = loadBundle()
  const I = exports.__internals
  const score = I.scorecardOf(ledgerFixture(), FLASH_PRICES, { bill: 0.00531, steps: 4, turns: 2, ttlMinutes: 5 })
  assert.equal(score.steps, 4)
  assert.ok(Math.abs(score.perStep - 0.00531 / 4) < 1e-12)
  assert.ok(Math.abs(score.perTurn - 0.00531 / 2) < 1e-12)
  assert.equal(score.stepsPerTurn, 2)
  assert.equal(score.topSteps, 1)
  assert.ok(score.missConcentration > 0 && score.missConcentration <= 1)
  assert.equal(score.pauses, 1)
  assert.equal(score.churnPer100, 25)
  assert.ok(Math.abs(score.pauseShare - 0.4) < 1e-12)
  assert.ok(score.outputShare > 0 && score.outputShare < 1)
  assert.equal(I.scorecardOf(null, FLASH_PRICES, {}), null)
})

test('the exported report carries the bill, the waste, the scenario and the scorecard', () => {
  const { exports } = loadBundle()
  const I = exports.__internals
  const ledger = ledgerFixture()
  const insight = I.insightOf(ledger, FLASH_PRICES, 5)
  const pause = I.pauseLoss(ledger, 5, insight.delta)
  const whatIf = I.whatIfOf(ledger, FLASH_PRICES, FLASH_PRICES, { bill: 1, steps: 4, turns: 2, ttlMinutes: 5, baseTtlMinutes: 5 })
  const score = I.scorecardOf(ledger, FLASH_PRICES, { bill: 1, steps: 4, turns: 2, ttlMinutes: 5 })
  const text = I.buildReport({
    meta: { sessionId: 'session-x', generatedAt: '2026-12-05T00:00:00Z', priceVersion: 'v1', modelLabel: 'Flash', tierLabel: 'off-peak' },
    buckets: [{ label: 'miss', tokens: 1000, cost: 0.1, share: 0.2 }],
    bill: { total: 1, prompt: 4000, steps: 4, turns: 2, perStep: 0.25, perTurn: 0.5 },
    insight: insight,
    pause: { ttlLabel: '5 min', cost: pause.cost, buckets: insight.buckets.map((bucket) => ({ ...bucket, label: bucket.id })) },
    scenario: { label: 'Flash · TTL 1 h', bill: 0.9, totalDelta: -0.1, perStep: 0.225, perTurn: 0.45, regretCost: 0, pauseCost: 0 },
    score: score,
    tasks: [{ turns: 4, s1: 2, s09: 2.22, s075: 2.67 }],
  })
  assert.ok(text.startsWith('# Cost report — session-x'))
  assert.ok(text.includes('## Bill'))
  assert.ok(text.includes('## Cache waste'))
  assert.ok(text.includes('## Gap ledger'))
  assert.ok(text.includes('## Scenario — Flash · TTL 1 h'))
  assert.ok(text.includes('| 4 | ¥2.00 | ¥2.22 | ¥2.67 |'))
  assert.ok(text.includes('## Caveats'))
  assert.equal(I.signedMoney(-0.5), '−¥0.500')
  assert.equal(I.signedMoney(0), '¥0')
})

test('the what-if card wires its three knobs and the export button', () => {
  const { exports } = loadBundle()
  const I = exports.__internals
  const ledger = ledgerFixture()
  const whatIf = I.whatIfOf(ledger, FLASH_PRICES, FLASH_PRICES, { bill: 1, steps: 4, turns: 2, ttlMinutes: 5, baseTtlMinutes: 5 })
  const t = (key) => key
  const calls = []
  const card = I.WhatIfCard({
    t,
    models: [{ id: 'flash', label: 'Flash' }, { id: 'kimi', label: 'Kimi' }],
    selectedModelId: 'flash',
    scenarioModelId: null,
    onModel: (value) => calls.push(['model', value]),
    onTtl: (value) => calls.push(['ttl', value]),
    capText: '',
    onCap: (value) => calls.push(['cap', value]),
    whatIf,
    bill: 1,
    perStep: 0.25,
    perTurn: 0.5,
    regretCost: 0.1,
    pauseCost: 0.02,
    onExport: () => calls.push(['export']),
  })
  const selects = []
  const collect = (node) => {
    if (node === null || typeof node !== 'object') return
    if (Array.isArray(node)) { node.forEach(collect); return }
    if (node.type === 'select') selects.push(node)
    const kids = node.children === undefined ? (node.props === undefined ? null : node.props.children) : node.children
    if (Array.isArray(kids)) kids.forEach(collect)
  }
  collect(card)
  assert.equal(selects.length, 2)
  selects[0].props.onChange({ target: { value: 'kimi' } })
  selects[1].props.onChange({ target: { value: 'never' } })
  findNode(card, 'button').props.onClick()
  assert.deepEqual(calls, [['model', 'kimi'], ['ttl', 'never'], ['export']])
  assert.equal(findNode(card, 'input').props.value, '')
  assert.ok(JSON.stringify(card).includes('whatif.note'))
})

test('the scorecard card turns per-turn cost into a per-task table', () => {
  const { exports } = loadBundle()
  const I = exports.__internals
  const score = I.scorecardOf(ledgerFixture(), FLASH_PRICES, { bill: 1, steps: 4, turns: 2, ttlMinutes: 5 })
  const card = I.ScorecardCard({ t: (key) => key, score })
  const text = JSON.stringify(card)
  assert.ok(text.includes('score.taskTitle'))
  assert.ok(text.includes('task-16'))
  assert.ok(text.includes('score.taskNote'))
  assert.equal(I.ScorecardCard({ t: (key) => key, score: null }), null)
})


test('effective input price blends the miss and hit prices by the hit rate', () => {
  const { effectiveInputPrice } = loadBundle().exports.__internals
  assert.equal(effectiveInputPrice({ input: 8, cacheRead: 0.4 }, 0), 8)
  assert.equal(effectiveInputPrice({ input: 8, cacheRead: 0.4 }, 1), 0.4)
  assert.ok(Math.abs(effectiveInputPrice({ input: 8, cacheRead: 0.4 }, 0.95) - 0.78) < 1e-9)
  assert.equal(effectiveInputPrice({ input: 8, cacheRead: null }, 0.5), null)
})

test('the break-even hit rate is where two tables tie', () => {
  const { breakEvenHitRate } = loadBundle().exports.__internals
  const usage = { uncachedInputTokens: 1000000, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 100000 }
  const a = { input: 2, cacheRead: 0.2, output: 10 }
  const b = { input: 1, cacheRead: 0.25, output: 10 }
  const be = breakEvenHitRate(usage, a, b)
  assert.ok(be !== null)
  assert.ok(Math.abs(be.rate - 0.95238) < 0.001)
  assert.equal(be.aCheaperAbove, true)
  assert.equal(breakEvenHitRate(usage, a, a), null)
})

test('a mixed-model ledger is priced step by step', () => {
  const { mixedModelOf } = loadBundle().exports.__internals
  const models = [
    { id: 'alpha', tiers: [{ id: 'std', prices: { input: 10, cacheRead: 1, cacheWrite: 10, output: 10 } }] },
    { id: 'beta', tiers: [{ id: 'std', prices: { input: 20, cacheRead: 2, cacheWrite: 20, output: 20 } }] },
  ]
  const ledger = {
    models: [{ provider: 'p', model: 'alpha' }, { provider: 'p', model: 'beta' }],
    steps: { turn: [0, 0], step: [0, 1], model: [0, 1], miss: [100, 100], read: [0, 0], write: [0, 0], out: [0, 0] },
  }
  const flat = { input: 10, cacheRead: 1, cacheWrite: 10, output: 10 }
  const mixed = mixedModelOf(ledger, models, flat, 'std', null, 0)
  assert.ok(mixed !== null)
  assert.equal(mixed.switches, 1)
  assert.ok(Math.abs(mixed.total - 0.003) < 1e-9)
  assert.ok(Math.abs(mixed.single - 0.002) < 1e-9)
  assert.ok(Math.abs(mixed.delta - 0.001) < 1e-9)
  assert.equal(mixedModelOf({ models: [{ model: 'alpha' }], steps: ledger.steps }, models, flat, 'std', null, 0), null)
})

test('the mixed-model card renders one row per model', () => {
  const { exports } = loadBundle()
  const t = (key) => key
  const card = exports.__internals.MixedCard({
    t,
    mixed: {
      total: 3,
      single: 2,
      delta: 1,
      switches: 1,
      steps: 2,
      rows: [
        { name: 'alpha', steps: 1, cost: 1, known: true },
        { name: 'beta', steps: 1, cost: 2, known: false },
      ],
    },
  })
  assert.equal(card.type, 'section')
  const text = JSON.stringify(card)
  assert.ok(text.includes('mixed.title'))
  assert.ok(text.includes('mixed.delta'))
  assert.ok(text.includes('mixed.unknown'))
})

test('the compare table prints the break-even note and the price table the effective column', () => {
  const { exports } = loadBundle()
  const t = (key) => key
  const compare = exports.__internals.Compare({
    t,
    rows: [
      { id: 'a', label: 'A', tierLabel: null, total: 1, selected: false, note: null },
      { id: 'b', label: 'B', tierLabel: null, total: 2, selected: false, note: { text: 'cheaper above 88% hit', crossed: true } },
    ],
  })
  assert.ok(JSON.stringify(compare).includes('cheaper above 88% hit'))
  const prices = exports.__internals.PriceTable({
    t,
    hit: 0.5,
    selectedId: 'a',
    selectedTierId: 'std',
    models: [{ id: 'a', label: { en: 'A' }, tiers: [{ id: 'std', prices: { input: 8, cacheRead: 0.4, cacheWrite: 8, output: 40 } }] }],
  })
  const text = JSON.stringify(prices)
  assert.ok(text.includes('price.effective'))
  assert.ok(text.includes('4.2'))
})

test('a session that only changed tools is not a mixed session', () => {
  const { mixedModelOf } = loadBundle().exports.__internals
  const models = [{ id: 'alpha', tiers: [{ id: 'std', prices: { input: 10, cacheRead: 1, cacheWrite: 10, output: 10 } }] }]
  const steps = { turn: [0, 0], step: [0, 1], model: [0, 1], miss: [100, 100], read: [0, 0], write: [0, 0], out: [0, 0] }
  const ledger = { models: [{ model: 'alpha', toolBytes: 1 }, { model: 'alpha', toolBytes: 2 }], steps }
  assert.equal(mixedModelOf(ledger, models, { input: 10, cacheRead: 1, cacheWrite: 10, output: 10 }, 'std', null, 0), null)
})
