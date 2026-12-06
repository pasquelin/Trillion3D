// The on-demand family imports through their origin's connectivity gate, proved in a browser with
// no GPU (#1629): a blank page imports the built CDN bundle (`dist/trillion3d.module.js`) and asks
// one family by its public call, `ragdoll.catalogue()` — a chunk of its own that runs nothing —,
// while the local server under this script's hand (`server.ts`) fails that chunk, refuses every
// connection, or sends the page a Content-Security-Policy. Each case (`cases.ts`) has its expected
// outcome and its time bound; a pass/fail table closes the run, whose exit code is 1 when a case
// failed.
//
//   pnpm run build                               # the bundle under dist/, needed first
//   node bench/runner/chunkGate/chunkGate.ts [--only <letters>] [--repeat <n>] [--logs <dir>]
//
// Every signal this process sends is printed with its caller (`signals.ts`); Playwright's own log
// of the browser's process and protocol goes to a file with
// `DEBUG=pw:browser,pw:protocol DEBUG_FILE=<file>` before the command.
//
// `--outage <s>` sets how long case d keeps the server down (30 by default), `--outage-by reset`
// keeps it listening and resets each connection instead of closing it (`close`, the default).
// `--only d` (or `--only a,d`) runs those cases alone, `--repeat 5` the whole run five times;
// `--logs` is where each case's browser standard error and Chrome's crash dumps (`crash/`) go, a
// folder of the system's temporary one by default.
//
// Chromium is the bench's headless Chrome, Chrome for Testing (`launchChromeServer`), logging on
// its standard error (`--enable-logging=stderr --v=1`) and writing crash dumps; Firefox and WebKit
// run too where Playwright's own builds are installed (`npx playwright install firefox webkit`),
// else are skipped with the reason printed. The browser runs under the machine's bench lock.
import { existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium, firefox, webkit } from 'playwright'
import { tableLines } from '../../core/table.ts'
import { takeBenchLock } from '../../dawn/runs/lock.ts'
import { assertBrowserEntryPoint, launchChromeServer } from '../harness/chrome.ts'
import { OUTAGE_MS, type Row } from './cases.ts'
import { runCases, type Launcher, type Logs } from './runner.ts'
import { BASE, familyChunk, gateServer } from './server.ts'
import { traceSignals } from './signals.ts'

const { values: options } = parseArgs({
  options: {
    only: { type: 'string' },
    repeat: { type: 'string' },
    logs: { type: 'string' },
    outage: { type: 'string' },
    'outage-by': { type: 'string' },
  },
})
const outageMs = Number(options.outage ?? OUTAGE_MS / 1000) * 1000 || OUTAGE_MS
const outageBy = options['outage-by'] ?? 'close'
if (outageBy !== 'close' && outageBy !== 'reset')
  throw new Error(`--outage-by takes close or reset, not ${outageBy}`)
const only = options.only?.split(/[\s,]+/).filter(Boolean)
const repeat = Math.max(1, Number(options.repeat ?? 1) || 1)
const dir = resolve(options.logs ?? join(tmpdir(), 'trillion3d-chunk-gate'))
const logs: Logs = { dir, crashes: join(dir, 'crash') }
mkdirSync(logs.crashes, { recursive: true })

/** The bench's headless Chrome, its logging on its standard error and its crash dumps under `logs.crashes`
 *  — Playwright turns them off by default (`--disable-breakpad`). */
const CHROME: Launcher = {
  label: 'chrome',
  type: chromium,
  start: () =>
    launchChromeServer({
      headless: true,
      args: ['--enable-logging=stderr', '--v=1', `--crash-dumps-dir=${logs.crashes}`],
      ignoreDefaultArgs: ['--disable-breakpad'],
    }),
}
/** The browsers past Chrome: Playwright's own, where installed. */
const OTHERS: Launcher[] = [firefox, webkit].map((type) => ({
  label: type.name(),
  type,
  start: () => type.launchServer({ headless: true }),
}))

const HEAD = ['Case', 'Browser', 'Expected', 'Observed', 'Page ms', 'Result']
const cells = (row: Row) => [
  row.name,
  row.browser,
  row.expected,
  row.observed.replaceAll('|', '/'),
  row.ms === null ? '—' : Math.round(row.ms),
  row.pass ? 'pass' : 'FAIL',
]

/** The table of every row, the words of the failed imports, and what was skipped. */
function report(rows: Row[], wordings: string[], skipped: string[]) {
  console.log(`\n${tableLines(HEAD, rows.map(cells)).join('\n')}`)
  console.log(`\nWords of the failed imports:\n${wordings.map((line) => `  ${line}`).join('\n')}`)
  if (skipped.length) console.log(`\nSkipped:\n${skipped.map((line) => `  ${line}`).join('\n')}`)
}

assertBrowserEntryPoint()
// Before any launch: a signal this process sends is said with its caller.
traceSignals((line) => console.log(`  [signal] ${line}`))
const chunkName = familyChunk()
const release = takeBenchLock('chunk gate proof')
const server = await gateServer(outageBy)
const rows: Row[] = [],
  wordings: string[] = [],
  skipped: string[] = []
const shared = { server, chunkName, wordings, outageMs }
/** A row as its case ends: kept for the table, and printed at once. */
const told = (row: Row) => {
  rows.push(row)
  console.log(tableLines(HEAD, [cells(row)])[2])
}
const launchers = [CHROME]
for (const launcher of OTHERS) {
  const path = launcher.type.executablePath()
  if (existsSync(path)) launchers.push(launcher)
  else skipped.push(`${launcher.label}: Playwright's build is not installed (${path} absent)`)
}
try {
  console.log(`chunk ${chunkName}, served at ${server.origin}${BASE}; logs under ${logs.dir}`)
  console.log(tableLines(HEAD, []).join('\n'))
  for (let round = 1; round <= repeat; round++)
    for (const launcher of launchers) {
      const label = repeat > 1 ? `${launcher.label} #${round}` : launcher.label
      await runCases({ ...launcher, label }, shared, told, only, logs)
    }
} finally {
  await server.close()
  release()
}
report(rows, wordings, skipped)
process.exit(rows.every(({ pass }) => pass) ? 0 : 1)
