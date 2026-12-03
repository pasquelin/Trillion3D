// The on-demand family imports through their origin's connectivity gate, proved in a browser with
// no GPU (#1629): a blank page imports the built CDN bundle (`dist/trillion3d.module.js`) and asks
// one family by its public call, `ragdoll.catalogue()` — a chunk of its own that runs nothing —,
// while the local server under this script's hand (`server.ts`) fails that chunk, refuses every
// connection, or sends the page a Content-Security-Policy. Each case (`cases.ts`) has its expected
// outcome and its time bound; a pass/fail table closes the run, whose exit code is 1 when a case
// failed.
//
//   pnpm run build                               # the bundle under dist/, needed first
//   node bench/runner/chunkGate/chunkGate.ts
//
// Chromium is the system Chrome of the bench (`launchChrome`); Firefox and WebKit run too where
// Playwright's own builds are installed (`npx playwright install firefox webkit`), else are skipped
// with the reason printed. The browser runs under the machine's bench lock.
import { existsSync } from 'node:fs'
import { firefox, webkit, type BrowserType, type LaunchOptions } from 'playwright'
import { tableLines } from '../../core/table.ts'
import { takeBenchLock } from '../../dawn/runs/lock.ts'
import { assertBrowserEntryPoint, launchChrome } from '../harness/chrome.ts'
import { cases, type Row } from './cases.ts'
import { BASE, familyChunk, gateServer } from './server.ts'

/** The browsers past the system Chrome: Playwright's own, where installed. */
const OTHERS: [string, BrowserType][] = [
  ['firefox', firefox],
  ['webkit', webkit],
]

/** Every launch headless, what the browser writes on its standard error printed as it comes —
 *  a crash's own words —, Playwright's own launch lines left out. */
const LAUNCH: LaunchOptions = {
  headless: true,
  logger: {
    isEnabled: (name) => name === 'browser',
    log: (_name, _severity, message) => {
      if (/\[err\]/.test(String(message))) console.log(`  [browser] ${String(message)}`)
    },
  },
}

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
const chunkName = familyChunk()
const release = takeBenchLock('chunk gate proof')
const server = await gateServer()
const rows: Row[] = [],
  wordings: string[] = [],
  skipped: string[] = []
const shared = { server, chunkName, wordings }
/** A row as its case ends: kept for the table, and printed at once. */
const told = (row: Row) => {
  rows.push(row)
  console.log(tableLines(HEAD, [cells(row)])[2])
}
try {
  console.log(`chunk ${chunkName}, served at ${server.origin}${BASE}`)
  console.log(tableLines(HEAD, []).join('\n'))
  await cases('chrome', () => launchChrome(LAUNCH), shared, told)
  for (const [name, type] of OTHERS) {
    const path = type.executablePath()
    if (existsSync(path)) await cases(name, () => type.launch(LAUNCH), shared, told)
    else skipped.push(`${name}: Playwright's build is not installed (${path} absent)`)
  }
} finally {
  await server.close()
  release()
}
report(rows, wordings, skipped)
process.exit(rows.every(({ pass }) => pass) ? 0 : 1)
