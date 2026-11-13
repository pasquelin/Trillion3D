import { MIB } from '../../../../../math/src/constants.ts'
import {
  drawnTriangles,
  type DrawnTriangles,
} from '../../../../../sdk-core/src/world/geometry/drawn.ts'
import type { Geometry } from '../../../../../sdk-core/src/world/geometry/geometry.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { PageCutPayload } from '../../../../../sdk-core/src/page/taskContracts.ts'
import { packDrawn } from '../../../geometry/runtime/runtimePack.ts'
import { servePrimitive, type HeldBox } from '../../../geometry/runtime/runtimePrimitive.ts'
import { cutPagesOffThread, work } from '../../../geometry/work/host.ts'
import {
  noticeCutFailed,
  noticeMissingVertices,
  noticeName,
  type WorldNotices,
} from '../../../diagnostic/world/worldNotices.ts'
import { changedRanges, copyRanges, LISTS, type VertexUploads } from './dynamicRanges.ts'
import { createPageMotion, type PageMotion } from '../pageMotion.ts'
import { fits, heldBox, onePoint, readInPlace, readingOf, type Reading } from './dynamicRead.ts'
import type { Cut } from '../cuts.ts'
import { hostGeometry } from '../geometry.ts'

/** THE PER-FRAME UPLOAD BUDGET OF DYNAMIC GEOMETRY, in bytes sent the GPU: past it an
 *  upload waits for the next frame, never dropped; a larger one still goes as a frame's first. Not
 *  derived from a scene: 4 MiB, a 60 × 60 m sea at 15 cm, 480 MB/s at 120 Hz. */
export const DYNAMIC_UPLOAD_BUDGET_BYTES = 4 * MIB

/** What a dynamic resource holds beside its pages: the box its vertices never leave, the cut that
 *  serves them again in a larger one, the geometry version read into its lists (`Reading`), where
 *  each page has its vertices (`motion`, its pages bounded where they were cut), the farthest
 *  any vertex lies on an axis from there (`reach`), which every cut grows those bounds by, and
 *  whether its cut was made with every vertex at one point (`collapsed`, `onePoint`): its pages
 *  then group its triangles by rank alone, and the first read that spreads them cuts them anew. */
export type DynamicHeld = Reading & {
  box: HeldBox
  cut: PageCutPayload
  version: number
  motion: PageMotion
  reach: number
  collapsed: boolean
}
type Options = NonNullable<Parameters<typeof drawnTriangles>[2]>
type Made = (cut: Cut) => void

/**
 * THE DYNAMIC GEOMETRY OF A WORLD. A geometry that declares `usage: 'dynamic'`, or whose
 * version changes on two consecutive frames (`heard`) — said under `geometry-dynamic` each time it
 * turns, naming the mesh —, is cut into pages once, index pages alone (`servePrimitive`), and never
 * again while its triangles keep their corners: a new version is read, and its changed vertices wait
 * for `upload`, which writes them in place under the frame's budget. Vertices that leave the held box
 * serve the same pages again in a larger one — nothing is cut —; corners that change are cut anew,
 * and so are triangles first cut with every vertex at one point, their lists not written yet, once
 * a rewrite spreads them: those pages grouped them by rank alone (`DynamicHeld.collapsed`).
 * One its rewrites turned dynamic goes back to the static path once quiet on the world's `clock`
 * (`../quietWindow.ts`), every rewrite of it read and uploaded: the meshes drawing it are read again,
 * cut static once (`dynamicSettle.ts`); one declared stays dynamic.
 */
export function createWorldDynamic(
  notices: WorldNotices | undefined,
  counts: { cuts: number },
  clock?: Float64Array,
) {
  const state: DynamicState = {
    notices,
    counts,
    frame: 0,
    serial: 0,
    sent: 0,
    changes: new WeakMap(),
    dynamic: new WeakSet(),
    ways: new WeakMap(),
    leaves: new WeakMap(),
    dirty: new Set(),
    reaching: new Set(),
    clock,
    disposed: false,
    stop: undefined,
  }
  return {
    wants: (mesh: Mesh) => wants(state, mesh),
    /** `geometry`, worn by a mesh of the world, was written now (`heard`). */
    heard: (geometry: Geometry) => heard(state, geometry),
    /** A frame was drawn, by the host's `render()` or the session's own loop: its metrics carry
     *  the bytes uploaded since the last one, and two changes a frame apart are consecutive. */
    drew(metrics: { dynamicUploadBytes?: number }) {
      metrics.dynamicUploadBytes = state.sent
      state.sent = 0
      state.frame++
    },
    /** The dynamic resource `mesh` draws read `way`; `made` hears each new one. */
    of: (mesh: Mesh, way: string, options: Options, blended: boolean, made: Made) =>
      dynamicRead(state, mesh, way, { options, blended, made }),
    /** A resource released, its pages no longer served: a later read makes another. */
    forget(cut: Cut) {
      state.dirty.delete(cut)
      state.reaching.delete(cut)
      state.leaves.get(cut)?.()
    },
    /** Writes the read vertices of the resources that changed, in order, until the next would
     *  pass `budget` bytes as `uploads` weighs them; one the session does not draw yet waits.
     *  Returns the bytes sent. Nothing is allocated. */
    upload: (budget: number, uploads: VertexUploads) => upload(state, budget, uploads),
    /** The world is gone: no resource is made for it any more (`make`), and the rest of what it
     *  turned stops — no timer outlives it (`dynamicSettle.ts`). */
    dispose() {
      state.disposed = true
      state.stop?.()
    },
  }
}

