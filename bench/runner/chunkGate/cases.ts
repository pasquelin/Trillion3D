// The chunk gate proof's cases (`chunkGate.ts`), each with its expected outcome and its time bound,
// run in one browser: a fresh page each, the server's faults and policy set for it alone.
import { readdirSync } from 'node:fs'
import type { Browser } from 'playwright'
import { BASE, DIST, type Fault, type GateServer } from './server.ts'
import {
  PROBE_QUERY,
  askFamily,
  loadEngine,
  onlineEvents,
  opened,
  outcomeWithin,
  said,
  violations,
  type Outcome,
  type Violation,
} from './page.ts'

/** How long the server refuses every connection in the outage case, ms, and the most imports of
 *  the chunk it may see meanwhile: a loop would send far more. */
const OUTAGE_MS = 30_000
const OUTAGE_IMPORTS_MAX = 12

/** One case's line of the table. */
export type Row = {
  name: string
  browser: string
  expected: string
  observed: string
  ms: number | null
  pass: boolean
}

/** What every case of one browser shares: the server, the family's chunk by file name, and the
 *  words of failed imports gathered for the report (case f). */
type Run = { browser: Browser; server: GateServer; chunkName: string; wordings: string[] }

const chunkOf = (run: Run) => `${BASE}${run.chunkName}`
const open = (run: Run, csp?: string) => opened(run.browser, run.server, chunkOf(run), csp)
const browserName = (run: Run) => run.browser.browserType().name()

/** A case on a fresh page under `csp`: the bundle imported, `before` done, the family asked, its
 *  outcome read within `bound` ms; the page closed after. */
async function asked(run: Run, bound: number, before: () => void, csp?: string) {
  const { page, imports, close } = await open(run, csp)
  try {
    await loadEngine(page)
    before()
    await askFamily(page)
    const outcome = await outcomeWithin(page, bound)
    return { outcome, imports: imports.length, seen: await violations(page) }
  } finally {
    await close()
  }
}

/** Case a: the chunk fails once by `kind`, then is served: the family lands, re-imported. */
async function failsOnce(run: Run, name: string, kind: Fault['kind']): Promise<Row> {
  const bound = 15_000
  const fault = () => void run.server.control.faults.set(chunkOf(run), { kind, times: 1 })
  const { outcome, imports } = await asked(run, bound, fault)
  return {
    name,
    browser: browserName(run),
    expected: `lands, imported ≥ 2 times, within ${bound / 1000} s`,
    observed: said(outcome, imports),
    ms: outcome?.ms ?? null,
    pass: outcome?.landed === true && imports >= 2,
  }
}

/** Case b: a missing chunk under a policy that allows the bundle's folder — and, `probes` false,
 *  no probe —: `FAMILY_LOAD_FAILED` within the bound, never a wait. Returns the policy's violations
 *  too, for case e. */
async function missingUnderPolicy(run: Run, name: string, probes: boolean) {
  const bound = probes ? 10_000 : 20_000
  const { origin, control } = run.server
  const csp = `default-src 'self'; script-src ${origin}${BASE}${probes ? '' : "; connect-src 'none'"}`
  const missing = () => void control.faults.set(chunkOf(run), { kind: 'missing', times: Infinity })
  const { outcome, imports, seen } = await asked(run, bound, missing, csp)
  const row: Row = {
    name,
    browser: browserName(run),
    expected: `FAMILY_LOAD_FAILED within ${bound / 1000} s`,
    observed: said(outcome, imports),
    ms: outcome?.ms ?? null,
    pass: outcome?.code === 'FAMILY_LOAD_FAILED',
  }
  if (outcome?.message)
    run.wordings.push(`${row.browser} engine refusal (${name}): ${outcome.message}`)
  return { row, seen }
}

/** Case c: a policy whose `script-src` allows every file of the bundle but the family's chunk:
 *  `RESOURCE_BLOCKED_BY_POLICY` naming `script-src`, fast. */
async function chunkRefused(run: Run): Promise<Row> {
  const bound = 2_000
  const allowed = readdirSync(DIST)
    .filter((file) => file.endsWith('.js') && file !== run.chunkName)
    .map((file) => `${run.server.origin}${BASE}${file}`)
  const csp = `default-src 'self'; script-src ${allowed.join(' ')}`
  const { outcome, imports } = await asked(run, bound, () => {}, csp)
  const named = [outcome?.directive, outcome?.written, outcome?.message].some((words) =>
    words?.includes('script-src'),
  )
  return {
    name: 'c. script-src excludes the chunk',
    browser: browserName(run),
    expected: `RESOURCE_BLOCKED_BY_POLICY naming script-src within ${bound / 1000} s`,
    observed:
      outcome === undefined
        ? said(outcome, imports)
        : `${outcome.code ?? 'landed'} (directive ${outcome.directive}, written ${outcome.written}, blocked ${outcome.blocked})`,
    ms: outcome?.ms ?? null,
    pass: outcome?.code === 'RESOURCE_BLOCKED_BY_POLICY' && named,
  }
}

