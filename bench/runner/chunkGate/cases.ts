// The chunk gate proof's cases (`chunkGate.ts`), each with its expected outcome and its time bound,
// run by `runner.ts`: a fresh page each, the server's faults and policy set for it alone.
import { readdirSync } from 'node:fs'
import type { Browser, Page } from 'playwright'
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
  type Watch,
} from './page.ts'

/** How long the server refuses every connection in the outage case by default, ms — past the
 *  gate's longest wait, 8 s — and the most imports of the chunk it may see meanwhile: a loop would
 *  send far more. 15 s, not 30: a launched Chrome ends on a SIGTERM no process of the proof sends
 *  about 30 s into a long outage (#1635). */
export const OUTAGE_MS = 15_000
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
export type Shared = {
  server: GateServer
  chunkName: string
  wordings: string[]
  /** How long the outage case keeps the server down, ms (`OUTAGE_MS` by default). */
  outageMs: number
}
/** One case's hand: the shared, its browser and that browser's name (`label`), what hears its page
 *  (`watch`), and the policy violations case b kept for case e (`seen`). */
export type Run = Shared & {
  browser: Browser
  label: string
  watch: Watch
  seen: Violation[]
}

const chunkOf = (run: Run) => `${BASE}${run.chunkName}`
const open = (run: Run, csp?: string) =>
  opened(run.browser, run.server, chunkOf(run), run.watch, csp)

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
    browser: run.label,
    expected: `lands, imported ≥ 2 times, within ${bound / 1000} s`,
    observed: said(outcome, imports),
    ms: outcome?.ms ?? null,
    pass: outcome?.landed === true && imports >= 2,
  }
}

/** Case b: a missing chunk under a policy that allows the bundle's folder — and, `probes` false,
 *  no probe —: `FAMILY_LOAD_FAILED` within the bound, never a wait. The policy's violations kept in
 *  `run.seen`, for case e. */
async function missingUnderPolicy(run: Run, name: string, probes: boolean): Promise<Row> {
  const bound = probes ? 10_000 : 40_000
  const { origin, control } = run.server
  const csp = `default-src 'self'; script-src ${origin}${BASE}${probes ? '' : "; connect-src 'none'"}`
  const missing = () => void control.faults.set(chunkOf(run), { kind: 'missing', times: Infinity })
  const { outcome, imports, seen } = await asked(run, bound, missing, csp)
  const row: Row = {
    name,
    browser: run.label,
    expected: `FAMILY_LOAD_FAILED within ${bound / 1000} s`,
    observed: said(outcome, imports),
    ms: outcome?.ms ?? null,
    pass: outcome?.code === 'FAMILY_LOAD_FAILED',
  }
  if (outcome?.message)
    run.wordings.push(`${row.browser} engine refusal (${name}): ${outcome.message}`)
  for (const violation of seen) run.seen.push(violation)
  return row
}

/** Case c: a policy whose `script-src` allows every file of the bundle but the family's chunk:
 *  `RESOURCE_BLOCKED_BY_POLICY` naming `script-src`, fast. */
async function chunkRefused(run: Run, name: string): Promise<Row> {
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
    name,
    browser: run.label,
    expected: `RESOURCE_BLOCKED_BY_POLICY naming script-src within ${bound / 1000} s`,
    observed:
      outcome === undefined
        ? said(outcome, imports)
        : `${outcome.code ?? 'landed'} (directive ${outcome.directive}, written ${outcome.written}, blocked ${outcome.blocked})`,
    ms: outcome?.ms ?? null,
    pass: outcome?.code === 'RESOURCE_BLOCKED_BY_POLICY' && named,
  }
}

/** The family asked while the server is down `run.outageMs`, then the server back: what it ended in
 *  meanwhile (`early`) and the imports sent meanwhile (`during`). The server comes back whatever
 *  happened; the first error thrown, the page's or the server's, is the one thrown. */
