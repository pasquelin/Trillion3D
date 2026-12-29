import type { MeasuredWorld } from '../explorer.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import type { JobProgress } from '../../../../sdk-core/src/runtime/jobs/jobs.ts'
import type { ParticlePool } from '../../../../sdk-core/src/modules/particles/engine.ts'
import type { World } from './world.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { ViewRect, ViewSight } from './views.ts'
import type { LoadedModel } from './models/loadedModel.ts'
import { pause } from '../../geometry/cluster/checked.ts'
import { namedPageFailure } from './pageFailure.ts'
import type { ImageWait } from './readiness.ts'
import type { HeadlessParts, WorldParts } from './worldParts.ts'
import type { ReopenCause } from './reopen.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'

/** What the families that read a world's engine reach it by, without the page holding it: its
 *  session, its last frame, and its wait for what it will draw (`world.awaitPages`). */
type Access = {
  session: () => MeasuredWorld | null
  last: () => FrameMetrics | null
  awaitPages: () => Promise<void>
  /** The resource a mesh is drawn from now (`drawnFrom.ts`). */
  drawnFrom?: (mesh: Mesh) => object | undefined
  /** What its views beside the main one draw from, and the rectangle its main view is drawn over,
   *  as held (`views.ts`). */
  views?: () => readonly ViewSight[]
  mainRect?: () => ViewRect | undefined
  /** Its parts (`worldParts.ts`): what the fields family reads and writes a world's settings and
   *  running physics by name through (`worldPartsOf`), and declares the measurement's particle
   *  pools in (`attachParticles`). */
  parts?: WorldParts
}
const worlds = new WeakMap<object, Access>()
/** Each world by its scene, until the world is disposed: what a saved scene read into it makes its
 *  terrains in, and what a ragdoll's fit on a node under it reads the compiler module of. */
const scenes = new WeakMap<object, object>()

export const registerWorld = (world: object, access: Access) => {
  worlds.set(world, access)
  const scene = (world as { scene?: object }).scene
  if (scene) scenes.set(scene, world)
}

/** The world whose scene `scene` is, none for a scene of no world or of a world disposed. */
export const worldOfScene = (scene: object) => scenes.get(scene)

/** The words on its modules of the world whose scene `scene` is (`world.modules`), which a call that
 *  needs a module is refused by (`refuseModuleOff`): none for a scene of no world or of a world
 *  disposed. */
export const moduleWordsOfScene = (scene: object) =>
  (scenes.get(scene) as World | undefined)?.modules

/** Forgets the world whose scene `scene` is, as that world is disposed: its scene names no world
 *  from then on (`worldOfScene`), so what reads a node's world takes it as a scene of no world —
 *  never the modules of a world gone, which read off and could never be switched on. */
export const forgetScene = (scene: object) => void scenes.delete(scene)

/** `session`, the one drawing a world now; none — a world that draws nothing yet — is refused by
 *  name, a `headless` world's for that reason (`HeadlessParts.refusal`): no object added, no wait,
 *  ever gives it one. The one guard of every method that reaches a world's session. */
export function drawing(
  session: MeasuredWorld | null | undefined,
  headless?: HeadlessParts,
): MeasuredWorld {
  if (headless) throw headless.refusal()
  if (!session) throw new Error('This world draws nothing yet: add an object or load a model first')
  return session
}

/** The session drawing `world` now (`drawing`). */
export function sessionOf(world: object) {
  const held = worlds.get(world)
  return drawing(held?.session(), held?.parts?.headless)
}

/** The session drawing `world` once the world has drawn what it will draw (`world.awaitPages`):
 *  its opening through — one asked if need be, an empty scene's included —, every change and load
 *  asked so far in it, the pages its view reads resident. What a capture reads (`capture`). */
export async function readySessionOf(world: object) {
  await worlds.get(world)?.awaitPages()
  return sessionOf(world)
}

