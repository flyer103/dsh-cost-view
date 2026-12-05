/**
 * dsh-cost-view — session ledger reader (host half).
 *
 * The view already sees the four token buckets of a whole session through the
 * tokenUsage projection. Insight needs something the projection does not carry:
 * the per-step timeline. This module reads the session log that DSH itself
 * wrote, so the numbers are the durable record rather than a second meter.
 *
 * Only counted facts leave this module — tokens, milliseconds, tool-result
 * character counts, model identities. Money is decided by the client, because
 * the price table is the client's single source of truth.
 */

import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'

const LEDGER_VERSION = 1
const SESSION_FILE = 'session.v4.jsonl.zstd'
const SESSION_ID_PATTERN = /^(session-)?[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ZSTD_MAGIC = [0x28, 0xb5, 0x2f, 0xfd]
const MAX_LEDGER_STEPS = 20000
const CACHE_LIMIT = 8

/**
 * Root of the durable session corpus. `DSH_HOME` follows the same override
 * rule as the rest of the harness; the default is `~/.dsh`.
 * @returns absolute path to the sessions directory.
 */
export function sessionsRoot() {
  const home = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim() !== ''
    ? process.env.DSH_HOME
    : path.join(homedir(), '.dsh')
  return path.join(path.resolve(home), 'sessions')
}

/** Whether an id is a well-formed session id (and therefore safe to join). */
export function isSessionId(value) {
  return typeof value === 'string' && SESSION_ID_PATTERN.test(value)
}

/**
 * Split a concatenated zstd stream into frames and inflate each one.
 *
 * DSH appends one zstd frame per flush, so a session log is a frame sequence.
 * `zstdDecompressSync` stops after the first frame and the streaming decoder
 * rejects the sequence, so frame boundaries are found by the magic number and
 * each slice is inflated on its own. A torn tail (the log was being written
 * while it was read) is dropped: a partial frame is not corruption of the
 * frames before it.
 * @param buffer - raw bytes of the log file.
 * @returns decoded UTF-8 text.
 */
export function decompressZstdFrames(buffer) {
  const decompress = zlib.zstdDecompressSync
  if (typeof decompress !== 'function') {
    throw new Error('this runtime has no zstd support (node >= 22.15 is required)')
  }
  const starts = []
  for (let index = 0; index + 4 <= buffer.length; index += 1) {
    if (buffer[index] === ZSTD_MAGIC[0] && buffer[index + 1] === ZSTD_MAGIC[1]
      && buffer[index + 2] === ZSTD_MAGIC[2] && buffer[index + 3] === ZSTD_MAGIC[3]) {
      starts.push(index)
    }
  }
  if (starts.length === 0) throw new Error('session log does not contain a zstd frame')
  const parts = []
  let frames = 0
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index]
    const end = index + 1 < starts.length ? starts[index + 1] : buffer.length
    try {
      parts.push(decompress(buffer.subarray(start, end)))
      frames += 1
    } catch (error) {
      if (index + 1 < starts.length) throw error
    }
  }
  if (frames === 0) throw new Error('no complete zstd frame could be decoded')
  return Buffer.concat(parts).toString('utf8')
}

function contentChars(message) {
  const content = message === null || typeof message !== 'object' ? null : message.content
  if (!Array.isArray(content)) return 0
  let total = 0
  for (const block of content) {
    if (block !== null && typeof block === 'object' && typeof block.text === 'string') total += block.text.length
  }
  return total
}

function usageOf(event) {
  const usage = event.data === undefined ? null : event.data.usage
  if (usage === null || typeof usage !== 'object') return null
  const pick = (value) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0)
  return {
    miss: pick(usage.inputTokens),
    read: pick(usage.cacheReadTokens),
    write: pick(usage.cacheWriteTokens),
    out: pick(usage.outputTokens),
  }
}

/**
 * Fold a decoded session log into the compact ledger the view prices.
 * @param text - decoded JSONL text of the log.
 * @returns the ledger payload; steps are columnar to keep the response small.
 */