/** What a world's dynamic geometry holds between frames (`createWorldDynamic`). */
export type DynamicState = {
  notices: WorldNotices | undefined
  counts: { cuts: number }
  frame: number
  serial: number
  /** Bytes uploaded since the last frame drawn. */
  sent: number
  /** Each geometry the world read: its version, the frame its last change was heard on, and
   *  whether two of its changes came a frame apart (`stroke`), which turns it at its next read. One
   *  that rested reads as changed on the frame before whatever the frame (`dynamicSettle.ts`), its
   *  next rewrite turning it at once. */
  changes: WeakMap<Geometry, { version: number; frame: number; stroke: boolean }>
  dynamic: WeakSet<Geometry>
  ways: WeakMap<Geometry, Map<string, Promise<Cut | null>>>
  /** How each resource leaves its geometry's reading, once released. */
  leaves: WeakMap<Cut, () => void>
  /** The resources whose read vertices wait for an upload, in the order they changed. */
  dirty: Set<Cut>
  /** The resources whose vertices lie away from where their pages are bounded: a new session
   *  hears where. */
  reaching: Set<Cut>
  /** The clock its frames live, in milliseconds in its slot `[0]`, its rest reads
   *  (`../quietWindow.ts`), none for the wall clock. */
  clock: Float64Array | undefined
  /** The world is gone (`createWorldDynamic.dispose`). */
  disposed: boolean
  /** Stops the rest of what the world turned, set by that rest once it has one: the core never
   *  imports its family (`dynamicSettle.ts`). */
  stop: (() => void) | undefined
}

const dynamicOf = (cut: Cut) => cut.dynamic!

/** `cut`'s lists read at its geometry's `version`: they wait for the next `upload`. */
function pend(state: DynamicState, cut: Cut, version: number) {
  dynamicOf(cut).version = version
  state.dirty.add(cut)
  return cut
}

/**
 * `geometry` was written, on the frame the world draws next: its change is stamped now, never when
 * a read reaches it. A read comes once the one before it is cut, as many frames later as that cut
 * outlasted — a large geometry's, a loaded machine's —: a stroke judged at its reads was seen only
 * while each cut fit in a frame, and the geometry, never turned, was cut static at every read. One
 * the world never read, one turned, or a write that left its version — its mesh's material, a mesh
 * read again — changes nothing.
 */
function heard(state: DynamicState, geometry: Geometry) {
  const { changes, dynamic, frame } = state
  const seen = changes.get(geometry)
  if (!seen || seen.version === geometry.version || dynamic.has(geometry)) return
  const stroke = seen.stroke || frame - seen.frame === 1
  changes.set(geometry, { version: geometry.version, frame, stroke })
}

/** Whether `mesh`'s geometry takes the dynamic path: declared, or heard changed on two frames in a
 *  row, however late this read — once after it rested, its stroke going on (`changes`). One turned
 *  by its changes rests once quiet (`dynamicSettle.ts`): handed to the `pageWork` family, whose
 *  tasks cut it; one it cannot reach stays dynamic. */
function wants(state: DynamicState, mesh: Mesh) {
  const { changes, dynamic } = state
  const geometry = mesh.geometry,
    declared = geometry.usage === 'dynamic'
  if (dynamic.has(geometry)) return true
  const seen = changes.get(geometry)
  // First read, a geometry has changed on no frame yet.
  if (!seen) changes.set(geometry, { version: geometry.version, frame: -Infinity, stroke: false })
  if (!declared && !seen?.stroke) return false
  // Turned in this world alone: `usage` says what the page declared, and another world drawing the
  // geometry reads it by its own frames.
  dynamic.add(geometry)
  // Handed to its rest once the page tasks' code landed; a family refused is told the page
  // (`familyRefusals`), and leaves the geometry dynamic.
  if (!declared)
    void work().then(
      (code) => code.settle(state, geometry),
      () => {},
    )
  const name = noticeName(mesh)
  state.notices?.say(
    'geometry-dynamic',
    `Mesh "${name}" ${declared ? 'declares' : 'rewrites every frame'} its geometry: its vertices are uploaded in place`,
    { kind: 'lifecycle', mesh: name, declared },
  )
  return true
}

/** A new resource for `drawn`: cut, or `before`'s cut served in a larger box; none once the world
 *  is gone, no page served for it — no world would let them go. */
