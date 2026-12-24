// The compiles in flight on a device, and whether its frames wait for each: the pipelines prepared
// off the frame (`fullscreen.ts`), and the programs a frame needs that no ready one stands in for
// (`track`, `held`). The frame gate reads it (`../../frame/loop/deviceAnswer.ts`). An object whose
// classes compile is not among them: it does not join the session before they are ready
// (`../../placement/append/classGate.ts`). A session tracks its compiles under its handle on the
// device (`../../gpu/core/sessionHandle.ts`); a wait on the device itself takes them in
// (`pipelinesSettled`), as a page that holds the device, not the handle, waits for what its
// sessions compile.

import { CAUSE } from '../../diagnostic/why/names.ts'
import { deviceLost } from '../../gpu/core/deviceOwners.ts'
import { sharedGpuDevice } from '../../gpu/core/sessionHandle.ts'
import type { Waited } from '../../session/openWatch.ts'

/** What waits for a compile in flight, raised as it is tracked again, never lowered: nothing — a
 *  program started ahead (`track` unheld) —, a page's read — a program swapped in, the image drawn
 *  without it until it lands (`followLanding`) —, or every frame (`track` held). */
const AHEAD = 0,
  SWAPPED = 1,
  HELD = 2

/** A compile in flight: what waits for it, the name it was tracked under, and whether the frames wait
 *  for it for the load alone — a program its caller swaps in (`askedWhileLoading`). */
type Compile = { waits: number; label: string; load?: boolean }

/** The compiles in flight on a device — a session's handle, or the device itself —, each with
 *  what waits for it and the name it was tracked under, and how many the frames wait for. */
type Ledger = {
  compiles: Map<Promise<unknown>, Compile>
  held: number
  /** The label of the last compile the frames wait for of those in flight, `null` with none
   *  (`heldCompileLabel`): kept as they enter and leave, so a held frame reads it. */
  heldLabel: string | null
  /** Who hears of a refused compile landing on a retry (`onRetryLanded`). */
  landings: Set<() => void>
  /** The compiles the device refused, not yet said (`takeRefusals`). */
  refusals: string[]
  /** The compiles ever tracked, each once (`programsAsked`), and the label of the last. */
  asked: number
  /** The compiles that ended, landed or refused, its sessions' too on a device: what tells a long
   *  compiling that goes on from one that stands still (`compilingNow`). */
  ended: number
  lastAsked: string | null
  /** Whether the session drawing on the device showed its first image (`noteFirstImage`). */
  shown: boolean
  /** Whether a compile a page's read waits for landed since the session's last image was entered
   *  (`imageEntered`): no image drew it yet (`swapsLanded`). */
  landed: boolean
}
const ledgers = new WeakMap<GPUDevice, Ledger>()
const ledgerOf = (device: GPUDevice) => {
  let ledger = ledgers.get(device)
  if (!ledger)
    ledgers.set(
      device,
      (ledger = {
        compiles: new Map(),
        held: 0,
        heldLabel: null,
        landings: new Set(),
        refusals: [],
        asked: 0,
        ended: 0,
        lastAsked: null,
        shown: false,
        landed: false,
      }),
    )
  return ledger
}

/** The session drawing on `device` — its handle — showed its first image
 *  (`../../frame/loop/firstImage.ts`): from now on a program a caller swaps in is started, never
 *  held (`askedWhileLoading`). */
export const noteFirstImage = (device: GPUDevice) => void (ledgerOf(device).shown = true)

/** Whether the session drawing on `device` showed its first image (`noteFirstImage`): what a
 *  caller swaps in — a program, the device's answer — holds no frame from then on. `device` is the
 *  session's own handle (`claimGpuDevice`): each world on the engine's one device keeps its own,
 *  so a world opened after another's first image still waits for its own first image's programs. */
export const firstImageShown = (device: GPUDevice) => !!ledgers.get(device)?.shown