export function parseSessionLog(text) {
  const columns = {
    turn: [], step: [], start: [], end: [], miss: [], read: [], write: [], out: [],
    chars: [], toolMs: [], calls: [], retries: [], model: [],
  }
  const meta = {
    version: LEDGER_VERSION,
    session: { id: null, createdAt: null, turns: 0, steps: 0, startedAt: null, endedAt: null },
    models: [],
    compactions: { count: 0, prunes: 0, shadowedTokens: 0, miss: 0, read: 0, write: 0, out: 0 },
  }
  let headerIndex = -1
  let open = null
  const callStarts = new Map()

  const closeStep = (endTime) => {
    if (open === null) return
    const idx = columns.turn.length
    columns.turn[idx] = open.turn
    columns.step[idx] = open.step
    columns.start[idx] = open.start
    columns.end[idx] = endTime === null ? open.lastTime : endTime
    columns.miss[idx] = open.miss
    columns.read[idx] = open.read
    columns.write[idx] = open.write
    columns.out[idx] = open.out
    columns.chars[idx] = open.chars
    columns.toolMs[idx] = open.toolMs
    columns.calls[idx] = open.calls
    columns.retries[idx] = open.retries
    columns.model[idx] = open.model
    meta.session.steps += 1
    if (meta.session.startedAt === null || open.start < meta.session.startedAt) meta.session.startedAt = open.start
    if (meta.session.endedAt === null || open.lastTime > meta.session.endedAt) meta.session.endedAt = open.lastTime
    open = null
  }

  const lines = text.split('\n')
  for (const line of lines) {
    if (line === '') continue
    let event
    try {
      event = JSON.parse(line)
    } catch (error) {
      continue
    }
    if (event === null || typeof event !== 'object' || typeof event.type !== 'string') continue
    const time = typeof event.time === 'number' ? event.time : null
    if (event.type === 'session') {
      meta.session.id = typeof event.id === 'string' ? event.id : meta.session.id
      meta.session.createdAt = typeof event.createdAt === 'number' ? event.createdAt : meta.session.createdAt
      continue
    }
    if (time !== null && meta.session.startedAt === null) meta.session.startedAt = time
    if (time !== null && (meta.session.endedAt === null || time > meta.session.endedAt)) meta.session.endedAt = time

    switch (event.type) {
      case 'turn/start':
        meta.session.turns += 1
        break
      case 'request/header': {
        const header = event.data === undefined ? null : event.data.header
        const config = header === null || header === undefined ? null : header.config
        const provider = config === null || config === undefined ? '' : String(config.provider ?? '')
        const model = config === null || config === undefined ? '' : String(config.model ?? '')
        const toolBytes = header !== null && header !== undefined && Array.isArray(header.tools)
          ? JSON.stringify(header.tools).length
          : 0
        const last = meta.models[headerIndex]
        if (headerIndex < 0 || last.provider !== provider || last.model !== model || last.toolBytes !== toolBytes) {
          meta.models.push({ provider, model, toolBytes, toolCount: Array.isArray(header?.tools) ? header.tools.length : 0 })
          headerIndex = meta.models.length - 1
        }
        if (open !== null) open.model = headerIndex
        break
      }
      case 'step/start':
        closeStep(null)
        open = {
          turn: Number(event.data?.turn ?? 0),
          step: Number(event.data?.step ?? 0),
          start: time,
          lastTime: time,
          miss: 0, read: 0, write: 0, out: 0,
          chars: 0, toolMs: 0, calls: 0, retries: 0,
          model: headerIndex,
        }
        break
      case 'assistant/message': {
        if (open === null) break
        const usage = usageOf(event)
        if (usage !== null) {
          open.miss += usage.miss
          open.read += usage.read
          open.write += usage.write
          open.out += usage.out
        }
        if (time !== null) open.lastTime = Math.max(open.lastTime, time)
        break
      }
      case 'tool/call': {
        if (open === null) break
        open.calls += 1
        const callId = event.data?.callId
        if (typeof callId === 'string' && time !== null) callStarts.set(callId, time)
        break
      }
      case 'tool/result': {
        if (open === null) break
        open.chars += contentChars(event.data?.message)
        const callId = event.data?.callId ?? event.data?.message?.toolCallId
        const started = typeof callId === 'string' ? callStarts.get(callId) : undefined
        if (started !== undefined && time !== null) {
          open.toolMs += Math.max(0, time - started)
          callStarts.delete(callId)
        }
        break
      }
      case 'llm/retry':
      case 'llm/retry-started':
        if (open !== null) open.retries += 1
        break
      case 'step/end':
        closeStep(time)
        break
      case 'compaction/summary': {
        meta.compactions.count += 1
        const shadowed = Number(event.data?.shadowedTokenCount ?? 0)
        if (Number.isFinite(shadowed) && shadowed > 0) meta.compactions.shadowedTokens += shadowed
        const usage = usageOf(event)
        if (usage !== null) {
          meta.compactions.miss += usage.miss
          meta.compactions.read += usage.read
          meta.compactions.write += usage.write
          meta.compactions.out += usage.out
        }
        break
      }
      case 'compaction/prune': {
        meta.compactions.prunes += 1
        const shadowed = Number(event.data?.shadowedTokenCount ?? 0)
        if (Number.isFinite(shadowed) && shadowed > 0) meta.compactions.shadowedTokens += shadowed
        break
      }
      default:
        break
    }
  }
  closeStep(null)
  if (columns.turn.length === 0) {
    meta.session.startedAt = meta.session.startedAt ?? meta.session.createdAt
    meta.session.endedAt = meta.session.endedAt ?? meta.session.startedAt
  }
  return { ...meta, steps: columns }
}