async function throughOutage(run: Run, page: Page, imports: number[]) {
  const { server, watch } = run
  await server.goDown()
  watch.note('server down')
  let early: Outcome | undefined,
    during = 0,
    first: { error: unknown } | undefined
  try {
    await askFamily(page)
    early = await outcomeWithin(page, run.outageMs)
    during = imports.length
  } catch (error) {
    first = { error }
  }
  // Every connection and request of the server back is said: whether the browser's end follows one.
  server.control.log = (line) => watch.note(`server: ${line}`)
  try {
    await server.comeBack()
    watch.note('server back')
  } catch (error) {
    first ??= { error }
  }
  if (first) throw first.error
  return { early, during }
}

/** Case d: the server refuses every connection `run.outageMs`, then comes back with no `online`
 *  event: the family does not settle meanwhile, imports its chunk at most `OUTAGE_IMPORTS_MAX`
 *  times, and lands after the recovery within the bound. */
async function outage(run: Run, name: string): Promise<Row> {
  const bound = 15_000
  const { page, imports, close } = await open(run)
  try {
    await loadEngine(page)
    const { early, during } = await throughOutage(run, page, imports)
    const back = Date.now()
    const outcome = early ?? (await outcomeWithin(page, bound))
    const after = `${((Date.now() - back) / 1000).toFixed(1)} s after recovery; `
    const onlines = await onlineEvents(page)
    return {
      name,
      browser: run.label,
      expected: `no settle during a ${run.outageMs / 1000} s outage, ≤ ${OUTAGE_IMPORTS_MAX} imports in it, lands ≤ ${bound / 1000} s after`,
      observed: `${early ? 'settled during the outage: ' : ''}${said(outcome, imports.length)}; ${during} imports during the outage; ${early ? '' : after}${onlines} online events`,
      ms: outcome?.ms ?? null,
      pass: !early && outcome?.landed === true && during <= OUTAGE_IMPORTS_MAX && onlines === 0,
    }
  } finally {
    await close()
  }
}

/** Case e: every `connect-src` violation of a refused probe still names its `t3d-probe` query. */
async function probeBlockedUri({ label: browser, seen }: Run, name: string): Promise<Row> {
  const probes = seen.filter(({ effectiveDirective, violatedDirective }) =>
    [effectiveDirective, violatedDirective].some((directive) =>
      directive?.startsWith('connect-src'),
    ),
  )
  for (const { blockedURI, effectiveDirective, disposition } of probes.slice(0, 4))
    console.log(`  ${browser} probe violation: ${effectiveDirective} ${disposition} ${blockedURI}`)
  const kept = probes.filter(({ blockedURI }) => blockedURI.includes(`${PROBE_QUERY}=`))
  return {
    name,
    browser,
    expected: 'every connect-src violation names the t3d-probe query',
    observed: `${kept.length} of ${probes.length} keep it${probes[0] ? `, e.g. ${probes[0].blockedURI}` : ''}`,
    ms: null,
    pass: probes.length > 0 && kept.length === probes.length,
  }
}

/** Case f: the browser's own words for a failed dynamic import — a 404, a 503, a reset socket. */
async function importWording(run: Run, name: string): Promise<Row> {
  const { page, close } = await open(run)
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
      run.wordings.push(`${run.label} raw import (${kind}): ${error.name}: ${error.message}`)
    }
  } finally {
    await close()
  }
  return {
    name,
    browser: run.label,
    expected: 'a TypeError for each failure (words listed below)',
    observed: read.map(({ kind, name }) => `${kind} ${name}`).join(', '),
    ms: null,
    pass: read.length === 3 && read.every(({ name }) => name === 'TypeError'),
  }
}

/** The cases in their order, each by its name: b's second fills what e reads. */
export const CASES: [string, (run: Run, name: string) => Promise<Row>][] = [
  ['a. chunk 503 once, then served', (run, name) => failsOnce(run, name, 'unavailable')],
  ['a. chunk reset once, then served', (run, name) => failsOnce(run, name, 'reset')],
  ['b. missing chunk, probes allowed', (run, name) => missingUnderPolicy(run, name, true)],
  ['b. missing chunk, connect-src none', (run, name) => missingUnderPolicy(run, name, false)],
  ['c. script-src excludes the chunk', chunkRefused],
  ['d. outage, recovery without online', outage],
  ['e. refused probe keeps t3d-probe', probeBlockedUri],
  ['f. failed import wording', importWording],
]
