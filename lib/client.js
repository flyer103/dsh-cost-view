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
 * The insight cards below the bill need per-step timestamps, which no projection
 * exposes; they read the host's compact ledger (GET /cost-view/api/ledger) and
 * price that same ledger with the selected table. Tokens therefore stay the
 * provider's numbers, and money stays this view's job.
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
    const LEDGER_URL = '/cost-view/api/ledger'
    const LEDGER_TTLS = Object.freeze([
      { id: '5', minutes: 5 },
      { id: '15', minutes: 15 },
      { id: '60', minutes: 60 },
      { id: 'never', minutes: null },
    ])
    const GAP_BUCKETS = Object.freeze([
      { id: 'lt30s', label: 'pause.lt30s', max: 30 },
      { id: 'to5m', label: 'pause.to5m', max: 300 },
      { id: 'to30m', label: 'pause.to30m', max: 1800 },
      { id: 'over30m', label: 'pause.over30m', max: Infinity },
    ])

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
      'compare.crossAbove': '命中率 > {rate} 时更便宜',
      'compare.crossBelow': '命中率 < {rate} 时更便宜',
      'compare.neverCheaper': '任意命中率下都更贵',
      'compare.noteHint': '注记只移动未命中与命中的比例，token 总量不变。',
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
      'price.effective': '有效输入',
      'mixed.title': '混合模型',
      'mixed.hint': '逐跳按各自模型计价 · {switches} 次切换',
      'mixed.delta': '逐跳计价 {total}；按当前单表是 {flat}（差额 {delta}）',
      'mixed.unknown': '未入表',
      'note.write': '未上报缓存写入 token 的 provider 会显示 0（DeepSeek 把写入并入未命中输入）。',
      'note.peak': '高峰按周一至周五 09:00–12:00、14:00–18:00（Asia/Shanghai）判断，法定节假日未建模。',
      'footer.source': '价目版本',
      'footer.yuan': '每 ¥1 约',
      'unit.million': '百万 token',
      'unit.tokens': 'token',
      'unit.prompt': '提示词',
      'unit.out': '输出',
      'insight.title': '缓存浪费',
      'insight.hint': '同一份轨迹，只问哪些 token 本来是命中',
      'insight.regret': '可避免的重建',
      'insight.share': '占账单',
      'insight.reason': '归因',
      'insight.pause': 'TTL 停顿',
      'pause.cardTitle': '间隔账本',
      'pause.count': '步数',
      'pause.cardHint': '钱落在哪个间隔，以及 TTL 会为它收多少',
      'pause.tableNote': '表按间隔统计全部可避免的重建；上面的 TTL 只决定其中多长的间隔算「停顿」。',
      'insight.break': '前缀变化',
      'insight.cold': '冷启动',
      'insight.ceiling': '即使每次未命中都命中',
      'pause.ttl': '假设 TTL',
      'pause.never': '不过期',
      'pause.gap': '间隔',
      'pause.wall': '累计',
      'pause.rebuild': '重建 token',
      'pause.cost': '重建代价',
      'pause.summary': '在 {ttl} 下，{count} 次停顿本可避免 {cost}（账单的 {share}）',
      'pause.lt30s': '不到 30 秒',
      'pause.to5m': '30 秒 – 5 分钟',
      'pause.to30m': '5 – 30 分钟',
      'pause.over30m': '超过 30 分钟',
      'leaks.title': '最贵的几次未命中',
      'leaks.hint': '按可避免的重建排序',
      'leaks.step': '步',
      'leaks.time': '时间',
      'leaks.miss': '未命中',
      'leaks.cost': '代价',
      'profile.title': '效率画像',
      'profile.hint': '同一工作量下可比的那几个参数',
      'profile.first': '首步前缀',
      'profile.growth': '每步增长',
      'profile.alpha': '上下文指数 α',
      'profile.tools': '工具 schema',
      'profile.chars': '工具输出 / 步',
      'profile.calls': '调用 / 步',
      'profile.retries': '重试 / 步',
      'profile.compact': '压缩',
      'ledger.loading': '读取会话日志…',
      'ledger.unavailable': '读不到会话日志：洞察不可用，四桶账单不受影响。',
      'reason.pause': '停顿',
      'reason.break': '前缀',
      'reason.cold': '冷启动',
      'whatif.title': '反事实实验台',
      'whatif.hint': '同一条轨迹，换假设重算',
      'whatif.model': '价目',
      'whatif.ttl': '假设 TTL',
      'whatif.cap': '上下文上限',
      'whatif.capPlaceholder': '不设上限',
      'whatif.capUnit': 'token',
      'whatif.recorded': '实测',
      'whatif.scenario': '假设',
      'whatif.delta': '差',
      'whatif.bill': '总账单',
      'whatif.step': '每步',
      'whatif.turn': '每轮',
      'whatif.regret': '可避免重建',
      'whatif.pause': '停顿损失',
      'whatif.export': '导出报告',
      'whatif.note': '上限把每步提示词截到该 token 数，按该步原命中比拆桶：这是账单下限，不是行为预测。TTL 只对落在两档之间的间隔计增减。',
      'score.title': '效率记分卡',
      'score.hint': '同样的活，一份要多少钱',
      'score.perStep': '每步',
      'score.perTurn': '每轮',
      'score.stepsPerTurn': '步 / 轮',
      'score.prompt': '每步上下文',
      'score.missConc': '未命中集中度',
      'score.churn': '前缀中断',
      'score.pauseShare': '停顿占浪费',
      'score.outputShare': '输出占账单',
      'score.perHundred': '每 100 步',
      'score.taskTitle': '每交付一个任务',
      'score.turns': '轮 / 任务',
      'score.success': '成功率',
      'score.taskNote': '按当前价目表的每轮成本 × 轮数 ÷ 成功率；失败重跑的成本已含在成功率里。',
      'time.hour': '小时',
      'time.min': '分钟',
      'time.sec': '秒',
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
      'compare.crossAbove': 'cheaper above {rate} hit',
      'compare.crossBelow': 'cheaper below {rate} hit',
      'compare.neverCheaper': 'dearer at any hit rate',
      'compare.noteHint': 'Notes move only the miss/hit split; the token counts stay fixed.',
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
      'price.effective': 'effective input',
      'mixed.title': 'Mixed models',
      'mixed.hint': 'priced per step by its own model · {switches} switches',
      'mixed.delta': 'per-step {total}; one table says {flat} (gap {delta})',
      'mixed.unknown': 'not priced',
      'note.write': 'Providers that do not report cache-write tokens show 0 here (DeepSeek bills writes as input misses).',
      'note.peak': 'Peak hours are Monday to Friday 09:00–12:00 and 14:00–18:00 Asia/Shanghai; public holidays are not modeled.',
      'footer.source': 'Price table',
      'footer.yuan': 'per ¥1 ≈',
      'unit.million': 'per million tokens',
      'unit.tokens': 'tokens',
      'unit.prompt': 'prompt',
      'unit.out': 'out',
      'insight.title': 'Cache waste',
      'insight.hint': 'The same trajectory, asking which misses were avoidable',
      'insight.regret': 'Avoidable rebuilds',
      'insight.share': 'of the bill',
      'insight.reason': 'Cause',
      'insight.pause': 'TTL pause',
      'pause.cardTitle': 'Gap ledger',
      'pause.count': 'Steps',
      'pause.cardHint': 'Which gap band carries the rebuild cost, and what a TTL would charge',
      'pause.tableNote': 'Rows count every avoidable rebuild by gap length; the TTL above only decides which gaps count as a pause.',
      'insight.break': 'Prefix change',
      'insight.cold': 'Cold start',
      'insight.ceiling': 'If every miss had hit',
      'pause.ttl': 'Assume TTL',
      'pause.never': 'Never',
      'pause.gap': 'Gap',
      'pause.wall': 'Wall time',
      'pause.rebuild': 'Rebuilt',
      'pause.cost': 'Cost',
      'pause.summary': 'At {ttl}, {count} pauses were avoidable for {cost} ({share} of the bill)',
      'pause.lt30s': 'under 30 s',
      'pause.to5m': '30 s – 5 min',
      'pause.to30m': '5 – 30 min',
      'pause.over30m': 'over 30 min',
      'leaks.title': 'The priciest misses',
      'leaks.hint': 'Ordered by avoidable rebuild',
      'leaks.step': 'Step',
      'leaks.time': 'Time',
      'leaks.miss': 'Miss',
      'leaks.cost': 'Cost',
      'profile.title': 'Efficiency profile',
      'profile.hint': 'The comparable parameters for one workload',
      'profile.first': 'First prompt',
      'profile.growth': 'Growth / step',
      'profile.alpha': 'Context exponent α',
      'profile.tools': 'Tool schema',
      'profile.chars': 'Tool output / step',
      'profile.calls': 'Calls / step',
      'profile.retries': 'Retries / step',
      'profile.compact': 'Compactions',
      'ledger.loading': 'Reading the session log…',
      'ledger.unavailable': 'The session log is unreadable: insights are off, the bill is unaffected.',
      'reason.pause': 'pause',
      'reason.break': 'prefix',
      'reason.cold': 'cold start',
      'whatif.title': 'What-if lab',
      'whatif.hint': 'One trajectory, other assumptions',
      'whatif.model': 'Price table',
      'whatif.ttl': 'Assume TTL',
      'whatif.cap': 'Context cap',
      'whatif.capPlaceholder': 'no cap',
      'whatif.capUnit': 'tokens',
      'whatif.recorded': 'Recorded',
      'whatif.scenario': 'Scenario',
      'whatif.delta': 'Δ',
      'whatif.bill': 'Bill',
      'whatif.step': 'Per step',
      'whatif.turn': 'Per turn',
      'whatif.regret': 'Avoidable rebuilds',
      'whatif.pause': 'Pause loss',
      'whatif.export': 'Export report',
      'whatif.note': 'The cap truncates each step\u2019s prompt to that many tokens and splits it by that step\u2019s own hit ratio: a billing floor, not a behaviour forecast. A TTL change only moves the gaps between the two lifetimes.',
      'score.title': 'Scorecard',
      'score.hint': 'What one unit of work costs',
      'score.perStep': 'Per step',
      'score.perTurn': 'Per turn',
      'score.stepsPerTurn': 'Steps / turn',
      'score.prompt': 'Context / step',
      'score.missConc': 'Miss concentration',
      'score.churn': 'Prefix breaks',
      'score.pauseShare': 'Pause share of waste',
      'score.outputShare': 'Output share of bill',
      'score.perHundred': 'per 100 steps',
      'score.taskTitle': 'Per delivered task',
      'score.turns': 'Turns / task',
      'score.success': 'Success rate',
      'score.taskNote': 'Current per-turn cost × turns ÷ success rate; retries of failed tasks are already inside the success rate.',
      'time.hour': 'h',
      'time.min': 'min',
      'time.sec': 's',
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
      return { tier: tier, prices: prices, writeId: resolvedWriteId, writeTier: chosen ?? null }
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

    /**
     * Blend the miss and hit prices by the share of the prompt that hit.
     *
     * The list input price is what you pay at 0% hit; this is what you pay at
     * the session's own hit rate. Two tables compared on this number answer
     * "what does a prompt token actually cost me", not "what is the sticker".
     * @param prices - four unit prices, ¥ per million tokens.
     * @param hit - cache-hit rate in [0, 1], or null.
     * @returns ¥ per million prompt tokens, or null without both prices.
     */
    function effectiveInputPrice(prices, hit) {
      if (prices === null || prices === undefined) return null
      if (!isFiniteNumber(prices.input) || !isFiniteNumber(prices.cacheRead)) return null
      const rate = isFiniteNumber(hit) ? Math.min(1, Math.max(0, hit)) : 0
      return prices.input * (1 - rate) + prices.cacheRead * rate
    }

    /**
     * The hit rate at which two tables cost the same for one usage.
     *
     * The prompt count is held fixed and only its split between miss and hit
     * moves, so the answer reads as "B overtakes A once the hit rate passes X".
     * Returns null when the two lines never cross inside (0, 1) — same
     * discount, same slope, or a crossing outside the feasible range.
     * @param usage - the tokenUsage projection.
     * @param pricesA - the row being compared.
     * @param pricesB - the baseline it is compared against.
     * @returns { rate, aCheaperAbove } or null.
     */
    function breakEvenHitRate(usage, pricesA, pricesB) {
      if (usage === null || usage === undefined) return null
      if (pricesA === null || pricesA === undefined || pricesB === null || pricesB === undefined) return null
      for (const key of ['input', 'cacheRead', 'output']) {
        if (!isFiniteNumber(pricesA[key]) || !isFiniteNumber(pricesB[key])) return null
      }
      const prompt = promptTokens(usage)
      if (prompt === null || prompt <= 0) return null
      const out = isFiniteNumber(usage.outputTokens) ? usage.outputTokens : 0
      const dIn = pricesA.input - pricesB.input
      const dHit = pricesA.cacheRead - pricesB.cacheRead
      const dOut = pricesA.output - pricesB.output
      const atZero = prompt * dIn + out * dOut
      const atOne = prompt * dHit + out * dOut
      if (atZero === 0 && atOne === 0) return null
      if (atZero * atOne > 0) return null
      const denominator = atOne - atZero
      if (denominator === 0) return null
      const rate = -atZero / denominator
      if (!(rate > 0 && rate < 1)) return null
      return { rate: rate, aCheaperAbove: atOne < 0 }
    }

    /** Relative token fertility of one model; 1 when the table says nothing. */
    function tokenScaleOf(model) {
      if (model === null || model === undefined) return 1
      return isFiniteNumber(model.tokensPerText) && model.tokensPerText > 0 ? model.tokensPerText : 1
    }

    /** Scale a usage object by a tokenizer multiplier; identity when 1. */
    function scaleUsage(usage, scale) {
      if (usage === null || typeof usage !== 'object' || scale === 1) return usage
      return {
        uncachedInputTokens: (usage.uncachedInputTokens ?? 0) * scale,
        cacheReadTokens: (usage.cacheReadTokens ?? 0) * scale,
        cacheWriteTokens: (usage.cacheWriteTokens ?? 0) * scale,
        outputTokens: (usage.outputTokens ?? 0) * scale,
      }
    }

    /** Arithmetic mean of a numeric list; null when nothing usable is left. */
    function mean(values) {
      var total = 0
      var count = 0
      for (var index = 0; index < values.length; index += 1) {
        if (!isFiniteNumber(values[index])) continue
        total += values[index]
        count += 1
      }
      return count === 0 ? null : total / count
    }

    /** Median of a numeric list; null when nothing usable is left. */
    function median(values) {
      var usable = []
      for (var index = 0; index < values.length; index += 1) {
        if (isFiniteNumber(values[index])) usable.push(values[index])
      }
      if (usable.length === 0) return null
      usable.sort(function (a, b) { return a - b })
      var middle = Math.floor(usable.length / 2)
      return usable.length % 2 === 1 ? usable[middle] : (usable[middle - 1] + usable[middle]) / 2
    }

    /** Sum of one step's prompt across the three input buckets. */
    function promptAt(steps, index) {
      if (steps === undefined || steps === null) return 0
      var miss = isFiniteNumber(steps.miss[index]) ? steps.miss[index] : 0
      var read = isFiniteNumber(steps.read[index]) ? steps.read[index] : 0
      var write = isFiniteNumber(steps.write[index]) ? steps.write[index] : 0
      return miss + read + write
    }

    /**
     * How much of one step's prompt is genuinely new.
     *
     * Everything the previous step already carried — its prompt plus what it
     * wrote out — could have been served from cache. Only the remainder is new:
     * a tool result, a user message, a fresh assistant turn. The first step has
     * no predecessor, so all of it is new.
     */
    function growthAt(steps, index) {
      var prompt = promptAt(steps, index)
      if (prompt <= 0) return 0
      if (index === 0) return prompt
      var previousPrompt = promptAt(steps, index - 1)
      var previousOut = isFiniteNumber(steps.out[index - 1]) ? steps.out[index - 1] : 0
      var fresh = prompt - previousPrompt - previousOut
      return fresh > 0 ? Math.min(fresh, prompt) : 0
    }

    /** Missed tokens above the genuinely new ones: a rebuild a hit should have absorbed. */
    function avoidableAt(steps, index) {
      var miss = isFiniteNumber(steps.miss[index]) ? steps.miss[index] : 0
      var avoidable = miss - growthAt(steps, index)
      return avoidable > 0 ? avoidable : 0
    }

    /** Seconds between one step's start and the end of its predecessor; null for step 0. */
    function gapAt(steps, index) {
      if (index === 0) return null
      var start = steps.start[index]
      var previousEnd = steps.end[index - 1]
      if (!isFiniteNumber(start) || !isFiniteNumber(previousEnd)) return null
      var gap = (start - previousEnd) / 1000
      return gap >= 0 ? gap : 0
    }

    /** Which gap bucket a pause belongs to, or null when the gap is unknown. */
    function gapBucketOf(gap) {
      if (!isFiniteNumber(gap)) return null
      for (var index = 0; index < GAP_BUCKETS.length; index += 1) {
        if (gap < GAP_BUCKETS[index].max) return GAP_BUCKETS[index].id
      }
      return GAP_BUCKETS[GAP_BUCKETS.length - 1].id
    }

    /** Money one rebuilt token costs at the current table: miss price minus hit price. */
    function rebuildDelta(prices) {
      if (prices === null || prices === undefined) return null
      var miss = prices.input
      var read = prices.cacheRead
      if (!isFiniteNumber(miss) || !isFiniteNumber(read) || miss <= read) return null
      return miss - read
    }

    /**
     * Split the avoidable rebuilds of one session by cause.
     *
     * - pause: the gap exceeded the model's cache TTL, so the prefix was gone.
     * - break: the gap was short, yet the prefix did not match — schema, cwd,
     *   timestamp, an edited earlier message, or a compaction rewrite.
     *
     * The first step of a session is excluded: nothing could have been cached
     * yet, so its miss is not a regret. Tokens are the evidence; money is that
     * token count times the delta between the miss and hit prices.
     */
    function insightOf(ledger, prices, ttlMinutes) {
      if (ledger === null || ledger === undefined || ledger.steps === undefined) return null
      var steps = ledger.steps
      var count = Array.isArray(steps.turn) ? steps.turn.length : 0
      var delta = rebuildDelta(prices)
      var reasons = {
        pause: { tokens: 0, cost: 0 },
        break: { tokens: 0, cost: 0 },
      }
      var buckets = GAP_BUCKETS.map(function (bucket) {
        return { id: bucket.id, label: bucket.label, count: 0, seconds: 0, tokens: 0, cost: 0, maxGap: 0 }
      })
      var regretTokens = 0
      var ceilingTokens = 0
      var minutes = isFiniteNumber(ttlMinutes) && ttlMinutes > 0 ? ttlMinutes : null
      for (var index = 0; index < count; index += 1) {
        var miss = isFiniteNumber(steps.miss[index]) ? steps.miss[index] : 0
        ceilingTokens += miss
        var avoidable = avoidableAt(steps, index)
        if (avoidable <= 0) continue
        // The first step has nothing to hit, so its miss is not a regret.
        if (index === 0) continue
        regretTokens += avoidable
        var gap = gapAt(steps, index)
        var reason = gap !== null && minutes !== null && gap > minutes * 60 ? 'pause' : 'break'
        reasons[reason].tokens += avoidable
        if (delta !== null) reasons[reason].cost += (avoidable * delta) / 1e6
        if (gap !== null) {
          var bucketId = gapBucketOf(gap)
          var bucket = null
          for (var bucketIndex = 0; bucketIndex < buckets.length; bucketIndex += 1) {
            if (buckets[bucketIndex].id === bucketId) bucket = buckets[bucketIndex]
          }
          if (bucket !== null) {
            bucket.count += 1
            bucket.seconds += gap
            bucket.tokens += avoidable
            if (gap > bucket.maxGap) bucket.maxGap = gap
            if (delta !== null) bucket.cost += (avoidable * delta) / 1e6
          }
        }
      }
      return {
        steps: count,
        turns: isFiniteNumber(ledger.session?.turns) ? ledger.session.turns : null,
        ttlMinutes: minutes,
        delta: delta,
        regretTokens: regretTokens,
        regretCost: delta === null ? null : (regretTokens * delta) / 1e6,
        ceilingTokens: ceilingTokens,
        ceilingCost: delta === null ? null : (ceilingTokens * delta) / 1e6,
        reasons: reasons,
        buckets: buckets,
      }
    }

    /**
     * What a shorter cache lifetime would have cost.
     *
     * A pause only hurts if it outlives the cache: then the next step rebuilds a
     * prefix that a longer TTL would have served. A null minute count models a
     * cache that never expires, so nothing is lost to pauses.
     */
    function pauseLoss(ledger, minutes, delta) {
      var empty = { count: 0, tokens: 0, cost: isFiniteNumber(delta) ? 0 : null }
      if (ledger === null || ledger === undefined || ledger.steps === undefined) return empty
      if (!isFiniteNumber(delta)) return empty
      // A cache that never expires cannot lose a pause, so the answer is ¥0,
      // not "unknown".
      if (minutes === null) return empty
      if (!isFiniteNumber(minutes) || minutes <= 0) return { count: 0, tokens: 0, cost: null }
      var steps = ledger.steps
      var count = Array.isArray(steps.turn) ? steps.turn.length : 0
      var pauses = 0
      var tokens = 0
      for (var index = 1; index < count; index += 1) {
        var gap = gapAt(steps, index)
        if (gap === null || gap <= minutes * 60) continue
        var avoidable = avoidableAt(steps, index)
        if (avoidable <= 0) continue
        pauses += 1
        tokens += avoidable
      }
      return { count: pauses, tokens: tokens, cost: (tokens * delta) / 1e6 }
    }

    /** The most expensive avoidable rebuilds, for the leak table. */
    function topLeaks(ledger, prices, ttlMinutes, limit) {
      if (ledger === null || ledger === undefined || ledger.steps === undefined) return []
      var delta = rebuildDelta(prices)
      if (delta === null) return []
      var minutes = isFiniteNumber(ttlMinutes) && ttlMinutes > 0 ? ttlMinutes : null
      var steps = ledger.steps
      var count = Array.isArray(steps.turn) ? steps.turn.length : 0
      var rows = []
      for (var index = 1; index < count; index += 1) {
        var avoidable = avoidableAt(steps, index)
        if (avoidable <= 0) continue
        var gap = gapAt(steps, index)
        var reason = gap !== null && minutes !== null && gap > minutes * 60 ? 'pause' : 'break'
        rows.push({
          index: index,
          turn: steps.turn[index],
          step: steps.step[index],
          time: steps.start[index],
          miss: isFiniteNumber(steps.miss[index]) ? steps.miss[index] : 0,
          avoidable: avoidable,
          gap: gap,
          reason: reason,
          cost: (avoidable * delta) / 1e6,
        })
      }
      rows.sort(function (a, b) { return b.cost - a.cost })
      return rows.slice(0, limit === undefined ? 5 : limit)
    }

    /**
     * The harness parameters a lead can actually move.
     *
     * F is the fixed prefix (system prompt + tool schema), g the median growth
     * per step, α the exponent of prompt against step count. α near 1 means the
     * context is held flat by compaction; α near 2 means every step carries the
     * whole history.
     */
    function profileOf(ledger) {
      if (ledger === null || ledger === undefined || ledger.steps === undefined) return null
      var steps = ledger.steps
      var count = Array.isArray(steps.turn) ? steps.turn.length : 0
      if (count === 0) return null
      var growth = []
      for (var index = 1; index < count; index += 1) growth.push(growthAt(steps, index))
      var first = promptAt(steps, 0)
      var last = promptAt(steps, count - 1)
      var alpha = first > 0 && last > 0 && count > 1 ? Math.log(last / first) / Math.log(count) : null
      var models = Array.isArray(ledger.models) ? ledger.models : []
      var toolBytes = 0
      var toolCount = 0
      for (var modelIndex = 0; modelIndex < models.length; modelIndex += 1) {
        var model = models[modelIndex]
        if (isFiniteNumber(model.toolBytes) && model.toolBytes > toolBytes) toolBytes = model.toolBytes
        if (isFiniteNumber(model.toolCount) && model.toolCount > toolCount) toolCount = model.toolCount
      }
      var compactions = ledger.compactions ?? { count: 0, shadowedTokens: 0 }
      return {
        steps: count,
        turns: isFiniteNumber(ledger.session?.turns) ? ledger.session.turns : null,
        first: first,
        growth: median(growth),
        alpha: alpha,
        toolBytes: toolBytes,
        toolCount: toolCount,
        chars: mean(steps.chars ?? []),
        calls: mean(steps.calls ?? []),
        retries: mean(steps.retries ?? []),
        output: mean(steps.out ?? []),
        compactions: compactions,
      }
    }

    /** One step's tokens under a clamped prompt, split the way that step billed them. */
    function cappedStep(steps, index, cap) {
      var miss = isFiniteNumber(steps.miss[index]) ? steps.miss[index] : 0
      var read = isFiniteNumber(steps.read[index]) ? steps.read[index] : 0
      var write = isFiniteNumber(steps.write[index]) ? steps.write[index] : 0
      var prompt = miss + read + write
      if (prompt <= cap) return { miss: miss, read: read, write: write }
      var keptRead = prompt > 0 ? Math.min(read, Math.floor((read * cap) / prompt)) : 0
      var rest = cap - keptRead
      return { miss: Math.min(miss + write, rest), read: keptRead, write: 0 }
    }

    /**
     * Reprice every ledger step under one table.
     *
     * With a cap, each prompt is truncated to the cap and split by that step's
     * own hit ratio. That keeps the arithmetic honest about what the tokens
     * would have cost, but it is a billing floor: a shorter prompt is a
     * different workload, not the same one made cheaper.
     */
    function ledgerCost(ledger, prices, capTokens) {
      if (ledger === null || ledger === undefined || ledger.steps === undefined) return null
      if (prices === null || prices === undefined) return null
      var steps = ledger.steps
      var count = Array.isArray(steps.turn) ? steps.turn.length : 0
      var cap = isFiniteNumber(capTokens) && capTokens > 0 ? capTokens : null
      var total = 0
      var prompt = 0
      for (var index = 0; index < count; index += 1) {
        var step = cap === null ? cappedStep(steps, index, Infinity) : cappedStep(steps, index, cap)
        total += (step.miss * prices.input + step.read * prices.cacheRead + step.write * prices.cacheWrite + (isFiniteNumber(steps.out[index]) ? steps.out[index] : 0) * prices.output) / 1e6
        prompt += step.miss + step.read + step.write
      }
      return { total: total, prompt: prompt, steps: count }
    }

    /**
     * Price one ledger step by step under each step's own model.
     *
     * A session that switched models is not one price table: every step bills at
     * the model that served it, and a switch also resets the provider's prefix
     * cache, so a single-table figure undercounts it. A model the table does not
     * know falls back to the selected prices and is flagged, never dropped.
     * @returns null for a single-model ledger, else totals, switches and rows.
     */
    function mixedModelOf(ledger, models, fallbackPrices, mode, writeId, now) {
      if (ledger === null || ledger === undefined || ledger.steps === undefined) return null
      if (!Array.isArray(ledger.models) || ledger.models.length <= 1) return null
      if (!Array.isArray(models) || models.length === 0 || fallbackPrices === null) return null
      const steps = ledger.steps
      const count = Array.isArray(steps.turn) ? steps.turn.length : 0
      if (count === 0) return null
      const names = []
      for (const entry of ledger.models) {
        const name = String(entry.model ?? 'unknown')
        if (!names.includes(name)) names.push(name)
      }
      if (names.length <= 1) return null
      const slots = ledger.models.map((entry) => {
        const name = String(entry.model ?? 'unknown')
        const wanted = name.toLowerCase()
        const match = models.find((model) => model.id.toLowerCase() === wanted)
          ?? models.find((model) => wanted !== '' && wanted.includes(model.id.toLowerCase()))
        return {
          slot: names.indexOf(name),
          resolved: match === null || match === undefined ? null : resolvePrices(match, mode, writeId, now),
        }
      })
      const rows = names.map((name) => ({ name: name, steps: 0, cost: 0, known: false }))
      let total = 0
      let single = 0
      let switches = 0
      let previous = -1
      for (let index = 0; index < count; index += 1) {
        const modelIndex = isFiniteNumber(steps.model[index]) ? steps.model[index] : -1
        const entry = modelIndex >= 0 && modelIndex < slots.length ? slots[modelIndex] : null
        const row = entry === null ? -1 : entry.slot
        const prices = entry !== null && entry.resolved !== null ? entry.resolved.prices : fallbackPrices
        const miss = isFiniteNumber(steps.miss[index]) ? steps.miss[index] : 0
        const read = isFiniteNumber(steps.read[index]) ? steps.read[index] : 0
        const write = isFiniteNumber(steps.write[index]) ? steps.write[index] : 0
        const out = isFiniteNumber(steps.out[index]) ? steps.out[index] : 0
        const own = (miss * prices.input + read * prices.cacheRead + write * prices.cacheWrite + out * prices.output) / 1e6
        const flat = (miss * fallbackPrices.input + read * fallbackPrices.cacheRead
          + write * fallbackPrices.cacheWrite + out * fallbackPrices.output) / 1e6
        total += own
        single += flat
        if (row >= 0) {
          rows[row].steps += 1
          rows[row].cost += own
          if (entry.resolved !== null) rows[row].known = true
        }
        if (previous !== -1 && row !== previous) switches += 1
        previous = row
      }
      return { total: total, single: single, delta: total - single, switches: switches, steps: count, rows: rows }
    }

    /**
     * What moving the cache lifetime does to the bill.
     *
     * The recorded ledger is read through one TTL; a different lifetime only
     * changes the gaps between the two: widening turns the rebuilds inside the
     * new window into hits (a saving), narrowing turns hits into rebuilds (a
     * cost). Gaps outside the window are unchanged either way.
     */
    function ttlShift(ledger, fromMinutes, toMinutes, delta) {
      var empty = { saved: 0, extra: 0, cost: isFiniteNumber(delta) ? 0 : null }
      if (!isFiniteNumber(delta)) return empty
      if (ledger === null || ledger === undefined || ledger.steps === undefined) return empty
      var from = isFiniteNumber(fromMinutes) && fromMinutes > 0 ? fromMinutes * 60 : null
      var to = isFiniteNumber(toMinutes) && toMinutes > 0 ? toMinutes * 60 : null
      if (from === to) return empty
      var steps = ledger.steps
      var count = Array.isArray(steps.turn) ? steps.turn.length : 0
      var saved = 0
      var extra = 0
      for (var index = 1; index < count; index += 1) {
        var gap = gapAt(steps, index)
        if (gap === null) continue
        var avoidable = avoidableAt(steps, index)
        if (avoidable <= 0) continue
        var hit
        if (from !== null && to !== null) {
          var low = Math.min(from, to)
          var high = Math.max(from, to)
          hit = gap > low && gap <= high
          if (!hit) continue
          if (to > from) saved += avoidable
          else extra += avoidable
        } else if (from !== null) {
          if (gap > from) saved += avoidable
        } else if (to !== null) {
          if (gap > to) extra += avoidable
        }
      }
      return { saved: saved, extra: extra, cost: ((extra - saved) * delta) / 1e6 }
    }

    /**
     * The scenario table: the recorded bill plus what each knob changes.
     *
     * Deltas are computed on the same ledger the baseline was read from, so
     * ledger gaps (a truncated tail, an unparsed event) cancel instead of
     * leaking into the scenario.
     */
    function whatIfOf(ledger, prices, basePrices, options) {
      var opts = options === undefined || options === null ? {} : options
      if (ledger === null || ledger === undefined || ledger.steps === undefined) return null
      if (prices === null || prices === undefined || basePrices === null || basePrices === undefined) return null
      var base = ledgerCost(ledger, basePrices, null)
      var plain = ledgerCost(ledger, prices, null)
      if (base === null || plain === null) return null
      var cap = isFiniteNumber(opts.capTokens) && opts.capTokens > 0 ? opts.capTokens : null
      var capped = cap === null ? plain : ledgerCost(ledger, prices, cap)
      var tableDelta = plain.total - base.total
      var capDelta = capped === null ? 0 : capped.total - plain.total
      var delta = rebuildDelta(prices)
      var shift = ttlShift(ledger, opts.baseTtlMinutes, opts.ttlMinutes, delta)
      var bill = isFiniteNumber(opts.bill) ? opts.bill : base.total
      var scenarioBill = bill + tableDelta + capDelta + (shift.cost === null ? 0 : shift.cost)
      var steps = isFiniteNumber(opts.steps) && opts.steps > 0 ? opts.steps : base.steps
      var turns = isFiniteNumber(opts.turns) && opts.turns > 0 ? opts.turns : null
      var insight = insightOf(ledger, prices, opts.ttlMinutes)
      var pause = pauseLoss(ledger, opts.ttlMinutes === undefined ? null : opts.ttlMinutes, delta)
      return {
        bill: scenarioBill,
        baseBill: bill,
        tableDelta: tableDelta,
        capDelta: capDelta,
        ttlCost: shift.cost,
        ttlSaved: shift.saved,
        ttlExtra: shift.extra,
        totalDelta: scenarioBill - bill,
        perStep: steps > 0 ? scenarioBill / steps : null,
        perTurn: turns !== null ? scenarioBill / turns : null,
        regretCost: insight === null ? null : insight.regretCost,
        regretTokens: insight === null ? 0 : insight.regretTokens,
        pauseCost: pause.cost,
        pauseCount: pause.count,
        capTokens: cap,
        ttlMinutes: isFiniteNumber(opts.ttlMinutes) ? opts.ttlMinutes : null,
      }
    }

    /** How much one step's context exceeds the cap; the cap model only bills up to it. */
    function scorecardOf(ledger, prices, options) {
      var opts = options === undefined || options === null ? {} : options
      if (ledger === null || ledger === undefined || ledger.steps === undefined) return null
      var steps = ledger.steps
      var count = Array.isArray(steps.turn) ? steps.turn.length : 0
      if (count === 0) return null
      var bill = isFiniteNumber(opts.bill) ? opts.bill : null
      var stepCount = isFiniteNumber(opts.steps) && opts.steps > 0 ? opts.steps : count
      var turns = isFiniteNumber(opts.turns) && opts.turns > 0 ? opts.turns : (isFiniteNumber(ledger.session?.turns) ? ledger.session.turns : null)
      var minutes = isFiniteNumber(opts.ttlMinutes) ? opts.ttlMinutes : null
      var delta = rebuildDelta(prices)
      var insight = insightOf(ledger, prices, minutes)
      var profile = profileOf(ledger)
      var miss = 0
      var prompt = 0
      var output = 0
      var misses = []
      for (var index = 0; index < count; index += 1) {
        var one = isFiniteNumber(steps.miss[index]) ? steps.miss[index] : 0
        miss += one
        prompt += promptAt(steps, index)
        output += isFiniteNumber(steps.out[index]) ? steps.out[index] : 0
        misses.push(one)
      }
      misses.sort(function (a, b) { return b - a })
      var topCount = Math.max(1, Math.ceil(count * 0.05))
      var topMiss = 0
      for (var top = 0; top < topCount && top < misses.length; top += 1) topMiss += misses[top]
      var breaks = 0
      var pauses = 0
      for (var cursor = 1; cursor < count; cursor += 1) {
        if (avoidableAt(steps, cursor) <= 0) continue
        var gap = gapAt(steps, cursor)
        if (gap !== null && minutes !== null && gap > minutes * 60) pauses += 1
        else breaks += 1
      }
      var regretTokens = insight === null ? 0 : insight.regretTokens
      var pauseTokens = insight === null ? 0 : insight.reasons.pause.tokens
      var outputCost = isFiniteNumber(prices?.output) ? (output * prices.output) / 1e6 : null
      return {
        steps: stepCount,
        turns: turns,
        bill: bill,
        perStep: bill !== null && stepCount > 0 ? bill / stepCount : null,
        perTurn: bill !== null && turns !== null && turns > 0 ? bill / turns : null,
        stepsPerTurn: turns !== null && turns > 0 ? stepCount / turns : null,
        promptPerStep: prompt / count,
        missShare: prompt > 0 ? miss / prompt : null,
        missConcentration: miss > 0 ? topMiss / miss : null,
        topSteps: topCount,
        churnPer100: (breaks * 100) / count,
        pauses: pauses,
        pauseShare: regretTokens > 0 ? pauseTokens / regretTokens : null,
        outputShare: bill !== null && bill > 0 && outputCost !== null ? outputCost / bill : null,
        compactions: profile === null ? null : profile.compactions,
        growth: profile === null ? null : profile.growth,
        alpha: profile === null ? null : profile.alpha,
      }
    }

    /** Money with an explicit sign, for a delta column. */
    function signedMoney(value) {
      if (!isFiniteNumber(value)) return '—'
      if (Math.abs(value) < 0.00005) return '¥0'
      return (value > 0 ? '+' : '−') + money(Math.abs(value))
    }

    /** Markdown for one session: the bill, the waste, the scenario, the scorecard. */
    function buildReport(report) {
      var lines = []
      var meta = report.meta
      lines.push('# Cost report — ' + meta.sessionId)
      lines.push('')
      lines.push('- generated: ' + meta.generatedAt)
      lines.push('- price table: ' + meta.priceVersion + ' · ' + meta.modelLabel + ' · ' + meta.tierLabel)
      lines.push('')
      lines.push('## Bill')
      lines.push('')
      lines.push('| Bucket | Tokens | Cost | Share |')
      lines.push('| --- | ---: | ---: | ---: |')
      report.buckets.forEach(function (bucket) {
        lines.push('| ' + bucket.label + ' | ' + tokenCount(bucket.tokens) + ' | ' + money(bucket.cost) + ' | ' + percent(bucket.share) + ' |')
      })
      lines.push('| **Total** | ' + tokenCount(report.bill.prompt) + ' | **' + money(report.bill.total) + '** | 100% |')
      lines.push('')
      lines.push('- steps: ' + report.bill.steps + ' · turns: ' + (report.bill.turns === null ? '—' : report.bill.turns))
      lines.push('- per step: ' + money(report.bill.perStep) + ' · per turn: ' + money(report.bill.perTurn))
      lines.push('')
      lines.push('## Cache waste')
      lines.push('')
      lines.push('- avoidable rebuilds: ' + money(report.insight.regretCost) + ' · ' + tokenCount(report.insight.regretTokens) + ' tokens')
      lines.push('- if every miss had hit: ' + money(report.insight.ceilingCost))
      lines.push('- TTL pauses: ' + money(report.insight.reasons.pause.cost) + ' · prefix changes: ' + money(report.insight.reasons.break.cost))
      lines.push('')
      lines.push('## Gap ledger (assume TTL ' + report.pause.ttlLabel + ')')
      lines.push('')
      lines.push('| Gap | Steps | Wall time | Rebuilt | Cost |')
      lines.push('| --- | ---: | ---: | ---: | ---: |')
      report.pause.buckets.forEach(function (bucket) {
        lines.push('| ' + bucket.label + ' | ' + bucket.count + ' | ' + duration(bucket.seconds) + ' | ' + tokenCount(bucket.tokens) + ' | ' + money(bucket.cost) + ' |')
      })
      lines.push('')
      lines.push('## Scenario — ' + report.scenario.label)
      lines.push('')
      lines.push('| Metric | Recorded | Scenario | Δ |')
      lines.push('| --- | ---: | ---: | ---: |')
      lines.push('| Bill | ' + money(report.bill.total) + ' | ' + money(report.scenario.bill) + ' | ' + signedMoney(report.scenario.totalDelta) + ' |')
      lines.push('| Per step | ' + money(report.bill.perStep) + ' | ' + money(report.scenario.perStep) + ' | — |')
      lines.push('| Per turn | ' + money(report.bill.perTurn) + ' | ' + money(report.scenario.perTurn) + ' | — |')
      var deltaOf = function (from, to) {
        if (!isFiniteNumber(from) || !isFiniteNumber(to)) return '—'
        return signedMoney(to - from)
      }
      lines.push('| Avoidable rebuilds | ' + money(report.insight.regretCost) + ' | ' + money(report.scenario.regretCost) + ' | ' + deltaOf(report.insight.regretCost, report.scenario.regretCost) + ' |')
      lines.push('| Pause loss | ' + money(report.pause.cost) + ' | ' + money(report.scenario.pauseCost) + ' | ' + deltaOf(report.pause.cost, report.scenario.pauseCost) + ' |')
      lines.push('')
      lines.push('## Scorecard')
      lines.push('')
      var score = report.score
      lines.push('- per step: ' + money(score.perStep) + ' · per turn: ' + money(score.perTurn) + ' · steps/turn: ' + (score.stepsPerTurn === null ? '—' : score.stepsPerTurn.toFixed(1)))
      lines.push('- context/step: ' + tokenCount(score.promptPerStep) + ' · growth/step: ' + tokenCount(score.growth) + ' · α: ' + (score.alpha === null ? '—' : score.alpha.toFixed(2)))
      lines.push('- miss concentration (top ' + score.topSteps + ' steps): ' + percent(score.missConcentration) + ' · prefix breaks/100 steps: ' + score.churnPer100.toFixed(1))
      lines.push('- pause share of waste: ' + percent(score.pauseShare) + ' · output share of bill: ' + percent(score.outputShare))
      lines.push('')
      lines.push('| Turns / task | 100% success | 90% | 75% |')
      lines.push('| ---: | ---: | ---: | ---: |')
      report.tasks.forEach(function (row) {
        lines.push('| ' + row.turns + ' | ' + money(row.s1) + ' | ' + money(row.s09) + ' | ' + money(row.s075) + ' |')
      })
      lines.push('')
      lines.push('## Caveats')
      lines.push('')
      lines.push('- Money is a re-pricing of the recorded tokens, not an invoice: discounts, rounding and provider-side adjustments are out of scope.')
      lines.push('- The context cap is a billing floor: same outputs, shorter prompts. A real cap changes behaviour.')
      lines.push('- A TTL change is modelled only through the gaps that cross the two lifetimes.')
      lines.push('')
      return lines.join('\n')
    }

    /** Seconds as a compact duration: 42 s / 12 min / 3.4 h. */
    function duration(seconds) {
      if (!isFiniteNumber(seconds)) return '—'
      var abs = Math.abs(seconds)
      if (abs >= 3600) return (seconds / 3600).toFixed(abs >= 36000 ? 0 : 1) + ' h'
      if (abs >= 60) return (seconds / 60).toFixed(abs >= 6000 ? 0 : 1) + ' min'
      return (abs >= 10 ? Math.round(seconds) : seconds.toFixed(1)) + ' s'
    }

    /** Clock time of one epoch-millisecond timestamp, local to the viewer. */
    function clockOf(ms) {
      if (!isFiniteNumber(ms)) return '—'
      var date = new Date(ms)
      var pad = function (value) { return value < 10 ? '0' + value : String(value) }
      return pad(date.getHours()) + ':' + pad(date.getMinutes())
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
      '.cv-row-note{grid-column:1/-1;font-size:10.5px;color:var(--cv-dim);margin-top:1px}',
      '.cv-row-note-on{color:var(--cv-read)}',
      '.cv-row-note-muted{opacity:.6}',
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
      '.cv-grid2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px;align-items:stretch}',
      '@media (max-width:900px){.cv-grid2{grid-template-columns:minmax(0,1fr)}}',
      '.cv-figure{flex:none;min-width:150px;display:flex;flex-direction:column;gap:2px}',
      '.cv-figure-value{font-size:26px;font-weight:600;line-height:1.15;font-variant-numeric:tabular-nums;white-space:nowrap}',
      '.cv-figure-label{font-size:11.5px;font-weight:500;color:var(--cv-sub)}',
      '.cv-figure-sub{font-size:11px;color:var(--cv-dim);font-variant-numeric:tabular-nums}',
      '.cv-reasons{flex:1 1 320px;min-width:240px}',
      '.cv-kv{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 16px}',
      '@media (max-width:520px){.cv-kv{grid-template-columns:minmax(0,1fr)}}',
      '.cv-kv-item{display:flex;flex-direction:column;gap:2px;min-width:0}',
      '.cv-kv-label{font-size:11px;color:var(--cv-dim)}',
      '.cv-kv-value{font-size:12.5px;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.cv-field{display:inline-flex;align-items:center;gap:6px;font-size:11px;color:var(--cv-dim)}',
      '.cv-pause-table{flex:none;width:100%;table-layout:fixed}',
      '.cv-pause-table th,.cv-pause-table td{font-size:11.5px}',
      '.cv-pause-summary{margin-top:9px}',
      '.cv-leaks-table{flex:none;width:100%;table-layout:fixed}',
      '.cv-leaks-table th:nth-child(1){width:9%}',
      '.cv-leaks-table th:nth-child(2){width:14%}',
      '.cv-leaks-table th:nth-child(3){width:12%}',
      '.cv-whatif-controls{display:flex;flex-wrap:wrap;gap:10px 16px;margin-bottom:10px}',
      '.cv-cap-input{width:96px;text-align:right;font-variant-numeric:tabular-nums}',
      '.cv-unit{font-size:10.5px;color:var(--cv-dim)}',
      '.cv-whatif-table{flex:none;width:100%;table-layout:fixed}',
      '.cv-whatif-table th:nth-child(1){width:30%}',
      '.cv-whatif-table th:nth-child(2),.cv-whatif-table th:nth-child(3),.cv-whatif-table th:nth-child(4){width:23.33%}',
      '.cv-delta-up{color:var(--dsw-alias-state-error-primary,#d92d20)}',
      '.cv-delta-down{color:var(--dsw-alias-state-success-primary,#1a7f37)}',
      '.cv-kv-wide{grid-template-columns:repeat(4,minmax(0,1fr))}',
      '@media (max-width:900px){.cv-kv-wide{grid-template-columns:repeat(2,minmax(0,1fr))}}',
      '.cv-subhead{margin:14px 0 6px;font-size:11px;font-weight:600;color:var(--cv-sub)}',
      '.cv-task-table{flex:none;width:100%;table-layout:fixed}',
      '.cv-reason{display:inline-block;font-size:10px;font-weight:600;border-radius:4px;padding:1px 5px;border:1px solid var(--cv-line);color:var(--cv-sub);white-space:nowrap}',
      '.cv-reason-pause{color:var(--cv-output);border-color:color-mix(in srgb,var(--cv-output) 40%,transparent)}',
      '.cv-reason-break{color:var(--cv-write);border-color:color-mix(in srgb,var(--cv-write) 40%,transparent)}',
      '.cv-reason-cold{color:var(--cv-miss);border-color:color-mix(in srgb,var(--cv-miss) 45%,transparent)}',
      '.cv-ledger-off{border-style:dashed;display:flex;flex-direction:column;gap:6px}',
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
            row.scale === null || row.scale === undefined || row.scale === 1
              ? null
              : h('span', { className: 'cv-row-tier' }, 'tokenizer ×' + row.scale),
            baseline ? h('span', { className: 'cv-row-tag' }, t('compare.cheapest')) : null,
          ),
          h('div', { className: 'cv-row-cost' }, money(row.total)),
          h('div', { className: 'cv-row-ratio' }, ratio === null ? '—' : ratio.toFixed(1) + '×'),
          row.note === null || row.note === undefined ? null : h('div', {
            className: 'cv-row-note' + (row.note.crossed ? ' cv-row-note-on' : '') + (row.note.muted ? ' cv-row-note-muted' : ''),
          }, row.note.text),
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
        h('div', { className: 'cv-note' }, t('compare.noteHint')),
      )
    }

    /** One row per model a mixed session actually used; hidden when it used one. */
    function MixedCard(props) {
      const t = props.t
      const mixed = props.mixed
      const rows = mixed.rows.map((row) => h('div', { key: row.name, className: 'cv-row' },
        h('div', { className: 'cv-row-name' },
          h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, row.name),
          row.known ? null : h('span', { className: 'cv-row-tag' }, t('mixed.unknown')),
        ),
        h('div', { className: 'cv-row-cost' }, money(row.cost)),
        h('div', { className: 'cv-row-ratio' }, row.steps + ' ' + t('card.steps')),
      ))
      return h('section', { className: 'cv-card' },
        h('div', { className: 'cv-card-head' },
          h('span', { className: 'cv-card-title' }, t('mixed.title')),
          h('span', { className: 'cv-card-hint' }, fill(t('mixed.hint'), { switches: mixed.switches })),
        ),
        h('div', { className: 'cv-rows' }, rows),
        h('div', { className: 'cv-note' }, fill(t('mixed.delta'), {
          total: money(mixed.total),
          flat: money(mixed.single),
          delta: signedMoney(mixed.delta),
        })),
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
            h('td', { className: 'cv-num' }, unitPrice(effectiveInputPrice(prices, props.hit))),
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
            h('th', { className: 'cv-num' }, t('price.effective') + (props.hit === null || props.hit === undefined ? '' : ' @ ' + percent(props.hit))),
            h('th', { className: 'cv-num' }, t('price.discount')),
          )),
          h('tbody', null, rows),
        ),
      )
    }
    /** Fill the few placeholders a locale string may carry. */
    function fill(template, values) {
      return String(template).replace(/\{(\w+)\}/g, function (match, key) {
        return values[key] === undefined ? match : String(values[key])
      })
    }

    /** Minutes -> the TTL option id that matches, or the closest shorter one. */
    function ttlIdOf(minutes) {
      if (!isFiniteNumber(minutes)) return 'never'
      if (minutes <= 5) return '5'
      if (minutes <= 15) return '15'
      if (minutes <= 60) return '60'
      return 'never'
    }

    /** The cache lifetime a model is priced with: explicit TTL, else the write tier, else an hour. */
    function cacheTtlMinutes(model, resolved) {
      if (model !== null && model !== undefined && model.cache !== undefined && model.cache !== null
        && isFiniteNumber(model.cache.ttlMinutes)) return model.cache.ttlMinutes
      if (resolved !== null && resolved !== undefined && resolved.writeTier !== null && resolved.writeTier !== undefined
        && isFiniteNumber(resolved.writeTier.ttlMinutes)) return resolved.writeTier.ttlMinutes
      return 60
    }

    /** The money that did not have to be spent, split by why it was spent. */
    function RegretCard(props) {
      const t = props.t
      const insight = props.insight
      const bill = props.bill
      const reasons = [
        { key: 'pause', label: 'insight.pause', tone: 'cv-output' },
        { key: 'break', label: 'insight.break', tone: 'cv-write' },
      ]
      let max = 0
      for (const reason of reasons) {
        if (insight.reasons[reason.key].cost > max) max = insight.reasons[reason.key].cost
      }
      const rows = reasons.map((reason) => {
        const entry = insight.reasons[reason.key]
        const share = insight.regretCost !== null && insight.regretCost > 0 ? entry.cost / insight.regretCost : 0
        return h('div', { key: reason.key, className: 'cv-row' },
          h('div', { className: 'cv-row-name' },
            h('i', { className: 'cv-swatch', style: { background: 'var(--' + reason.tone + ')' } }),
            t(reason.label),
          ),
          h('div', { className: 'cv-row-cost' }, money(entry.cost)),
          h('div', { className: 'cv-row-ratio' }, tokenCount(entry.tokens) + ' · ' + percent(share)),
          h('div', { className: 'cv-row-bar' },
            h('div', { className: 'cv-row-fill', style: { width: barWidth(entry.cost, max) + '%', background: 'var(--' + reason.tone + ')' } }),
          ),
        )
      })
      const share = isFiniteNumber(bill) && bill > 0 && insight.regretCost !== null ? insight.regretCost / bill : null
      return h('section', { className: 'cv-card' },
        h('div', { className: 'cv-card-head' },
          h('span', { className: 'cv-card-title' }, t('insight.title')),
          h('span', { className: 'cv-card-hint' }, t('insight.hint')),
        ),
        h('div', { className: 'cv-split' },
          h('div', { className: 'cv-figure' },
            h('div', { className: 'cv-figure-value' }, money(insight.regretCost)),
            h('div', { className: 'cv-figure-label' }, t('insight.regret')),
            h('div', { className: 'cv-figure-sub' },
              (share === null ? '—' : percent(share)) + ' ' + t('insight.share') + ' · ' + tokenCount(insight.regretTokens) + ' token',
            ),
            h('div', { className: 'cv-figure-sub' }, t('insight.ceiling') + ' ' + money(insight.ceilingCost)),
          ),
          h('div', { className: 'cv-rows cv-reasons' }, rows),
        ),
      )
    }

    /** Wall-clock gaps between steps, and what a TTL would have charged for them. */
    function PauseCard(props) {
      const t = props.t
      const insight = props.insight
      const pause = props.pause
      const bill = props.bill
      const rows = insight.buckets.map((bucket) => h('tr', { key: bucket.id, className: 'row' },
        h('td', null, t(bucket.label)),
        h('td', { className: 'cv-num' }, String(bucket.count)),
        h('td', { className: 'cv-num' }, duration(bucket.seconds)),
        h('td', { className: 'cv-num' }, tokenCount(bucket.tokens)),
        h('td', { className: 'cv-num' }, money(bucket.cost)),
      ))
      const share = isFiniteNumber(bill) && bill > 0 && pause !== null && isFiniteNumber(pause.cost) ? pause.cost / bill : null
      const option = LEDGER_TTLS.find((entry) => entry.id === props.ttlId) ?? LEDGER_TTLS[3]
      const ttlLabel = option.minutes === null
        ? t('pause.never')
        : option.minutes >= 60 ? (option.minutes / 60) + ' ' + t('time.hour') : option.minutes + ' ' + t('time.min')
      return h('section', { className: 'cv-card' },
        h('div', { className: 'cv-card-head' },
          h('span', { className: 'cv-card-title' }, t('pause.cardTitle')),
          h('span', { className: 'cv-card-hint' }, t('pause.cardHint')),
          h('label', { className: 'cv-field' },
            h('span', null, t('pause.ttl')),
            h('select', {
              className: 'cv-select',
              value: option.id,
              onChange: (event) => { props.onTtl(event.target.value) },
            }, LEDGER_TTLS.map((entry) => h('option', { key: entry.id, value: entry.id },
              entry.minutes === null
                ? t('pause.never')
                : entry.minutes >= 60 ? (entry.minutes / 60) + ' ' + t('time.hour') : entry.minutes + ' ' + t('time.min'),
            ))),
          ),
        ),
        h('table', { className: 'cv-table cv-pause-table' },
          h('thead', null, h('tr', null,
            h('th', null, t('pause.gap')),
            h('th', { className: 'cv-num' }, t('pause.count')),
            h('th', { className: 'cv-num' }, t('pause.wall')),
            h('th', { className: 'cv-num' }, t('pause.rebuild')),
            h('th', { className: 'cv-num' }, t('pause.cost')),
          )),
          h('tbody', null, rows),
        ),
        h('div', { className: 'cv-note' }, t('pause.tableNote')),
        h('div', { className: 'cv-note cv-pause-summary' }, fill(t('pause.summary'), {
          ttl: ttlLabel,
          count: pause === null ? 0 : pause.count,
          cost: pause === null ? money(null) : money(pause.cost),
          share: share === null ? '—' : percent(share),
        })),
      )
    }

    /** The handful of misses that carry most of the waste. */
    function LeaksCard(props) {
      const t = props.t
      const rows = props.rows.map((row) => h('tr', { key: 'leak-' + row.index, className: 'row' },
        h('td', null, h('div', { className: 'cv-cell-main' }, '#' + row.index)),
        h('td', { className: 'cv-cell-sub-cell' }, (row.turn === undefined ? '—' : 'T' + row.turn) + ' · ' + (row.step === undefined ? '—' : 'S' + row.step)),
        h('td', { className: 'cv-cell-sub-cell' }, clockOf(row.time)),
        h('td', { className: 'cv-num' }, row.gap === null ? '—' : duration(row.gap)),
        h('td', { className: 'cv-num' }, tokenCount(row.miss)),
        h('td', { className: 'cv-num' }, money(row.cost)),
        h('td', null, h('span', { className: 'cv-reason cv-reason-' + row.reason }, t('reason.' + (row.reason === 'break' ? 'break' : row.reason)))),
      ))
      return h('section', { className: 'cv-card' },
        h('div', { className: 'cv-card-head' },
          h('span', { className: 'cv-card-title' }, t('leaks.title')),
          h('span', { className: 'cv-card-hint' }, t('leaks.hint')),
        ),
        h('table', { className: 'cv-table cv-leaks-table' },
          h('thead', null, h('tr', null,
            h('th', null, '#'),
            h('th', null, t('leaks.step')),
            h('th', null, t('leaks.time')),
            h('th', { className: 'cv-num' }, t('pause.gap')),
            h('th', { className: 'cv-num' }, t('leaks.miss')),
            h('th', { className: 'cv-num' }, t('leaks.cost')),
            h('th', null, t('insight.reason')),
          )),
          h('tbody', null, rows),
        ),
      )
    }

    /** The harness parameters behind the bill. */
    function ProfileCard(props) {
      const t = props.t
      const profile = props.profile
      if (profile === null) return null
      const items = []
      const add = (key, label, value) => { items.push(h('div', { key: key, className: 'cv-kv-item' },
        h('div', { className: 'cv-kv-label' }, label),
        h('div', { className: 'cv-kv-value' }, value),
      )) }
      add('first', t('profile.first'), tokenCount(profile.first))
      add('growth', t('profile.growth'), tokenCount(profile.growth))
      add('alpha', t('profile.alpha'), profile.alpha === null ? '—' : profile.alpha.toFixed(2))
      add('tools', t('profile.tools'), profile.toolCount + ' · ' + tokenCount(profile.toolBytes))
      add('chars', t('profile.chars'), tokenCount(profile.chars))
      add('calls', t('profile.calls'), profile.calls === null ? '—' : profile.calls.toFixed(2))
      add('retries', t('profile.retries'), profile.retries === null ? '—' : profile.retries.toFixed(2))
      const compact = profile.compactions ?? {}
      add('compact', t('profile.compact'), String(compact.count ?? 0) + (compact.shadowedTokens ? ' · ' + tokenCount(compact.shadowedTokens) : ''))
      return h('section', { className: 'cv-card' },
        h('div', { className: 'cv-card-head' },
          h('span', { className: 'cv-card-title' }, t('profile.title')),
          h('span', { className: 'cv-card-hint' }, t('profile.hint')),
        ),
        h('div', { className: 'cv-kv' }, items),
      )
    }
    /** Download one Markdown report without any host round-trip. */
    function downloadReport(name, text) {
      if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return false
      if (typeof URL.createObjectURL !== 'function') return false
      var blob = new Blob([text], { type: 'text/markdown;charset=utf-8' })
      var url = URL.createObjectURL(blob)
      var anchor = document.createElement('a')
      anchor.href = url
      anchor.download = name
      anchor.rel = 'noopener'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      setTimeout(function () { URL.revokeObjectURL(url) }, 1000)
      return true
    }

    /**
     * The counterfactual table: the recorded bill against one scenario.
     *
     * Every delta is what the knob would add or remove, never a promise about
     * what the harness would then do. The cap row says so in the note.
     */
    function WhatIfCard(props) {
      const t = props.t
      const whatIf = props.whatIf
      if (whatIf === null) return null
      const bill = props.bill
      const perStep = props.perStep
      const perTurn = props.perTurn
      const regret = props.regretCost
      const pause = props.pauseCost
      const deltaClass = (value) => !isFiniteNumber(value) || Math.abs(value) < 0.00005
        ? ''
        : value > 0 ? ' cv-delta-up' : ' cv-delta-down'
      const row = (key, label, recorded, scenario, delta) => h('tr', { key: key, className: 'row' },
        h('td', null, label),
        h('td', { className: 'cv-num' }, recorded),
        h('td', { className: 'cv-num' }, scenario),
        h('td', { className: 'cv-num' + deltaClass(delta) }, signedMoney(delta)),
      )
      const ttlOption = LEDGER_TTLS.find((entry) => entry.minutes === whatIf.ttlMinutes) ?? LEDGER_TTLS[3]
      const ttlLabel = whatIf.ttlMinutes === null
        ? t('pause.never')
        : whatIf.ttlMinutes >= 60 ? (whatIf.ttlMinutes / 60) + ' ' + t('time.hour') : whatIf.ttlMinutes + ' ' + t('time.min')
      const modelId = props.scenarioModelId === null ? props.selectedModelId : props.scenarioModelId
      return h('section', { className: 'cv-card' },
        h('div', { className: 'cv-card-head' },
          h('span', { className: 'cv-card-title' }, t('whatif.title')),
          h('span', { className: 'cv-card-hint' }, t('whatif.hint')),
          h('button', { type: 'button', className: 'cv-button', onClick: props.onExport }, t('whatif.export')),
        ),
        h('div', { className: 'cv-whatif-controls' },
          h('label', { className: 'cv-field' },
            h('span', null, t('whatif.model')),
            h('select', {
              className: 'cv-select',
              value: modelId === null ? '' : modelId,
              onChange: (event) => { props.onModel(event.target.value) },
            }, props.models.map((model) => h('option', { key: model.id, value: model.id }, model.label))),
          ),
          h('label', { className: 'cv-field' },
            h('span', null, t('whatif.ttl')),
            h('select', {
              className: 'cv-select',
              value: ttlOption.id,
              onChange: (event) => { props.onTtl(event.target.value) },
            }, LEDGER_TTLS.map((entry) => h('option', { key: entry.id, value: entry.id },
              entry.minutes === null
                ? t('pause.never')
                : entry.minutes >= 60 ? (entry.minutes / 60) + ' ' + t('time.hour') : entry.minutes + ' ' + t('time.min'),
            ))),
          ),
          h('label', { className: 'cv-field' },
            h('span', null, t('whatif.cap')),
            h('input', {
              className: 'cv-select cv-cap-input',
              type: 'text',
              inputMode: 'numeric',
              value: props.capText,
              placeholder: t('whatif.capPlaceholder'),
              onChange: (event) => { props.onCap(event.target.value) },
            }),
            h('span', { className: 'cv-unit' }, t('whatif.capUnit')),
          ),
        ),
        h('table', { className: 'cv-table cv-whatif-table' },
          h('thead', null, h('tr', null,
            h('th', null, ''),
            h('th', { className: 'cv-num' }, t('whatif.recorded')),
            h('th', { className: 'cv-num' }, t('whatif.scenario') + ' · ' + ttlLabel),
            h('th', { className: 'cv-num' }, t('whatif.delta')),
          )),
          h('tbody', null,
            row('bill', t('whatif.bill'), money(bill), money(whatIf.bill), whatIf.totalDelta),
            row('step', t('whatif.step'), money(perStep), money(whatIf.perStep), whatIf.perStep === null || perStep === null ? null : whatIf.perStep - perStep),
            row('turn', t('whatif.turn'), money(perTurn), money(whatIf.perTurn), whatIf.perTurn === null || perTurn === null ? null : whatIf.perTurn - perTurn),
            row('regret', t('whatif.regret'), money(regret), money(whatIf.regretCost), whatIf.regretCost === null || regret === null ? null : whatIf.regretCost - regret),
            row('pause', t('whatif.pause'), money(pause), money(whatIf.pauseCost), whatIf.pauseCost === null || pause === null ? null : whatIf.pauseCost - pause),
          ),
        ),
        h('div', { className: 'cv-note' }, t('whatif.note')),
      )
    }

    /** One workload compared with itself: the numbers a harness lead can move. */
    function ScorecardCard(props) {
      const t = props.t
      const score = props.score
      if (score === null) return null
      const items = []
      const add = (key, label, value) => { items.push(h('div', { key: key, className: 'cv-kv-item' },
        h('div', { className: 'cv-kv-label' }, label),
        h('div', { className: 'cv-kv-value' }, value),
      )) }
      add('perStep', t('score.perStep'), money(score.perStep))
      add('perTurn', t('score.perTurn'), money(score.perTurn))
      add('stepsPerTurn', t('score.stepsPerTurn'), score.stepsPerTurn === null ? '—' : score.stepsPerTurn.toFixed(1))
      add('prompt', t('score.prompt'), tokenCount(score.promptPerStep))
      add('conc', t('score.missConc'), percent(score.missConcentration))
      add('churn', t('score.churn'), score.churnPer100.toFixed(1) + ' ' + t('score.perHundred'))
      add('pause', t('score.pauseShare'), percent(score.pauseShare))
      add('output', t('score.outputShare'), percent(score.outputShare))
      const rows = [4, 8, 16].map((turns) => {
        const one = score.perTurn === null ? null : score.perTurn * turns
        return {
          turns: turns,
          s1: one,
          s09: one === null ? null : one / 0.9,
          s075: one === null ? null : one / 0.75,
        }
      })
      return h('section', { className: 'cv-card' },
        h('div', { className: 'cv-card-head' },
          h('span', { className: 'cv-card-title' }, t('score.title')),
          h('span', { className: 'cv-card-hint' }, t('score.hint')),
        ),
        h('div', { className: 'cv-kv cv-kv-wide' }, items),
        h('div', { className: 'cv-subhead' }, t('score.taskTitle')),
        h('table', { className: 'cv-table cv-task-table' },
          h('thead', null, h('tr', null,
            h('th', null, t('score.turns')),
            h('th', { className: 'cv-num' }, t('score.success') + ' 100%'),
            h('th', { className: 'cv-num' }, '90%'),
            h('th', { className: 'cv-num' }, '75%'),
          )),
          h('tbody', null, rows.map((row) => h('tr', { key: 'task-' + row.turns, className: 'row' },
            h('td', null, String(row.turns)),
            h('td', { className: 'cv-num' }, money(row.s1)),
            h('td', { className: 'cv-num' }, money(row.s09)),
            h('td', { className: 'cv-num' }, money(row.s075)),
          ))),
        ),
        h('div', { className: 'cv-note' }, t('score.taskNote')),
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
      const [ledgerState, setLedgerState] = React.useState({ status: 'loading', ledger: null, error: null })
      const [pauseTtlId, setPauseTtlId] = React.useState(null)
      const [scenarioModelId, setScenarioModelId] = React.useState(null)
      const [scenarioTtlId, setScenarioTtlId] = React.useState(null)
      const [capText, setCapText] = React.useState('')
      const costSessionId = props.costSessionId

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

      // The ledger is the per-step timeline behind the four buckets. It comes
      // from the session log on disk, so it can be missing (a fresh session, a
      // session from another machine). A missing ledger only switches the
      // insight cards off; the four-bucket bill above stays valid.
      React.useEffect(() => {
        if (typeof costSessionId !== 'string' || costSessionId === '') {
          setLedgerState({ status: 'idle', ledger: null, error: null })
          return undefined
        }
        let cancelled = false
        setLedgerState((previous) => ({
          status: previous.ledger === null ? 'loading' : 'refreshing',
          ledger: previous.ledger,
          error: null,
        }))
        fetch(LEDGER_URL + '?session=' + encodeURIComponent(costSessionId), { cache: 'no-store' })
          .then((response) => {
            if (!response.ok) throw new Error('ledger route answered HTTP ' + response.status)
            return response.json()
          })
          .then((payload) => {
            if (cancelled) return
            if (payload === null || typeof payload !== 'object' || payload.ok !== true) {
              throw new Error(payload !== null && typeof payload === 'object' && typeof payload.message === 'string' ? payload.message : 'session ledger unavailable')
            }
            setLedgerState({ status: 'ready', ledger: payload.ledger, error: null })
          })
          .catch((error) => {
            if (cancelled) return
            setLedgerState({ status: 'error', ledger: null, error: error instanceof Error ? error.message : String(error) })
          })
        return () => { cancelled = true }
      }, [costSessionId, reloadKey])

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

      const cacheMinutes = cacheTtlMinutes(selected, resolved)
      const pauseMinutes = pauseTtlId === null
        ? cacheMinutes
        : (LEDGER_TTLS.find((entry) => entry.id === pauseTtlId) ?? LEDGER_TTLS[3]).minutes
      const ledger = ledgerState.status === 'ready' || ledgerState.status === 'refreshing' ? ledgerState.ledger : null
      const insight = ledger === null || resolved === null ? null : insightOf(ledger, resolved.prices, cacheMinutes)
      const pause = insight === null ? null : pauseLoss(ledger, pauseMinutes, insight.delta)
      const leaks = insight === null ? [] : topLeaks(ledger, resolved.prices, cacheMinutes, 5)
      const profile = ledger === null ? null : profileOf(ledger)
      const mixed = ledger === null || resolved === null
        ? null
        : mixedModelOf(ledger, models, resolved.prices, effectiveMode, writeId, now)

      // The what-if table re-reads the same ledger under other assumptions:
      // another price table, another cache lifetime, a context cap. Deltas are
      // computed against the same ledger, so the recorded bill stays the anchor.
      const scenarioModel = scenarioModelId === null
        ? selected
        : (models.find((model) => model.id === scenarioModelId) ?? selected)
      const scenarioResolved = scenarioModel === null ? null : resolvePrices(scenarioModel, effectiveMode, null, now)
      const scenarioMinutes = scenarioTtlId === null
        ? cacheMinutes
        : (LEDGER_TTLS.find((entry) => entry.id === scenarioTtlId) ?? LEDGER_TTLS[3]).minutes
      const capDigits = Number(String(capText).replace(/[^0-9]/g, ''))
      const capTokens = isFiniteNumber(capDigits) && capDigits > 0 ? capDigits : null
      const billTotal = cost !== null && isFiniteNumber(cost.total) ? cost.total : null
      const whatIf = ledger === null || resolved === null || scenarioResolved === null || billTotal === null
        ? null
        : whatIfOf(ledger, scenarioResolved.prices, resolved.prices, {
            bill: billTotal,
            steps: steps,
            turns: turns,
            capTokens: capTokens,
            ttlMinutes: scenarioMinutes,
            baseTtlMinutes: cacheMinutes,
          })
      const scorecard = ledger === null || resolved === null || billTotal === null
        ? null
        : scorecardOf(ledger, resolved.prices, { bill: billTotal, steps: steps, turns: turns, ttlMinutes: pauseMinutes })

      const compareRows = models.map((model) => {
        const own = resolvePrices(model, effectiveMode, writeId, now)
        const scale = tokenScaleOf(model)
        const scaled = usage === undefined ? undefined : scaleUsage(usage, scale)
        const priced = own === null || scaled === undefined ? null : computeCost(scaled, own.prices)
        const label = modelLabel(model, t)
        const tierLabel = own === null ? null : pickLabel(own.tier.label, t, own.tier.id)
        return {
          id: model.id,
          label: label,
          tierLabel: tierLabel,
          total: priced === null ? null : priced.total,
          selected: selected !== null && model.id === selected.id,
          prices: own === null ? null : own.prices,
          scale: scale,
        }
      })

      // Where each row overtakes the cheapest one: hold the prompt and output
      // counts fixed and vary only the miss/hit split, so the note answers
      // "at what hit rate would this table be the cheaper one".
      const pricedRows = compareRows.filter((row) => row.total !== null)
      const baselineRow = pricedRows.length === 0
        ? null
        : pricedRows.reduce((best, row) => (best === null || row.total < best.total ? row : best), null)
      for (const row of compareRows) {
        row.note = null
        if (baselineRow === null || row === baselineRow || row.prices === null || row.total === null) continue
        const be = breakEvenHitRate(usage, row.prices, baselineRow.prices)
        row.note = be === null
          ? { text: t('compare.neverCheaper'), crossed: false, muted: true }
          : {
            text: fill(t(be.aCheaperAbove ? 'compare.crossAbove' : 'compare.crossBelow'), { rate: percent(be.rate) }),
            crossed: hit !== null && (be.aCheaperAbove ? hit > be.rate : hit < be.rate),
            muted: false,
          }
      }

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
        if (mixed !== null) children.push(h(MixedCard, { key: 'mixed', t: t, mixed: mixed }))
        if (insight !== null) {
          children.push(h(RegretCard, { key: 'regret', t: t, insight: insight, bill: cost.total }))
          children.push(h('div', { key: 'insight-grid', className: 'cv-grid2' },
            h(PauseCard, {
              t: t,
              insight: insight,
              pause: pause,
              bill: cost.total,
              ttlId: pauseTtlId === null ? ttlIdOf(pauseMinutes) : pauseTtlId,
              onTtl: setPauseTtlId,
            }),
            h(ProfileCard, { t: t, profile: profile }),
          ))
          if (whatIf !== null && scorecard !== null) {
            const perStepNow = steps !== null && steps > 0 ? billTotal / steps : null
            const perTurnNow = turns !== null && turns > 0 ? billTotal / turns : null
            const ttlLabelOf = (minutes) => minutes === null
              ? t('pause.never')
              : minutes >= 60 ? (minutes / 60) + ' ' + t('time.hour') : minutes + ' ' + t('time.min')
            const exportReport = () => {
              if (insight === null || cost === null) return
              const scenarioLabel = modelLabel(scenarioModel, t) + ' · ' + t('whatif.ttl') + ' ' + ttlLabelOf(scenarioMinutes)
                + (capTokens === null ? '' : ' · ' + t('whatif.cap') + ' ' + tokenCount(capTokens))
              const tasks = [4, 8, 16].map((count) => {
                const one = scorecard.perTurn === null ? null : scorecard.perTurn * count
                return {
                  turns: count,
                  s1: one,
                  s09: one === null ? null : one / 0.9,
                  s075: one === null ? null : one / 0.75,
                }
              })
              const text = buildReport({
                meta: {
                  sessionId: String(costSessionId ?? 'session'),
                  generatedAt: new Date().toISOString(),
                  priceVersion: String(prices.version ?? ''),
                  modelLabel: modelLabel(selected, t),
                  tierLabel: resolved === null || resolved.tier === null || resolved.tier === undefined
                    ? t('bar.auto')
                    : pickLabel(resolved.tier.label, t, resolved.tier.id),
                },
                buckets: cost.rows.map((row) => ({
                  label: t(row.label),
                  tokens: row.tokens,
                  cost: row.cost,
                  share: cost.total !== null && cost.total > 0 ? row.cost / cost.total : null,
                })),
                bill: {
                  total: cost.total,
                  prompt: prompt,
                  steps: steps === null ? insight.steps : steps,
                  turns: turns,
                  perStep: perStepNow,
                  perTurn: perTurnNow,
                },
                insight: insight,
                pause: {
                  ttlLabel: ttlLabelOf(pauseMinutes),
                  cost: pause === null ? null : pause.cost,
                  buckets: insight.buckets.map((bucket) => ({
                    label: t(bucket.label),
                    count: bucket.count,
                    seconds: bucket.seconds,
                    tokens: bucket.tokens,
                    cost: bucket.cost,
                  })),
                },
                scenario: {
                  label: scenarioLabel,
                  bill: whatIf.bill,
                  totalDelta: whatIf.totalDelta,
                  perStep: whatIf.perStep,
                  perTurn: whatIf.perTurn,
                  regretCost: whatIf.regretCost,
                  pauseCost: whatIf.pauseCost,
                },
                score: scorecard,
                tasks: tasks,
              })
              downloadReport('cost-report-' + String(costSessionId ?? 'session').slice(0, 13) + '.md', text)
            }
            children.push(h(WhatIfCard, {
              key: 'whatif',
              t: t,
              models: models.map((model) => ({ id: model.id, label: modelLabel(model, t) })),
              selectedModelId: selected === null ? null : selected.id,
              scenarioModelId: scenarioModelId,
              onModel: setScenarioModelId,
              onTtl: setScenarioTtlId,
              capText: capText,
              onCap: setCapText,
              whatIf: whatIf,
              bill: billTotal,
              perStep: perStepNow,
              perTurn: perTurnNow,
              regretCost: insight.regretCost,
              pauseCost: pause === null ? null : pause.cost,
              onExport: exportReport,
            }))
            children.push(h(ScorecardCard, { key: 'score', t: t, score: scorecard }))
          }
          if (leaks.length > 0) children.push(h(LeaksCard, { key: 'leaks', t: t, rows: leaks }))
        } else if (ledgerState.status === 'loading') {
          children.push(h('div', { key: 'ledger-loading', className: 'cv-note' }, t('ledger.loading')))
        } else if (ledgerState.status === 'error') {
          children.push(h('section', { key: 'ledger-off', className: 'cv-card cv-ledger-off' },
            h('div', { className: 'cv-card-title' }, t('ledger.unavailable')),
            h('div', { className: 'cv-note' }, ledgerState.error),
          ))
        }
        children.push(h(PriceTable, {
          key: 'prices',
          t: t,
          models: models,
          selectedId: selected === null ? null : selected.id,
          selectedTierId: resolved === null || resolved.tier === null || resolved.tier === undefined ? null : resolved.tier.id,
          hit: hit,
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
        // The slot hands the bound session key to this factory, which is the
        // one thing the view cannot read for itself.
        inject: (sessionId) => ({ costSessionId: String(sessionId) }),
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
      effectiveInputPrice: effectiveInputPrice,
      breakEvenHitRate: breakEvenHitRate,
      tokenScaleOf: tokenScaleOf,
      scaleUsage: scaleUsage,
      mixedModelOf: mixedModelOf,
      MixedCard: MixedCard,
      Compare: Compare,
      PriceTable: PriceTable,
      hitRate: hitRate,
      donutArcs: donutArcs,
      barWidth: barWidth,
      unitPrice: unitPrice,
      pickLabel: pickLabel,
      modelLabel: modelLabel,
      readSelection: readSelection,
      saveSelection: saveSelection,
      mean: mean,
      median: median,
      promptAt: promptAt,
      growthAt: growthAt,
      avoidableAt: avoidableAt,
      gapAt: gapAt,
      gapBucketOf: gapBucketOf,
      rebuildDelta: rebuildDelta,
      insightOf: insightOf,
      pauseLoss: pauseLoss,
      topLeaks: topLeaks,
      profileOf: profileOf,
      duration: duration,
      clockOf: clockOf,
      cacheTtlMinutes: cacheTtlMinutes,
      ttlIdOf: ttlIdOf,
      fill: fill,
      LEDGER_TTLS: LEDGER_TTLS,
      GAP_BUCKETS: GAP_BUCKETS,
      RegretCard: RegretCard,
      PauseCard: PauseCard,
      LeaksCard: LeaksCard,
      ProfileCard: ProfileCard,
      WhatIfCard: WhatIfCard,
      ScorecardCard: ScorecardCard,
      ledgerCost: ledgerCost,
      ttlShift: ttlShift,
      whatIfOf: whatIfOf,
      scorecardOf: scorecardOf,
      signedMoney: signedMoney,
      buildReport: buildReport,
    }

    return module.exports
  },
})
