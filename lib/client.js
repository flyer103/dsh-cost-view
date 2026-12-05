/**
 * dsh-cost-view — Client half.
 *
 * Hand-written DSH browser ModuleLoader bundle (no build step, no dependencies).
 *
 * Loader format, verified against the installed DSH 0.2.2-rc.5 shell:
 *
 *   window.__ModuleLoader__.load({ id: '<package name>', factory: (require) => module.exports })
 *
 * The bundle id MUST be the package name: the module system composes one graph
 * row per package and the Cordis Loader entry imports exactly that id. The
 * factory's synchronous require resolves the shell's frozen platform seed table,
 * so 'react' is reachable there.
 *
 * Where the numbers come from: the conversation View props carry useProjection,
 * which reads host projections that survive client paging. 'tokenUsage' is the
 * provider-reported four-bucket split of the whole session:
 *
 *   uncachedInputTokens, cacheReadTokens, cacheWriteTokens, outputTokens
 *
 * 'sessionStats' supplies whole-session turn and step counts. This View never
 * parses raw events and never recomputes the trajectory: it prices the four
 * buckets it is given. That keeps the cost column consistent with the token
 * columns of the Statistics tab, and makes a price change a pure re-multiply.
 *
 * The price table is NOT embedded here: it is fetched from the host half
 * (GET /cost-view/api/prices, served from prices.json), so prices.json stays the
 * single source of truth.
 *
 * Styling rides the shell's design tokens (--dsw-alias-*, body[data-ds-dark-theme])
 * instead of private greys, so the view follows the active theme — light or dark —
 * and matches the surrounding panels without its own colour scheme.
 */
