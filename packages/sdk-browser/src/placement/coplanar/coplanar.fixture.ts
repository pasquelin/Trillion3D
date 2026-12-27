import { Geometry } from '../../../../sdk-core/src/world/geometry/geometry.ts'
import { BufferAttribute } from '../../../../sdk-core/src/world/buffer/attribute.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { xorshiftRandom } from '../../../../math/src/sequence/random.ts'
import { flatFaces, type FlatFaces } from './flatFaces.ts'
import { createCoplanarLayers, type CoplanarFlush } from './coplanarLayers.ts'
import { translationList } from '../../../../math/src/matrix/matrix4.fixture.ts'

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
    return translationList(x, y, z)
  }
  const layers = createCoplanarLayers({
    faces: (r) => (placed[r].hidden ? undefined : placed[r].faces),
    shown: (r) => placed[r].shown ?? 1,
    world: (r) => matrix(placed[r]),
    order: (r) => placed[r].order ?? 0,
    drawnOver: (r) => placed[r].over === true,
  })
  const changes: number[] = []
  let last: CoplanarFlush = { deepest: 0, clamped: 0, walked: 0, laid: 0, visited: 0, steps: 0 }
  const flush = (compiled = 0) => {
    last = layers.flush((r) => changes.push(r), compiled)
    return placed.map((_, r) => layers.layerOf(r))
  }
  return { layers, flush, changes, last: () => last }
}

/** Three quads of one plane placed, by rank: a quad, one crossing it, a small one on both. */
export function stackedQuads() {
  const placed: Placed[] = [
    { faces: quad(0, 0, 2, 1) },
    { faces: quad(0.5, -0.5, 1.5, 1.5) },
    { faces: quad(1, 0, 1.4, 0.4) },
  ]
  const w = placedWorld(placed)
  placed.forEach((_, r) => w.layers.place(r))
  return { placed, w }
}

/** Tiles of a metre laid on one ground, a hundred a row: ten thousand faces in one plane, shown one way. */
export const TILES = 10_000
const ROW = 100
/** The row of the tile the actions of a tiled ground move: one every ground of a tenth of `TILES`
 *  holds. */
const MOVER_ROW = 5

/** The worlds of placements standing at `at`, three numbers a rank: translations, each written
 *  into one matrix, read before the next. */
function translations(at: ArrayLike<number>) {
  const matrix = new Float64Array(16)
  return (r: number) => {
    matrix.fill(0)
    matrix[0] = matrix[5] = matrix[10] = matrix[15] = 1
    for (let i = 0; i < 3; i++) matrix[12 + i] = at[3 * r + i]
    return matrix
  }
}

