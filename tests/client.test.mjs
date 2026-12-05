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