/**
 * `pipeline`, a program its caller swaps in, keeping what it showed until it lands: asked while
 * `device`'s session has not shown its first image — known ahead, made ahead: the first image waits
 * for it —, started after it (`noteFirstImage`), no frame held. Whether it was started: the caller
 * then draws the view on until it lands (the backdrop's pass, the sky light's capture).
 */
export function askedWhileLoading(
  device: GPUDevice,
  pipeline: { ask(): unknown; start(): unknown },
) {
  const shown = firstImageShown(device)
  if (shown) pipeline.start()
  else {
    askedForLoad = true
    try {
      pipeline.ask()
    } finally {
      askedForLoad = false
    }
  }
  return shown
}

/** Whether what is tracked now is asked by a caller that swaps it in (`askedWhileLoading`). */
let askedForLoad = false

/** The programs `device`'s frames wait for only because they were asked while its session loaded
 *  (`askedWhileLoading`) hold no frame from now on: swapped in, as if asked after the first image.
 *  What ends the load where its waits outlast their bound (`../../frame/loop/firstImageWaits.ts`). */
export function releaseLoadHeld(device: GPUDevice) {
  const ledger = ledgers.get(device),
    under = beneath.get(sharedGpuDevice(device))
  if (!ledger) return
  ledger.heldLabel = null
  for (const [compile, known] of ledger.compiles) {
    if (known.load && known.waits === HELD) {
      known.waits = SWAPPED
      ledger.held--
      const shared = under?.get(compile)
      if (shared) shared.waits = SWAPPED
    }
    if (known.waits === HELD) ledger.heldLabel = known.label
  }
}

/** What a program's landing tells (`followLanding`): the frame gate, whose revision of the
 *  resources draws the view again. */
export type LandingGate = { resourcesChanged(cause: number): void }

/** A gate told nothing: what stands for a session's gate where none is known yet — a hold not
 *  settled, a record before its first image — and what a test that reads no landing hands the
 *  passes. */
export const NO_GATE: LandingGate = { resourcesChanged() {} }

/** A compile a swapped-in program waits on (`followCompile`), and the name it is tracked under where the ledger holds none for it. */
type Compiling = { readonly pending: boolean; readonly label?: string; prepare(): Promise<unknown> }

/**
 * THE ONE FOLLOWER OF A SWAPPED-IN COMPILE — a program an image wanted and was drawn without, started after the session's first image
 * (`askedWhileLoading`) —: `ended(landed)` once `pipeline`, where it compiles still, lands (`true`) or is refused (`false`); whether it
 * was followed. Its callers: `followLanding`, and the passes told of their programs as a group (`askedPipelines`' `settled`).
 * THE ONE RULE OF A REFUSAL: nothing wakes for it. A refused compile changes nothing a view shows — the pass draws on as it drew while it
 * compiled, without it (the sorted layers blended, no mirror, no capture, the clouds' last) or with what it drew with —, and the next
 * image that wants it follows its retry. A caller whose path a refusal changes (a fallback program chosen) would wake its view itself:
 * none does today.
 */
export function followCompile(pipeline: Compiling, ended: (landed: boolean) => void) {
  if (!pipeline.pending) return false
  follow(pipeline, ended)
  return true
}

/** `followCompile`'s work, on a `pipeline` that compiles still: the compile followed. */
function follow(pipeline: Compiling, ended: (landed: boolean) => void) {
  const compile = pipeline.prepare()
  compile.then(
    () => ended(true),
    () => ended(false),
  )
  return compile
}

/** The compiles followed to their landing (`followLanding`), each while it compiles. */
const followed = new WeakSet<object>()

