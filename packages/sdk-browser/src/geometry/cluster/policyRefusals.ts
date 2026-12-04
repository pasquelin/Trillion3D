/**
 * THE PAGE'S SECURITY POLICY REFUSING A READ: a request the page's Content-Security-Policy blocks
 * (`connect-src`, or `default-src` where it stands for it) fails with the `TypeError` of a network
 * down, which a request alone cannot tell apart; the browser also fires `securitypolicyviolation`
 * at the page — at its document, heard on the window, and at a worker's own global scope —, naming
 * the address it blocked. Heard here, an enforced violation tells `checked` that its read would
 * fail again in this page whatever the network does: refused at once by name, never waited on as
 * an outage. An import of the engine's own code the policy blocks (`script-src`, `script-src-elem`)
 * fails the same way and is told the same (`importRefusal`, `../../session/host/onDemand.ts`); it
 * refuses no read. A violation only reported (`Content-Security-Policy-Report-Only`) blocked nothing. A
 * worker's refusals are told to the thread that started it (`linkReport.ts`), which takes them as
 * its own. It imports nothing that touches the page, so a worker loads it alone.
 */
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import { createListeners } from '../../../../sdk-core/src/runtime/listeners.ts'
import { reportUp, type PolicyRefusal } from './linkReport.ts'

export type { PolicyRefusal }

/** The refusal of `url` by the page's policy (`refusal`), said in `message`: an address cut off,
 *  kept for this page's life whatever the network does. */
export const policyBlocked = (
  url: string,
  { blocked, directive, written = directive }: PolicyRefusal,
  message: string,
  more: Record<string, unknown> = {},
) =>
  new EngineError('RESOURCE_BLOCKED_BY_POLICY', message, {
    url,
    status: null,
    contentType: null,
    cutOff: true,
    directive,
    written,
    blocked,
    ...more,
  })

/** The directive a page edits for `refusal`: the one its policy wrote. */
export const editedDirective = ({ directive, written }: PolicyRefusal) => written ?? directive

/** The fields of a `SecurityPolicyViolationEvent` this reads: Node and older engines know no
 *  such class. */
type Violation = Event & {
  blockedURI?: string
  effectiveDirective?: string
  violatedDirective?: string
  originalPolicy?: string
  disposition?: string
}

/** The enforced violations of a read heard, by the address they blocked, without its fragment. */
const refusals = new Map<string, PolicyRefusal>()
/** This module's address, which `ENGINE_CODE` is resolved against rather than `import.meta.url`
 *  itself: a folder, no file a bundler should emit (`scripts/build/resource-urls.test.ts`). */
const HERE = new URL(import.meta.url)
/** The root of the engine's own code, and its origin, which a report may strip an address of it
 *  to: in a built `dist/`, the folder beside this module, where every chunk lies; in a source tree
 *  served as is (`.ts`, whatever query a dev server adds), the packages' folder, a family's modules
 *  in folders of their own. */
const ENGINE_CODE = new URL(HERE.pathname.endsWith('.ts') ? '../../../../' : '.', HERE)
/** Whether `blocked`, an address a violation names, is of the engine's own code (`ENGINE_CODE`). */
const ofEngineCode = (blocked: string) =>
  blocked.startsWith(ENGINE_CODE.href) || blocked === ENGINE_CODE.origin

/** The enforced violations of an import of the engine's own code heard (`ofCode`,
 *  `ofEngineCode`), by the address they blocked, without its fragment — no more than its chunks —,
 *  each with when it was heard (`codeHeard`). */
const scriptRefusals = new Map<string, { refusal: PolicyRefusal; heard: number }>()
/** How many violations of the engine's code were heard: each kept one's `heard`, the mark an import
 *  takes as it is sent (`importSent`). */
let codeHeard = 0
/** The imports of the engine's code out — sent, not yet judged (`importSent`, `importDone`): a
 *  violation none of them named is the one out's, where there is one alone. */
let importsOut = 0
/** The `addEventListener` the violations are heard through: a platform whose events change (a
 *  test's) is heard again through its new one. */
let heardThrough: unknown
/** Told the origin of each address refused (`connectivity.ts`): a read waiting at its gate goes
 *  back to its request, where it is refused by name. */
const told = createListeners<[origin: string]>()

