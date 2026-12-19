/**
 * THE TREES OF THE COMPILED TILES, BUILT IN THE PHYSICS WORKER (`../physicsWorker.ts`) for the GPU
 * debris of the page (`debrisTiles.ts`). A shape's triangles are read out of the module once, then kept
 * until the page forgets the shape: each placement has a tree of its own, its scale and its pose in the
 * words. The trees are built in turns of their own between the page's messages, `TRIANGLES_A_TURN` at
 * most in each: the steps of a frame wait for one turn, however many tiles came at once.
 */
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { staticTree } from '../../../../physics-jolt-wasm/drivers/debris-gpu/worker.ts'
import type { FromPhysics, ToPhysics } from '../protocol.ts'

export type TreeAsk = Extract<ToPhysics, { type: 'tileTree' }>
export type TreeAnswer = Extract<FromPhysics, { type: 'tileTree' }>

/** The most triangles of one turn: the most a compiled tile holds, so any tile fits in one. */
const TRIANGLES_A_TURN = 4096
/** Numbers of a triangle: three corners. */
const CORNERS = 9

/** Triangle soup `corners` at `scale`: a mirrored one wound the other way round, for its faces to look
 *  out as they did. */
function soupAt(corners: Float32Array, [x, y, z]: readonly number[]) {
  const scale = [x, y, z],
    mirrored = x * y * z < 0
  return {
    positions: corners.map((value, k) => value * scale[k % 3]),
    indices: Uint32Array.from({ length: corners.length / 3 }, (_, k) =>
      mirrored && k % 3 ? k + (k % 3 === 1 ? 1 : -1) : k,
    ),
  }
}

/** The shapes the trees are built from, each read once by `read` and kept until it is let go. */
function createShapes(read: (handle: number) => Float32Array) {
  const corners = new Map<number, Float32Array>()
  function cornersOf(handle: number) {
    const known = corners.get(handle) ?? read(handle)
    corners.set(handle, known)
    return known
  }
  return {
    /** The triangles of the shape `handle`. */
    triangles: (handle: number) => cornersOf(handle).length / CORNERS,
    answer({ type, index, ask, handle, scale, ...placed }: TreeAsk): TreeAnswer {
      const soup = cornersOf(handle),
        triangles = soup.length / CORNERS,
        tree = triangles ? staticTree({ ...placed, triangles: soupAt(soup, scale) }) : undefined
      return { type, index, ask, triangles, tree }
    },
    letGo: (handle: number) => corners.delete(handle),
    clear: () => corners.clear(),
  }
}

/** The trees asked for, their triangles out of `read` by shape handle: each handed to `tell`, an error
 *  to `fail`; `later` runs a turn once the messages already come have run. */
export function createTileTrees(
  read: (handle: number) => Float32Array,
  tell: (answer: TreeAnswer) => void,
  fail: (error: unknown) => void,
  later: (turn: () => void) => void = (turn) => void setTimeout(turn, 0),
) {
  /** The questions behind commands not run yet, then those to answer, the first come first. */
  let behind: TreeAsk[] = [],
    asked: TreeAsk[] = [],
    due = false
  const shapes = createShapes(read)

  function turn() {
    due = false
    try {
      for (let count = 0; asked.length; tell(shapes.answer(asked.shift()!))) {
        const more = shapes.triangles(asked[0].handle)
        if (count && count + more > TRIANGLES_A_TURN) break
        count += more
      }
    } catch (error) {
      return fail(error)
    }
    wake()
  }
  function wake() {
    if (due || !asked.length) return
    due = true
    later(turn)
  }
  /** Drops the questions not answered yet that `gone` names. */
  function drop(gone: (one: TreeAsk) => boolean) {
    behind = behind.filter((one) => !gone(one))
    asked = asked.filter((one) => !gone(one))
  }

  return {
    /** The tree `one` asks for, in place of the one its slot asked before; `waits` while commands sent
     *  before it have not run: the restore of its shape is one of them. */
    ask(one: TreeAsk, waits: boolean) {
      drop(({ index }) => index === one.index)
      ;(waits ? behind : asked).push(one)
      wake()
    },
    /** The commands sent so far have run. */
    ran() {
      if (behind.length) appendAll(asked, behind.splice(0))
      wake()
    },
    /** No placement of the shape `handle` waits for a tree: its triangles go. */
    forget(handle: number) {
      shapes.letGo(handle)
      drop((one) => one.handle === handle)
    },
    stop() {
      shapes.clear()
      drop(() => true)
    },
  }
}