/** The sessions a long operation draws a world through, as they come (`leasedSessions`). */
export type HeldSessions = {
  /** The session drawing the world now: none while the world opens another, or once disposed. */
  now(): MeasuredWorld | null
  /** The session an operation starts on: the one drawing, or the one opening once ready; a world
   *  with none open nor opening — nothing to draw — refused by name, as `sessionOf` refuses it. */
  first(): Promise<MeasuredWorld>
  /** The session drawing the world once it has drawn what it will draw (`readySessionOf`). */
  ready(): Promise<MeasuredWorld>
  /** Why `session` closed (`ReopenCause`), and every session closed after it: none while it is
   *  open, or for a world disposed. */
  closedBy(session: object): readonly ReopenCause[]
  /** Whether the world was disposed. */
  readonly gone: boolean
}

/**
 * THE ONE WAY A LONG OPERATION DRAWS THROUGH A WORLD — a camera path (`pose.runPath`), a capture:
 * `run` is handed the world's sessions as they come (`HeldSessions`) under a lease on them
 * (`pageLeave.ts`, `sessionLeases`), ended once `run` settles, whatever its outcome. Its page
 * hidden, the world keeps its session while the lease is held, at most `HIDDEN_LEASE_MS`; it may
 * still replace it under `run` — its device lost, an option it cannot take in place, its page
 * hidden past that bound. So `run` reads the session drawing at each frame (`now`), never one it
 * kept across a wait, and carries on with the next (`ready`), as `awaitViewPages` does; it ends by
 * its own typed outcome once the world is `gone`, never with the "disposed" of a session the
 * engine replaced.
 */
export async function leasedSessions<T>(
  world: object,
  run: (sessions: HeldSessions) => Promise<T>,
): Promise<T> {
  const held = worlds.get(world)
  const parts = held?.parts
  const end = parts?.leases.take()
  try {
    const now = () => (parts?.state.disposed ? null : (held?.session() ?? null))
    return await run({
      // A world disposed holds its last session, disposed with it: none is drawing.
      now,
      first: async () =>
        now() ?? (parts?.runtime.holdsSession ? readySessionOf(world) : sessionOf(world)),
      ready: () => readySessionOf(world),
      closedBy: (session) => parts?.runtime.closedBy(session) ?? [],
      get gone() {
        return parts?.state.disposed ?? false
      },
    })
  } finally {
    end?.()
  }
}

/** How many times a read is tried, each on a session the world opened after the one before. */
const READ_TRIES = 3

/** `read` of the session drawing `world` (`open`: once ready, `readySessionOf`, by default), under
 *  a lease (`leasedSessions`): a session the world replaced for a cause while `read` ran — its
 *  device lost, its page hidden past the lease's bound, an option (`closedBy`) — is read again from
 *  the next one once ready, never refused with its "disposed", `READ_TRIES` times at most, then
 *  refused with the last failure; a world disposed refuses it by name (`WORLD_DISPOSED`). Its own
 *  failure, on the session still drawing, is said as it is. What a capture reads through
 *  (`capture`, `world.diagnostic`). */
export function readAcrossReopens<T>(
  world: object,
  read: (session: MeasuredWorld) => Promise<T>,
  open: (world: object) => MeasuredWorld | Promise<MeasuredWorld> = readySessionOf,
) {
  return leasedSessions(world, async (sessions) => {
    let failure: unknown
    for (let tried = 0; tried < READ_TRIES; tried++) {
      let session: MeasuredWorld | undefined
      try {
        if (sessions.gone) break
        session = await (tried ? sessions.ready() : open(world))
        return await read(session)
      } catch (error) {
        if (sessions.gone) break
        const replaced = session && sessions.now() !== session && sessions.closedBy(session).length
        if (!replaced) throw error
        failure = error
      }
    }
    if (sessions.gone)
      throw new EngineError('WORLD_DISPOSED', 'The world was disposed before the operation ended')
    throw failure
  })
}

/** A pool of its own declared in a made world's particles, the measurement entry's way in
 *  (`createParticleSet`): attached to the world's frames while its particles module runs, held
 *  declared while it is off, its frames asked through the world's `invalidate`, which notes
 *  `CAUSE.invalidate` (`world.diagnostic.why`). Returns the remover. */
