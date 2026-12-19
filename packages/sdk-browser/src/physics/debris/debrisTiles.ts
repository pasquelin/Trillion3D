/**
 * THE COMPILED TILES THE DEBRIS MEET (`../tiles/tiles.ts`). The page holds a tile as Jolt's own bytes
 * alone: the worker reads its triangles back, once a restored shape however many placements of it are
 * in, and each placement is given to the GPU driver where it stands. A tile is in the module first and
 * on the GPU some frames later: while it waits, no debris stays on the GPU that could reach it
 * (`waitsNear`), so none falls through what the module already holds.
 */
import { boxPointDistance } from '../../../../math/src/geometry/boxDistance.ts'
import type { DebrisDriver } from '../../../../physics-jolt-wasm/drivers/debris-gpu/index.ts'
import { bodyFrom } from '../../../../physics-jolt-wasm/web/src/body.ts'
import { physicsMatterOf } from '../../../../sdk-core/src/physics/matter.ts'
import type { XYZLike } from '../../../../sdk-core/src/world/math/likes.ts'
import { tilePose, type Placed } from '../tiles/tilePlace.ts'

/** The most triangles of tiles the GPU holds, each placement its own: 80 bytes a triangle there, 80 MiB
 *  in all. */
const MOST_TRIANGLES = 1 << 20
/** Triangles given in one frame, past the first tile: the tree over them is built on the page. */
const TRIANGLES_A_FRAME = 4096

/** Numbers of a triangle: three corners. */
const CORNERS = 9

/** A restored shape's triangles: asked of the worker, then held while a placement may want them. */
type Read = { corners?: Float32Array; asked: boolean }
/** A placement in the module, the handle its shape had, and its triangles on the GPU. */
type Resident = { readonly p: Placed; readonly handle: number; given: number }

/** Triangle soup `corners` at `scale`, as a mesh of the physics library: a mirrored one wound the other
 *  way round, for its faces to look out as they did. */
export function soupAt(corners: Float32Array, { x, y, z }: XYZLike) {
  const scale = [x, y, z],
    mirrored = x * y * z < 0
  return {
    type: 'mesh' as const,
    positions: corners.map((value, k) => value * scale[k % 3]),
    indices: Uint32Array.from({ length: corners.length / 3 }, (_, k) =>
      mirrored && k % 3 ? k + (k % 3 === 1 ? 1 : -1) : k,
    ),
  }
}

/** Tile `p` as a static body, its triangles `corners`. */
function tileBody(p: Placed, corners: Float32Array) {
  const { position, quaternion, scale } = tilePose(p.model, p.instance),
    { friction, restitution } = physicsMatterOf(p.instance)
  return bodyFrom({
    ...{ motion: 'static', shape: soupAt(corners, scale), friction, restitution },
    ...{ position: [...position], rotation: [...quaternion] },
  })
}

/** Why no debris may fly among the tiles; none where they may. */
const refusalOf = (unread: ReadonlySet<number>, over: ReadonlySet<number>) =>
  unread.size
    ? "the physics module reads no triangle of a compiled model's collider"
    : over.size
      ? `the compiled colliders in range hold more than ${MOST_TRIANGLES} triangles`
      : undefined

/** The tiles as their functions share them, by slot, for the `driver` running, if any. */
const tilesOf = (driver: () => DebrisDriver | undefined) => ({
  driver,
  residents: new Map<number, Resident>(),
  reads: new Map<number, Read>(),
  /** In the module, not on the GPU yet, the first come first. */
  waiting: new Set<number>(),
  /** Those the module reads no triangle of, and those the GPU has no room for. */
  ...{ unread: new Set<number>(), over: new Set<number>() },
  /** The triangles the GPU holds. */
  held: 0,
})
type Tiles = ReturnType<typeof tilesOf>

/** Tile `one` off the GPU, or out of what waits for it. */
function withdraw(t: Tiles, index: number, one: Resident) {
  for (const set of [t.waiting, t.unread, t.over]) set.delete(index)
  if (!one.given) return
  t.driver()?.removeStatic(index)
  t.held -= one.given
  one.given = 0
  // The room it left is for those that found none.
  for (const other of t.over) t.waiting.add(other)
  t.over.clear()
}

