/**
 * dsh-cost-view — host half (plain ESM Cordis plugin, no build step, no runtime
 * dependencies).
 *
 * The feature is a client-side View; this half exists for two reasons. The price
 * table must be readable and editable without rebuilding the browser bundle, and
 * the per-step timeline lives on the host, not in the browser: the session log is
 * the durable record, and only the host can read it.
 *
 * Serves GET /cost-view/api/prices (the table beside the package) and
 * GET /cost-view/api/ledger?session=<id> (the compact step ledger of one
 * durable session).
 *
 * prices.json is the single source of truth. The client never embeds a price
 * list, so changing a tier, adding a model, or fixing a price is a file edit plus
 * one reload of the view.
 *
 * Both routes are read-only and take no body. The ledger route takes one query
 * parameter, a session id, validated before any filesystem access; the only
 * retained state is a small mtime-keyed parse cache.
 */

import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isSessionId, readLedger } from './ledger.js'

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
    if (model.tokensPerText !== undefined
      && (!isNonNegativeNumber(model.tokensPerText) || model.tokensPerText <= 0)) {
      problems.push(where + '.tokensPerText must be a positive finite number when present')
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
          if (writeTier.ttlMinutes !== undefined && !isNonNegativeNumber(writeTier.ttlMinutes)) {
            problems.push(at + '.ttlMinutes must be a non-negative finite number when present')
          }
        })
      }
    }
    if (model.cache !== undefined) {
      if (!isPlainObject(model.cache)) {
        problems.push(where + '.cache must be an object when present')
      } else if (model.cache.ttlMinutes !== undefined && model.cache.ttlMinutes !== null
        && !isNonNegativeNumber(model.cache.ttlMinutes)) {
        problems.push(where + '.cache.ttlMinutes must be a non-negative finite number or null')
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
 * Answer one ledger request.
 *
 * The ledger is bigger than the price table and depends on which session the
 * view is bound to, so the session id is required and validated before it ever
 * reaches the filesystem. Unknown sessions are a normal state (a brand-new
 * session has no log until it flushes), not an error worth a 500.
 */
async function handleLedger(ctx, req, res) {
  const url = new URL(req.url ?? '/', 'http://localhost')
  const session = url.searchParams.get('session') ?? ''
  if (!isSessionId(session)) {
    sendJson(res, {
      ok: false,
      code: 'invalid-session',
      message: 'session must be a session id (<uuid> or session-<uuid>)',
    })
    return
  }
  try {
    sendJson(res, { ok: true, ledger: await readLedger(session) })
  } catch (error) {
    const message = errorMessage(error)
    const code = /not found/.test(message) ? 'session-not-found' : 'ledger-unavailable'
    ctx.logger?.warn?.('[cost-view] ledger ' + session + ': ' + message)
    sendJson(res, { ok: false, code, message })
  }
}

/** Register one read-only exact-path route, logging rather than throwing. */
function registerRoute(ctx, webServer, routePath, handler) {
  try {
    webServer.register({ kind: 'exact', path: ROUTE_PREFIX + routePath, handler })
  } catch (error) {
    ctx.logger?.warn?.('[cost-view] route ' + routePath + ' not registered: ' + errorMessage(error))
  }
}

/**
 * Register the read-only routes.
 * @param ctx - host root context.
 */
export function apply(ctx) {
  const webServer = ctx.webServer
  if (webServer === undefined || typeof webServer.register !== 'function') {
    ctx.logger?.warn?.('[cost-view] webServer is unavailable; the routes were not registered')
    return
  }
  registerRoute(ctx, webServer, 'prices', async function (req, res) {
    try {
      sendJson(res, { ok: true, prices: await loadPrices() })
    } catch (error) {
      ctx.logger?.warn?.('[cost-view] ' + errorMessage(error))
      sendJson(res, { ok: false, code: 'prices-unavailable', message: errorMessage(error) })
    }
  })
  registerRoute(ctx, webServer, 'ledger', function (req, res) {
    return handleLedger(ctx, req, res)
  })
}
