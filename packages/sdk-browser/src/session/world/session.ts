import type { MeasuredWorld } from '../explorer.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import type { JobProgress } from '../../../../sdk-core/src/runtime/jobs/jobs.ts'
import type { ParticlePool } from '../../../../sdk-core/src/modules/particles/particles.ts'
import type { QualityLevel } from '../../../../sdk-core/src/runtime/qualityLevels.ts'
import type { World } from './world.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import type { BeforeFrameInfo } from './frames/frames.ts'
import type { WorldClock } from './frames/worldClock.ts'
import type { ViewRect, ViewSight } from './views.ts'
import { families } from '../host/families.ts'
import type { LoadedModel } from './models/loadedModel.ts'
import { namedPageFailure } from './pageFailure.ts'
import type { ImageWait } from './readiness.ts'
import type { HeadlessParts, WorldParts } from './worldParts.ts'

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
   *  running physics by name through (`worldPartsOf`). */
  parts?: WorldParts
}
/** What the world holds for every session it opens (`switches.ts`). */
type Held = { particles: ParticlePool[] }
const worlds = new WeakMap<object, Access & Held>()
/** Each world by its scene: what a saved scene read into it makes its terrains in. */
const scenes = new WeakMap<object, object>()

export const registerWorld = (world: object, access: Access, held: Held) => {
  worlds.set(world, { ...access, particles: held.particles })
  const scene = (world as { scene?: object }).scene
  if (scene) scenes.set(scene, world)
}

/** The world whose scene `scene` is, none for a scene of no world. */
export const worldOfScene = (scene: object) => scenes.get(scene)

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

/** The hooks of a world a pool is stepped by: its frame hooks and its request for a frame. */
export interface PoolHooks {
  /** The world's quality, whose effects level a pool's rate spawns its share at. */
  quality: { get(group: 'effects'): QualityLevel }
  /** The world's clock, whose pause stands the pool's (`ParticlePool.held`). */
  clock: Pick<WorldClock, 'paused' | 'onChange'>
  beforeFrame(hook: (frame: BeforeFrameInfo) => void): () => void
  onFrame(hook: () => void): () => void
  invalidate(): void
}

/** Steps `pool` on the GPU at every frame a world draws, its time advanced by the world's frames:
 *  the world's own loop draws on while the pool moves, a world its page leads at each `render()`.
 *  `pools` are the world's held pools. Returns the remover. A pool is attached once. A `headless`
 *  world (`worldParts`) draws nothing: its pools step with its ticks, and the code that draws them
 *  is never fetched. */
export function attachPool(
  pools: ParticlePool[],
  world: PoolHooks,
  pool: ParticlePool,
  headless: boolean,
) {
  if (pools.includes(pool)) throw new Error('PARTICLES_ATTACH: attached already')
  pools.push(pool)
  // Started now: the next frame, which draws the pool, waits for it.
  if (!headless) families.particles.get()
  const { clock } = world
  pool.held = clock.paused
  const stops = [
    // Paused or resumed, the world's clock stands the pool's or starts it again: no frame pays it.
    clock.onChange(() => void (pool.held = clock.paused)),
    world.beforeFrame(({ delta }) => {
      // Read only where the pool spawns a share of its rate by it.
      if (pool.spawn.qualityShare) pool.effects = world.quality.get('effects')
      pool.advance(delta)
    }),
    world.onFrame(() => pool.moving && world.invalidate()), // after every hook's emission
  ]
  world.invalidate()
  return () => {
    for (const stop of stops) stop()
    const at = pools.indexOf(pool)
    if (at >= 0) pools.splice(at, 1)
    world.invalidate() // the next image gives the pool's buffers back
  }
}

/** `attachPool` for a made world, the measurement entry's way in: a pool of its own; a headless
 *  world's by its parts, the world holding no such member. */
export function attachParticles(world: World, pool: ParticlePool) {
  const held = worlds.get(world)
  if (!held) throw new Error('PARTICLES_ATTACH: no world')
  return attachPool(held.particles, world, pool, !!held.parts?.headless)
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
 * far in it, the coarser levels of the meshes it held as it began cut and joined — built side by
 * side on the page workers —, the change list applied. Then the
 * pages the current view reads, resident; then again while a mesh waits on its hand-over to the row
 * it moved to — its coarser levels, another geometry or material (`handingOf`) —, which each pass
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
    /** The world's readiness for `wait`, kept across the wait's passes (`readiness.ts`). */
    drawable(wait: ImageWait): Promise<unknown>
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
    await runtime.drawable(wait)
    const current = session()
    if (!current) return
    const pages = current.awaitPages({ image: false, onProgress })
    pages.catch(() => {}) // a session closed first: what it says then is no one's to hear
    try {
      await runtime.untilEnded(current, pages)
    } catch (error) {
      if (session() === current) throw namedPageFailure(error, runtime.models)
    }
    if (session() === current && !runtime.handing(wait)) return
  }
}