/**
 * `gate` told `cause` once `pipeline` lands, where it compiles still (`followCompile`): its landing draws the view again, a still one
 * too, as no frame asks it meanwhile. Followed once a compile — a lookup while it compiles, nothing once it ended —, for a caller that
 * asks at each frame's entry; a refused compile tells nothing. Nothing is made unless it is followed: a pipeline refused and waiting
 * for its retry, asked at each frame's entry, allocates nothing — the landing's closure is made apart (`followTold`), as a function
 * whose arguments a closure captures makes their context at each call, a call that returns before the closure included. In
 * `device`'s ledger meanwhile as a program swapped in: no frame waits for it, a page's read does (`swapsSettled`).
 */
export function followLanding(
  device: GPUDevice,
  pipeline: Compiling,
  gate: LandingGate,
  cause: number,
) {
  if (!pipeline.pending || followed.has(pipeline)) return
  const compile = followTold(pipeline, gate, cause)
  followed.add(pipeline)
  enter(device, compile, SWAPPED, pipeline.label)
}

/** `pipeline`'s compile followed (`follow`): its follow over once it ended, `gate` told `cause` where it landed. */
const followTold = (pipeline: Compiling, gate: LandingGate, cause: number) =>
  follow(pipeline, (landed) => {
    followed.delete(pipeline)
    if (landed) gate.resourcesChanged(cause)
  })

/**
 * Whether `pipeline` is compiled; one that is not is swapped in: asked while `device`'s session has not shown its first image — that image
 * waits for it —, started after it, no frame held (`askedWhileLoading`), and `gate` told `cause` once it lands (`followLanding`). The caller
 * draws without it meanwhile. A compiled one is only read: nothing allocated, nothing asked of the ledger.
 */
export function compiledOrSwapped(
  device: GPUDevice,
  pipeline: Compiling & { readonly ready: boolean; ask(): unknown; start(): unknown },
  gate: LandingGate,
  cause: number,
) {
  if (pipeline.ready) return true
  if (askedWhileLoading(device, pipeline)) followLanding(device, pipeline, gate, cause)
  return false
}

/** `compiledOrSwapped` for a program no image waits for, the first one included (#1677): one not
 *  compiled is started whether or not the session showed its first image, never held, and swapped in
 *  (`followLanding`). The caller draws without it meanwhile, as `compiledOrSwapped`'s after the first
 *  image. A compiled one is only read. */
export function compiledOrStarted(
  device: GPUDevice,
  pipeline: Compiling & { readonly ready: boolean; start(): unknown },
  gate: LandingGate,
  cause: number,
) {
  if (pipeline.ready) return true
  pipeline.start()
  followLanding(device, pipeline, gate, cause)
  return false
}

/** `compiledOrStarted` for a program no image waits for, its landing told `gate` as such
 *  (`CAUSE.programLanded`): one function, no closure made at each image's ask. */
export const programStarted = (
  device: GPUDevice,
  pipeline: Parameters<typeof compiledOrStarted>[1],
  gate: LandingGate,
) => compiledOrStarted(device, pipeline, gate, CAUSE.programLanded)

/** Whether `pipeline`'s compile ended, landed or refused; one that did not is started and swapped in
 *  (`programStarted`): what a hold no frame waits on reads of each program it waits for. */
export const programEnded = (
  device: GPUDevice,
  pipeline: Parameters<typeof compiledOrStarted>[1],
  gate: LandingGate,
) => programStarted(device, pipeline, gate) || !pipeline.pending

/** `compiledOrSwapped` for a program an image is drawn without while it compiles, its landing told
 *  `gate` as such (`CAUSE.programLanded`): one function, no closure made at each image's ask. */
export const programSwapped = (
  device: GPUDevice,
  pipeline: Parameters<typeof compiledOrSwapped>[1],
  gate: LandingGate,
) => compiledOrSwapped(device, pipeline, gate, CAUSE.programLanded)

/** `pipeline`'s compiled program, none while it is swapped in (`programSwapped`): what a pass
 *  binds, its draw skipped meanwhile. */
