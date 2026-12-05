import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { inject, loadPrices, name, validatePrices } from '../lib/index.js'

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
