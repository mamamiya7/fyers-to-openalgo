'use strict'
const { validateDrawings } = require('./drawings')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const key = ({layout, pane, symbol}) => JSON.stringify([layout, pane, symbol])
const stable = value => JSON.stringify(value, (_, v) =>
  v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v)

function plan(archive) {
  const tasks = []
  assert.equal(archive.format, 'fyers-watchlist-archive')
  assert.equal(archive.version, 1)
  assert(archive.symbols.length && archive.layouts.length)
  assert.equal(new Set(archive.symbols).size, archive.symbols.length)
  archive.layouts.forEach(({index, panes}, layout) => {
    assert.equal(index, layout)
    assert(panes.length)
    for (let pane = 1; pane <= panes.length; pane++) {
      for (const symbol of archive.symbols) {
        assert(/^[A-Z0-9_]+:[A-Z0-9_.& -]+$/i.test(symbol))
        tasks.push({layout, pane, symbol})
      }
    }
  })
  return tasks
}

// Every pane gets a separate job. A count check never substitutes for a capture.
async function runJobs(archive, adapter, checkpoint) {
  const done = new Set(archive.captures.map(key))
  const failed = new Set()
  archive.failures = []
  for (const task of plan(archive)) {
    if (done.has(key(task)) || failed.has(task.layout)) continue
    try {
      const {count, drawings} = await adapter.read(task)
      assert.equal(count, drawings.length)
      if (count) assert.equal(validateDrawings(drawings).symbol, task.symbol)
      const refs = drawings.map(d => archive.records.push(d) - 1)
      archive.captures.push({...task, refs})
      done.add(key(task))
    } catch (error) {
      archive.failures.push({...task, reason: error.code === 'ERR_ASSERTION'
        ? 'Unexpected symbol, record or count' : String(error.message).split('\n')[0].slice(0, 150)})
      failed.add(task.layout)
      if (error.fatal) { await checkpoint(archive); throw error }
    }
    await checkpoint(archive)
  }
}

function summarize(a) {
  const tasks = plan(a)
  const todo = new Set(tasks.map(key))
  const checks = new Map((a.paneAudit || []).map(r => [key(r),r.count]))
  const groups = new Map(a.symbols.map(s => [s, new Map()]))
  const grid = new Map()
  for (const c of a.captures) {
    assert(todo.delete(key(c)), 'Duplicate or unexpected capture')
    const drawings = c.refs.map(i => {
      assert(Number.isSafeInteger(i) && i >= 0 && i < a.records.length)
      return a.records[i]
    })
    if (drawings.length) assert.equal(validateDrawings(drawings).symbol, c.symbol)
    if (checks.has(key(c))) assert.equal(checks.get(key(c)), drawings.length)
    grid.set(key(c), drawings.length)
    const byId = groups.get(c.symbol)
    for (const [pos,d] of drawings.entries()) {
      const id = d.linkKey ? 'link:' + d.linkKey : 'id:' + d.id
      if (!byId.has(id)) byId.set(id, new Map())
      const versions = byId.get(id)
      const fingerprint = stable([d.type, d.points, d.state])
      if (!versions.has(fingerprint)) versions.set(fingerprint, {ref:c.refs[pos], occurrences:0})
      versions.get(fingerprint).occurrences++
    }
  }
  const coverage = tasks.map(t => {
    const k = key(t)
    const status = grid.has(k) ? 'captured' : checks.has(k) ? 'count-only' : 'unchecked'
    return {...t, status, count:grid.get(k) ?? checks.get(k) ?? null}
  })
  const instruments = [], conflicts = [], exports = []
  for (const [symbol, byId] of groups) {
    const drawings = []
    let variants = 0, occurrences = 0
    for (const [id,versions] of byId) {
      const refs = [...versions.values()].sort((x,y) => y.occurrences-x.occurrences || x.ref-y.ref)
      variants += refs.length
      occurrences += refs.reduce((n,r) => n+r.occurrences,0)
      if (refs.length > 1) conflicts.push({symbol,id,versions:refs})
      drawings.push(a.records[refs[0].ref])
    }
    const record = {...validateDrawings(drawings),symbol}
    instruments.push({symbol, occurrences, unique:byId.size, variants, points:record.points,
      offsets:record.offsets, tools:record.counts})
    exports.push(record)
  }
  const layoutsCovered = new Set(a.captures.map(c=>JSON.stringify([c.layout,c.symbol]))).size
  const report = {watchlist:a.watchlist, capturedAt:a.capturedAt, layouts:a.layouts,
    layoutsCovered, layoutsExpected:a.layouts.length*a.symbols.length,
    tasks:tasks.length, captured:grid.size, checked:coverage.filter(t=>t.count!==null).length,
    complete:!todo.size, unique:instruments.reduce((n,i)=>n+i.unique,0),
    instruments, conflicts, coverage, failures:a.failures || []}
  return {report,exports}
}

function writeReport(archive, directory) {
  const {report,exports} = summarize(archive)
  fs.mkdirSync(directory,{recursive:true,mode:0o700})
  function save(name,obj) {
    fs.writeFileSync(path.join(directory,name),JSON.stringify(obj,null,2),{flag:'wx',mode:0o600})
  }
  save('inventory.json',report)
  exports.forEach((e,i)=>save((i+1)+'-'+e.symbol.replace(/[^a-z0-9_-]/gi,'_')+'.json',e))
  console.table(report.instruments.map(({symbol,occurrences,unique,variants})=>
    ({symbol,occurrences,unique,variants})))
  console.log('Unique IDs',report.unique,'| Captures',report.captured,'of',report.tasks,
    '| Versions requiring review',report.conflicts.length)
  return report
}

module.exports = {key, plan, runJobs, summarize, writeReport}
if (require.main === module) {
  const [file, directory] = process.argv.slice(2)
  if (!file || !directory) throw Error('Usage: node batch.js raw.json new-directory')
  writeReport(JSON.parse(fs.readFileSync(file,'utf8')),directory)
}