export const swappedPipeline = <P>(
  device: GPUDevice,
  pipeline: Parameters<typeof compiledOrSwapped>[1] & { get(): P | undefined },
  gate: LandingGate,
) => (programSwapped(device, pipeline, gate) ? pipeline.get() : undefined)

/** The compiles in flight on each device through its sessions' handles (`sharedGpuDevice`), what
 *  waits for each (`AHEAD`, `SWAPPED`, `HELD`, the most any session's ledger holds) and the name it
 *  is tracked under: what a wait on the device itself takes in (`pipelinesSettled`, `swapsSettled`)
 *  and a trace on it names (`heldCompiles`). Nothing of a frame reads it. */
const beneath = new WeakMap<GPUDevice, Map<Promise<unknown>, { waits: number; label: string }>>()

/** `retry` called once, `ms` from now, off the frame — a view at rest tries a refused compile again as well, and a frame's entry does no work for it —, unless it was collected meanwhile: it is held weakly, so a pipeline nothing names takes its retry with it, and `lost` is called in its place (whoever waits for the retry is not left waiting for ever).
 *  A timer waits no process out (`unref`, where the host has one). */
export function retryAfter(retry: () => void, ms: number, lost: () => void) {
  const ref = new WeakRef(retry),
    timer = setTimeout(() => (ref.deref() ?? lost)(), ms)
  ;(timer as { unref?: () => void }).unref?.()
}

/** `heard` called each time a refused compile of `device` lands on a retry, until the returned function stops it: a retry holds no frame (nothing waits for it), so a view at rest would keep the stand-in
 *  that was lent meanwhile; the hearer redraws it. */
export function onRetryLanded(device: GPUDevice, heard: () => void) {
  const { landings } = ledgerOf(device)
  landings.add(heard)
  return () => void landings.delete(heard)
}

/** A refused compile of `device` landed on a retry (`onRetryLanded`); none is heard of a device that was lost. */
export function retryLanded(device: GPUDevice) {
  if (!deviceLost(device)) for (const heard of [...ledgerOf(device).landings]) heard()
}

/** `device` refused a compile, `label` its pipeline: said once, by the next frame's entry. */
export const refuse = (device: GPUDevice, label: string) =>
  void ledgerOf(device).refusals.push(label)

/** The refusals not yet said, given up to the caller. */
export function takeRefusals(device: GPUDevice) {
  const ledger = ledgers.get(device)
  return ledger?.refusals.length ? ledger.refusals.splice(0) : undefined
}

/** The name of a compile tracked under none. */
const UNNAMED = 'unnamed'

/** The name a pipeline is tracked under: its descriptor's own label, else the label of the module it compiles (fragment, vertex or
 *  compute stage), else that stage's entry point, else `UNNAMED`. */
export function pipelineLabel(descriptor: object) {
  type Stage = { module: { label?: string }; entryPoint?: string }
  const { label, fragment, vertex, compute } = descriptor as {
    label?: string
    fragment?: Stage
    vertex?: Stage
    compute?: Stage
  }
  const module = fragment?.module.label || vertex?.module.label || compute?.module.label
  return label || module || (fragment ?? compute ?? vertex)?.entryPoint || UNNAMED
}

/** `compile`, in flight on `device` until it settles; its frames wait for it once `held` — a program
 *  a frame needs that no ready one stands in for, as a lobed surface's lobe code
 *  (`../../frame/prepare/contractLight.ts`). `label` names it in a trace of what the frames wait for
 *  (`heldCompiles`). `compile` keeps its identity while in flight:
 *  asked again, it adds nothing; none, nothing to track. Tracked under a session's handle, it is
 *  noted on the device behind it too (`beneath`), held there where any session's frames wait for it. */
export function track(
  device: GPUDevice,
  compile: Promise<unknown> | undefined,
  held: boolean,
  label = UNNAMED,
) {
  enter(device, compile, held ? HELD : AHEAD, label)
}

