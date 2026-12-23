// Where a view's strands wrote the scene's depth after its pyramid was built (`HairViewGpu.depthRect`), which the water reads to
// leave the pyramid there: the visibility encoded on the test device over strands that stand in the middle of the image.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  HEIGHT,
  proofCamera,
  SCENES,
  strandsOf,
  WIDTH,
} from '../../../../../tests/gpu/hair/visibilityScenes.ts'
import { createSurfaceBuffer } from '../../materials/surface/surfaceAllocation.ts'
import { cameraForward } from '../../camera/forward.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import {
  createHairScene,
  createHairViewGpu,
  encodeHairScene,
  encodeHairVisibility,
  type HairFrameInputs,
  hairFlagsOf,
  planHairView,
} from './kit.fixture.ts'

/** The view of the strands once their programs are compiled, their patch of the surfaces and of the depth on where `patched`. */
async function drawn(patched: boolean) {
  const { device } = fakeDevice()
  const [{ ribbons, radius }] = Object.values(SCENES) as [(typeof SCENES)[keyof typeof SCENES]]
  const scene = createHairScene(device, strandsOf(ribbons, radius))
  const camera = proofCamera(),
    size = [WIDTH, HEIGHT] as const
  const depth = device.createTexture({ size: [...size], format: 'depth32float', usage: 16 })
  const surfaces = createSurfaceBuffer(device, WIDTH, HEIGHT)
  const inputs = {
    ...{ camera, size, allocated: size, depthView: depth.createView() },
    ...{ viewProjection: camera.viewProjection, inverseViewProjection: new Float64Array(16) },
    ...{ forward: cameraForward(new Float64Array(3), camera.world), pixelSize: size },
    ...{ sizeInPixel: 1, pageResolution: 32, samplesPerPixel: 8, meanSamplesPerPixel: 0.75 },
    ...{ rasterizationScale: 0.5, stableRasterizationScale: 1, sortByDepth: false },
    ...{ flags: hairFlagsOf(false, false, true, false), fullCoverage: 0.98, shadow: undefined },
    ...{ surfaces: patched ? surfaces.stores() : undefined, emissionLayer: surfaces.layers & 255 },
  } as unknown as HairFrameInputs
  const view = createHairViewGpu(device, scene, inputs)
  for (let image = 0; image < 4; image++) {
    const groups = planHairView(scene.instances, view.bounds.update, view.lists, view.inputs)
    const encoder = device.createCommandEncoder()
    encodeHairScene(device, encoder, scene, view.bounds)
    encodeHairVisibility(device, encoder, view, groups, (error) => {
      throw error
    })
    await pipelinesSettled(device)
  }
  return view
}

test('strands that patch the surfaces say the rectangle they wrote the depth in; those that patch nothing say none', async () => {
  const patched = await drawn(true)
  assert.ok(patched.visible, 'the strands are drawn')
  assert.deepEqual(patched.depthRect, patched.rect)
  const [x0, y0, x1, y1] = patched.rect
  assert.ok(x1 > x0 && y1 > y0 && (x1 - x0) * (y1 - y0) < WIDTH * HEIGHT, `${patched.rect}`)
  const plain = await drawn(false)
  assert.ok(plain.visible, 'the strands are drawn')
  assert.equal(plain.depthRect, undefined)
})
