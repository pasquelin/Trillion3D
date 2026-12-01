/**
 * What the fine detail chart's bays share (`fine-detail.ts`): a bay's two calls, the paints of its
 * test cards, a board to lay a card on, a seeded hash for scatter, and the placements of one shape
 * many times over (`object.instanced`), laid as a load asks and moved as a pure function of time.
 */
import type { ChartEngine, ChartWorld, Vec3 } from './chart.ts'

/** What a bay does for the chart: lay what a load asks of it, move what moves at a time. */
export interface FineDetailBay {
  lay?(load: number): void
  animate?(time: number): void
}

/** A shape and a paint as the families make them. */
export type FineDetailShape = ReturnType<ChartEngine['geometry']['box']>
export type FineDetailPaint = ReturnType<ChartEngine['material']['meshStandard']>

/** What every bay is built with: the world, the families, the card's two paints. */
export interface FineDetailKit {
  readonly world: ChartWorld
  readonly engine: ChartEngine
  readonly white: FineDetailPaint
  readonly black: FineDetailPaint
}

/** The kit of `world` and `engine`: a matt white and a matt black, the test card's two inks. */
export function fineDetailKit(world: ChartWorld, engine: ChartEngine): FineDetailKit {
  const { material } = engine
  return {
    world,
    engine,
    white: material.meshStandard({ color: '#e6e6e6', roughness: 0.85 }),
    black: material.meshStandard({ color: '#0d0d0d', roughness: 0.85 }),
  }
}

/** The depth of the wall's face (metres, −z), of a card's face on it, and of the ink on a card:
 *  two millimetres apart, so that no two faces fight for a pixel. */
export const WALL_Z = -4
export const CARD_Z = WALL_Z + 0.01
export const INK_Z = CARD_Z + 0.002

/** A fraction in [0, 1) for `k` and `salt`, the same at every call: the chart's scatter, never
 *  a clock nor a random draw. */
export function fineDetailHash(k: number, salt: number) {
  let h = Math.imul(k ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 0x632be5ab, 0xc2b2ae35)
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** A board of `width` by `height`, `depth` thick, its centre at `at`, in `paint`, added to the
 *  scene. */
export function fineDetailBoard(
  { world, engine }: FineDetailKit,
  paint: FineDetailPaint,
  at: Vec3,
  [width, height, depth]: Vec3,
) {
  const board = engine.object.mesh(engine.geometry.box(width, height, depth), paint)
  board.position.set(...at)
  world.scene.add(board)
  return board
}

/** One placement: where (x, y, z), its turns about x, y then z in radians, its sizes on x, y, z. */
export type FineDetailPose = [
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
  number,
]

/** Writes `pose`: where, the turns, the sizes, in `FineDetailPose`'s order. */
export function fineDetailSet(
  pose: FineDetailPose,
  ...[x, y, z, turnX, turnY, turnZ, sizeX, sizeY, sizeZ]: FineDetailPose
) {
  pose[0] = x
  pose[1] = y
  pose[2] = z
  pose[3] = turnX
  pose[4] = turnY
  pose[5] = turnZ
  pose[6] = sizeX
  pose[7] = sizeY
  pose[8] = sizeZ
}

/** Writes into `pose` the placement `k` stands at `time` seconds: a pure function of both. */
export type FineDetailPoser = (k: number, time: number, pose: FineDetailPose) => void

/** `shape` in `paint` placed up to `capacity` times in one instanced mesh, added to the scene:
 *  `show(count)` draws the first `count`, each written once at time 0 as a load first asks it;
 *  `animate(time)`, where `moving`, writes every one drawn again at `time`. */
export function fineDetailPlacements(
  { world, engine }: FineDetailKit,
  shape: FineDetailShape,
  paint: FineDetailPaint,
  capacity: number,
  poseOf: FineDetailPoser,
  moving = false,
) {
  const { math, object } = engine
  const mesh = object.instanced(shape, paint, capacity)
  // The mesh's own matrices, written in place and their run told (`InstancedMesh`): one copy.
  const { instanceMatrix } = mesh
  const matrix = math.matrix4(),
    turn = math.quaternion(),
    angles = math.euler(),
    at = math.vector3(),
    size = math.vector3()
  const pose: FineDetailPose = [0, 0, 0, 0, 0, 0, 1, 1, 1]
  let written = 0
  const write = (from: number, to: number, time: number) => {
    for (let k = from; k < to; k++) {
      poseOf(k, time, pose)
      at.set(pose[0], pose[1], pose[2])
      turn.setFromEuler(angles.set(pose[3], pose[4], pose[5], 'XYZ', true), true)
      size.set(pose[6], pose[7], pose[8])
      instanceMatrix.array.set(matrix.compose(at, turn, size).elements, k * 16)
    }
    if (to <= from) return
    instanceMatrix.addUpdateRange(from * 16, (to - from) * 16)
    instanceMatrix.needsUpdate = true
  }
  mesh.count = 0
  world.scene.add(mesh)
  return {
    mesh,
    show(count: number) {
      mesh.count = count
      // A placement is written before it is first drawn: never seen at the mesh's own pose.
      if (count > written) write(written, count, 0)
      written = Math.max(written, count)
    },
    animate(time: number) {
      if (moving) write(0, mesh.count, time)
    },
  }
}