/** `compile`, swapped in after the session's first image, in flight on `device` until it settles: no
 *  frame waits for it, a page's read does (`swapsSettled`), as for a program followed to its landing
 *  (`followLanding`) — a pass slot's code asked after the preparation (`../../frame/slots/run.ts`),
 *  a pass's pipelines started after the first image (`askedPipelines.ts`). Named `label`, else by
 *  the name its compile was tracked under (`PreparedPipeline.prepare` tracks it under its own). */
export const trackSwapped = (
  device: GPUDevice,
  compile: Promise<unknown> | undefined,
  label?: string,
) => enter(device, compile, SWAPPED, label)

/** `compile`, a program its caller swaps in, in flight on `device` as `askedWhileLoading` starts
 *  one: held while the session has not shown its first image — that image waits for it —, swapped
 *  in after it (`trackSwapped`), no frame held. */
export const trackWhileLoading = (device: GPUDevice, compile: Promise<unknown>, label: string) =>
  enter(device, compile, firstImageShown(device) ? SWAPPED : HELD, label)

/** How a compile whose outcome its caller handles waits (`trackOutcome`): as a program swapped in
 *  (`trackSwapped`), or as one `askedWhileLoading` starts — held while the session has not shown
 *  its first image, swapped in after it (`trackWhileLoading`). */
export type OutcomeWaits = 'swapped' | 'whileLoading'

/** What `trackOutcome` hands its `landed`: what a compile resolved to, or a list's settlings. */
type OutcomeOf<C> = C extends Promise<infer T> ? T : PromiseSettledResult<unknown>[]

/**
 * THE ONE ENTRY OF A COMPILE WHOSE OUTCOME ITS CALLER HANDLES: `compile` — or each compile of a
 * list — in `device`'s ledger as `waits` says, named `label`, its outcome attached apart: `landed`
 * with what it resolved to (a list's once each settled, refused ones included), `refused` with its
 * refusal or with what `landed` threw — caught, never an unhandled rejection. The ledger follows
 * each compile itself, never a promise derived from it with its refusal handled, which would settle
 * as landed: a refusal is no landing and owes a page's read no image (`swapsLanded`). Attached
 * before the ledger's follow, the outcome runs before a read waiting for the compile goes. No
 * device — a session not given one yet —: the outcome alone.
 */
export function trackOutcome<C extends Promise<unknown> | readonly Promise<unknown>[]>(
  device: GPUDevice | undefined,
  compile: C,
  waits: OutcomeWaits,
  label: string,
  landed: (value: OutcomeOf<C>) => void,
  refused: (error: unknown) => void,
) {
  const many = Array.isArray(compile)
  const list = many ? (compile as readonly Promise<unknown>[]) : [compile as Promise<unknown>]
  const outcome = (many ? Promise.allSettled(list) : list[0]) as Promise<OutcomeOf<C>>
  outcome.then(landed).then(undefined, refused)
  if (!device) return
  const track = waits === 'swapped' ? trackSwapped : trackWhileLoading
  for (const each of list) track(device, each, label)
}

/** `compile` in `device`'s ledger, `waits` what waits for it (`AHEAD`, `SWAPPED`, `HELD`): entered once, raised where more waits for it,
 *  named `label` where given, else as it was. A swap follows compiles asked as they started (`followLanding`): no ask of its own. */
function enter(
  device: GPUDevice,
  compile: Promise<unknown> | undefined,
  waits: number,
  label?: string,
) {
  if (!compile) return
  const ledger = ledgerOf(device),
    known = ledger.compiles.get(compile)
  if (known === undefined) {
    compile.then(
      () => untrack(device, compile, true),
      () => untrack(device, compile, false),
    )
    if (waits !== SWAPPED) {
      ledger.asked++
      ledger.lastAsked = label ?? UNNAMED
    }
  } else if (known.waits >= waits) {
    // Asked as one a frame binds: held past the load too.
    if (waits === HELD && !askedForLoad) known.load = false
    return
  }
  const named = label ?? known?.label ?? UNNAMED
  ledger.compiles.set(compile, { waits, label: named, load: askedForLoad })
  noteBeneath(device, compile, waits, named)
  if (waits < HELD) return
  ledger.held++
  ledger.heldLabel = named
}

