// Pure offline converter. Time fields in OpenAlgo are Unix seconds.
function requireValue(ok, message) {
  if (!ok) throw new Error(message)
}

function sessionResolver(csv) {
  const rows = csv.trim().split(/\r?\n/)
  requireValue(rows.shift() === 'date,open,close' && rows.length && rows.length <= 20000,
    'Supply an ordered IST session CSV with date,open,close.')
  const spans = rows.map(row => {
    const match = /^(\d{4}-\d\d-\d\d),([01]\d|2[0-3]):([0-5]\d),([01]\d|2[0-3]):([0-5]\d)$/.exec(row)
    requireValue(match, 'Invalid session row. Use YYYY-MM-DD,HH:MM,HH:MM.')
    const [, day, h, m, H, M] = match
    const midnight = Date.parse(day + 'T00:00:00Z') / 1000
    requireValue(Number.isFinite(midnight) && new Date(midnight * 1000).toISOString().startsWith(day),
      'Invalid session date.')
    const start = midnight + (+h * 60 + +m - 330) * 60
    const end = midnight + (+H * 60 + +M - 330) * 60
    requireValue(start < end, 'Invalid opening or closing time.')
    return { start, end }
  })
  const lookup = new Map()
  spans.forEach(({ start, end }, i) => {
    requireValue(!i || start >= spans[i - 1].end, 'Overlapping or unordered sessions.')
    const key = Math.floor((start + 19800) / 86400)
    if (!lookup.has(key)) lookup.set(key, [])
    lookup.get(key).push(i)
  })
  const days = [...lookup.values()].map(indices => spans[indices[0]].start)
  const ranges = new Map()
  return function resolve(p) {
    requireValue(Number.isSafeInteger(p.time_t) && Number.isSafeInteger(p.offset) &&
      Number.isFinite(p.price) && p.time_t > 0 && p.time_t < 4102444800, 'Invalid FYERS point.')
    if (!p.offset) return { time: p.time_t, price: p.price }
    if (p.interval === '1D') {
      const day = days.indexOf(p.time_t)
      requireValue(day >= 0 && days[day + p.offset] !== undefined,
        'Daily anchor must start on a known session open and stay within the calendar.')
      return { time: days[day + p.offset], price: p.price }
    }
    requireValue(/^[1-9]\d{0,3}$/.test(p.interval) && Number(p.interval) <= 1440,
      'Only intraday minute offsets are supported.')
    const step = Number(p.interval) * 60
    const index = lookup.get(Math.floor((p.time_t + 19800) / 86400))?.find(i =>
      spans[i].start <= p.time_t && p.time_t < spans[i].end)
    requireValue(index !== undefined && (p.time_t - spans[index].start) % step === 0,
      'Missing session or misaligned FYERS bar at ' + p.time_t)
    if (!ranges.has(step)) {
      requireValue(ranges.size < 40, 'Too many distinct source intervals.')
      let count = 0
      ranges.set(step, spans.map(({start, end}) => {
        const first = count
        count += Math.ceil((end - start) / step)
        return { first, count }
      }))
    }
    const bars = ranges.get(step)
    const pos = bars[index].first + (p.time_t - spans[index].start) / step + p.offset
    requireValue(pos >= 0 && pos < bars.at(-1).count, 'Offset runs beyond the supplied calendar.')
    let lo = 0, hi = bars.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (bars[mid].count <= pos) lo = mid + 1
      else hi = mid
    }
    return { time: spans[lo].start + (pos - bars[lo].first) * step, price: p.price }
  }
}

