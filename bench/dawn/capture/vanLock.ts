// The root the van-pose instrument follows (`vanPose.ts`): found from the pixel the run names, the
// moving placement whose box the ray of that pixel enters first, and held from the read that found it.
import { length3 } from '../../../packages/math/src/vector/vector.ts'
import type { TrackedObject } from '../../../packages/sdk-browser/src/lighting/distanceField/objectTable.ts'
import type { World } from '../../../packages/sdk-browser/src/session/world/world.ts'
import type { BenchGpu } from '../machine/device.ts'
import { CM, pixelOf, pixelRay, rayBoxEntry } from './vanPoseReport.ts'

/** The root a run reads, from the read that found it on: its point on the face the pixel's ray
 *  entered, from its box's centre, centimetres, the face's outward normal, and the scene's node
 *  nearest it. */
export interface Lock {
  root: TrackedObject['root']
  rel: number[]
  normal: number[]
  name: string | null
  cache: number | null
}

/** What a run's reads go through: the world, the device, the canvas's image now. */
export interface InstrumentRig {
  world: World
  gpu: BenchGpu
  device: GPUDevice
  canvas: () => GPUTexture | null
}

export const centreOf = (box: ArrayLike<number>) => [0, 1, 2].map((k) => (box[k] + box[3 + k]) / 2)

/** The moving placement whose box the ray of `pixel` enters first, its point and face; else the
 *  pixels the moving placements stand at, for the run to name one. */
export function findVan(
  rig: InstrumentRig,
  placements: readonly TrackedObject[],
  pixel: readonly number[],
) {
  const image = rig.canvas()
  if (!image) return 'no image drawn yet'
  const { camera } = rig.world
  const ray = pixelRay(camera, image.width, image.height, pixel[0], pixel[1])
  const eye = ray.eye.map((v) => v * CM)
  let best: { p: TrackedObject; t: number; axis: number } | null = null
  for (const p of placements) {
    const hit = p.moving ? rayBoxEntry(eye, ray.dir, p.box) : null
    if (hit && (!best || hit.t < best.t)) best = { p, ...hit }
  }
  if (!best) {
    const at = placements
      .filter((p) => p.moving)
      .map((p) =>
        pixelOf(
          camera,
          image.width,
          image.height,
          centreOf(p.box).map((v) => v / CM),
        ),
      )
      .flatMap((xy) => (xy ? [`(${xy.map(Math.round).join(', ')})`] : []))
    const size = `${image.width}×${image.height}`
    const named = at.slice(0, 12).join(' ') || 'none'
    return `no moving box under pixel (${pixel.join(', ')}) of ${size}; moving boxes at ${named}`
  }
  const { p, t, axis } = best
  const point = eye.map((v, k) => v + ray.dir[k] * t)
  const normal = [0, 0, 0]
  normal[axis] = -Math.sign(ray.dir[axis])
  // The point from the box's centre: on its face along the normal, whatever the box the tracker
  // took lags, beside it as the ray met it.
  const centre = centreOf(p.box)
  const half = (k: number) => (p.box[3 + k] - p.box[k]) / 2
  const rel = point.map((v, k) => (k === axis ? normal[k] * half(k) : v - centre[k]))
  const name = nearestNode(
    rig.world,
    centre.map((v) => v / CM),
  )
  const lock: Lock = { root: p.root, rel, normal, name, cache: null }
  return lock
}

/** The named node of the scene nearest the world point `p`, metres, and how far it is. */
function nearestNode(world: World, p: readonly number[]) {
  let best: { name: string; d: number } | null = null
  world.scene.traverse((node) => {
    const { name, matrixWorld } = node as unknown as {
      name?: string
      matrixWorld: { elements: ArrayLike<number> }
    }
    const m = matrixWorld.elements
    const d = length3(m[12] - p[0], m[13] - p[1], m[14] - p[2])
    if (name && (!best || d < best.d)) best = { name, d }
  })
  const found = best as { name: string; d: number } | null
  return found && `'${found.name}' (${found.d.toFixed(2)} m off)`
}