/** `compile`, tracked under a session's handle `device` as `label`, noted on the device behind it
 *  too (`beneath`) with the most that waits for it there. */
function noteBeneath(device: GPUDevice, compile: Promise<unknown>, waits: number, label: string) {
  const shared = sharedGpuDevice(device)
  if (shared === device) return
  let under = beneath.get(shared)
  if (!under) beneath.set(shared, (under = new Map()))
  under.set(compile, { waits: Math.max(waits, under.get(compile)?.waits ?? AHEAD), label })
}

/** `compile` leaves `device`'s ledger, and the device's behind it: it settled, `landed` where it
 *  compiled — one a page's read waited for is then owed an image (`swapsLanded`); a refused one
 *  changes nothing an image shows. A held one hands the name of what the frames wait for to the
 *  last held one left (`heldLabel`). */
function untrack(device: GPUDevice, compile: Promise<unknown>, landed: boolean) {
  const ledger = ledgers.get(device),
    known = ledger?.compiles.get(compile)
  if (!ledger || !known) return
  ledger.compiles.delete(compile)
  ledger.ended++
  const shared = sharedGpuDevice(device)
  beneath.get(shared)?.delete(compile)
  if (shared !== device) ledgerOf(shared).ended++
  if (landed && known.waits >= SWAPPED) ledger.landed = true
  if (known.waits < HELD) return
  ledger.held--
  ledger.heldLabel = null
  if (ledger.held)
    for (const { waits, label } of ledger.compiles.values())
      if (waits === HELD) ledger.heldLabel = label
}

/** The compiles `device` was ever asked, each counted once as it entered the ledger (`track`): a
 *  frame reads it, so it allocates nothing. */
export const programsAsked = (device: GPUDevice | undefined) =>
  (device && ledgers.get(device)?.asked) || 0

/** The label of the last compile `device` was asked (`programsAsked`), `null` before any. */
export const lastProgramAsked = (device: GPUDevice | undefined) =>
  (device && ledgers.get(device)?.lastAsked) ?? null

/** The label of the last compile the frames of `device` wait for of those in flight now, `null`
 *  with none: a held frame records it (`recordHeld`), so it is read without allocating. */
export const heldCompileLabel = (device: GPUDevice | undefined) =>
  (device && ledgers.get(device)?.heldLabel) ?? null

/** The labels of the compiles the frames of `device` wait for now, for a trace of why a frame was
 *  held: on a device sessions draw on through their handles, those their frames wait for too
 *  (`beneath`), as a wait on it takes them in — a page or a test that holds the device, not the
 *  handle, names what holds its sessions' frames. A compile named once, the device's own name where
 *  both hold it. */
export function heldCompiles(device: GPUDevice | undefined) {
  const labels: string[] = []
  if (!device) return labels
  const own = ledgers.get(device)?.compiles
  for (const { waits, label } of own?.values() ?? []) if (waits === HELD) labels.push(label)
  for (const [compile, { waits, label }] of beneath.get(device) ?? [])
    if (waits === HELD && own?.get(compile)?.waits !== HELD) labels.push(label)
  return labels
}

/** The names a line of the console says at most of the programs compiling (`compilingNow`). */
const NAMED = 8

/** The programs in flight on `device` — a session's handle its own, the device itself its sessions'
 *  too (`beneath`) —, as a load's report says them (`../../session/openWatch.ts`), whatever waits for
 *  each: an object's classes, which no frame waits for, hold its joining the session
 *  (`../../placement/append/classGate.ts`). Those the frames wait for first, a name once, `done` the
 *  compiles ended; none in an empty list. Never read by a frame. */