/** Hears the origin of each address the policy refuses; returns its remover. */
export const hearPolicy = (hook: (origin: string) => void) => told.subscribe(hook)

/** `url` without its fragment, which no request sends nor a report names. */
const unfragmented = (url: string) => url.split('#')[0]

/** The policy's refusal to compile WebAssembly (`wasm-eval`), once heard: kept for the page's life.
 *  And the compiles that failed and wait a moment for their violation (`compileRefusal`), each
 *  handed the refusal it heard: a `wasm-eval`, or an `eval` heard only meanwhile — what an engine
 *  that names no `wasm-eval` says of a WebAssembly compile; an `eval` refused any other time is the
 *  page's own script, which says nothing of the engine's compiles. */
let codeRefusal: PolicyRefusal | undefined
const codeWaiters = new Set<(refusal: PolicyRefusal) => void>()

/** The directive that refused, as the browser says it: the one it applied (`effectiveDirective`),
 *  else, for an engine that names none, the one the policy wrote (`violatedDirective`). */
const applied = ({ effectiveDirective, violatedDirective }: Violation) =>
  effectiveDirective || violatedDirective || ''

/** The directive the policy wrote for a violation, where it is not the one applied: the one an
 *  engine names in `violatedDirective` (an older one names the written there), else, where the
 *  policy (`originalPolicy`) writes no directive of the applied one's name, the first it writes of
 *  those that stood for it — `script-src` for `script-src-elem`, then `default-src`. None where the
 *  applied one is the written one. */
function writtenFor(violation: Violation) {
  const { violatedDirective, originalPolicy } = violation,
    directive = applied(violation)
  if (violatedDirective && violatedDirective !== directive) return violatedDirective
  if (!originalPolicy || !directive) return undefined
  const names = originalPolicy.split(';').map((part) => part.trim().split(/\s+/)[0]?.toLowerCase())
  if (names.includes(directive)) return undefined
  const standing = directive === 'script-src-elem' ? ['script-src', 'default-src'] : ['default-src']
  return standing.find((name) => names.includes(name))
}

/** What a violation refused, for `notePolicyRefusal`: its address or code, the directive applied,
 *  and the one written where it is another (`writtenFor`). */
function refusalOf(violation: Violation): PolicyRefusal {
  const written = writtenFor(violation)
  return {
    blocked: violation.blockedURI!,
    directive: applied(violation),
    ...(written && { written }),
  }
}

/** Whether a violation blocked a request of `checked`: `connect-src`, or `default-src` standing
 *  for it where the engine names no directive applied — never another kind of load, an image or a
 *  font of the same CDN, which says nothing of a read. */
const ofRequest = (violation: Violation) =>
  applied(violation) === 'connect-src' ||
  (!violation.effectiveDirective && violation.violatedDirective === 'default-src')

/** Whether a violation refused to compile WebAssembly: `wasm-eval` under `script-src` (or
 *  `default-src` standing for it). */
const ofWasm = (violation: Violation) => violation.blockedURI === 'wasm-eval' && ofScript(violation)

/** Whether a violation was `script-src`'s, or `default-src` standing for it. */
const ofScript = (violation: Violation) => /^(?:script-src|default-src)$/.test(applied(violation))

/** Whether a violation refused to load code — a script's or a module's: `script-src-elem`, or
 *  `script-src` standing for it. A `default-src` named alone, by an engine that names no directive
 *  applied, is taken for a read's (`ofRequest`). */
const ofCode = (violation: Violation) => /^script-src(?:-elem)?$/.test(applied(violation))

/** Whether `blocked` is a probe's address (`probe.ts`, `t3d-probe`): its own each time, never an
 *  address a read names — kept, it would only grow the refusals. */
const probed = (blocked: string) => /[?&]t3d-probe=/.test(blocked)

/** The addresses whose probe the page's policy refused, without the probe's own query nor fragment
 *  (`probeAddress`), the `PROBES_KEPT` last ones: never a read's refusal. Kept by address, not by
 *  origin: a policy may allow an origin's reads' folder and refuse its root. */
const probesRefused = new Map<string, PolicyRefusal>()
const PROBES_KEPT = 256

/** `url` as its probes are kept (`probesRefused`): without the probe's query nor its fragment. */
function probeAddress(url: string) {
  const address = new URL(url)
  address.searchParams.delete('t3d-probe')
  address.hash = ''
  return address.href
}

