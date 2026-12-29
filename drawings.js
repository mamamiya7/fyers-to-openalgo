// Only parse the clipboard attribute. Never attach pasted markup to the document.
function readDrawings(html, expected) {
  if (!html || html.length > 16 * 1024 * 1024) {
    throw Error('Paste the original rich selection from FYERS (up to 16 MiB).')
  }
  const matches = html.matchAll(/\sdata-tradingview-clip\s*=\s*(["'])(.*?)\1/gs)
  const first = matches.next().value
  if (!first || !matches.next().done) throw Error('Copy one drawing selection from the Object Tree.')
  const named = { quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: '\u00a0' }
  const json = first[2].replace(/&(quot|amp|lt|gt|apos|nbsp|#\d+|#x[0-9a-fA-F]+);/g,
    (_, key) => named[key] ?? String.fromCodePoint(Number(key.slice(1).replace(/^x/, '0x'))))
  let sources
  try { sources = JSON.parse(json)?.sources } catch { throw Error('Malformed selection. Copy it again.') }
  if (!Array.isArray(sources) || !sources.length || sources.length > 10000) {
    throw Error('Expected 1 to 10,000 drawings.')
  }
  if (expected !== undefined && expected !== sources.length) {
    throw Error('Copied ' + sources.length + ' items. Check the expected count and reselect.')
  }
  return validateDrawings(sources.map(item => item?.type === 'drawing' ? item.source : null))
}

function validateDrawings(records) {
  const ids = new Set()
  const counts = new Map()
  let symbol, points = 0, offsets = 0
  const drawings = records.map((d, i) => {
    if (typeof d?.type !== 'string' || !/^LineTool\w+$/.test(d.type) ||
        typeof d.id !== 'string' || !d.id || typeof d.state?.symbol !== 'string' ||
        !d.state.symbol.trim() || !Array.isArray(d.points) || !d.points.length) {
      throw Error('Unsupported or incomplete drawing at item ' + (i + 1) + '. Select drawings only.')
    }
    symbol ??= d.state.symbol
    if (symbol !== d.state.symbol) throw Error('Mixed symbols. Copy one instrument at a time.')
    if (ids.has(d.id)) throw Error('Duplicate drawing ID. Check your selection.')
    ids.add(d.id)
    for (const p of d.points) {
      if (!Number.isSafeInteger(p?.time_t) || !Number.isFinite(p.price) ||
          !Number.isSafeInteger(p.offset) || (p.offset && (typeof p.interval !== 'string' || !p.interval.trim()))) {
        throw Error('Unrecognized anchor at item ' + (i + 1) + '. No data exported.')
      }
      points++
      if (p.offset) offsets++
    }
    counts.set(d.type, (counts.get(d.type) || 0) + 1)
    return d
  })
  return { format: 'fyers-drawings', version: 1, symbol, count: drawings.length,
    points, offsets, counts: Object.fromEntries(counts), drawings }
}

if (typeof module !== 'undefined') module.exports = { readDrawings, validateDrawings }