/** Waiting tile `index` given to `driver`, its triangles `corners` read, if the GPU holds no more than
 *  `most` with them; how many it has. */
function give(t: Tiles, driver: DebrisDriver, index: number, corners: Float32Array, most: number) {
  const one = t.residents.get(index)!,
    count = corners.length / CORNERS
  t.waiting.delete(index)
  if (!count) t.unread.add(index)
  else if (t.held + count > most) t.over.add(index)
  else {
    driver.addStatic(index, tileBody(one.p, corners))
    t.held += one.given = count
  }
  return count
}

/** Lets go of the triangles every placement of a shape has: asked again for one moved since. */
function trim({ residents, reads }: Tiles) {
  const given = new Map<number, number>()
  for (const one of residents.values())
    if (one.given) given.set(one.handle, (given.get(one.handle) ?? 0) + 1)
  for (const { p, handle } of residents.values())
    if ((given.get(handle) ?? 0) >= p.shape.holders) reads.set(handle, { asked: false })
}

/** The frame's share of the waiting tiles given, the triangles of the others asked (`ask`); whether more
 *  wait for nothing but the next frame. */
function settle(t: Tiles, ask: (handle: number) => void, most: number) {
  const driver = t.driver()
  if (!driver) return false
  let count = 0,
    more = false
  for (const index of Array.from(t.waiting)) {
    const { handle } = t.residents.get(index)!,
      read = t.reads.get(handle)!
    if (!read.corners) {
      if (!read.asked) ask(handle)
      read.asked = true
    } else if (count < TRIANGLES_A_FRAME) count += give(t, driver, index, read.corners, most)
    else more = true
  }
  if (count) trim(t)
  return more
}

/** The resident tiles by slot, for the `driver` running, if any; `ask` asks the worker for the triangles
 *  of a handle, answered to `answered`. */
export function createDebrisTiles(
  driver: () => DebrisDriver | undefined,
  ask: (handle: number) => void,
  most = MOST_TRIANGLES,
) {
  const t = tilesOf(driver),
    { residents, reads, waiting, unread, over } = t
  return {
    /** Tile `p`'s body is in the module, in slot `index`. */
    joined(index: number, p: Placed) {
      const { handle } = p.shape
      residents.set(index, { p, handle, given: 0 })
      if (!reads.has(handle)) reads.set(handle, { asked: false })
      waiting.add(index)
    },
    /** Slot `index`'s body left the module; whether it was a tile. */
    left(index: number) {
      const one = residents.get(index)
      if (!one) return false
      withdraw(t, index, one)
      residents.delete(index)
      for (const { handle } of residents.values()) if (handle === one.handle) return true
      return reads.delete(one.handle)
    },
    /** Its model moved slot `index`'s tile, if it is one: it waits to be given again. */
    moved(index: number) {
      const one = residents.get(index)
      if (!one) return
      withdraw(t, index, one)
      waiting.add(index)
    },
    /** The worker's answer: the triangles of the shape `handle`, none where it reads none. */
    answered(handle: number, corners: Float32Array) {
      const read = reads.get(handle)
      if (read) read.corners = corners
    },
    /** A driver started: it holds none of the tiles. */
    given() {
      t.held = 0
      over.clear()
      for (const [index, one] of residents) {
        one.given = 0
        if (!unread.has(index)) waiting.add(index)
      }
    },
    settle: () => settle(t, ask, most),
    /** Whether a tile not on the GPU yet lies within `reach` metres of the point `at`. */
    waitsNear(at: readonly number[], reach: number) {
      for (const index of waiting)
        if (boxPointDistance(residents.get(index)!.p.box, 0, at[0], at[1], at[2]) <= reach)
          return true
      return false
    },
    waits: () => waiting.size > 0,
    /** `refusalOf`. */
    refusal: () => refusalOf(unread, over),
  }
}
