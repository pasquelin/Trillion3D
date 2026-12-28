// What a played page loads of its caches, heard as it loads (`driver.ts`): a cache file the server
// refuses or the network keeps failing, or an engine's refusal of a cache it read, stops the play at once in
// words — the page's own address whatever it writes it from, never a load that never ends (#1850).
import { ABSENT, transient } from '../../../packages/sdk-browser/src/geometry/cluster/checked.ts'
import { isCompiledProfile } from '../../../packages/sdk-browser/src/modules/lightProfiles/file/engine.ts'

/** A file of a compiled cache: anything under its `native/` folder — its scopes' manifests, the
 *  clusters' pages (`objects/`), what it derived, imported or archived. */
const CACHE_FILE = /\/native\//
/** A baked texture level: while it is missing, the engine serves its tile from a coarse level
 *  (`heldLevels.ts`), and the page goes on drawing. */
const COARSE_SERVED = /\/native\/textures\//
/** A model's lights, physics and light profiles (`isCompiledProfile`), which the engine reads as
 *  optional: absent (`ABSENT`), the model is drawn without them. */
const optional = (path: string) => {
  const name = path.slice(path.lastIndexOf('/') + 1)
  return name === 'lights.json' || name === 'physics.json' || isCompiledProfile(name)
}

/** The path of `url` when it is a cache file the page cannot draw without, `null` for any other. */
function neededFile(url: string) {
  const path = url.split(/[?#]/)[0]
  return CACHE_FILE.test(path) && !COARSE_SERVED.test(path) ? path : null
}
/** Whether a cache file at `url` answered `status` is one the page cannot go past: neither one it
 *  draws without, nor a status the engine asks again (`transient`). */
function refusedFile(url: string, status: number) {
  if (status < 400 || transient(status)) return false
  const path = neededFile(url)
  return path !== null && !(ABSENT.has(status) && optional(path))
}
/** The engine's codes for a cache it read and refuses: not ready or not the one asked, of another
 *  version, or a file that is not what it should be — or the words of a version's refusal, which an
 *  earlier engine prints without its code. */
const CACHE_REFUSED =
  /\b(INVALID_POINTER|CACHE_NOT_READY|SCOPE_MISMATCH|INVALID_CACHE|STALE_CACHE|UNSUPPORTED_FORMAT|INVALID_JSON_RESPONSE)\b|\bExpected cache format |[;:] recompile\b|\bthis (engine|runtime) reads /
/** The engine's error over a cache file it names, uncaught or logged by the page, or as its session
 *  did not open (`handles.ts`): its tries are spent, whatever the server or the network answered. */
const CACHE_LOST = /^(World session failed|EngineError)\b.*\/native\//
/** How long the network may fail, nothing answered meanwhile, ms: under it, the engine asks again
 *  and the page goes on; past it, what the play reads is no page any more. */
const OUTAGE_MS = 5_000
/** Two failures further apart are of two cuts, ms: the engine asks or probes again well before. */
const CUT_GAP_MS = 10_000
/** A probe of the engine (`probe.ts`), of whichever address answered last. */
const PROBE = /[?&]t3d-probe=/
/** A request the page itself gave up — a stream cut short, a page left —: no failure of the cache. */
const ABORTED = 'net::ERR_ABORTED'

/** A console message, as Playwright hands it: its text says an engine's error with its code. */
interface ConsoleLine {
  type(): string
  text(): string
}

/** A request the page made, as Playwright hands it. */
interface PageRequest {
  url(): string
  failure(): { errorText: string } | null
}

/** What a page tells of its loads, as Playwright's page tells it. */
export interface PageLoads {
  on(event: 'response', listener: (response: { url(): string; status(): number }) => void): unknown
  on(event: 'requestfailed', listener: (request: PageRequest) => void): unknown
  on(event: 'console', listener: (message: ConsoleLine) => void): unknown
  on(event: 'pageerror', listener: (error: Error) => void): unknown
}

/** Stops the play (`stop`) on the first cache file `page` is refused, or fails to read
 *  after `OUTAGE_MS` of failures without an answer — the engine's own probes count —, or
 *  the first error, logged or uncaught, in which the engine refuses a cache it read: by the code an
 *  engine's error says wherever it is printed (`EngineError`), or a session that did not open. */
export function watchCaches(page: PageLoads, stop: (why: string) => void) {
  /** When the network began to fail, nothing answered since, and when it last did. */
  let failing: { since: number; last: number } | null = null
  page.on('response', (response) => {
    failing = null
    if (refusedFile(response.url(), response.status()))
      stop(`SITE_PLAY_CACHE: ${response.url()} answered ${response.status()}`)
  })
  page.on('requestfailed', (request) => {
    const failure = request.failure()?.errorText ?? 'failed'
    if (failure === ABORTED) return
    if (neededFile(request.url()) === null && !PROBE.test(request.url())) return
    const now = Date.now()
    if (!failing || now - failing.last > CUT_GAP_MS) failing = { since: now, last: now }
    failing.last = now
    if (now - failing.since >= OUTAGE_MS)
      stop(`SITE_PLAY_CACHE: ${request.url()} could not be read: ${failure}`)
  })
  // Said by its first line: an error's stack follows it.
  const refused = (text: string) => {
    if (CACHE_REFUSED.test(text) || CACHE_LOST.test(text))
      stop(`SITE_PLAY_CACHE: the engine refused a cache: ${text.split('\n')[0]}`)
  }
  page.on('console', (message) => {
    if (message.type() === 'error') refused(message.text())
  })
  page.on('pageerror', (error) => refused(String(error)))
}