export function compilingNow(device: GPUDevice | undefined): Waited[] {
  if (!device) return []
  const own = ledgers.get(device),
    names = new Set(heldCompiles(device))
  for (const compiles of [own?.compiles, beneath.get(device)])
    for (const { label } of compiles?.values() ?? []) names.add(label)
  if (!names.size) return []
  const more = names.size > NAMED ? ` and ${names.size - NAMED} more` : '',
    what = `programs compiling: ${[...names].slice(0, NAMED).join(', ')}${more}`
  return [{ what, done: own?.ended ?? 0 }]
}

/** Whether a compile the frames drawn on `device` wait for is in flight: the frame gate reads it at
 *  every frame (`deviceAnswering`), so it allocates nothing. */
export const pipelinesCompiling = (device: GPUDevice | undefined) =>
  !!device && (ledgers.get(device)?.held ?? 0) > 0

/** Settles once every compile in flight on `device` has, refused ones included — those its frames
 *  wait for alone when `held` —; `undefined` when none is. Prepare's end and a held frame wait for
 *  those the frames wait for, so the first frame compiles none of what it binds and a candidate
 *  compiles on behind it; a page's read waits for the programs swapped in too (`swapsSettled`). On
 *  a device sessions draw on through their handles, those of the sessions too (`beneath`): a page
 *  holds the device, the session its handle, and a page that waits for the compiles before it draws
 *  (a proof's frame) waits for the sessions' own. */
export const pipelinesSettled = (device: GPUDevice | undefined, held = false) =>
  settledFrom(device, held ? HELD : AHEAD)

/** Settles once every program swapped in on `device` and followed to its landing (`followLanding`)
 *  has landed or been refused, and every compile its frames wait for; `undefined` when none is in
 *  flight. A barrier's (`barrierAnswer`): the image a page reads is drawn with the programs its scene
 *  asks, where no interactive frame waits for them. */
export const swapsSettled = (device: GPUDevice | undefined) => settledFrom(device, SWAPPED)

/** What a barrier awaits for an image it owes at once — compiles that landed before it read the
 *  ledger (`swapsLanded`), cube work still stepped (`../../frame/render/cubeStepsOwed.ts`): nothing,
 *  the image drawn. */
export const NEXT_IMAGE = Promise.resolve()

/** An image of the session drawing on `device` is entered (`../../frame/render/render.ts`): what
 *  landed before it is drawn by it, or needed by none of its passes. Allocation-free. */
export function imageEntered(device: GPUDevice) {
  const ledger = ledgers.get(device)
  if (ledger) ledger.landed = false
}

/** A barrier's (`barrierAnswer`), beside `swapsSettled`: a program swapped in, or one the frames
 *  waited for, that landed after the last image of `device`'s session was entered
 *  (`imageEntered`), out of the ledger before the barrier read it — the image is drawn again with
 *  it, as no wait is left to say so —: told once, the mark taken. None where none landed since. */
export function swapsLanded(device: GPUDevice | undefined) {
  const ledger = device && ledgers.get(device)
  if (!ledger?.landed) return undefined
  ledger.landed = false
  return NEXT_IMAGE
}

/** Settles once every compile in flight on `device` — and on the sessions' handles behind it
 *  (`beneath`) — that `least` or more waits for has; `undefined` when none is. */
function settledFrom(device: GPUDevice | undefined, least: number) {
  const own = device && ledgers.get(device)?.compiles,
    under = device && beneath.get(device)
  if (!own?.size && !under?.size) return undefined
  const waits: Promise<unknown>[] = []
  if (own) for (const [compile, known] of own) if (known.waits >= least) waits.push(compile)
  if (under) for (const [compile, known] of under) if (known.waits >= least) waits.push(compile)
  return waits.length ? Promise.allSettled(waits).then(() => undefined) : undefined
}
