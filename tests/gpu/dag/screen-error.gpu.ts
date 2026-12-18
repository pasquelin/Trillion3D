// The cut's error decision agrees between the CPU and the GPU on an off-axis sample. Twenty
// thousand clusters in a primitive rotated and stretched non-uniformly — view centre to the field's
// edges, depths down to the near plane, errors drawn so the projected error falls around the
// threshold — inside boxes that span the frustum, so only the error decision is compared: the cut
// rule on the kernel's level of detail in doubles (`projectedError`, the edge scales of
// `geometry/dag/shader/error.ts`), and the WGSL kernel (all f32). A disagreement is admitted only
// within the band f32 rounding of spheres and matrices can flip.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { Matrix4 } from '../../../packages/sdk-core/src/world/math/matrix4.ts'
import { Vector3 } from '../../../packages/sdk-core/src/world/math/vector3.ts'
import { Quaternion } from '../../../packages/sdk-core/src/world/math/quaternion.ts'
import { Euler } from '../../../packages/sdk-core/src/world/math/euler.ts'
import { projectedError } from '../../../packages/sdk-browser/src/geometry/dag/oracle/math.fixture.ts'
import { largestAxisScale } from '../../../packages/math/src/vector/vector.ts'
import { drawsCluster } from '../../../packages/sdk-browser/src/geometry/cut/rule.fixture.ts'
import { cameraSelectionUniforms } from '../../../packages/sdk-browser/src/gpu/core/selection.ts'
import { packDagSelection } from '../../../packages/sdk-browser/src/geometry/dag/pack/pack.ts'
import { engineCamera } from '../../../packages/sdk-browser/src/camera/camera.fixture.ts'
import { packedWorldsToRenderOrigin } from '../../../packages/sdk-browser/src/geometry/dag/pack/pack.fixture.ts'
import { xorshiftRandom } from '../../../packages/math/src/sequence/random.ts'
import { draws } from '../../../packages/math/src/sequence/seeded.fixture.ts'
import { runSelectionKernel } from './selectionKernel.ts'
import { cullingInPlace } from '../../../packages/sdk-browser/src/geometry/dag/culling.fixture.ts'
import { maxOf, minOf } from '../../../packages/math/src/sequence/lists.ts'

const CLUSTERS = 20000,
  THRESHOLD = 0.75
const VIEWPORT: [number, number] = [1600, 900]
/** Half-side of the boxes: wide enough to hold the whole frustum. */
const WIDE = 1e5

interface Cluster {
  url: string
  lodError: number
  parentError: number
  sphere: number[]
  parentSphere: number[]
  min: number[]
  max: number[]
}

function sample() {
  const chance = xorshiftRandom(0x2545f491)
  const { between, log } = draws(chance)
  const camera = G.perspectiveCamera(75, VIEWPORT[0] / VIEWPORT[1], 0.05, 2000)
  camera.position.set(3, -2, 7)
  camera.lookAt(-4, 1, -20)
  camera.updateMatrixWorld(true)
  const world = new Matrix4().compose(
    new Vector3(1, 2, -3),
    new Quaternion().setFromEuler(new Euler(0.4, -0.9, 0.3)),
    new Vector3(0.6, 1.7, 1.1),
  )
  const modelView = new Matrix4().multiplyMatrices(camera.matrixWorldInverse, world)
  const view = modelView.elements,
    toObject = modelView.clone().invert()
  // The kernel scales a placement's balls and errors by its largest axis (`maxAxisScale`), and
  // measures them in the view's pixels per unit on its vertical axis (`viewPixels`).
  const scale = largestAxisScale(world.elements)
  const uniforms = cameraSelectionUniforms(engineCamera(camera), THRESHOLD, VIEWPORT)
  const focal = uniforms.pixelScale[1]
  const [p00, p11] = [camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]]
  const projected = (error: number, [x, y, z, radius]: number[]) =>
    projectedError(error, x, y, z, radius, view, scale, focal, camera.near)
  const clusters: Cluster[] = Array.from({ length: CLUSTERS }, (_, i) => {
    const radius = log(1e-3, 2)
    const margin = radius * scale * 2.2
    const depth =
      chance() < 0.25 ? camera.near + margin + camera.near * log(1e-4, 1) : margin + log(0.2, 400)
    const v = new Vector3(
      (between(-1, 1) * depth) / p00,
      (between(-1, 1) * depth) / p11,
      -depth,
    ).applyMatrix4(toObject)
    const sphere = [v.x, v.y, v.z, radius]
    const shift = radius * between(0, 0.2)
    const parentSphere = [v.x + shift, v.y, v.z, radius * 1.2 + shift]
    const unit = projected(radius * 0.01, sphere)
    const lodError = Number.isFinite(unit)
      ? radius * 0.01 * ((THRESHOLD * log(0.3, 3)) / unit)
      : 0.01
    const parentError = Math.min(lodError * log(1, 4), radius)
    const [min, max] = [
      [-WIDE, -WIDE, -WIDE],
      [WIDE, WIDE, WIDE],
    ]
    return {
      url: String(i),
      lodError: Math.min(lodError, parentError),
      parentError,
      sphere,
      parentSphere,
      min,
      max,
    }
  })
  return { world, uniforms, clusters, projected }
}

test('CPU and GPU take the same clusters, but within the f32 rounding band', async () => {
  const { world, uniforms, clusters, projected } = sample()
  // The kernel works in the render frame: the world is brought to the eye, as the engine does.
  // Ranked in their hierarchy's order, in place: the oracle below reads the same ranks.
  const packed = packDagSelection([{ world, pages: clusters, culling: cullingInPlace(clusters) }])
  packedWorldsToRenderOrigin(packed, [{ world, pages: [] }], uniforms.cameraWorld)
  const { adapter, readings } = await runSelectionKernel([{ name: 'sample', packed, uniforms }])
  const onGpu = new Uint8Array(CLUSTERS)
  for (const page of readings[0].drawn) onGpu[page] = 1
  /** The relative distance to the threshold of the nearer of a cluster's two errors' reaches. */
  const margin = (...reaches: number[]) =>
    minOf(reaches.map((p) => Math.abs(p - THRESHOLD) / THRESHOLD))
  const disagreements = clusters
    .map((c, i) => {
      const own = projected(c.lodError, c.sphere),
        parent = projected(c.parentError, c.parentSphere)
      const cpu = drawsCluster(true, parent, own, true, THRESHOLD)
      return { cpu, gpu: !!onGpu[i], margin: margin(own, parent) }
    })
    .filter(({ cpu, gpu }) => cpu !== gpu)
    .map(({ margin }) => margin)
  const worst = Math.max(0, maxOf(disagreements))
  console.log(
    JSON.stringify({
      adapter,
      kept: readings[0].drawn.length,
      disagreements: disagreements.length,
      worst,
    }),
  )
  assert.ok(readings[0].drawn.length > 0, 'the GPU keeps nothing')
  assert.ok(worst < 1e-5, `a disagreement ${worst} off the threshold, outside f32 rounding`)
})
