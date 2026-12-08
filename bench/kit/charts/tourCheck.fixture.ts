// What the hard charts' tests share of a tour (`hard.ts`): the passages it cuts, a point on a
// station's screen (`onScreen`), the check that no glide carries the eye into what stands or moves
// at any load (`tourThroughSolids`), and the lamps that move without being `movable`.
import type { TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_NEAR } from '../../../packages/math/src/projection/camera.ts'
import { pressControl } from '../controls.ts'
import type { Chart, ChartWorld, Vec3 } from './chart.ts'
import { panelled } from './charts.fixture.ts'
import type { Station } from './hard.ts'
import { firstCrossing, solidsOf, within, type Matrix, type Node } from './tourSolids.fixture.ts'
import { sweptBoxes } from './tourSweep.fixture.ts'

/** The passages of a tour of `stations` that cut (`glide: 0`), each named by the station it
 *  leaves, from 0 (`tourAt`: a station's glide is the passage leaving it toward the next). */
export const cutsOf = (stations: readonly Station[]) =>
  stations.flatMap(({ glide }, k) => (glide === 0 ? [k] : []))

export const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const cross = (a: Vec3, b: Vec3): Vec3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
]
/** `a` made a metre long. */
export const norm = (a: Vec3): Vec3 => {
  const length = Math.hypot(...a)
  return [a[0] / length, a[1] / length, a[2] / length]
}

/** The station of `stations` that looks straight down: its eye over its aim. */
export const straightDownAt = (stations: readonly Station[]) =>
  stations.findIndex(({ eye, target }) => Math.hypot(eye[0] - target[0], eye[2] - target[2]) < 0.1)

/** The screen point of `point` seen from `station` through an image `aspect` wide for its height,
 *  in the frame's units: −1 to 1 across and up, the world's up the camera's. */
export function onScreen(
  { eye, target, fov = 40 }: Station,
  aspect: number,
  point: Vec3,
): [number, number] {
  const forward = norm(sub(target, eye))
  const right = norm(cross(forward, [0, 1, 0]))
  const up = cross(right, forward)
  const d = sub(point, eye)
  const depth = dot(d, forward)
  assert.ok(depth > 0, 'before the eye')
  const slope = Math.tan((fov * Math.PI) / 360)
  return [dot(d, right) / (depth * slope * aspect), dot(d, up) / (depth * slope)]
}

/** `chart` dressed in a headless world, its panel told, at the load a page opens at. */
async function opened(t: TestContext, chart: Chart) {
  const { world } = await panelled(t, chart)
  const [least, most] = chart.controls!.load as readonly number[]
  return { world, least: least!, most: most! }
}

/** The seconds a tour's check sweeps the world's clock over at each load: longer than every moving
 *  shape of a hard chart takes to come round — the shadow yard's ring, 18 s, the slowest. A light
 *  that moves (the material wall's key, 48 s) is no shape the eye could enter: it is not swept. */
const TOUR_SWEEP_SECONDS = 20

/**
 * Every load of `chart` (`controls.load`), from the least to the greatest: the first solid the
 * glides of the tour of `stations` carry the eye into, in words (`crossed`) — a still one by its
 * triangles (`firstCrossing`), a moving one by the box it fills from each image to the next as the
 * world's clock runs over `seconds` (`sweptBoxes`), whatever instant of it meets the eye, for the
 * world's clock and the tour's are not coupled —, and the shapes the sweep saw move at each load
 * (`movers`), which a test holds to what its chart moves: a clock that stood still would leave it
 * empty. None crossed when the tour glides through air.
 */
export async function tourThroughSolids(
  t: TestContext,
  chart: Chart,
  stations: readonly Station[],
  seconds = TOUR_SWEEP_SECONDS,
) {
  const { world, least, most } = await opened(t, chart)
  const crossed: string[] = [],
    movers: number[] = []
  for (let load = least; load <= most; load++) {
    pressControl('load', load)
    const moving = sweptBoxes(world, seconds).filter(({ moves }) => moves)
    movers.push(moving.length)
    const still = firstCrossing(stations, solidsOf(world))
    if (still) crossed.push(`load ${load}: ${still}`)
    for (const [k, station] of stations.entries()) {
      if (station.glide === 0) continue
      const a = station.eye,
        b = stations[(k + 1) % stations.length]!.eye
      // Each step's box lies in the sweep's: a mover whose sweep the passage misses, no step meets.
      const met = moving.find(
        (mover) =>
          within(a, b, mover.min, mover.max, DEFAULT_NEAR) &&
          mover.steps.some(({ min, max }) => within(a, b, min, max, DEFAULT_NEAR)),
      )
      if (met)
        crossed.push(
          `load ${load}: passage ${k}→${(k + 1) % stations.length} meets ${met.name}, moving`,
        )
    }
  }
  return { crossed, movers }
}

type Lamp = Node & {
  isLight?: boolean
  mobility?: string
  kind?: string
  target?: { position: { x: number; y: number; z: number } }
}

/** Where each light of `world` stands and what it aims at, in the world, by the light. */
function lampPoses(world: ChartWorld) {
  world.scene.updateMatrixWorld(true)
  const poses = new Map<Lamp, string>()
  world.scene.traverse((node: Node) => {
    const lamp = node as Lamp
    if (!lamp.isLight) return
    const aim = lamp.target?.position
    const pose = [...(lamp as unknown as { matrixWorld: Matrix }).matrixWorld.elements]
    if (aim) pose.push(aim.x, aim.y, aim.z)
    poses.set(lamp, pose.map((v) => v.toFixed(6)).join())
  })
  return poses
}

/** The lights of `chart` whose place or aim its clock moves, at its greatest load, that are not
 *  `movable`, each by its kind and name: none when every lamp that moves says so. */
export async function stillLampsThatMove(t: TestContext, chart: Chart) {
  const { world, most } = await opened(t, chart)
  pressControl('load', most)
  world.render()
  const before = lampPoses(world)
  for (let tick = 0; tick < 7; tick++) world.render()
  const after = lampPoses(world)
  return [...after]
    .filter(([lamp, pose]) => before.has(lamp) && before.get(lamp) !== pose)
    .filter(([lamp]) => lamp.mobility !== 'movable')
    .map(([lamp]) => `${lamp.kind} ${lamp.name || ''} (${lamp.mobility})`)
}