/** `address` kept among the probes refused, the oldest let go past `PROBES_KEPT`. */
function keepProbeRefused(address: string, refusal: PolicyRefusal) {
  probesRefused.delete(address)
  probesRefused.set(address, refusal)
  if (probesRefused.size > PROBES_KEPT) probesRefused.delete(probesRefused.keys().next().value!)
}

/** The page's policy's refusal of a probe of `url` (`connect-src`), where it was heard: no probe
 *  there can tell the network, whatever it does (`probeOutcome`'s `'unprobeable'`). */
export const probeRefused = (url: string) =>
  probesRefused.size > 0 && URL.canParse(url) ? probesRefused.get(probeAddress(url)) : undefined

/** A violation heard: an enforced one of a read, or of a WebAssembly compile, taken
 *  (`notePolicyRefusal`); one of an address's code kept for the imports (`scriptRefusals`), never
 *  a read's; any other — another directive, a probe's address, one only reported — refuses
 *  nothing the engine does. */
function heard(event: Event) {
  const violation = event as Violation
  const { blockedURI, disposition } = violation
  if (disposition === 'report' || !blockedURI) return
  if (blockedURI === 'eval' && ofScript(violation)) {
    const refusal = refusalOf(violation)
    return codeWaiters.forEach((wake) => wake(refusal))
  }
  if (ofCode(violation) && ofEngineCode(unfragmented(blockedURI))) {
    const refusal = { ...refusalOf(violation), blocked: unfragmented(blockedURI) }
    scriptRefusals.delete(refusal.blocked)
    scriptRefusals.set(refusal.blocked, { refusal, heard: ++codeHeard })
    return
  }
  if (ofRequest(violation) && probed(blockedURI)) {
    if (URL.canParse(blockedURI)) keepProbeRefused(probeAddress(blockedURI), refusalOf(violation))
  } else if (ofWasm(violation) || ofRequest(violation)) notePolicyRefusal(refusalOf(violation))
}

/** A refusal of the page's policy, heard here or in a worker this thread started (`workerLink.ts`):
 *  kept by the address it blocked, or as the code the page may not compile; the gates told, and
 *  the thread that started this one, where it is a worker (`reportUp`). */
export function notePolicyRefusal(refusal: PolicyRefusal) {
  if (refusal.blocked === 'wasm-eval') {
    codeRefusal = refusal
    codeWaiters.forEach((wake) => wake(refusal))
  } else {
    if (!URL.canParse(refusal.blocked)) return
    const blocked = unfragmented(refusal.blocked)
    refusals.set(blocked, { ...refusal, blocked })
    told.tell((error) => console.error('[trillion3d]', error), new URL(blocked).origin)
  }
  reportUp({ refused: refusal })
}

/** The violations heard from now on, where the platform has events: the page, or a worker. */
export function listenPolicy() {
  const target = globalThis as Partial<Pick<EventTarget, 'addEventListener'>>
  const add = target.addEventListener
  if (!add || add === heardThrough) return
  heardThrough = add
  add.call(globalThis, 'securitypolicyviolation', heard)
}

/** The refusal of `url`, an address of `origin`, heard so far: its address blocked, or its origin
 *  alone — what a report of an address of another origin may be stripped to. */
export function refusedByPolicy(url: string, origin: string): PolicyRefusal | undefined {
  if (!refusals.size) return undefined
  return refusals.get(unfragmented(url)) ?? refusals.get(origin)
}

/** The wait, ms, for the violation of a compile or an import that just failed: the browser fires it
 *  in a task of its own, after the failure. Paid only by what failed. */
const SETTLE_MS = 100

/** The first refusal handed to `waiters` within `SETTLE_MS` that `fits` (any, by default), else
 *  what `otherwise` answers then. */
function heardWithin(
  waiters: Set<(refusal: PolicyRefusal) => void>,
  fits: (refusal: PolicyRefusal) => boolean = () => true,
  otherwise: () => PolicyRefusal | undefined = () => undefined,
): Promise<PolicyRefusal | undefined> {
  return new Promise((resolve) => {
    const done = (heard?: PolicyRefusal) => {
      clearTimeout(timer)
      waiters.delete(hear)
      resolve(heard ?? otherwise())
    }
    const hear = (refusal: PolicyRefusal) => fits(refusal) && done(refusal)
    const timer = setTimeout(() => done(), SETTLE_MS)
    waiters.add(hear)
  })
}

