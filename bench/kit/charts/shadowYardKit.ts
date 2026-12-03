/**
 * What the shadow yard's bays build with (`shadow-yard.ts`): a paint per colour, a part put in the
 * scene at a place and a turn, a crowd of one shape drawn as one instanced object, the lights a load
 * shows, and what a bay hands the chart back.
 */
import type { ChartEngine, ChartMover, ChartWorld, Vec3 } from './chart.ts'
import { clamp } from '../../../packages/math/src/scalar/reals.ts'
import { hypot2 } from '../../../packages/math/src/float/hypot.ts'

/** A light the yard makes. */
export type YardLight = ReturnType<ChartEngine['light']['spot']>
/** A shape the yard makes. */
type YardShape = ReturnType<ChartEngine['geometry']['box']>
/** A node the yard places: a mesh, a group, a light. */
export type YardNode = Parameters<ChartWorld['scene']['add']>[0]
/** A paint the yard makes. */
type YardPaint = ReturnType<ChartEngine['material']['meshStandard']>

/** One copy of a crowd: where it stands, its turn in radians about x, y then z, its scale. */
export interface Placement {
  readonly at: Vec3
  readonly turn?: Vec3
  readonly size?: Vec3
}

/** What a bay hands the chart: the lights whose shadows the `shadows` switch turns, how it is laid
 *  for a load and what moves in it, a pure function of the world's time. */
export interface Bay {
  readonly lights?: readonly YardLight[]
  lay?(load: number): void
  animate?(time: number): void
}

/** Where the yard's sun stands, its light falling toward the origin: low in the west, a little
 *  south, ten degrees over the ground, so that every shadow runs east, +x, and long. */
export const SUN_AT: Vec3 = [-60, 11, 5]
/** The sun's height over the ground, radians. */
export const SUN_ELEVATION = Math.atan2(SUN_AT[1], hypot2(SUN_AT[0], SUN_AT[2]))

const NO_TURN: Vec3 = [0, 0, 0]
const UNIT: Vec3 = [1, 1, 1]

/** The yard's makers over `world` and `engine`. */
export function shadowYardKit(world: ChartWorld, engine: ChartEngine) {
  const { geometry, material, math, object } = engine
  const paints = new Map<string, YardPaint>()
  /** The matte paint of `colour`, one per colour and roughness. */
  const paint = (colour: string, roughness = 0.8) => {
    const key = `${colour}/${roughness}`
    let made = paints.get(key)
    if (!made) paints.set(key, (made = material.meshStandard({ color: colour, roughness })))
    return made
  }
  /** `node` placed at `at`, turned by `turn`, added under `parent` or to the scene. */
  const place = <N extends YardNode>(node: N, at: Vec3, turn = NO_TURN, parent?: YardNode) => {
    node.position.set(...at)
    node.rotation.set(...turn)
    if (parent) parent.add(node)
    else world.scene.add(node)
    return node
  }
  /** A mesh of `shape` in `look`, placed (`place`). */
  const put = (shape: YardShape, look: YardPaint, at: Vec3, turn = NO_TURN, parent?: YardNode) =>
    place(object.mesh(shape, look), at, turn, parent)
  /** A box of `size` in `look`, placed. */
  const block = (size: Vec3, look: YardPaint, at: Vec3, turn = NO_TURN, parent?: YardNode) =>
    put(geometry.box(...size), look, at, turn, parent)
  const matrix = math.matrix4(),
    turned = math.quaternion(),
    angles = math.euler(),
    where = math.vector3(),
    scale = math.vector3()
  /** Every copy of `placements` of `shape` in `look`, as one instanced object in the scene. */
  const crowd = (shape: YardShape, look: YardPaint, placements: readonly Placement[]) => {
    const many = object.instanced(shape, look, placements.length)
    const matrices = new Float32Array(placements.length * 16)
    for (const [k, { at, turn = NO_TURN, size = UNIT }] of placements.entries()) {
      turned.setFromEuler(angles.set(...turn))
      matrix.compose(where.set(...at), turned, scale.set(...size))
      matrices.set(matrix.elements, k * 16)
    }
    many.setMatrices(matrices)
    world.scene.add(many)
    return many
  }
  /** The unit box a crowd of boxes scales. */
  const unit = geometry.box(1, 1, 1)
  return { engine, world, unit, paint, place, put, block, crowd }
}

/** The yard's makers (`shadowYardKit`). */
export type YardKit = ReturnType<typeof shadowYardKit>

/** Of `items`, made once, the first `count` stand in `world`'s scene (`show`), the rest out of it:
 *  the kit's `shownNodes` for lights made ahead, which the shadows switch must reach all of. */
export function shadowYardShown(world: Pick<ChartWorld, 'scene'>, items: readonly ChartMover[]) {
  let shown = 0
  return {
    get count() {
      return shown
    },
    show(count: number) {
      const to = clamp(count, 0, items.length)
      for (; shown < to; shown++) world.scene.add(items[shown]!)
      for (; shown > to; shown--) world.scene.remove(items[shown - 1]!)
    },
  }
}

/** The segments of a lattice of lines at ±45° across the rectangle `width` by `height` from its
 *  lower left corner, `step` apart along its bottom: a chain-link fence's wires, each by its middle,
 *  its length and its slope's sign. */
export function shadowYardDiamonds(width: number, height: number, step: number) {
  const wires: { middle: [number, number]; length: number; rising: boolean }[] = []
  for (const rising of [true, false])
    for (let c = -height; c <= width; c += step) {
      // The line u = c + v (rising) or u = c + height - v, clipped to 0 <= u <= width.
      const v0 = Math.max(0, -c),
        v1 = Math.min(height, width - c)
      if (v1 - v0 < step / 4) continue
      const vm = (v0 + v1) / 2
      const u = c + vm
      wires.push({
        middle: [u, rising ? vm : height - vm],
        length: (v1 - v0) * Math.SQRT2,
        rising,
      })
    }
  return wires
}