export function attachParticles(world: World, pool: ParticlePool) {
  const particles = worlds.get(world)?.parts?.particles
  if (!particles) throw new Error('PARTICLES_ATTACH: no world')
  return particles.declare(pool, world.invalidate)
}

/** The resource `world` draws `mesh` from now (`drawnFrom.ts`); none for a world that draws
 *  nothing or a mesh drawn from no row. */
export const drawnFromIn = (world: object, mesh: Mesh) => worlds.get(world)?.drawnFrom?.(mesh)

const NO_SIGHTS: readonly ViewSight[] = []

/** What each view of `world` beside its main one draws from, as held, never copied (`views.ts`). */
export const viewSightsIn = (world: object) => worlds.get(world)?.views?.() ?? NO_SIGHTS

/** The rectangle of `world`'s canvas its main view is drawn over, as held; none for the whole. */
export const mainRectIn = (world: object) => worlds.get(world)?.mainRect?.()

/** The parts of `world`, none for anything but a world `createWorld` made. */
export const worldPartsOf = (world: unknown) => worlds.get(world as object)?.parts

/** The metrics of the last frame `world` drew, null before its first. */
export const lastFrameOf = (world: object) => worlds.get(world)?.last() ?? null

/**
 * `world.awaitPages`: resolves once the world has drawn what it will draw. The world's readiness
 * first (`readiness.ts`, `drawableOf`): its session opened on what its scene holds — one asked if
 * none is open nor on its way, an empty scene's included —, every change and model load asked so
 * far in it, each mesh's one cut — with its levels where it has some (`cuts.ts`) — landed and
 * joined, the change list applied. Then the
 * pages the current view reads, resident; then again while a mesh waits on its hand-over to the row
 * it moved to — another geometry or material (`handingOf`) —, which each pass
 * steps, so the wait ends with every such mesh drawn from its new row. It takes no
 * picture (`image: false`): a world whose loop redraws every frame — a large world streaming, an
 * animated scene — never holds an image still long enough to read one back, and a wait that asked
 * for it never settled. The images it draws are drawn behind the barrier (`../pageBarrier.ts`): no
 * frame steps nor draws the world meanwhile, so what moves — a clip, a ragdoll, particles — adds
 * no work to it. Its shadows are waited for until they arrive, not until they settle
 * (`shadowsAwaited`). A capture reads its own image (`capture.buffer`). `onProgress` hears
 * `session` while the session that draws the view settles, then `pages`: those the view reads,
 * resident as each one lands (`session/lifecycle.ts`). A session that closes for another — a lost
 * device, a reopen — ends its wait, never with a rejection: the wait carries on with the next
 * session, until one has its pages resident. A page that cannot arrive rejects it, by its name and
 * its model's (`namedPageFailure`), once the loader's wait and the streamer's tries are through.
 */
export async function awaitViewPages(
  runtime: {
    /** The world's readiness (`readiness.ts`, `drawableOf`). */
    drawable(): Promise<unknown>
    /** Whether the wait still waits on a mesh's hand-over (`readiness.ts`, `handingOf`). */
    handing(wait: ImageWait): boolean
    /** Settles once `waited` has, or `session` closed (`reopen.ts`, `untilEnded`). */
    untilEnded(session: MeasuredWorld, waited: Promise<unknown>): Promise<void>
    /** The models the world holds: whose page a failure names. */
    models: Iterable<LoadedModel>
  },
  session: () => MeasuredWorld | null,
  onProgress?: (event: JobProgress) => void,
) {
  // The session that draws the view opens — or opens again — before the pages it reads are known.
  onProgress?.({ phase: 'session', completed: 0, total: 1, message: 'The view opens' })
  const wait: ImageWait = {}
  for (;;) {
    await runtime.drawable()
    const current = session()
    if (!current) return
    await throughSession(
      runtime,
      session,
      current,
      current.awaitPages({ image: false, onProgress }),
    )
    if (session() === current && !runtime.handing(wait)) return
  }
}

/** `waited`, a wait on `current`, through or its session closed (`untilEnded`): what it fails with thrown by
 *  its page's name while the session stands. */