function translateDrawing(source, anchors, zIndex) {
  const state = source.state
  const type = source.type
  const tools = new Map([
    ['LineToolTrendLine', ['trend-line', 2]], ['LineToolRectangle', ['rectangle', 2]],
    ['LineToolVertLine', ['vertical-line', 1]],
    ['LineToolHorzRay', ['horizontal-ray', 1]], ['LineToolHorzLine', ['horizontal-line', 1]],
    ['LineToolBrush', ['brush', anchors.length]], ['LineToolAnchoredVWAP', ['anchored-vwap', 1]],
    ['LineToolRiskRewardLong', ['long-position', anchors.length]],
    ['LineToolRiskRewardShort', ['short-position', anchors.length]],
    ['LineToolParallelChannel', ['disjoint-channel', 3]], ['LineToolDisjointAngle', ['polyline', 3]],
  ])
  const [tool, size] = tools.get(type) || []
  requireValue(tool && anchors.length === size && (tool !== 'brush' || size >= 1),
    'Unsupported tool or anchor count at ' + source.id + ' (' + type + ')')
  const color = state.linecolor ?? state.color ?? state.level2?.color ?? state.styles?.VWAP?.color
  const safeColor = c => typeof c === 'string' && /^(#[a-f0-9]{3,8}|rgba?\([0-9.,% ]{5,60}\))$/i.test(c)
  requireValue(safeColor(color), 'Unsupported line color on ' + source.id)
  const style = { color, lineWidth: state.linewidth ?? state.level2?.lineWidth ?? 1,
    lineStyle: ['solid', 'dotted', 'dashed'][state.linestyle ?? 0],
    extendLeft: !!state.extendLeft, extendRight: !!state.extendRight }
  requireValue(style.lineStyle && Number.isFinite(style.lineWidth) && style.lineWidth > 0 &&
    style.lineWidth <= 20, 'Invalid line settings on ' + source.id)
  if (state.showPrice !== undefined) style.showLabels = !!state.showPrice
  if (state.backgroundColor) {
    requireValue(safeColor(state.backgroundColor), 'Invalid fill color.')
    Object.assign(style, { fill: !!state.fillBackground, fillColor: state.backgroundColor, fillOpacity: 1 })
  }
  const d = { id: 'fyers:' + source.id, tool, points: anchors, style, zIndex,
    visible: state.visible !== false, locked: !!state.frozen, paneIndex: 0 }
  const label = state.text || state.labelText
  if (label && state.showLabel !== false && state.labelVisible !== false) {
    requireValue(typeof label === 'string' && label.length < 4096, 'Invalid label.')
    d.text = { value: label }
  }
  const [a, b, c] = anchors
  let note = ''
  if (tool === 'brush' && size === 1) {
    d.points = [a, {...a}]
    note = 'Single brush point repeated at the same time and price for a zero-length stroke'
  } else if (tool === 'rectangle' && (style.extendRight || style.extendLeft)) {
    d.tool = 'fib-retracement'
    style.color = 'rgba(0,0,0,0)'
    style.levels = [0, 1].map(ratio => ({ ratio, color }))
    style.showLabels = false
    note = 'Extended zone using two Fib levels'
  } else if (tool === 'disjoint-channel') {
    requireValue(a.time === c.time && a.time !== b.time, 'Unsupported channel orientation.')
    d.points = [...anchors, { time: b.time, price: b.price + (c.price - a.price) }]
    note = 'Parallel boundaries with a derived fourth corner on a linear price scale'
  } else if (tool === 'polyline') {
    style.fill = false
    note = 'Three original handles only, no inferred second boundary'
  } else if (tool.endsWith('-position')) {
    const sign = tool === 'long-position' ? 1 : -1
    const ticks = state.riskSize / state.qty / state.stopLevel
    // The original Today indices have known ticks. Other symbols must supply
    // an exact, positive whole-paise tick via the position's own risk inputs.
    const tickPaise = state.symbol === 'BSE:SENSEX-INDEX' ? 1 :
      /^NSE:(NIFTY50|NIFTYBANK|FINNIFTY|MIDCPNIFTY)-INDEX$/.test(state.symbol) ? 5 :
      Math.round(ticks * 100)
    const paise = Math.round(a.price * 100)
    // Older two-handle positions use the second handle for duration. Its
    // cursor price can differ from entry. Check both amounts independently.
    const legacy = size === 2 && state.lotSize === 1 &&
      Math.abs(state.accountSize - state.riskSize - state.amountStop) <= 0.005 &&
      Math.abs(state.accountSize + state.qty * state.profitLevel * tickPaise / 100 - state.amountTarget) <= 0.005
    requireValue((legacy || ([3, 4].includes(size) && b.price === a.price)) && Math.abs(paise / 100 - a.price) < 1e-8 &&
      [state.profitLevel, state.stopLevel].every(x => Number.isSafeInteger(x) && x > 0 && x < 1e8) &&
      [state.qty,state.riskSize].every(v=>Number.isFinite(v)&&v>0) &&
      Number.isSafeInteger(tickPaise) && tickPaise>0 &&
      [state.profitLevel,state.stopLevel].every(v=>Number.isSafeInteger(paise+v*tickPaise)) &&
      Math.abs(ticks - tickPaise / 100) < 1e-9 && safeColor(state.profitBackground) && safeColor(state.stopBackground),
      'Cannot confirm position tick size or settings on ' + source.id)
    d.points = [a, { time: b.time, price: (paise + sign * tickPaise * state.profitLevel) / 100 },
      { time: b.time, price: (paise - sign * tickPaise * state.stopLevel) / 100 }]
    d.props = { showPrices: true, showLossSize: false, profitColor: state.profitBackground,
      lossColor: state.stopBackground }
    Object.assign(style, { fillOpacity: 1, showLabels: true })
    note = legacy ? 'Two-handle position uses first entry price, second time, and validated stop and target ticks. Cursor price in backup.' :
      'Position annotation with target and stop from ticks. Auxiliary tracking points in report only'
  } else if (tool === 'anchored-vwap') {
    requireValue(state.inputs?.source === 'hlc3', 'Expected HLC3 for anchored VWAP.')
    d.props = { source: 'hlc3', showBands: false }
    note = 'VWAP anchor only. Curve depends on chart volume and history'
  }
  return { drawing: d, note }
}

function convertWorkspace(archive, workspace, csv, now = Date.now()) {
  const symbol = 'NSE:NIFTY50-INDEX'
  requireValue(archive?.format === 'fyers-drawings' && archive.version === 1 && archive.symbol === symbol &&
    Array.isArray(archive.drawings) && archive.count === archive.drawings.length &&
    archive.count > 0 && archive.count <= 10000, 'Expected a complete FYERS NIFTY 50 archive.')
  requireValue(workspace?.kind === 'workspace' && workspace.version === 1 && Array.isArray(workspace.panes),
    'Export an OpenAlgo workspace first.')
  const result = structuredClone(workspace)
  const targets = result.panes.filter(p => p.exchange === 'NSE_INDEX' && p.symbol === 'NIFTY')
  requireValue(targets.length === 1, 'Use exactly one NSE_INDEX NIFTY pane.')
  const pane = targets[0]
  const doc = pane.chart.drawings ?? { version: 2, drawings: [] }
  requireValue(doc.version === 2 && Array.isArray(doc.drawings), 'Unsupported drawing document.')
  const existing = new Map(doc.drawings.map(d => [d.id, d]))
  requireValue(existing.size === doc.drawings.length, 'Duplicate drawing IDs in workspace.')
  const resolve = sessionResolver(csv)
  const ids = new Set()
  const counts = new Map()
  const report = []
  let points = 0, offsets = 0, added = 0
  const previous = doc.drawings.reduce((n, d) => Math.max(n, d.zIndex || 0), 0)
  for (const source of archive.drawings) {
    requireValue(source?.state?.symbol === symbol && typeof source.id === 'string' &&
      /^[a-zA-Z0-9_-]{1,96}$/.test(source.id) && !ids.has(source.id) &&
      Array.isArray(source.points) && source.points.length, 'Mixed, duplicate or invalid FYERS records.')
    ids.add(source.id)
    counts.set(source.type, (counts.get(source.type) ?? 0) + 1)
    const anchors = source.points.map(resolve)
    points += anchors.length
    offsets += source.points.filter(p => p.offset !== 0).length
    const { drawing, note } = translateDrawing(source, anchors, previous + added + 1)
    const old = existing.get(drawing.id)
    if (old) {
      requireValue(old.tool === drawing.tool && old.points.length === drawing.points.length &&
        old.points.every((p, i) => p.time === drawing.points[i].time && p.price === drawing.points[i].price),
        'Conflicting drawing ' + drawing.id + '. Resolve edits before reimporting.')
    } else {
      doc.drawings.push(drawing)
      added++
    }
    report.push({ id: drawing.id, from: source.type, to: drawing.tool, anchors,
      output: drawing.points, note, status: old ? 'kept' : 'added' })
  }
  requireValue(points === archive.points && offsets === archive.offsets && counts.size === Object.keys(archive.counts).length &&
    [...counts].every(([key, value]) => archive.counts[key] === value), 'Archive totals do not match.')
  pane.chart.drawings = doc
  // A saved logical range indexes the previous history window. Restoring it
  // against a shorter feed can put every candle to the left of the screen.
  delete pane.chart.viewport
  delete pane.chart.barSpacing
  const scale = pane.chart.panes?.[0]?.priceScale
  if (scale) {
    requireValue(scale.mode === 'linear' || scale.mode === undefined, 'Use a linear NIFTY price scale.')
    scale.autoScale = true
    delete scale.range
    scale.fixedRange = null
  }
  result.activePaneId = pane.id
  result.id = 'fyers-nifty-' + now
  result.name = 'NIFTY · FYERS drawings (' + archive.count + ')'
  result.createdAt = result.updatedAt = now
  requireValue(new TextEncoder().encode(JSON.stringify(result)).length <= 5 * 1024 * 1024,
    'The result exceeds OpenAlgo’s 5 MiB workspace limit.')
  return { workspace: result, added, points, offsets, report }
}

function verifyWorkspace(report, workspace) {
  const matching = workspace.panes.filter(p => p.symbol === 'NIFTY' && p.exchange === 'NSE_INDEX')
  requireValue(matching.length === 1, 'Expected exactly one NIFTY spot chart.')
  const rows = matching[0].chart.drawings.drawings
  const saved = new Map(rows.map(d => [d.id, d]))
  requireValue(saved.size === rows.length, 'Duplicate IDs in saved workspace.')
  let anchors = 0
  for (const entry of report) {
    const actual = saved.get(entry.id)
    requireValue(actual?.tool === entry.to && actual.points.length === entry.output.length &&
      actual.points.every((p, i) => p.time === entry.output[i].time && p.price === entry.output[i].price),
      'Missing or changed tool, time or price for ' + entry.id)
    anchors += actual.points.length
  }
  return anchors
}

if (typeof module !== 'undefined') module.exports = { sessionResolver, convertWorkspace, translateDrawing, verifyWorkspace }