/** Case d: the server refuses every connection `OUTAGE_MS`, then comes back with no `online`
 *  event: the family does not settle meanwhile, imports its chunk at most `OUTAGE_IMPORTS_MAX`
 *  times, and lands after the recovery within the bound. */
async function outage(run: Run): Promise<Row> {
  const bound = 15_000
  const { page, imports, close } = await open(run)
  try {
    await loadEngine(page)
    await run.server.goDown()
    let early: Outcome | undefined, during: number
    try {
      await askFamily(page)
      early = await outcomeWithin(page, OUTAGE_MS)
      during = imports.length
    } finally {
      await run.server.comeBack()
    }
    const back = Date.now()
    const outcome = early ?? (await outcomeWithin(page, bound))
    const after = `${((Date.now() - back) / 1000).toFixed(1)} s after recovery; `
    const onlines = await onlineEvents(page)
    return {
      name: `d. outage ${OUTAGE_MS / 1000} s, recovery without online`,
      browser: browserName(run),
      expected: `no settle during outage, ≤ ${OUTAGE_IMPORTS_MAX} imports in it, lands ≤ ${bound / 1000} s after`,
      observed: `${early ? 'settled during the outage: ' : ''}${said(outcome, imports.length)}; ${during} imports during the outage; ${early ? '' : after}${onlines} online events`,
      ms: outcome?.ms ?? null,
      pass: !early && outcome?.landed === true && during <= OUTAGE_IMPORTS_MAX && onlines === 0,
    }
  } finally {
    await close()
  }
}

/** Case e: every `connect-src` violation of a refused probe still names its `t3d-probe` query. */
function probeBlockedUri(browser: string, seen: Violation[]): Row {
  const probes = seen.filter(({ effectiveDirective, violatedDirective }) =>
    [effectiveDirective, violatedDirective].some((directive) =>
      directive?.startsWith('connect-src'),
    ),
  )
  for (const { blockedURI, effectiveDirective, disposition } of probes.slice(0, 4))
    console.log(`  ${browser} probe violation: ${effectiveDirective} ${disposition} ${blockedURI}`)
  const kept = probes.filter(({ blockedURI }) => blockedURI.includes(`${PROBE_QUERY}=`))
  return {
    name: 'e. refused probe keeps t3d-probe',
    browser,
    expected: 'every connect-src violation names the t3d-probe query',
    observed: `${kept.length} of ${probes.length} keep it${probes[0] ? `, e.g. ${probes[0].blockedURI}` : ''}`,
    ms: null,
    pass: probes.length > 0 && kept.length === probes.length,
  }
}

/** Case f: the browser's own words for a failed dynamic import — a 404, a 503, a reset socket. */
async function importWording(run: Run): Promise<Row> {
  const { page, close } = await open(run)
  const name = browserName(run)
  const failures = {
    missing: `${BASE}t3d-absent.js`,
    unavailable: chunkOf(run),
    reset: chunkOf(run),
  }
  const read: { kind: string; name: string }[] = []
  try {
    for (const [kind, path] of Object.entries(failures)) {
      run.server.control.faults.set(path, { kind: kind as Fault['kind'], times: 1 })
      const error = await page.evaluate(async (url) => {
        try {
          await import(url)
          return { name: 'none', message: 'imported' }
        } catch (error) {
          return { name: (error as Error).name, message: (error as Error).message }
        }
      }, `${path}?wording=${kind}`)
      read.push({ kind, name: error.name })
      run.wordings.push(`${name} raw import (${kind}): ${error.name}: ${error.message}`)
    }
  } finally {
    await close()
  }
  return {
    name: 'f. failed import wording',
    browser: name,
    expected: 'a TypeError for each failure (words listed below)',
    observed: read.map(({ kind, name }) => `${kind} ${name}`).join(', '),
    ms: null,
    pass: read.length === 3 && read.every(({ name }) => name === 'TypeError'),
  }
}

/** Every case in `browser`, in turn. */
export async function cases(
  browser: Browser,
  server: GateServer,
  chunkName: string,
  wordings: string[],
) {
  const run: Run = { browser, server, chunkName, wordings }
  const rows: Row[] = []
  rows.push(await failsOnce(run, 'a. chunk 503 once, then served', 'unavailable'))
  rows.push(await failsOnce(run, 'a. chunk reset once, then served', 'reset'))
  rows.push((await missingUnderPolicy(run, 'b. missing chunk, probes allowed', true)).row)
  const unprobed = await missingUnderPolicy(run, 'b. missing chunk, connect-src none', false)
  rows.push(unprobed.row)
  rows.push(await chunkRefused(run))
  rows.push(await outage(run))
  rows.push(probeBlockedUri(browserName(run), unprobed.seen))
  rows.push(await importWording(run))
  return rows
}