async function throughSession(
  runtime: Pick<Parameters<typeof awaitViewPages>[0], 'untilEnded' | 'models'>,
  session: () => MeasuredWorld | null,
  current: MeasuredWorld,
  waited: Promise<unknown>,
) {
  waited.catch(() => {}) // a session closed first: what it says then is no one's to hear
  try {
    await runtime.untilEnded(current, waited)
  } catch (error) {
    if (session() === current) throw namedPageFailure(error, runtime.models)
  }
}

/** The milliseconds between two looks at whether the page draws (`imagesUntil`). */
const LOOK_MS = 16

/** What a recapture asks of a world's runtime. */
type LedRuntime = Omit<Parameters<typeof awaitViewPages>[0], 'handing'> & {
  /** Whether the page leads the frames. */
  readonly led: boolean
  /** Whether the page asks no frame any more, `since` the start of the wait at the earliest (`frames/pageFrames.ts`). */
  pageIdle(since: number): boolean
  /** `wait`, whose time is not the page's pace. */
  waited(wait: () => Promise<void>): Promise<void>
}

/** The promises the images drawn for a session are to keep, and the loop that draws them: one a session, whatever waits on it. */
const LOOPS = new WeakMap<MeasuredWorld, { left: Set<Promise<void>>; drawn: Promise<void> }>()

/** Draws the view for a page that does not, until `shown` is kept or `current` is the world's session no more. */
function imagesUntil(
  runtime: Pick<LedRuntime, 'drawable' | 'pageIdle'>,
  session: () => MeasuredWorld | null,
  current: MeasuredWorld,
  shown: Promise<void>,
) {
  let loop = LOOPS.get(current)
  const left = loop?.left ?? new Set()
  left.add(shown)
  void shown.then(() => left.delete(shown))
  if (!loop) {
    const drawn = imagesDrawn(runtime, () => session() === current, current, left)
    LOOPS.set(current, (loop = { left, drawn }))
  }
  return Promise.race([shown, loop.drawn])
}

/** The loop of `imagesUntil`, while a promise is `left` to keep and the session `stands`: no image while the page asks its own
 *  (`pageFrames`), and nothing holds the page's own images meanwhile. A page of the geometry that never lands fails its images no more than
 *  the session's loop's. */
async function imagesDrawn(
  runtime: Pick<LedRuntime, 'drawable' | 'pageIdle'>,
  stands: () => boolean,
  current: MeasuredWorld,
  left: Set<Promise<void>>,
) {
  const since = performance.now()
  try {
    for (;;) {
      await Promise.race([...left, pause(LOOK_MS)])
      // The code the image draws with on its way: waited for, no image drawn meanwhile.
      if (left.size) await runtime.drawable()
      if (!left.size || !stands()) return
      if (runtime.pageIdle(since) && !current.frameWaits()) current.render()
    }
  } finally {
    LOOPS.delete(current)
  }
}

/**
 * Asks the world's cube captures again (`recaptureCubeCaptures`) and waits for the image drawn with
 * them all, on the session that reflects every change made so far (`drawableOf`), a capture just
 * placed in the scene among them. A session that closes for another captures its scene anew: the ask
 * is made of the next one, as `awaitViewPages` waits. A world disposed ends it, as one that opens none. A
 * world its page leads (`led`) may draw no frame while its page awaits: the wait draws them then (`imagesUntil`).
 */
export async function recaptureWorldCubes(
  runtime: LedRuntime,
  session: () => MeasuredWorld | null,
  invalidate: () => void,
) {
  await runtime.waited(() => recaptured(runtime, session, invalidate))
}

/** The wait of `recaptureWorldCubes`. */
async function recaptured(
  runtime: LedRuntime,
  session: () => MeasuredWorld | null,
  invalidate: () => void,
) {
  for (;;) {
    await runtime.drawable()
    const current = session()
    if (!current) return
    const shown = current.recaptureCubeCaptures()
    invalidate()
    const waited = runtime.led ? imagesUntil(runtime, session, current, shown) : shown
    await throughSession(runtime, session, current, waited)
    if (session() === current) return
  }
}
