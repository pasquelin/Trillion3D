// A mirror added after the first image holds no frame (`createPlanarPipelines`): its programs are
// started, its passes skipped while they compile — the image shows no mirror meanwhile — and the
// view is told once they all landed, to draw again with them. Made while the session loads, they
// are asked: the first image waits for them, and nothing is told.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolvePlanarReflection } from '../../../../sdk-core/src/scene/planarReflection/contracts.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { gatedDevice } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { firstImageWaits, landCompiled, landUntil } from '../../lighting/deferred/swapIn.fixture.ts'
import { noteFirstImage, pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { createPlanarGpu, encodePlanarComposite, encodePlanarPrefilter } from './held.ts'
import { planarPlane } from './mirror.ts'
import { createPlanarPipelines, type PlanarPipelines } from './pipelines.ts'

const reflection = resolvePlanarReflection({ id: 'wall' }),
  plane = planarPlane(reflection),
  view = {} as GPUTextureView,
  size = [8, 8]

/** The mirrored view's lit image prefiltered into `planar`'s image (`encodePlanarPrefilter`). */
function prefilter(
  device: GPUDevice,
  pipelines: PlanarPipelines,
  planar: ReturnType<typeof createPlanarGpu>,
) {
  const camera = { world: new Float64Array(16), projection: new Float64Array(16), near: 0.1 }
  const encoder = device.createCommandEncoder()
  encodePlanarPrefilter(
    device,
    encoder,
    pipelines,
    planar,
    reflection,
    plane,
    camera,
    view,
    view,
    size,
    size,
    undefined,
  )
}

test('a mirror added after the first image holds no frame: its passes skipped while its programs compile, the view told once they landed', async () => {
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  let told = 0
  const failures: unknown[] = []
  const pipelines = createPlanarPipelines(
    device,
    (error) => failures.push(error),
    () => told++,
  )
  assert.equal(pipelinesCompiling(device), false, 'started: no frame waits')
  const planar = createPlanarGpu(device)
  prefilter(device, pipelines, planar)
  // An image the prefilter drew, which the main view lays: not while the composite compiles.
  planar.drawn = true
  const encoder = device.createCommandEncoder()
  const none = {} as Parameters<typeof encodePlanarComposite>[6]
  encodePlanarComposite(device, encoder, pipelines, planar, reflection, plane, none, view, 'scene')
  assert.equal(pipelinesCompiling(device), false, 'its passes ask nothing')
  assert.equal(planar.image, undefined, 'no image made meanwhile')
  assert.equal(told, 0)
  await landUntil(land, () => told !== 0)
  assert.equal(told, 1, 'told once, all landed')
  prefilter(device, pipelines, planar)
  assert.ok(planar.image, 'the prefilter draws once they landed')
  assert.deepEqual(failures, [])
})

test('made while the session loads, its programs are asked: the first image waits for them', async () => {
  const { device, land } = gatedDevice()
  // What the mirror tells the view as its programs landed: written as the cause its frame passes the
  // gate with that word (`encodePlanarReflection.ts`); the pipelines name none.
  const told: number[] = []
  createPlanarPipelines(
    device,
    () => {},
    () => told.push(CAUSE.reflectionPrograms),
  )
  await firstImageWaits(device, told, () => landCompiled(land, device))
})
