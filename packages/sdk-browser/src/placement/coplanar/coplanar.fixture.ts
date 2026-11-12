import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { flatFaces, type FlatFaces } from './flatFaces.ts'
import { createCoplanarLayers, type CoplanarFlush } from './coplanarLayers.ts'

/** A placement of the tests: its faces (none for a line), the side it shows, where it stands, its order, whether it is
 *  hidden, and whether it is drawn over the faces it lies on (a line, `CoplanarSource.drawnOver`). */
export type Placed = {
  faces?: FlatFaces
  shown?: number
  at?: [number, number, number]
  order?: number
  hidden?: boolean
  over?: boolean
}

/** A detector over `placed`, by rank, its placements' worlds translations; `flush` gives every placement's layer — the
 *  compiled primitives' deepest own layer `compiled` —, `changes` the placements told changed, `last` what the last flush did. */
export function placedWorld(placed: Placed[]) {
  const matrix = (p: Placed) => {
    const [x, y, z] = p.at ?? [0, 0, 0]
    return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1]
  }
  const layers = createCoplanarLayers({
    faces: (r) => (placed[r].hidden ? undefined : placed[r].faces),
    shown: (r) => placed[r].shown ?? 1,
    world: (r) => matrix(placed[r]),
    order: (r) => placed[r].order ?? 0,
    drawnOver: (r) => placed[r].over === true,
  })
  const changes: number[] = []
  let last: CoplanarFlush = { deepest: 0, clamped: 0, walked: 0, laid: 0 }
  const flush = (compiled = 0) => {
    last = layers.flush((r) => changes.push(r), compiled)
    return placed.map((_, r) => layers.layerOf(r))
  }
  return { layers, flush, changes, last: () => last }
}

/** Tiles of a metre laid on one ground, a hundred a row: ten thousand faces in one plane, shown one way. */
export const TILES = 10_000
const ROW = 100

/**
 * A ground, `tiles` tiles on it `spacing` metres apart — one apart, each shares its edges with its neighbours — and a sheet laid
 * last over the first rows, placed and their layers found: by rank, the ground (0), the tiles, the sheet. Each placement's world
 * is a translation, which a move changes.
 */
export function tiledGround(tiles: number, spacing = 2) {
  const ground = quad(0, 0, ROW * spacing, ROW * spacing),
    tile = quad(0, 0, 1, 1),
    sheet = quad(0, 0, 10, 10)
  const sheetRank = tiles + 1
  const at = new Float64Array(3 * (sheetRank + 1))
  for (let k = 0; k < tiles; k++) {
    at[3 * (k + 1)] = (k % ROW) * spacing
    at[3 * (k + 1) + 2] = Math.floor(k / ROW) * spacing
  }
  const matrix = new Float64Array(16)
  const layers = createCoplanarLayers({
    faces: (r) => (r === 0 ? ground : r === sheetRank ? sheet : tile),
    shown: () => 1,
    world(r) {
      matrix.fill(0)
      matrix[0] = matrix[5] = matrix[10] = matrix[15] = 1
      for (let i = 0; i < 3; i++) matrix[12 + i] = at[3 * r + i]
      return matrix
    },
    order: () => 0,
    drawnOver: () => false,
  })
  const none = () => {}
  const start = performance.now()
  for (let r = 0; r <= sheetRank; r++) layers.place(r)
  // A flush spends so much (`FLUSH_COST`): the others wait for the next.
  while (layers.pending) layers.flush(none)
  const laidMs = performance.now() - start
  /** The tile in the middle of the ground. */
  const mover = 1 + (ROW / 2) * ROW + ROW / 2
  let step = 0
  return {
    layers,
    sheetRank,
    /** Milliseconds the first layout took: every placement placed, then one flush. */
    laidMs,
    /** One tile slid by a centimetre, back and forth, and the layers found again. */
    move() {
      at[3 * mover] += step++ % 2 ? -0.01 : 0.01
      layers.move(mover)
      layers.flush(none)
    },
    /** One tile lifted half a metre, into a plane of its own, or set back, and the layers found again. */
    lift() {
      at[3 * mover + 1] = at[3 * mover + 1] ? 0 : 0.5
      layers.move(mover)
      layers.flush(none)
    },
    /** One tile placed again (seated anew: the latest placed), and the layers found again. */
    place() {
      layers.place(mover)
      layers.flush(none)
    },
  }
}

/** A quad of the plane y = `y` from (x0, z0) to (x1, z1), facing up (or down, `flip`), as two triangles. */
export function quad(x0: number, z0: number, x1: number, z1: number, y = 0, flip = false) {
  const points = [x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1]
  return flatFaces(points, flip ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2])
}

/** The positions and indices of a box `side` wide standing on y = 0 around the y axis, its faces facing out. */
export function boxTriangles(side = 2) {
  const points: number[] = [],
    index: number[] = []
  for (let axis = 0; axis < 3; axis++)
    for (const sign of [-1, 1]) {
      const base = points.length / 3
      const [u, v] = [(axis + 1) % 3, (axis + 2) % 3]
      for (const [a, b] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        const p = [0, 0, 0]
        p[axis] = sign
        p[u] = a
        p[v] = b
        appendAll(points, [(p[0] * side) / 2, ((p[1] + 1) * side) / 2, (p[2] * side) / 2])
      }
      appendAll(
        index,
        (sign > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((k) => base + k),
      )
    }
  return { points, index }
}