async function make(
  state: DynamicState,
  drawn: DrawnTriangles,
  geometry: Geometry,
  blended: boolean,
  before?: Cut,
) {
  const held = before && dynamicOf(before)
  // The version and corners `drawn` was read at, taken before the cut: a rewrite landing while it
  // runs is another version, read once the resource is made.
  const reading = { ...readingOf(geometry, drawn), version: geometry.version }
  const box = heldBox(drawn, geometry.maxBounds, held?.box)
  // Its corners unchanged, a larger box serves the same pages again: nothing is cut — unless they
  // were cut collapsed, and `drawn` spreads them (`fits`).
  const again = held && fits(before.drawn, drawn, box, held.collapsed)
  if (!again) state.counts.cuts++
  // Rewritten as it is drawn, its cut is kept by no store (`cutStore.ts`): each stroke's would be
  // hashed and written for an opening that never asks it.
  const cut = again
    ? held.cut
    : await cutPagesOffThread('cut', packDrawn(drawn, blended, false), true)
  if (state.disposed) return null
  // Each page bounded by its own corners where they are now: a rewrite measures them again.
  const motion = createPageMotion(cut, new Float32Array(drawn.positions))
  const runtime = servePrimitive(cut, drawn, motion.boxes)
  const [key, users] = [`dynamic:${state.serial++}`, new Set<Mesh>()]
  const collapsed = again ? held.collapsed : onePoint(drawn.positions)
  const dynamic: DynamicHeld = { ...reading, box, cut, motion, reach: 0, collapsed }
  // A dynamic resource's vertices are rewritten in place: the engine reads them as floats.
  const host = hostGeometry(drawn)
  host.usage = 'dynamic'
  return { key, drawn, geometry: host, runtime, users, held: false, dynamic } satisfies Cut
}

/** How a mesh's dynamic resource is read: its drawn options, its draw family, who hears a new one. */
type ReadWay = { options: Options; blended: boolean; made: Made }

/** The dynamic resource `mesh` draws read `way`: the one held, read again in place, or a new one. */
async function dynamicRead(state: DynamicState, mesh: Mesh, way: string, read: ReadWay) {
  const { options, blended, made } = read
  const geometry = mesh.geometry
  const byWay = state.ways.get(geometry) ?? new Map<string, Promise<Cut | null>>()
  state.ways.set(geometry, byWay)
  let asked = byWay.get(way),
    before = await asked
  // Another mesh of this geometry made its resource meanwhile: it is this one's too, not cut.
  while (byWay.get(way) !== asked) before = await (asked = byWay.get(way))
  if (before && dynamicOf(before).version === geometry.version) return before
  // Its corners and lists kept, a rewrite is read into the resource's own lists, then uploaded.
  if (before && readInPlace(geometry, mesh.primitive, options, dynamicOf(before)))
    return pend(state, before, geometry.version)
  if (state.notices) noticeMissingVertices(state.notices, mesh)
  const drawn = drawnTriangles(geometry, mesh.primitive, options)
  if (!drawn) return null
  if (before && fits(before.drawn, drawn, dynamicOf(before).box, dynamicOf(before).collapsed)) {
    const lists = dynamicOf(before).next
    for (const [list] of LISTS) lists[list]?.set(drawn[list]!) // `fits`: the same lists
    return pend(state, before, geometry.version)
  }
  // A new resource replaces it: what it read and did not upload is read there again.
  if (before) state.dirty.delete(before)
  const leave = () => byWay.get(way) === next && byWay.delete(way)
  // A failed cut is said by the mesh's name, as a static one (`noticeCutFailed`), and kept under no
  // way: the mesh draws nothing, the next read retries.
  const failed = (error: unknown) => {
    if (state.notices) noticeCutFailed(state.notices, mesh, error)
    leave()
    return null
  }
  const next: Promise<Cut | null> = make(state, drawn, geometry, blended, before ?? undefined).then(
    (cut) => (cut ? (state.leaves.set(cut, leave), made(cut), cut) : (leave(), null)),
    failed,
  )
  byWay.set(way, next)
  return next
}

/** The resources that changed written in order under `budget` (`createWorldDynamic.upload`). */
function upload(state: DynamicState, budget: number, uploads: VertexUploads) {
  const { dirty, reaching } = state
  let spent = 0
  // A new session's roots start at rest: each resource that moved tells them its reach.
  if (uploads.renewed()) for (const cut of reaching) dirty.add(cut)
  for (const cut of dirty) {
    const held = dynamicOf(cut),
      changed = changedRanges(cut.drawn, held.next),
      bytes = uploads.weigh(cut, changed.ranges, changed.bytes)
    if (spent && spent + bytes > budget) break
    copyRanges(cut.drawn, held.next, changed.ranges)
    // Each page where its vertices are now, the reach the farthest of them this frame.
    held.reach = held.motion.measure(cut.drawn.positions, changed.ranges)
    if (held.reach > 0) reaching.add(cut)
    else reaching.delete(cut)
    if (!uploads.write(cut, changed.ranges, changed.box, held.reach, held.motion.boxes)) continue
    spent += bytes
    dirty.delete(cut)
  }
  state.sent += spent
  return spent
}
