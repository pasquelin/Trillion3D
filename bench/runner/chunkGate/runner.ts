// The chunk gate proof's runner (`chunkGate.ts`): each case (`cases.ts`) in a browser of its own,
// started as a browser server so its process is at hand. Its standard error goes to a file of its
// own; a browser that ends by itself is said with its exit code and signal, the end of that file,
// and the crash dumps that appeared meanwhile.
import { createWriteStream, existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { finished } from 'node:stream/promises'
import type { Browser, BrowserServer, BrowserType } from 'playwright'
import { CASES, type Row, type Shared } from './cases.ts'
import type { Violation, Watch } from './page.ts'

/** A browser the cases run in: its name, its Playwright type — which connects to it —, and what
 *  starts it as a browser server. */
export type Launcher = { label: string; type: BrowserType; start: () => Promise<BrowserServer> }

/** Where a run writes: each case's browser standard error (`dir`), the crash dumps (`crashes`). */
export type Logs = { dir: string; crashes: string }

/** The lines of a browser's standard error printed when it ended by itself. */
const TAIL_LINES = 40

/** The row of a case that threw: failed, with the first line of its error. */
const thrown = (name: string, browser: string, error: unknown): Row => ({
  name,
  browser,
  expected: 'the case runs to its end',
  observed: `threw: ${String((error as Error)?.message ?? error).split('\n')[0]}`,
  ms: null,
  pass: false,
})

/** The files under `dir`, by their path in it; none where it does not exist. */
const filesIn = (dir: string) =>
  existsSync(dir) ? readdirSync(dir, { recursive: true, encoding: 'utf8' }) : []

/** What a browser left once it ended by itself: the end of its standard error at `path`, and the
 *  crash dumps under `crashes` not among `before`. */
function tellEnd(note: (what: string) => void, path: string, crashes: string, before: Set<string>) {
  const lines = existsSync(path) ? readFileSync(path, 'utf8').trimEnd().split('\n') : []
  note(`browser standard error (${path}), its last ${TAIL_LINES} lines:`)
  for (const line of lines.slice(-TAIL_LINES)) console.log(`    ${line}`)
  const dumps = filesIn(crashes).filter((file) => !before.has(file))
  note(dumps.length ? `crash dumps: ${dumps.join(', ')}` : `no crash dump under ${crashes}`)
}

/** The case `name` played by `play` in a fresh browser of `launcher`, closed after it; its row, a
 *  failed one where it threw — its first error, never its cleanup's. */
async function played(
  launcher: Launcher,
  [name, play]: (typeof CASES)[number],
  shared: Shared,
  seen: Violation[],
  logs: Logs,
): Promise<Row> {
  const { label } = launcher,
    started = Date.now()
  const note = (what: string) =>
    console.log(`  [${label}, ${name}, ${((Date.now() - started) / 1000).toFixed(1)} s] ${what}`)
  const stderrPath = join(logs.dir, `${label.replace(/\W+/g, '-')}-${name[0]}-${started}.log`)
  const before = new Set(filesIn(logs.crashes))
  let closing = false,
    ended = false,
    server: BrowserServer | undefined,
    browser: Browser | undefined,
    stderr: ReturnType<typeof createWriteStream> | undefined
  const watch: Watch = { note, closing: () => closing }
  try {
    server = await launcher.start()
    note(`browser pid ${server.process().pid}, its process group too`)
    stderr = createWriteStream(stderrPath)
    server.process().stderr?.pipe(stderr)
    server.process().on('exit', (code, signal) => {
      ended = !closing
      if (ended) note(`browser process ended: exit code ${code}, signal ${signal}`)
    })
    browser = await launcher.type.connect(server.wsEndpoint())
    browser.on('disconnected', () => closing || note('browser disconnected'))
    return await play({ ...shared, browser, label, watch, seen }, name)
  } catch (error) {
    return thrown(name, label, error)
  } finally {
    closing = true
    await browser?.close().catch((error: Error) => note(`disconnecting threw: ${error.message}`))
    await server?.close().catch((error: Error) => note(`closing threw: ${error.message}`))
    if (stderr) await finished(stderr).catch(() => {})
    if (ended) tellEnd(note, stderrPath, logs.crashes, before)
  }
}

/** The cases whose letter is in `only` — every case without it — in turn, each in a fresh browser
 *  of `launcher`: a crash costs one case alone. Each row told to `told` as its case ends. Case e
 *  reads the violations case b's second kept: asked alone, it has none. */
export async function runCases(
  launcher: Launcher,
  shared: Shared,
  told: (row: Row) => void,
  only: string[] | undefined,
  logs: Logs,
) {
  const seen: Violation[] = []
  for (const entry of CASES)
    if (!only || only.includes(entry[0][0])) told(await played(launcher, entry, shared, seen, logs))
}
