/**
 * dsh-cost-view — host half (plain ESM Cordis plugin, no build step, no runtime
 * dependencies).
 *
 * The feature is a client-side View; this half exists for one reason: the price
 * table must be readable and editable without rebuilding the browser bundle. It
 * serves GET /cost-view/api/prices from prices.json beside the package.
 *
 * prices.json is the single source of truth. The client never embeds a price
 * list, so changing a tier, adding a model, or fixing a price is a file edit plus
 * one reload of the view.
 *
 * The route is read-only and takes no input, so there is no request body, no
 * authentication decision, and no state to keep between calls.
 */

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const name = 'dsh-cost-view'

export const inject = ['webServer']

const ROUTE_PREFIX = '/cost-view/api/'
const PRICES_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'prices.json')

const PRICE_BUCKETS = ['input', 'cacheRead', 'cacheWrite', 'output']

/** Collapse any thrown value into one short, log-safe line. */
function errorMessage(error) {
  const text = error instanceof Error ? error.message : String(error)
  return text.length > 500 ? text.slice(0, 499) + '…' : text
}

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== ''
}

function isNonNegativeNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
}

/** Minutes of day for an HH:MM clock string, or null when it is malformed. */
function clockMinutes(value) {
  if (typeof value !== 'string') return null
  const match = /^([0-9]{1,2}):([0-9]{2})$/.exec(value.trim())
  if (match === null) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (!Number.isInteger(hour) || hour > 23 || minute > 59) return null
  return hour * 60 + minute
}

/**
 * Structural problems of one price table.
 *
 * The view prices real money, so a malformed table must fail loudly instead of
 * rendering zeros: a missing bucket would silently under-report the bill.
 * @param value - parsed JSON value of prices.json.
 * @returns one message per problem; an empty array means the table is usable.
 */
export function validatePrices(value) {
  const problems = []
  if (!isPlainObject(value)) return ['prices must be an object']
  if (!isNonEmptyString(value.version)) problems.push('version must be a non-empty string')
  if (!Array.isArray(value.models) || value.models.length === 0) {
    problems.push('models must be a non-empty array')
    return problems
  }
  const seen = new Set()
  value.models.forEach(function (model, index) {
    const where = 'models[' + index + ']'
    if (!isPlainObject(model)) {
      problems.push(where + ' must be an object')
      return
    }
    if (!isNonEmptyString(model.id)) {
      problems.push(where + '.id must be a non-empty string')
    } else if (seen.has(model.id)) {
      problems.push(where + '.id is duplicated: ' + model.id)
    } else {
      seen.add(model.id)
    }
    if (!Array.isArray(model.tiers) || model.tiers.length === 0) {
      problems.push(where + '.tiers must be a non-empty array')
      return
    }
    model.tiers.forEach(function (tier, tierIndex) {
      const at = where + '.tiers[' + tierIndex + ']'
      if (!isPlainObject(tier)) {
        problems.push(at + ' must be an object')
        return
      }
      if (!isNonEmptyString(tier.id)) problems.push(at + '.id must be a non-empty string')
      if (!isPlainObject(tier.prices)) {
        problems.push(at + '.prices must be an object')
        return
      }
      PRICE_BUCKETS.forEach(function (bucket) {
        if (!isNonNegativeNumber(tier.prices[bucket])) {
          problems.push(at + '.prices.' + bucket + ' must be a non-negative finite number')
        }
      })
    })
    if (model.writeTiers !== undefined) {
      if (!Array.isArray(model.writeTiers) || model.writeTiers.length === 0) {
        problems.push(where + '.writeTiers must be a non-empty array when present')
      } else {
        model.writeTiers.forEach(function (writeTier, writeIndex) {
          const at = where + '.writeTiers[' + writeIndex + ']'
          if (!isPlainObject(writeTier)) {
            problems.push(at + ' must be an object')
            return
          }
          if (!isNonEmptyString(writeTier.id)) problems.push(at + '.id must be a non-empty string')
          if (!isNonNegativeNumber(writeTier.cacheWrite)) {
            problems.push(at + '.cacheWrite must be a non-negative finite number')
          }
        })
      }
    }
    if (model.peak !== undefined) {
      if (!isPlainObject(model.peak)) {
        problems.push(where + '.peak must be an object when present')
        return
      }
      if (!isNonEmptyString(model.peak.timezone)) problems.push(where + '.peak.timezone must be a non-empty string')
      if (!Array.isArray(model.peak.windows)) {
        problems.push(where + '.peak.windows must be an array')
      } else {
        model.peak.windows.forEach(function (window, windowIndex) {
          const at = where + '.peak.windows[' + windowIndex + ']'
          if (!Array.isArray(window) || window.length !== 2) {
            problems.push(at + ' must be a [start, end] pair')
            return
          }
          if (clockMinutes(window[0]) === null || clockMinutes(window[1]) === null) {
            problems.push(at + ' must use HH:MM clock strings')
          } else if (clockMinutes(window[0]) >= clockMinutes(window[1])) {
            problems.push(at + ' must end after it starts')
          }
        })
      }
      if (!model.tiers.some(function (tier) { return tier.id === 'peak' })) {
        problems.push(where + '.peak requires a tier with id "peak"')
      }
    }
  })
  return problems
}

/**
 * Read and validate the price table.
 * @param file - absolute path to a price table; defaults to the shipped file.
 * @returns the parsed table.
 * @throws when the file is unreadable or structurally invalid.
 */
export async function loadPrices(file) {
  const target = file === undefined ? PRICES_FILE : file
  const text = await readFile(target, 'utf8')
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new Error('prices file is not valid JSON: ' + errorMessage(error))
  }
  const problems = validatePrices(parsed)
  if (problems.length > 0) throw new Error('prices file is invalid: ' + problems.join('; '))
  return parsed
}

function sendJson(res, value) {
  let body
  try {
    body = JSON.stringify(value)
  } catch (error) {
    body = JSON.stringify({ ok: false, code: 'internal', message: errorMessage(error) })
  }
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(body)
}

/**
 * Register the read-only price route.
 * @param ctx - host root context.
 */
export function apply(ctx) {
  const webServer = ctx.webServer
  if (webServer === undefined || typeof webServer.register !== 'function') {
    ctx.logger?.warn?.('[cost-view] webServer is unavailable; the price route was not registered')
    return
  }
  try {
    webServer.register({
      kind: 'exact',
      path: ROUTE_PREFIX + 'prices',
      handler: async function (req, res) {
        try {
          sendJson(res, { ok: true, prices: await loadPrices() })
        } catch (error) {
          ctx.logger?.warn?.('[cost-view] ' + errorMessage(error))
          sendJson(res, { ok: false, code: 'prices-unavailable', message: errorMessage(error) })
        }
      },
    })
  } catch (error) {
    ctx.logger?.warn?.('[cost-view] price route not registered: ' + errorMessage(error))
  }
}
