/**
 * THE COMPILED TILES THE DEBRIS MEET (`../tiles/tiles.ts`). The page holds a tile as Jolt's own bytes
 * alone: the worker reads its triangles back, once a restored shape however many placements of it are
 * in, and builds the tree of each placement where it stands (`tileTrees.ts`); the page hands that tree
 * to the GPU driver. A tile is in the module first and on the GPU some frames later: while it waits, no
 * debris stays on the GPU that could reach it (`waitsNear`), so none falls through what the module
 * already holds.
 */
import { boxPointDistance } from '../../../../math/src/geometry/boxDistance.ts'
import type { DebrisDriver } from '../../../../physics-jolt-wasm/drivers/debris-gpu/index.ts'
import { physicsMatterOf } from '../../../../sdk-core/src/physics/matter.ts'
import type { ToPhysics } from '../protocol.ts'
import { tilePose, type Placed } from '../tiles/tilePlace.ts'
import type { TreeAnswer } from './tileTrees.ts'

/** The most triangles of tiles the GPU holds, each placement its own: 80 bytes a triangle there, 80 MiB
 *  in all. */
const MOST_TRIANGLES = 1 << 20

/** A placement in the module, and the handle its shape had. */
type Resident = {
  readonly p: Placed
  readonly handle: number
  /** The number of its question not answered yet; 0 for none. */
  asked: number
  /** The worker's answer, until the frame gives its tree to the driver. */
  answer?: TreeAnswer
  /** The triangles counted for it among those the GPU holds, from its question on. */
  counted: number
  /** On the GPU. */
  on: boolean
  /** Its model moved it since the last frame: asked for once it stands still. */
  shifted: boolean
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
  /** The shapes whose triangles the worker keeps. */
  kept: new Set<number>(),
  /** In the module, not on the GPU yet, the first come first. */
  waiting: new Set<number>(),
  /** Those the module reads no triangle of, and those the GPU has no room for. */
  ...{ unread: new Set<number>(), over: new Set<number>() },
  /** The triangles the GPU holds, or will once the worker has answered; the questions so far. */
  ...{ held: 0, questions: 0 },
})
type Tiles = ReturnType<typeof tilesOf>
type Send = (message: Extract<ToPhysics, { type: 'tileTree' | 'tileForget' }>) => void

/** Nothing of `one` is on the GPU, asked for or answered. */
const reset = (one: Resident) =>
  Object.assign(one, { asked: 0, answer: undefined, counted: 0, on: false })

/** Tile `one` off the GPU, or out of what waits for it. */
function withdraw(t: Tiles, index: number, one: Resident) {
  for (const set of [t.waiting, t.unread, t.over]) set.delete(index)
  if (one.on) t.driver()?.removeStatic(index)
  if (one.counted) {
    t.held -= one.counted
    // The room it left is for those that found none.
    for (const other of t.over) t.waiting.add(other)
    t.over.clear()
  }
  reset(one)
}

/** Asks the worker for the tree of waiting tile `one` where it stands now, if the GPU holds no more than
 *  `most` triangles with it. */
function ask(t: Tiles, index: number, one: Resident, send: Send, most: number) {
  const { triangles } = one.p.shape.tile
  if (t.held + triangles > most) {
    t.waiting.delete(index)
    t.over.add(index)
    return
  }
  t.held += one.counted = triangles
  t.kept.add(one.handle)
  const { position, quaternion, scale } = tilePose(one.p.model, one.p.instance),
    { friction, restitution } = physicsMatterOf(one.p.instance)
  send({
    ...{ type: 'tileTree', index, ask: (one.asked = ++t.questions), handle: one.handle },
    ...{ position: [...position], rotation: [...quaternion], scale: [...scale.elements] },
    ...{ friction, restitution },
  })
}

/** Waiting tile `one` given to `driver` by its tree, answered: one that holds none has no area. */
function give(t: Tiles, driver: DebrisDriver, index: number, { triangles, tree }: TreeAnswer) {
  const one = t.residents.get(index)!
  if (!triangles) {
    withdraw(t, index, one)
    t.unread.add(index)
    return
  }
  t.waiting.delete(index)
  one.answer = undefined
  one.on = true
  if (tree) driver.addStaticTree(index, tree)
}

/** Has the worker forget the shapes every placement of which is on the GPU: read again for one moved
 *  since. */
function trim({ residents, kept }: Tiles, send: Send) {
  const missing = new Map<number, number>()
  for (const { p, handle, on } of residents.values())
    missing.set(handle, (missing.get(handle) ?? p.shape.holders) - (on ? 1 : 0))
  for (const { handle, on } of residents.values()) if (!on) missing.delete(handle)
  for (const [handle, count] of missing)
    if (count <= 0 && kept.delete(handle)) send({ type: 'tileForget', handle })
}

/** The waiting tiles answered given to the driver, the others asked for; whether one waits for nothing
 *  but the next frame. */
function settle(t: Tiles, send: Send, most: number) {
  const driver = t.driver()
  if (!driver) return false
  let given = false,
    more = false
  for (const index of Array.from(t.waiting)) {
    const one = t.residents.get(index)!
    if (one.answer) {
      give(t, driver, index, one.answer)
      given = true
    } else if (one.shifted) {
      one.shifted = false
      more = true
    } else if (!one.asked) ask(t, index, one, send, most)
  }
  if (given) trim(t, send)
  return more
}

/** The resident tiles by slot, for the `driver` running, if any; `send` takes the questions to the
 *  worker, answered to `answered`. */
export function createDebrisTiles(
  driver: () => DebrisDriver | undefined,
  send: Send,
  most = MOST_TRIANGLES,
) {
  const t = tilesOf(driver),
    { residents, kept, waiting, unread, over } = t
  return {
    /** Tile `p`'s body is in the module, in slot `index`. */
    joined(index: number, p: Placed) {
      const one = { p, handle: p.shape.handle, shifted: false }
      residents.set(index, { ...one, asked: 0, counted: 0, on: false })
      waiting.add(index)
    },
    /** Slot `index`'s body left the module; whether it was a tile. */
    left(index: number) {
      const one = residents.get(index)
      if (!one) return false
      withdraw(t, index, one)
      residents.delete(index)
      for (const { handle } of residents.values()) if (handle === one.handle) return true
      if (kept.delete(one.handle)) send({ type: 'tileForget', handle: one.handle })
      return true
    },
    /** Its model moved slot `index`'s tile, if it is one: it waits to be given again. */
    moved(index: number) {
      const one = residents.get(index)
      if (!one) return
      withdraw(t, index, one)
      one.shifted = true
      waiting.add(index)
    },
    /** The worker's answer; one to a question no longer asked, its tile moved or gone, is dropped. */
    answered(answer: TreeAnswer) {
      const one = residents.get(answer.index)
      if (one?.asked === answer.ask) one.answer = answer
    },
    /** A driver started: it holds none of the tiles. */
    given() {
      t.held = 0
      over.clear()
      for (const [index, one] of residents) {
        reset(one)
        if (!unread.has(index)) waiting.add(index)
      }
    },
    settle: () => settle(t, send, most),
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