/**
 * A ground, `tiles` tiles on it `spacing` metres apart — one apart, each shares its edges with its neighbours — and a sheet laid
 * last over the first rows, placed and their layers found: by rank, the ground (0), the tiles, the sheet. Each placement's world
 * is a translation, which a move changes. The ground's `renderOrder` is 0 until `orderGround`
 * sets another.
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
  let groundOrder = 0
  const layers = createCoplanarLayers({
    faces: (r) => (r === 0 ? ground : r === sheetRank ? sheet : tile),
    shown: () => 1,
    world: translations(at),
    order: (r) => (r === 0 ? groundOrder : 0),
    drawnOver: () => false,
  })
  const none = () => {}
  const { detector } = layers
  /** The detector's work so far: its visits and the rest of its steps (`CoplanarFlush.steps`). */
  const work = () => detector.visits + detector.ranks.steps
  for (let r = 0; r <= sheetRank; r++) layers.place(r)
  // A flush spends so much (`FLUSH_COST`): the others wait for the next.
  while (layers.pending) layers.flush(none)
  const laidWork = work()
  /** The tile the actions move: in row `MOVER_ROW`, halfway along it, away from the sheet — at the
   *  same place on every ground that holds that row, the last tile on one that does not. */
  const mover = 1 + Math.min(tiles - 1, MOVER_ROW * ROW + ROW / 2)
  let step = 0
  return {
    layers,
    sheetRank,
    /** The work the first layout took — every placement placed, then the flushes till none waits
     *  —, in the detector's visits and steps. */
    laidWork,
    /** One tile slid by a centimetre, back and forth, and the layers found again: what the flush did. */
    move() {
      at[3 * mover] += step++ % 2 ? -0.01 : 0.01
      layers.move(mover)
      return layers.flush(none)
    },
    /** One tile lifted half a metre, into a plane of its own, or set back, and the layers found again:
     *  what the flush did. */
    lift() {
      at[3 * mover + 1] = at[3 * mover + 1] ? 0 : 0.5
      layers.move(mover)
      return layers.flush(none)
    },
    /** One tile placed again (seated anew: the latest placed), and the layers found again: what the
     *  flush did. */
    place() {
      layers.place(mover)
      return layers.flush(none)
    },
    /** The first tile, under the sheet, slid by a centimetre, back and forth, and the layers found
     *  again: what the flush did. */
    cover() {
      at[3] = at[3] ? 0 : 0.01
      layers.move(1)
      return layers.flush(none)
    },
    /** The ground's `renderOrder` set to `order`, and one flush: what it did. */
    orderGround(order: number) {
      groundOrder = order
      layers.move(0)
      return layers.flush(none)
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

/** The flat faces of a sphere of `radius`, `segments` quads round: its largest facets, each in a
 *  plane of its own. */
function sphereFaces(radius: number, segments = 24) {
  const points: number[] = [],
    index: number[] = []
  const rings = segments / 2
  for (let i = 0; i <= rings; i++)
    for (let j = 0; j <= segments; j++) {
      const t = (i / rings) * Math.PI,
        p = (j / segments) * 2 * Math.PI
      appendAll(points, [Math.sin(t) * Math.cos(p), Math.cos(t), Math.sin(t) * Math.sin(p)])
    }
  for (let i = 0; i < rings; i++)
    for (let j = 0; j < segments; j++) {
      const a = i * (segments + 1) + j,
        b = a + segments + 1
      appendAll(index, [a, b, a + 1, a + 1, b, b + 1])
    }
  return flatFaces(
    points.map((v) => v * radius),
    index,
  )
}

/** What a floor holds: tiles, crates and curved bodies, and whether its ground shows both sides. */
export type Floor = { tiles: number; crates: number; spheres: number; double?: boolean }

/**
 * A floor the coplanar layers are counted on, placed and laid out: by rank, a ground 120 metres
 * wide (0, two-sided when `double`), tiles of a metre on it three apart, crates a metre wide
 * standing on it six apart — their tops in one plane, their bottoms in another, their sides in the
 * planes of their rows —, a sheet over the first tiles (`sheetRank`), and spheres from a few
 * centimetres to half a metre above it, whose facets fill the fine grids, each in a plane of its
 * own. Each placement's world is a translation, which `slide` moves.
 */
export function clutteredFloor(floor: Floor) {
  const random = xorshiftRandom(7)
  const box = boxTriangles(1)
  const crate = flatFaces(box.points, box.index),
    tile = quad(0, 0, 1, 1),
    balls = [0.06, 0.1, 0.17, 0.3, 0.5].map((r) => sphereFaces(r))
  const faces: FlatFaces[] = [quad(-60, -60, 60, 60)],
    at: number[] = [0, 0, 0]
  for (let k = 0; k < floor.tiles; k++) {
    faces.push(tile)
    appendAll(at, [-58 + (k % 38) * 3, 0, -58 + Math.floor(k / 38) * 3])
  }
  for (let k = 0; k < floor.crates; k++) {
    faces.push(crate)
    appendAll(at, [-56.5 + (k % 19) * 6, 0, -56.5 + Math.floor(k / 19) * 6])
  }
  const sheetRank = faces.length
  faces.push(quad(-58.5, -58.5, -50, -50))
  appendAll(at, [0, 0, 0])
  for (let k = 0; k < floor.spheres; k++) {
    faces.push(balls[k % balls.length])
    appendAll(at, [random() * 110 - 55, 0.5 + random() * 3, random() * 110 - 55])
  }
  const layers = createCoplanarLayers({
    faces: (r) => faces[r],
    shown: (r) => (r === 0 && floor.double ? 0 : 1),
    world: translations(at),
    order: () => 0,
    drawnOver: () => false,
  })
  const none = () => {}
  for (let r = 0; r < faces.length; r++) layers.place(r)
  while (layers.pending) layers.flush(none)
  const ranks = (from: number, count: number) => Array.from({ length: count }, (_, k) => from + k)
  return {
    layers,
    sheetRank,
    tiles: ranks(1, floor.tiles),
    crates: ranks(1 + floor.tiles, floor.crates),
    /** Placements `moved` slid by `dx` along the ground and marked moved. */
    slide(moved: readonly number[], dx: number) {
      for (const r of moved) {
        at[3 * r] += dx
        layers.move(r)
      }
    },
    /** One flush: what it did. */
    flush: () => layers.flush(none),
  }
}

/** A run-time primitive's root: a square of the plane y = 0 from (`from`, `from`) to (`to`, `to`), facing up. */
export function square(
  from: number,
  to: number,
  node: object = { primitive: 'triangles', renderOrder: 0 },
) {
  const geometry = new Geometry()
  geometry.setAttribute(
    'position',
    new BufferAttribute(Float32Array.of(from, 0, from, to, 0, from, to, 0, to, from, 0, to), 3),
  )
  geometry.setIndex(new BufferAttribute(Uint32Array.of(0, 2, 1, 0, 3, 2), 1))
  const drawSource = {
    geometry,
    declaration: { side: 'front' },
    node,
  }
  return {
    world: { elements: Array.from(IDENTITY_MATRIX4) },
    runtime: true,
    pages: [{ depthLayer: 0, drawSource }],
  }
}
