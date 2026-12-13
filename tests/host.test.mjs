import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { apply, inject, loadPrices, name, validatePrices } from '../lib/index.js'

const here = path.dirname(fileURLToPath(import.meta.url))
const shippedPath = path.join(here, '..', 'prices.json')
const shipped = JSON.parse(fs.readFileSync(shippedPath, 'utf8'))

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

test('the plugin declares the host identity the bundle patch refers to', () => {
  assert.equal(name, 'dsh-cost-view')
  assert.deepEqual(inject, ['webServer'])
})

test('the shipped price table is structurally valid', async () => {
  assert.deepEqual(validatePrices(shipped), [])
  const loaded = await loadPrices()
  assert.equal(loaded.version, shipped.version)
  assert.ok(loaded.models.length >= 4)
})

test('every shipped model prices all four buckets', () => {
  for (const model of shipped.models) {
    for (const tier of model.tiers) {
      for (const bucket of ['input', 'cacheRead', 'cacheWrite', 'output']) {
        assert.equal(typeof tier.prices[bucket], 'number', model.id + ' / ' + tier.id + ' / ' + bucket)
      }
    }
  }
})

test('a missing bucket is rejected instead of pricing as zero', () => {
  const broken = clone(shipped)
  delete broken.models[0].tiers[0].prices.output
  const problems = validatePrices(broken)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /prices\.output/)
})

test('an empty model list is rejected', () => {
  const broken = clone(shipped)
  broken.models = []
  assert.match(validatePrices(broken).join(' '), /models must be a non-empty array/)
})

test('duplicate model ids are rejected', () => {
  const broken = clone(shipped)
  broken.models.push(clone(broken.models[0]))
  assert.match(validatePrices(broken).join(' '), /duplicated/)
})

test('a peak descriptor without a peak tier is rejected', () => {
  const broken = clone(shipped)
  broken.models[0].tiers = broken.models[0].tiers.filter((tier) => tier.id !== 'peak')
  assert.match(validatePrices(broken).join(' '), /requires a tier with id "peak"/)
})

test('a malformed peak window is rejected', () => {
  const broken = clone(shipped)
  broken.models[0].peak.windows = [['09:00', '25:00']]
  assert.match(validatePrices(broken).join(' '), /HH:MM/)
})

test('a write tier without a number is rejected', () => {
  const broken = clone(shipped)
  broken.models[2].writeTiers[0].cacheWrite = '13'
  assert.match(validatePrices(broken).join(' '), /cacheWrite must be a non-negative finite number/)
})

test('an unreadable file surfaces one readable error', async () => {
  await assert.rejects(loadPrices(path.join(here, 'does-not-exist.json')), /ENOENT/)
})

test('an invalid JSON file names the parse failure', async () => {
  const bad = path.join(here, 'tmp-bad-prices.json')
  fs.writeFileSync(bad, '{ not json')
  try {
    await assert.rejects(loadPrices(bad), /not valid JSON/)
  } finally {
    fs.rmSync(bad, { force: true })
  }
})

// --- the session-ledger route ---------------------------------------------

function createHost() {
  const routes = new Map()
  const ctx = {
    logger: { warn() {} },
    webServer: {
      register(route) {
        routes.set(route.path, route.handler)
      },
    },
  }
  apply(ctx)
  return routes
}

function callRoute(handler, url) {
  return new Promise((resolve) => {
    const res = {
      statusCode: 0,
      headers: {},
      writeHead(status, headers) {
        res.statusCode = status
        res.headers = headers
      },
      end(body) {
        resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(body) })
      },
    }
    handler({ url }, res)
  })
}

test('the host registers both read-only routes', () => {
  const routes = createHost()
  assert.deepEqual([...routes.keys()].sort(), ['/cost-view/api/ledger', '/cost-view/api/prices'])
})

test('the ledger route refuses anything that is not a session id', async () => {
  const routes = createHost()
  for (const url of ['/cost-view/api/ledger', '/cost-view/api/ledger?session=../../etc/passwd', '/cost-view/api/ledger?session=session-nope']) {
    const answer = await callRoute(routes.get('/cost-view/api/ledger'), url)
    assert.equal(answer.status, 200)
    assert.equal(answer.body.ok, false)
    assert.equal(answer.body.code, 'invalid-session')
  }
})

test('a bare uuid is a session id too (subagent logs use one)', async () => {
  const routes = createHost()
  const answer = await callRoute(
    routes.get('/cost-view/api/ledger'),
    '/cost-view/api/ledger?session=00000000-0000-0000-0000-000000000000',
  )
  assert.equal(answer.body.ok, false)
  assert.equal(answer.body.code, 'session-not-found')
})

test('an unknown session is a normal answer, not a failure', async () => {
  const routes = createHost()
  const answer = await callRoute(
    routes.get('/cost-view/api/ledger'),
    '/cost-view/api/ledger?session=session-00000000-0000-0000-0000-000000000000',
  )
  assert.equal(answer.status, 200)
  assert.equal(answer.body.ok, false)
  assert.equal(answer.body.code, 'session-not-found')
  assert.ok(answer.body.message.length > 0)
})

test('a machine with no session corpus answers the same way', async () => {
  const previous = process.env.DSH_HOME
  process.env.DSH_HOME = path.join(here, 'no-such-dsh-home')
  try {
    const routes = createHost()
    const answer = await callRoute(
      routes.get('/cost-view/api/ledger'),
      '/cost-view/api/ledger?session=session-00000000-0000-0000-0000-000000000000',
    )
    assert.equal(answer.status, 200)
    assert.equal(answer.body.ok, false)
    assert.equal(answer.body.code, 'session-not-found')
  } finally {
    if (previous === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = previous
  }
})

test('the prices route still answers with the shipped table', async () => {
  const routes = createHost()
  const answer = await callRoute(routes.get('/cost-view/api/prices'), '/cost-view/api/prices')
  assert.equal(answer.status, 200)
  assert.equal(answer.body.ok, true)
  assert.equal(answer.body.prices.version, shipped.version)
})

test('a cache TTL is optional but must be a number when present', () => {
  const broken = clone(shipped)
  broken.models[0].cache = { ttlMinutes: 'an hour' }
  assert.match(validatePrices(broken).join(' '), /cache\.ttlMinutes/)
  const nullTtl = clone(shipped)
  nullTtl.models[0].cache = { ttlMinutes: null }
  assert.deepEqual(validatePrices(nullTtl), [])
})

test('a write tier TTL must be a number when present', () => {
  const broken = clone(shipped)
  const kimi = broken.models.find((model) => model.id === 'kimi-k3.1-pro')
  kimi.writeTiers[0].ttlMinutes = -5
  assert.match(validatePrices(broken).join(' '), /writeTiers\[0\]\.ttlMinutes/)
})


test('a tokenizer multiplier must be a positive number when present', () => {
  const good = clone(shipped)
  good.models[0].tokensPerText = 1.3
  assert.deepEqual(validatePrices(good), [])
  const zero = clone(shipped)
  zero.models[0].tokensPerText = 0
  assert.match(validatePrices(zero).join(' '), /tokensPerText/)
  const text = clone(shipped)
  text.models[0].tokensPerText = '1.3'
  assert.match(validatePrices(text).join(' '), /tokensPerText/)
})