window.__ModuleLoader__.load({
  id: '@flyer103/dsh-cost-view',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports

    const React = require('react')
    const h = React.createElement

    const NS = 'cost-view'
    const VIEW_ID = 'cost'
    const STYLE_ATTR = 'data-dsh-cost-view'
    const PRICES_URL = '/cost-view/api/prices'

    /** Billing buckets in price-table order, with the locale key of each label. */
    const BUCKETS = Object.freeze([
      { key: 'uncachedInputTokens', priceKey: 'input', label: 'bucket.miss', tone: 'cv-miss' },
      { key: 'cacheReadTokens', priceKey: 'cacheRead', label: 'bucket.read', tone: 'cv-read' },
      { key: 'cacheWriteTokens', priceKey: 'cacheWrite', label: 'bucket.write', tone: 'cv-write' },
      { key: 'outputTokens', priceKey: 'output', label: 'bucket.output', tone: 'cv-output' },
    ])

    const ZH = {
      'view.cost': '成本',
      'bar.model': '价目',
      'bar.tier': '档位',
      'bar.auto': '自动',
      'bar.ttl': '缓存写入',
      'bar.refresh': '刷新',
      'card.total': '总成本',
      'card.step': '每步',
      'card.turn': '每轮',
      'card.hit': '缓存命中率',
      'card.steps': '步',
      'card.turns': '轮',
      'breakdown.title': '钱花在哪一桶',
      'breakdown.bucket': '计费桶',
      'breakdown.tokens': 'token',
      'breakdown.price': '¥/百万',
      'breakdown.cost': '成本',
      'breakdown.share': '占比',
      'breakdown.totalCap': '四桶合计',
      'table.bucket': '计费桶',
      'table.tokens': 'token',
      'table.price': '单价 ¥/百万',
      'table.cost': '成本',
      'table.share': '占比',
      'bucket.miss': '未命中输入',
      'bucket.read': '命中输入',
      'bucket.write': '缓存写入',
      'bucket.output': '输出',
      'compare.title': '同一份用量，换价目表',
      'compare.hint': '只换单价，不重算轨迹',
      'compare.model': '价目',
      'compare.tier': '档位',
      'compare.cost': '成本',
      'compare.ratio': '相对',
      'compare.cheapest': '基准',
      'compare.pick': '当前选中',
      'state.loading': '正在读取价目表…',
      'state.error': '价目表读取失败',
      'state.retry': '重试',
      'state.empty': '本次会话还没有模型调用。',
      'price.title': '价目表',
      'price.hint': '上面所有倍数都能在这张表里对上',
      'price.model': '模型',
      'price.tier': '档位',
      'price.miss': '未命中输入',
      'price.hit': '命中输入',
      'price.write': '写缓存 5m / 1h',
      'price.output': '输出',
      'price.discount': '命中折扣',
      'note.write': '未上报缓存写入 token 的 provider 会显示 0（DeepSeek 把写入并入未命中输入）。',
      'note.peak': '高峰按周一至周五 09:00–12:00、14:00–18:00（Asia/Shanghai）判断，法定节假日未建模。',
      'footer.source': '价目版本',
      'footer.yuan': '每 ¥1 约',
      'unit.million': '百万 token',
      'unit.tokens': 'token',
      'unit.prompt': '提示词',
      'unit.out': '输出',
    }

    const EN = {
      'view.cost': 'Cost',
      'bar.model': 'Price table',
      'bar.tier': 'Tier',
      'bar.auto': 'Auto',
      'bar.ttl': 'Cache write',
      'bar.refresh': 'Reload',
      'card.total': 'Total',
      'card.step': 'Per step',
      'card.turn': 'Per turn',
      'card.hit': 'Cache hit rate',
      'card.steps': 'steps',
      'card.turns': 'turns',
      'breakdown.title': 'Where the money goes',
      'breakdown.bucket': 'Bucket',
      'breakdown.tokens': 'Tokens',
      'breakdown.price': '¥/M',
      'breakdown.cost': 'Cost',
      'breakdown.share': 'Share',
      'breakdown.totalCap': 'all four buckets',
      'table.bucket': 'Bucket',
      'table.tokens': 'Tokens',
      'table.price': 'Price ¥/million',
      'table.cost': 'Cost',
      'table.share': 'Share',
      'bucket.miss': 'Input (miss)',
      'bucket.read': 'Input (hit)',
      'bucket.write': 'Cache write',
      'bucket.output': 'Output',
      'compare.title': 'Same usage, another price table',
      'compare.hint': 'Prices change, the trajectory does not',
      'compare.model': 'Price table',
      'compare.tier': 'Tier',
      'compare.cost': 'Cost',
      'compare.ratio': 'Relative',
      'compare.cheapest': 'baseline',
      'compare.pick': 'selected',
      'state.loading': 'Reading the price table…',
      'state.error': 'The price table could not be read',
      'state.retry': 'Retry',
      'state.empty': 'This session has no model call yet.',
      'price.title': 'Price table',
      'price.hint': 'Every multiple above is one division in this table',
      'price.model': 'Model',
      'price.tier': 'Tier',
      'price.miss': 'Input (miss)',
      'price.hit': 'Input (hit)',
      'price.write': 'Cache write 5m / 1h',
      'price.output': 'Output',
      'price.discount': 'Read discount',
      'note.write': 'Providers that do not report cache-write tokens show 0 here (DeepSeek bills writes as input misses).',
      'note.peak': 'Peak hours are Monday to Friday 09:00–12:00 and 14:00–18:00 Asia/Shanghai; public holidays are not modeled.',
      'footer.source': 'Price table',
      'footer.yuan': 'per ¥1 ≈',
      'unit.million': 'per million tokens',
      'unit.tokens': 'tokens',
      'unit.prompt': 'prompt',
      'unit.out': 'out',
    }

    function isFiniteNumber(value) {
      return typeof value === 'number' && Number.isFinite(value)
    }

    /** CNY amount: two decimals from ¥1 up, four below it, and no fake zeros. */
    function money(value) {
      if (!isFiniteNumber(value)) return '—'
      const abs = Math.abs(value)
      if (abs === 0) return '¥0'
      if (abs >= 1000) return '¥' + Math.round(value).toLocaleString('en-US')
      if (abs >= 1) return '¥' + value.toFixed(2)
      if (abs >= 0.01) return '¥' + value.toFixed(3)
      if (abs >= 0.0001) return '¥' + value.toFixed(4)
      return '¥' + value.toPrecision(2)
    }

    /** Compact token count: 517 / 12.2K / 517K / 1.20M. */
    function tokenCount(value) {
      if (!isFiniteNumber(value)) return '—'
      const abs = Math.abs(value)
      if (abs >= 1e9) return (value / 1e9).toFixed(2) + 'B'
      if (abs >= 1e6) return (value / 1e6).toFixed(2) + 'M'
      if (abs >= 1e3) return (value / 1e3).toFixed(1) + 'K'
      return String(Math.round(value))
    }

    function percent(value) {
      if (!isFiniteNumber(value)) return '—'
      const pct = value * 100
      return (pct >= 10 ? pct.toFixed(0) : pct.toFixed(1)) + '%'
    }

    /** Prompt tokens: the three input buckets together. */
    function promptTokens(usage) {
      if (usage === null || typeof usage !== 'object') return null
      const total = (usage.uncachedInputTokens ?? 0) + (usage.cacheReadTokens ?? 0) + (usage.cacheWriteTokens ?? 0)
      return isFiniteNumber(total) ? total : null
    }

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
     * Whether one instant falls inside a price table's peak windows.
     * @param model - price-table entry carrying an optional peak descriptor.
     * @param now - epoch milliseconds.
     * @returns true only when every part of the descriptor is usable and matches.
     */
    function peakNow(model, now) {
      const peak = model === null || model === undefined ? null : model.peak
      if (peak === null || typeof peak !== 'object') return false
      if (!Array.isArray(peak.windows) || typeof peak.timezone !== 'string') return false
      let parts
      try {
        parts = new Intl.DateTimeFormat('en-US', {
          timeZone: peak.timezone,
          hourCycle: 'h23',
          hour: '2-digit',
          minute: '2-digit',
          weekday: 'short',
        }).formatToParts(new Date(now))
      } catch (error) {
        return false
      }
      const read = (type) => {
        const part = parts.find((item) => item.type === type)
        return part === undefined ? null : part.value
      }
      const weekday = read('weekday')
      const hour = Number(read('hour'))
      const minute = Number(read('minute'))
      if (!Number.isInteger(hour) || !Number.isInteger(minute)) return false
      if (peak.weekdaysOnly === true && (weekday === 'Sat' || weekday === 'Sun')) return false
      const at = hour * 60 + minute
      return peak.windows.some((window) => {
        if (!Array.isArray(window) || window.length !== 2) return false
        const start = clockMinutes(window[0])
        const end = clockMinutes(window[1])
        return start !== null && end !== null && at >= start && at < end
      })
    }

    /**
     * Pick the tier one model prices at.
     * @param model - price-table entry.
     * @param mode - 'auto', or a tier id.
     * @param now - epoch milliseconds, used only by 'auto'.
     * @returns the chosen tier, or null when the entry has no usable tier.
     */
    function resolveTier(model, mode, now) {
      const tiers = model !== null && model !== undefined && Array.isArray(model.tiers) ? model.tiers : []
      if (tiers.length === 0) return null
      if (mode === 'auto' || mode === undefined || mode === null) {
        if (model.peak !== undefined) {
          const wanted = peakNow(model, now) ? 'peak' : 'offpeak'
          const tier = tiers.find((item) => item.id === wanted)
          if (tier !== undefined) return tier
        }
        return tiers[0]
      }
      return tiers.find((item) => item.id === mode) ?? tiers[0]
    }

    /**
     * Resolve the four unit prices a model charges right now.
     * @param model - price-table entry.
     * @param mode - 'auto', or a tier id.
     * @param writeId - cache-write tier id, or null for the model default.
     * @param now - epoch milliseconds, used only by 'auto'.
     * @returns the tier, the four prices in ¥/million tokens, and the write tier id.
     */
    function resolvePrices(model, mode, writeId, now) {
      const tier = resolveTier(model, mode, now)
      if (tier === null) return null
      const raw = tier.prices === null || typeof tier.prices !== 'object' ? {} : tier.prices
      const prices = {
        input: isFiniteNumber(raw.input) ? raw.input : null,
        cacheRead: isFiniteNumber(raw.cacheRead) ? raw.cacheRead : null,
        cacheWrite: isFiniteNumber(raw.cacheWrite) ? raw.cacheWrite : null,
        output: isFiniteNumber(raw.output) ? raw.output : null,
      }
      const writeTiers = Array.isArray(model.writeTiers) ? model.writeTiers : []
      const chosen = writeTiers.find((item) => item.id === writeId) ?? writeTiers[0]
      let resolvedWriteId = null
      if (chosen !== undefined) {
        resolvedWriteId = chosen.id
        if (isFiniteNumber(chosen.cacheWrite)) prices.cacheWrite = chosen.cacheWrite
      }
      return { tier: tier, prices: prices, writeId: resolvedWriteId }
    }

    /**
     * Price one usage object.
     * @param usage - the tokenUsage projection (four buckets).
     * @param prices - the four unit prices in ¥/million tokens.
     * @returns one row per bucket plus the total, or null when usage is absent.
     */
    function computeCost(usage, prices) {
      if (usage === null || typeof usage !== 'object' || prices === null || prices === undefined) return null
      const rows = BUCKETS.map((bucket) => {
        const tokens = isFiniteNumber(usage[bucket.key]) ? usage[bucket.key] : 0
        const unit = isFiniteNumber(prices[bucket.priceKey]) ? prices[bucket.priceKey] : null
        return {
          key: bucket.key,
          label: bucket.label,
          priceKey: bucket.priceKey,
          tone: bucket.tone,
          tokens: tokens,
          price: unit,
          cost: unit === null ? null : (tokens * unit) / 1e6,
        }
      })
      const priced = rows.filter((row) => row.cost !== null)
      if (priced.length !== rows.length) return { rows: rows, total: null }
      const total = rows.reduce((sum, row) => sum + row.cost, 0)
      return { rows: rows, total: total }
    }

    /** Share of the prompt that was served from cache, or null without prompt tokens. */
    function hitRate(usage) {
      const total = promptTokens(usage)
      if (total === null || total <= 0) return null
      return (usage.cacheReadTokens ?? 0) / total
    }

    /**
     * Donut geometry for one priced usage: percentages on a 100-unit ring.
     * The ring starts at twelve o'clock (offset 25) and each arc leaves a small
     * gap, so neighbouring segments stay readable at 132px.
     * @param rows - priced bucket rows.
     * @param total - the sum of those rows.
     * @returns arcs with key, colour token, dash length and dash offset.
     */
    function donutArcs(rows, total) {
      const arcs = []
      if (!Array.isArray(rows) || !isFiniteNumber(total) || total <= 0) return arcs
      let consumed = 0
      for (const row of rows) {
        if (!isFiniteNumber(row.cost) || row.cost <= 0) continue
        const share = (row.cost / total) * 100
        arcs.push({ key: row.key, tone: row.tone, len: share, offset: 100 - consumed + 25 })
        consumed += share
      }
      if (arcs.length > 1) {
        for (const arc of arcs) {
          const cut = Math.min(0.5, arc.len / 4)
          arc.len -= cut * 2
          arc.offset -= cut
        }
      }
      return arcs
    }

    /** Bar width in percent, floored so a non-zero value stays visible. */
    function barWidth(value, max) {
      if (!isFiniteNumber(value) || value <= 0) return 0
      if (!isFiniteNumber(max) || max <= 0) return 0
      return Math.max(1.5, Math.min(100, (value / max) * 100))
    }

    /** Round a unit price for display: cents above 1, permille below. */
    function unitPrice(value) {
      if (!isFiniteNumber(value)) return '—'
      return value >= 1 ? String(Math.round(value * 100) / 100) : String(Math.round(value * 1000) / 1000)
    }

    /** A bilingual label object rendered in the active UI locale. */
    function pickLabel(value, t, fallback) {
      if (value === null || value === undefined) return fallback ?? ''
      if (typeof value !== 'object') return String(value)
      const zh = typeof value.zh === 'string' ? value.zh : null
      const en = typeof value.en === 'string' ? value.en : null
      if (zh === null && en === null) return fallback ?? ''
      const active = t('view.cost') === ZH['view.cost'] ? 'zh' : 'en'
      const picked = active === 'zh' ? zh : en
      return picked ?? zh ?? en ?? fallback ?? ''
    }

    /** Locale label of one price-table model. */
    function modelLabel(model, t) {
      return pickLabel(model.label, t, model.id)
    }

    /** The toolbar choice outlives a tab switch; a lost choice is a papercut, not a failure. */
    const SELECTION_KEY = 'dsh-cost-view:selection'

    function readSelection() {
      try {
        if (typeof localStorage === 'undefined') return null
        const raw = localStorage.getItem(SELECTION_KEY)
        if (raw === null) return null
        const parsed = JSON.parse(raw)
        if (parsed === null || typeof parsed !== 'object') return null
        return {
          modelId: typeof parsed.modelId === 'string' ? parsed.modelId : null,
          mode: typeof parsed.mode === 'string' && parsed.mode !== '' ? parsed.mode : 'auto',
          writeId: typeof parsed.writeId === 'string' ? parsed.writeId : null,
        }
      } catch (error) {
        return null
      }
    }

    function saveSelection(selection) {
      try {
        if (typeof localStorage === 'undefined') return
        localStorage.setItem(SELECTION_KEY, JSON.stringify(selection))
      } catch (error) {
        /* private mode or a full quota: forget the choice, never break the tab */
      }
    }
    const CSS = [
      '[data-dsh-cost-view]{display:block}',
      '.cv-root{--cv-miss:#8b93a1;--cv-read:#12a594;--cv-write:#8e4ec6;--cv-output:#e8833a;--cv-line:var(--dsw-alias-border-l2,#e3e6ea);--cv-line-soft:var(--dsw-alias-border-l1,#eef0f3);--cv-surface:var(--dsw-alias-bg-layer-1,#fff);--cv-sub:var(--dsw-alias-label-secondary,#646b76);--cv-dim:var(--dsw-alias-label-tertiary,#98a0ab);--cv-track:color-mix(in srgb,var(--dsw-alias-label-secondary,#8b93a1) 14%,transparent);display:flex;flex-direction:column;gap:12px;height:100%;min-height:0;overflow:auto;box-sizing:border-box;padding:16px 18px 28px;font-size:13px;line-height:1.5;color:var(--dsw-alias-label-primary,#1f2328)}',
      'body[data-ds-dark-theme] .cv-root{--cv-miss:#98a4b5;--cv-read:#2ec4b6;--cv-write:#b384e8;--cv-output:#ffa057}',
      '.cv-head{display:flex;align-items:flex-start;justify-content:space-between;gap:16px;flex-wrap:wrap}',
      '.cv-title{margin:0;font-size:16px;font-weight:600;line-height:1.3}',
      '.cv-sub{margin:3px 0 0;font-size:12px;color:var(--cv-dim);font-variant-numeric:tabular-nums;display:flex;flex-wrap:wrap;gap:2px 10px}',
      '.cv-sub b{font-weight:600;color:var(--cv-sub)}',
      '.cv-controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap}',
      '.cv-field{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--cv-sub);white-space:nowrap}',
      '.cv-select{appearance:auto;border:1px solid var(--cv-line);background:var(--dsw-alias-bg-layer-2,#f4f5f7);color:inherit;border-radius:7px;padding:3px 7px;font:inherit;font-size:12px;max-width:200px;cursor:pointer}',
      '.cv-select:hover{border-color:var(--dsw-alias-border-l3,#cfd4da)}',
      '.cv-button{border:1px solid var(--cv-line);background:var(--cv-surface);color:inherit;border-radius:7px;padding:3px 10px;font:inherit;font-size:12px;cursor:pointer;transition:background-color .15s ease,border-color .15s ease}',
      '.cv-button:hover{background:var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05));border-color:var(--dsw-alias-border-l3,#cfd4da)}',
      '.cv-chip{border:1px solid var(--cv-line);border-radius:999px;padding:2px 9px;font-size:11px;color:var(--cv-sub);font-variant-numeric:tabular-nums;background:var(--dsw-alias-bg-layer-2,#f4f5f7)}',
      '.cv-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(168px,1fr));gap:10px}',
      '.cv-kpi{border:1px solid var(--cv-line);background:var(--cv-surface);border-radius:11px;padding:12px 14px;display:flex;flex-direction:column;gap:1px;min-width:0}',
      '.cv-kpi-label{font-size:11px;font-weight:600;color:var(--cv-sub);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.cv-kpi-value{font-size:23px;font-weight:600;line-height:1.25;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.cv-kpi-sub{font-size:11px;color:var(--cv-dim);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}',
      '.cv-grid{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1fr);gap:12px;align-items:stretch}',
      '.cv-grid>.cv-card{display:flex;flex-direction:column}',
      '.cv-grid>.cv-card .cv-card-head{flex:none}',
      '.cv-grid>.cv-card .cv-rows{flex:1;justify-content:space-around}',
      '@media (max-width:900px){.cv-grid{grid-template-columns:minmax(0,1fr)}}',
      '.cv-card{border:1px solid var(--cv-line);background:var(--cv-surface);border-radius:12px;padding:14px 16px;box-sizing:border-box;min-width:0}',
      '.cv-card-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:10px;flex-wrap:wrap}',
      '.cv-card-title{font-size:12px;font-weight:600}',
      '.cv-card-hint{font-size:11px;color:var(--cv-dim);font-variant-numeric:tabular-nums}',
      '.cv-split{display:flex;align-items:center;gap:20px;flex-wrap:wrap}',
      '.cv-donut{position:relative;flex:none}',
      '.cv-donut svg{display:block}',
      '.cv-donut-track{stroke:var(--cv-track)}',
      '.cv-donut-seg{transition:opacity .15s ease}',
      '.cv-donut-center{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;pointer-events:none;text-align:center;padding:0 8px;box-sizing:border-box}',
      '.cv-donut-total{font-size:17px;font-weight:600;line-height:1.2;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}',
      '.cv-donut-cap{font-size:10.5px;color:var(--cv-dim);white-space:nowrap}',
      '.cv-table{flex:1 1 300px;min-width:0;width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}',
      '.cv-table th{font-size:11px;font-weight:500;color:var(--cv-dim);text-align:left;padding:0 0 6px;border-bottom:1px solid var(--cv-line-soft);white-space:nowrap}',
      '.cv-table td{padding:7px 0;border-bottom:1px solid var(--cv-line-soft);vertical-align:middle}',
      '.cv-table tr:last-child td{border-bottom:none}',
      '.cv-table tbody tr.row:hover td{background:color-mix(in srgb,var(--dsw-alias-interactive-bg-hover,rgba(0,0,0,.05)) 55%,transparent)}',
      '.cv-num{text-align:right;white-space:nowrap}',
      '.cv-table th.cv-num{text-align:right}',
      '.cv-swatch{display:inline-block;width:8px;height:8px;border-radius:2.5px;margin-right:7px;vertical-align:1px}',
      '.cv-cell-main{display:flex;align-items:center;min-width:0;white-space:nowrap}',
      '.cv-cell-sub{display:block;font-size:10.5px;color:var(--cv-dim);margin-top:1px;font-variant-numeric:tabular-nums}',
      '.cv-share{display:inline-flex;align-items:center;gap:8px;justify-content:flex-end;min-width:84px}',
      '.cv-track{width:54px;height:5px;border-radius:3px;background:var(--cv-track);overflow:hidden;flex:none}',
      '.cv-fill{height:100%;border-radius:3px}',
      '.cv-pct{width:38px;text-align:right;color:var(--cv-sub);font-size:11.5px}',
      '.cv-rows{display:flex;flex-direction:column;gap:11px}',
      '.cv-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:3px 12px;align-items:baseline}',
      '.cv-row-name{font-size:12px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;display:flex;align-items:baseline;gap:6px;min-width:0}',
      '.cv-row-tier{font-size:10.5px;font-weight:400;color:var(--cv-dim);flex:none}',
      '.cv-row-tag{font-size:9.5px;font-weight:600;letter-spacing:.02em;color:var(--cv-sub);border:1px solid var(--cv-line);border-radius:4px;padding:0 4px;flex:none}',
      '.cv-row-cost{font-size:12.5px;font-weight:600;text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}',
      '.cv-row-ratio{font-size:11px;color:var(--cv-dim);text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}',
      '.cv-row-bar{grid-column:1/-1;height:5px;border-radius:3px;background:var(--cv-track);overflow:hidden;margin-top:2px}',
      '.cv-row-fill{height:100%;border-radius:3px;background:var(--cv-read);opacity:.55}',
      '.cv-row-on .cv-row-fill{opacity:1}',
      '.cv-row-on .cv-row-name{font-weight:600}',
      '.cv-price-table{flex:none;width:100%;table-layout:fixed}',
      '.cv-price-table th:nth-child(1){width:24%}',
      '.cv-price-table th:nth-child(2){width:10%}',
      '.cv-price-table th:nth-child(3){width:16%}',
      '.cv-price-table th:nth-child(4){width:16%}',
      '.cv-price-table th:nth-child(5){width:16%}',
      '.cv-price-table th:nth-child(6){width:10%}',
      '.cv-price-table th:nth-child(7){width:8%}',
      '.cv-price-table td{padding:7px 0;font-size:12px}',
      '.cv-price-table tr{cursor:default}',
      '.cv-price-row-on td{background:color-mix(in srgb,var(--dsw-alias-label-primary,#1f2328) 5%,transparent)}',
      '.cv-price-row-on td:first-child{font-weight:600}',
      '.cv-cell-sub-cell{color:var(--cv-dim);font-size:11.5px}',
      '.cv-notes{display:flex;flex-direction:column;gap:3px;padding:2px 2px 0}',
      '.cv-note{font-size:11.5px;color:var(--cv-sub)}',
      '.cv-foot{display:flex;flex-wrap:wrap;align-items:center;gap:4px 12px;font-size:11px;color:var(--cv-dim);font-variant-numeric:tabular-nums}',
      '.cv-foot-sep{opacity:.5}',
      '.cv-empty{padding:28px 4px;color:var(--cv-sub);text-align:center}',
      '.cv-error{display:flex;flex-direction:column;align-items:flex-start;gap:8px;max-width:720px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 28%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#d92d20) 7%,transparent);border-radius:12px;padding:14px 16px}',
      '.cv-error-title{font-size:12px;font-weight:600;color:var(--dsw-alias-state-error-primary,#d92d20)}',
      '.cv-error-msg{margin:0;font-family:var(--ds-font-family-code,ui-monospace,SFMono-Regular,Menlo,monospace);font-size:11.5px;color:var(--cv-sub);background:var(--cv-surface);border:1px solid var(--cv-line-soft);border-radius:6px;padding:5px 8px;max-width:100%;overflow-wrap:anywhere}',
      '.cv-skeleton{display:flex;flex-direction:column;gap:10px}',
      '.cv-skel{border-radius:8px;background:var(--dsw-alias-bg-skeleton,#eceef1);height:16px;animation:cv-pulse 1.4s ease-in-out infinite}',
      '.cv-skel:nth-child(2){width:72%}',
      '.cv-skel:nth-child(3){width:48%}',
      '@keyframes cv-pulse{0%,100%{opacity:.55}50%{opacity:1}}',
      '@media (prefers-reduced-motion:reduce){.cv-skel{animation:none}}',
    ].join('\n')

    function ensureStyles() {
      const existing = document.querySelector('style[' + STYLE_ATTR + ']')
      if (existing !== null) return existing
      const element = document.createElement('style')
      element.setAttribute(STYLE_ATTR, '')
      element.textContent = CSS
      document.head.appendChild(element)
      return element
    }

    function Kpi(props) {
      return h('div', { className: 'cv-kpi' },
        h('div', { className: 'cv-kpi-label' }, props.label),
        h('div', { className: 'cv-kpi-value' }, props.value),
        props.sub === null || props.sub === undefined ? null : h('div', { className: 'cv-kpi-sub' }, props.sub),
      )
    }

    function Donut(props) {
      const size = props.size
      const arcs = props.arcs
      const children = []
      if (arcs.length === 0) {
        children.push(h('circle', {
          key: 'track',
          className: 'cv-donut-track',
          cx: 21,
          cy: 21,
          r: 15.9155,
          fill: 'none',
          strokeWidth: 4,
        }))
      } else {
        for (const arc of arcs) {
          children.push(h('circle', {
            key: arc.key,
            className: 'cv-donut-seg',
            cx: 21,
            cy: 21,
            r: 15.9155,
            fill: 'none',
            strokeWidth: 4,
            stroke: 'var(--' + arc.tone + ')',
            strokeDasharray: arc.len + ' ' + (100 - arc.len),
            strokeDashoffset: arc.offset,
          }))
        }
      }
      return h('div', { className: 'cv-donut', style: { width: size + 'px', height: size + 'px' } },
        h('svg', { viewBox: '0 0 42 42', width: size, height: size, 'aria-hidden': 'true' }, children),
        h('div', { className: 'cv-donut-center' },
          h('span', { className: 'cv-donut-total' }, props.total),
          props.caption === undefined ? null : h('span', { className: 'cv-donut-cap' }, props.caption),
        ),
      )
    }

    function Breakdown(props) {
      const t = props.t
      const cost = props.cost
      const rows = cost.rows
      const arcs = donutArcs(rows, cost.total)
      const body = rows.map((row) => {
        const share = cost.total !== null && cost.total > 0 && row.cost !== null ? row.cost / cost.total : 0
        return h('tr', { key: row.key, className: 'row' },
          h('td', null,
            h('div', { className: 'cv-cell-main' },
              h('i', { className: 'cv-swatch', style: { background: 'var(--' + row.tone + ')' } }),
              t(row.label),
            ),
          ),
          h('td', { className: 'cv-num' },
            h('div', null, tokenCount(row.tokens)),
            h('div', { className: 'cv-cell-sub' }, row.price === null ? '—' : row.price + ' /M'),
          ),
          h('td', { className: 'cv-num' }, money(row.cost)),
          h('td', { className: 'cv-num' },
            h('div', { className: 'cv-share' },
              h('div', { className: 'cv-track' },
                h('div', { className: 'cv-fill', style: { width: barWidth(share, 1) + '%', background: 'var(--' + row.tone + ')' } }),
              ),
              h('span', { className: 'cv-pct' }, percent(share)),
            ),
          ),
        )
      })
      return h('section', { className: 'cv-card' },
        h('div', { className: 'cv-card-head' },
          h('span', { className: 'cv-card-title' }, t('breakdown.title')),
          h('span', { className: 'cv-card-hint' }, props.hint),
        ),
        h('div', { className: 'cv-split' },
          h(Donut, { size: 148, arcs: arcs, total: money(cost.total), caption: t('breakdown.totalCap') }),
          h('table', { className: 'cv-table' },
            h('thead', null, h('tr', null,
              h('th', null, t('breakdown.bucket')),
              h('th', { className: 'cv-num' }, t('breakdown.tokens')),
              h('th', { className: 'cv-num' }, t('breakdown.cost')),
              h('th', { className: 'cv-num' }, t('breakdown.share')),
            )),
            h('tbody', null, body),
          ),
        ),
      )
    }

    function Compare(props) {
      const t = props.t
      const rows = props.rows
      let cheapest = null
      let max = 0
      for (const row of rows) {
        if (row.total === null || !isFiniteNumber(row.total)) continue
        if (cheapest === null || row.total < cheapest) cheapest = row.total
        if (row.total > max) max = row.total
      }
      const items = rows.map((row) => {
        const ratio = row.total !== null && cheapest !== null && cheapest > 0 ? row.total / cheapest : null
        const width = row.total === null ? 0 : barWidth(row.total, max)
        const baseline = ratio !== null && Math.abs(ratio - 1) < 0.05
        return h('div', { key: row.id, className: 'cv-row' + (row.selected ? ' cv-row-on' : '') },
          h('div', { className: 'cv-row-name' },
            h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, row.label),
            row.tierLabel === null ? null : h('span', { className: 'cv-row-tier' }, row.tierLabel),
            baseline ? h('span', { className: 'cv-row-tag' }, t('compare.cheapest')) : null,
          ),
          h('div', { className: 'cv-row-cost' }, money(row.total)),
          h('div', { className: 'cv-row-ratio' }, ratio === null ? '—' : ratio.toFixed(1) + '×'),
          h('div', { className: 'cv-row-bar' },
            h('div', { className: 'cv-row-fill', style: { width: width + '%' } }),
          ),
        )
      })
      return h('section', { className: 'cv-card' },
        h('div', { className: 'cv-card-head' },
          h('span', { className: 'cv-card-title' }, t('compare.title')),
          h('span', { className: 'cv-card-hint' }, t('compare.hint')),
        ),
        h('div', { className: 'cv-rows' }, items),
      )
    }

    /** One row per model and tier, so the multiples in the panel above stay checkable. */
    function PriceTable(props) {
      const t = props.t
      const rows = []
      for (const model of props.models) {
        const tiers = Array.isArray(model.tiers) ? model.tiers : []
        const writes = Array.isArray(model.writeTiers) ? model.writeTiers : []
        for (const tier of tiers) {
          const prices = tier.prices ?? {}
          const tierLabel = pickLabel(tier.label, t, tier.id)
          const discount = isFiniteNumber(prices.input) && isFiniteNumber(prices.cacheRead) && prices.cacheRead > 0
            ? Math.round(prices.input / prices.cacheRead)
            : null
          const writeText = writes.length > 0
            ? writes.map((entry) => unitPrice(entry.cacheWrite)).join(' / ')
            : unitPrice(prices.cacheWrite)
          rows.push(h('tr', {
            key: model.id + ':' + tier.id,
            className: 'cv-price-row' + (model.id === props.selectedId && tier.id === props.selectedTierId ? ' cv-price-row-on' : ''),
          },
            h('td', null, h('div', { className: 'cv-cell-main' }, modelLabel(model, t))),
            h('td', { className: 'cv-cell-sub-cell' }, tierLabel),
            h('td', { className: 'cv-num' }, unitPrice(prices.input)),
            h('td', { className: 'cv-num' }, unitPrice(prices.cacheRead)),
            h('td', { className: 'cv-num' }, writeText),
            h('td', { className: 'cv-num' }, unitPrice(prices.output)),
            h('td', { className: 'cv-num' }, discount === null ? '—' : discount + '×'),
          ))
        }
      }
      return h('section', { className: 'cv-card' },
        h('div', { className: 'cv-card-head' },
          h('span', { className: 'cv-card-title' }, t('price.title')),
          h('span', { className: 'cv-card-hint' }, t('price.hint')),
        ),
        h('table', { className: 'cv-table cv-price-table' },
          h('thead', null, h('tr', null,
            h('th', null, t('price.model')),
            h('th', null, t('price.tier')),
            h('th', { className: 'cv-num' }, t('price.miss')),
            h('th', { className: 'cv-num' }, t('price.hit')),
            h('th', { className: 'cv-num' }, t('price.write')),
            h('th', { className: 'cv-num' }, t('price.output')),
            h('th', { className: 'cv-num' }, t('price.discount')),
          )),
          h('tbody', null, rows),
        ),
      )
    }
    function CostView(props) {
      const t = props.t
      // The conversation View base props carry useProjection; the condition is
      // stable for the life of one mount, so the hook order cannot change.
      const useProjection = props.useProjection
      const usage = typeof useProjection === 'function' ? useProjection('tokenUsage') : undefined
      const sessionStats = typeof useProjection === 'function' ? useProjection('sessionStats') : undefined

      const storedSelection = readSelection()
      const [table, setTable] = React.useState({ status: 'loading', prices: null, error: null })
      const [modelId, setModelId] = React.useState(storedSelection === null ? null : storedSelection.modelId)
      const [mode, setMode] = React.useState(storedSelection === null ? 'auto' : storedSelection.mode)
      const [writeId, setWriteId] = React.useState(storedSelection === null ? null : storedSelection.writeId)
      const [reloadKey, setReloadKey] = React.useState(0)

      React.useEffect(() => {
        let cancelled = false
        setTable((previous) => ({ status: previous.prices === null ? 'loading' : 'refreshing', prices: previous.prices, error: null }))
        fetch(PRICES_URL, { cache: 'no-store' })
          .then((response) => response.json())
          .then((payload) => {
            if (cancelled) return
            if (payload === null || typeof payload !== 'object' || payload.ok !== true) {
              throw new Error(payload !== null && typeof payload === 'object' && typeof payload.message === 'string' ? payload.message : 'price table unavailable')
            }
            setTable({ status: 'ready', prices: payload.prices, error: null })
          })
          .catch((error) => {
            if (cancelled) return
            setTable({ status: 'error', prices: null, error: error instanceof Error ? error.message : String(error) })
          })
        return () => { cancelled = true }
      }, [reloadKey])

      const prices = table.prices
      const models = prices !== null && prices !== undefined && Array.isArray(prices.models) ? prices.models : []
      const selected = models.find((model) => model.id === modelId) ?? models.find((model) => model.id === prices.defaultModel) ?? models[0] ?? null
      const tiers = selected !== null && Array.isArray(selected.tiers) ? selected.tiers : []
      const effectiveMode = mode === 'auto' || tiers.some((tier) => tier.id === mode) ? mode : 'auto'
      const now = Date.now()
      const resolved = selected === null ? null : resolvePrices(selected, effectiveMode, writeId, now)
      const cost = usage === undefined || resolved === null ? null : computeCost(usage, resolved.prices)
      const hit = hitRate(usage)
      const prompt = promptTokens(usage)
      const steps = sessionStats !== undefined && isFiniteNumber(sessionStats.steps) ? sessionStats.steps : null
      const turns = sessionStats !== undefined && isFiniteNumber(sessionStats.turns) ? sessionStats.turns : null
      const writeTiers = selected !== null && Array.isArray(selected.writeTiers) ? selected.writeTiers : []

      const compareRows = models.map((model) => {
        const own = resolvePrices(model, effectiveMode, writeId, now)
        const priced = own === null || usage === undefined ? null : computeCost(usage, own.prices)
        const label = modelLabel(model, t)
        const tierLabel = own === null ? null : pickLabel(own.tier.label, t, own.tier.id)
        return {
          id: model.id,
          label: label,
          tierLabel: tierLabel,
          total: priced === null ? null : priced.total,
          selected: selected !== null && model.id === selected.id,
        }
      })

      const children = []

      if (table.status === 'loading') {
        children.push(h('div', { key: 'loading', className: 'cv-root' },
          h('div', { className: 'cv-skeleton' },
            h('div', { className: 'cv-skel' }),
            h('div', { className: 'cv-skel' }),
            h('div', { className: 'cv-skel' }),
          ),
        ))
        return children[0]
      }
      if (table.status === 'error') {
        return h('div', { className: 'cv-root' },
          h('div', { className: 'cv-error' },
            h('div', { className: 'cv-error-title' }, t('state.error')),
            h('pre', { className: 'cv-error-msg' }, table.error),
            h('button', { type: 'button', className: 'cv-button', onClick: () => { setReloadKey((value) => value + 1) } }, t('state.retry')),
          ),
        )
      }

      const meta = []
      if (turns !== null) meta.push(h('span', { key: 'turns' }, h('b', null, turns), ' ' + t('card.turns')))
      if (steps !== null) meta.push(h('span', { key: 'steps' }, h('b', null, steps), ' ' + t('card.steps')))
      if (hit !== null) meta.push(h('span', { key: 'hit' }, h('b', null, percent(hit)), ' ' + t('card.hit')))

      children.push(h('header', { key: 'head', className: 'cv-head' },
        h('div', null,
          h('h2', { className: 'cv-title' }, t('view.cost')),
          h('div', { className: 'cv-sub' }, meta),
        ),
        h('div', { className: 'cv-controls' },
          h('label', { className: 'cv-field' },
            h('span', null, t('bar.model')),
            h('select', {
              className: 'cv-select',
              value: selected === null ? '' : selected.id,
              onChange: (event) => {
                const value = event.target.value
                setModelId(value)
                setMode('auto')
                setWriteId(null)
                saveSelection({ modelId: value, mode: 'auto', writeId: null })
              },
            }, models.map((model) => h('option', {
              key: model.id,
              value: model.id,
            }, modelLabel(model, t)))),
          ),
          tiers.length > 1 || (selected !== null && selected.peak !== undefined)
            ? h('label', { key: 'tier', className: 'cv-field' },
                h('span', null, t('bar.tier')),
                h('select', {
                  className: 'cv-select',
                  value: effectiveMode,
                  onChange: (event) => {
                    const value = event.target.value
                    setMode(value)
                    saveSelection({ modelId: selected === null ? null : selected.id, mode: value, writeId: writeId })
                  },
                },
                  [h('option', { key: '__auto', value: 'auto' }, t('bar.auto'))].concat(
                    tiers.map((tier) => h('option', { key: tier.id, value: tier.id },
                      pickLabel(tier.label, t, tier.id))),
                  ),
                ),
              )
            : null,
          writeTiers.length > 0
            ? h('label', { key: 'write', className: 'cv-field' },
                h('span', null, t('bar.ttl')),
                h('select', {
                  className: 'cv-select',
                  value: resolved !== null && resolved.writeId !== null ? resolved.writeId : '',
                  onChange: (event) => {
                    const value = event.target.value
                    setWriteId(value)
                    saveSelection({ modelId: selected === null ? null : selected.id, mode: effectiveMode, writeId: value })
                  },
                }, writeTiers.map((tier) => h('option', { key: tier.id, value: tier.id },
                  pickLabel(tier.label, t, tier.id)))),
              )
            : null,
          h('span', { key: 'version', className: 'cv-chip' }, String(prices.version ?? '')),
          h('button', {
            key: 'reload',
            type: 'button',
            className: 'cv-button',
            onClick: () => { setReloadKey((value) => value + 1) },
          }, t('bar.refresh')),
        ),
      ))

      if (usage === undefined || cost === null) {
        children.push(h('div', { key: 'empty', className: 'cv-empty' }, t('state.empty')))
      } else {
        const perStep = steps !== null && steps > 0 && cost.total !== null ? cost.total / steps : null
        const perTurn = turns !== null && turns > 0 && cost.total !== null ? cost.total / turns : null
        children.push(h('div', { key: 'kpis', className: 'cv-kpis' },
          h(Kpi, {
            label: t('card.total'),
            value: money(cost.total),
            sub: prompt === null ? null : tokenCount(prompt) + ' ' + t('unit.prompt'),
          }),
          h(Kpi, {
            label: t('card.step'),
            value: money(perStep),
            sub: steps === null ? null : steps + ' ' + t('card.steps'),
          }),
          h(Kpi, {
            label: t('card.turn'),
            value: money(perTurn),
            sub: turns === null ? null : turns + ' ' + t('card.turns'),
          }),
          h(Kpi, {
            label: t('card.hit'),
            value: percent(hit),
            sub: prompt === null ? null : tokenCount(usage.cacheReadTokens ?? 0) + ' / ' + tokenCount(prompt),
          }),
        ))
        children.push(h('div', { key: 'grid', className: 'cv-grid' },
          h(Breakdown, {
            t: t,
            cost: cost,
            hint: money(cost.total) + ' · ' + tokenCount(prompt) + ' ' + t('unit.tokens'),
          }),
          h(Compare, { t: t, rows: compareRows }),
        ))
        children.push(h(PriceTable, {
          key: 'prices',
          t: t,
          models: models,
          selectedId: selected === null ? null : selected.id,
          selectedTierId: resolved === null || resolved.tier === null || resolved.tier === undefined ? null : resolved.tier.id,
        }))
        children.push(h('div', { key: 'notes', className: 'cv-notes' },
          h('div', { className: 'cv-note' }, t('note.write')),
          selected !== null && selected.peak !== undefined ? h('div', { className: 'cv-note' }, t('note.peak')) : null,
        ))
      }

      const footer = [
        h('span', { key: 'src' }, t('footer.source') + ' ' + String(prices.version ?? '') + ' · ' + t('unit.million')),
      ]
      if (steps !== null && steps > 0 && cost !== null && cost.total !== null && cost.total > 0) {
        footer.push(h('span', { key: 'sep', className: 'cv-foot-sep' }, '·'))
        footer.push(h('span', { key: 'yuan' }, t('footer.yuan') + ' ' + Math.round(steps / cost.total) + ' ' + t('card.steps')))
      }
      if (typeof prices.source === 'string') {
        footer.push(h('span', { key: 'sep2', className: 'cv-foot-sep' }, '·'))
        footer.push(h('span', { key: 'link' }, prices.source))
      }
      children.push(h('footer', { key: 'footer', className: 'cv-foot' }, footer))

      return h('div', { className: 'cv-root' }, children)
    }

    function apply(ctx) {
      ctx.effect(() => {
        const element = ensureStyles()
        return () => { element.remove() }
      })
      ctx.effect(() => ctx.locale.register(NS, 'zh', ZH), 'cost-view:zh')
      ctx.effect(() => ctx.locale.register(NS, 'en', EN), 'cost-view:en')
      const t = ctx.locale.bind(NS)
      ctx.slots.inject('conversation.view', () => ctx.slots.register({
        name: 'conversation.view',
        id: VIEW_ID,
        order: 50,
        locale: NS,
        label: () => t('view.cost'),
      }, CostView))
    }

    exports.apply = apply
    exports.inject = ['slots', 'locale']
    exports.__internals = {
      BUCKETS: BUCKETS,
      money: money,
      tokenCount: tokenCount,
      percent: percent,
      promptTokens: promptTokens,
      peakNow: peakNow,
      resolveTier: resolveTier,
      resolvePrices: resolvePrices,
      computeCost: computeCost,
      hitRate: hitRate,
      donutArcs: donutArcs,
      barWidth: barWidth,
      unitPrice: unitPrice,
      pickLabel: pickLabel,
      modelLabel: modelLabel,
      readSelection: readSelection,
      saveSelection: saveSelection,
    }

    return module.exports
  },
})