/** What `error`, a compile's failure, says of the page's policy, where it names it — what an engine
 *  that fires no violation leaves to read: the refusal of WebAssembly under the directive its
 *  words quote (`directive: "default-src …"`), else `script-src`; none where they name no policy. */
function saidRefusal(error: unknown): PolicyRefusal | undefined {
  const words = String((error as Error | undefined)?.message ?? error)
  if (!/content.security.policy|unsafe-eval|\bCSP\b/i.test(words)) return undefined
  const quoted = /directive:?\s*"((?:script|default)-src)\b/i.exec(words)?.[1]?.toLowerCase()
  return { blocked: 'wasm-eval', directive: quoted ?? 'script-src' }
}

/**
 * Whether the page's security policy refused to compile code — the WebAssembly a `script-src`
 * without `'wasm-unsafe-eval'` refuses —, asked once a compile failed with `error`: its violation,
 * heard already or within `SETTLE_MS`, or, none heard, the error's own words naming the policy.
 * None for a compile that failed for another cause (a module this engine cannot run).
 */
function compileRefusal(error: unknown): Promise<PolicyRefusal | undefined> {
  listenPolicy()
  if (codeRefusal) return Promise.resolve(codeRefusal)
  return heardWithin(codeWaiters, undefined, () => saidRefusal(error))
}

/** An import of the engine's code sent: counted out till `importDone`; its mark, the violations of
 *  that code heard so far (`importRefusal`'s `since`). */
export function importSent() {
  importsOut++
  return codeHeard
}

/** An import of the engine's code landed or judged: out no more. */
export const importDone = () => void (importsOut = Math.max(0, importsOut - 1))

/**
 * Whether the page's security policy refused an import of the engine's own code that just failed —
 * its `script-src` (`script-src-elem`) leaving out the chunks of a module it allows —, the import
 * sent at `since` (`codeMark`): the violation of `url`, the address its error names, or of its
 * origin alone, which a report may be stripped to, heard at any time; else, once `SETTLE_MS` let
 * the browser fire it — before the import rejects or after —, a violation of the engine's code
 * heard since the import was sent, where it is the one import out — a chunk it depends on, or, its
 * error naming no address (Safari), the one asked —; with others out, whose it is none can say, and
 * the network's judgement decides. None for an import that failed for another cause.
 */
export async function importRefusal(url: string | undefined, since: number) {
  listenPolicy()
  const own = () =>
    url === undefined
      ? undefined
      : (scriptRefusals.get(unfragmented(url)) ?? scriptRefusals.get(new URL(url).origin))
  const known = own()
  if (known) return known.refusal
  await new Promise((settled) => setTimeout(settled, SETTLE_MS))
  const heard = own()
  if (heard) return heard.refusal
  if (importsOut !== 1) return undefined
  for (const { refusal, heard } of scriptRefusals.values()) if (heard > since) return refusal
  return undefined
}

/**
 * `compile`, a WebAssembly compile of `what` read from `url`, refused by
 * `RESOURCE_BLOCKED_BY_POLICY` where the page's policy refused it (`compileRefusal`) — what it
 * lacks named, `'wasm-unsafe-eval'` in the directive the page wrote —; any other failure rejects
 * as it came. Every WebAssembly the engine compiles goes through it.
 */
export async function compiledUnderPolicy<T>(what: string, url: string, compile: () => Promise<T>) {
  try {
    return await compile()
  } catch (error) {
    if (error instanceof EngineError) throw error
    const refusal = await compileRefusal(error)
    if (!refusal) throw error
    throw policyBlocked(
      url,
      refusal,
      `${what} may not be compiled: the page's Content-Security-Policy (${refusal.directive}) refuses WebAssembly (${refusal.blocked}); add 'wasm-unsafe-eval' to ${editedDirective(refusal)}`,
    )
  }
}

/** @internal Forgets every refusal heard: a test's page starts with none. */
export function forgetPolicy() {
  refusals.clear()
  scriptRefusals.clear()
  importsOut = 0
  probesRefused.clear()
  codeRefusal = undefined
}