const ledgerCache = new Map()

async function locateLog(sessionId) {
  const root = sessionsRoot()
  let projects
  try {
    projects = await readdir(root, { withFileTypes: true })
  } catch (error) {
    if (error !== null && typeof error === 'object' && error.code === 'ENOENT') return null
    throw new Error('session corpus is unreadable: ' + (error instanceof Error ? error.message : String(error)))
  }
  for (const project of projects) {
    if (!project.isDirectory()) continue
    const candidate = path.join(root, project.name, sessionId, SESSION_FILE)
    try {
      const info = await stat(candidate)
      if (info.isFile()) return { file: candidate, mtimeMs: info.mtimeMs, size: info.size }
    } catch (error) {
      continue
    }
  }
  return null
}

/** Read one whole file as bytes (session logs are bounded by the harness). */
async function readFileBytes(file) {
  const chunks = []
  await new Promise((resolve, reject) => {
    const stream = createReadStream(file)
    stream.on('data', (chunk) => chunks.push(chunk))
    stream.on('error', reject)
    stream.on('end', resolve)
  })
  return Buffer.concat(chunks)
}

/**
 * Build the ledger for one durable session.
 * @param sessionId - the id the conversation view is bound to.
 * @returns the ledger payload.
 * @throws when the id is invalid, the session is unknown, or the log is unreadable.
 */
export async function readLedger(sessionId) {
  if (!isSessionId(sessionId)) throw new Error('invalid session id')
  const found = await locateLog(sessionId)
  if (found === null) throw new Error('session log not found on disk (it may still be unsaved, or belong to another machine)')
  const cached = ledgerCache.get(sessionId)
  if (cached !== undefined && cached.mtimeMs === found.mtimeMs && cached.size === found.size) {
    return cached.ledger
  }
  const buffer = await readFileBytes(found.file)
  const ledger = parseSessionLog(decompressZstdFrames(buffer))
  if (ledger.steps.turn.length > MAX_LEDGER_STEPS) {
    for (const key of Object.keys(ledger.steps)) ledger.steps[key] = ledger.steps[key].slice(-MAX_LEDGER_STEPS)
  }
  ledgerCache.set(sessionId, { mtimeMs: found.mtimeMs, size: found.size, ledger })
  if (ledgerCache.size > CACHE_LIMIT) ledgerCache.delete(ledgerCache.keys().next().value)
  return ledger
}

/** Drop the memoized ledger for one session (or all of them). */
export function forgetLedger(sessionId) {
  if (sessionId === undefined) ledgerCache.clear()
  else ledgerCache.delete(sessionId)
}
