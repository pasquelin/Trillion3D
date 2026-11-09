// The decals in a frame, on the tests' device: each decal the view holds faded then laid over the
// surfaces' base and normal layers, in the order of its sortOrder, one outside the view never
// drawn, the emission added to the lit image once lit, and an image whose programs compile drawn
// again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { createSceneDecalStore } from '../../../sdk-core/src/scene/decal/store.ts'
import { viewProj } from '../frame/backend/helpers.ts'
import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import type { EngineCamera } from '../camera/engineCamera.ts'
import { decalsWaiting, encodeDecalEmission, encodeDecals } from './decalFrame.ts'

/** A frame of `store` on the tests' device: its runtime, its camera and its encoder's records. */
function frame(store: ReturnType<typeof createSceneDecalStore>) {
  const made = fakeDevice()
  const usage = GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
  const colours = made.device.createTexture({ size: [4, 4, 4], format: 'rgba16float', usage })
  const depth = made.device.createTexture({ size: [4, 4], format: 'depth32float', usage })
  const lit = made.device.createTexture({ size: [4, 4], format: 'rgba16float', usage })
  const rt = {
    context: { sceneDecals: store },
    gpu: {
      surfaces: { colours },
      depthView: depth.createView(),
      hdrView: lit.createView(),
      targetSize: [4, 4],
      displaySize: [4, 4],
    },
    run: { diagnostic: 'beauty', graphClocks: { time: 0, realTime: 0 }, frame: 1 },
    vis: { mapLayer: new Map() },
  } as unknown as WebgpuPagesRuntime
  const cam = { eye: new Float64Array([0, 0, 10]), viewPoint: new Float64Array([0, 0, 1, 0]) }
  // An orthographic view of [-10, 10]², looking down -z.
  viewProj.set([0.1, 0, 0, 0, 0, 0.1, 0, 0, 0, 0, 0.01, 0, 0, 0, 0.5, 1])
  return { ...made, rt, cam: cam as unknown as EngineCamera }
}

const placed = (x: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1]

test('the decals the view holds are faded then laid in their order, the emission added once lit', async () => {
  const store = createSceneDecalStore()
  store.add({ id: 'late', matrix: placed(1), sortOrder: 1, color: [1, 0, 0] })
  store.add({ id: 'early', matrix: placed(-1), sortOrder: 0, emissive: [2, 2, 2] })
  store.add({ id: 'away', matrix: placed(40) })
  const { device, rt, cam, draws, passes } = frame(store)
  const encode = () => {
    const encoder = device.createCommandEncoder()
    const laid = encodeDecals(rt, device, encoder, cam)
    return laid + encodeDecalEmission(rt, device, encoder)
  }
  assert.equal(encode(), 0, 'nothing drawn while the programs compile')
  assert.equal(decalsWaiting(rt), true, 'the image is drawn again')
  await new Promise((resolve) => setTimeout(resolve, 20))
  draws.length = 0
  assert.equal(encode(), 5)
  assert.equal(decalsWaiting(rt), false)
  assert.deepEqual(
    draws.map((draw) => [draw.fragment, draw.vertexCount]),
    [
      ['decalFade', 36],
      ['decalLay', 36],
      ['decalFade', 36],
      ['decalLay', 36],
      ['decalEmit', 36],
    ],
  )
  // The early decal, the first laid, is the one that emits; the one outside the view is drawn
  // nowhere.
  assert.equal(draws[0].groups[0], draws[4].groups[0])
  const surfaces = passes.at(-2)!,
    emission = passes.at(-1)!
  assert.equal(surfaces.colors.length, 2)
  assert.equal(emission.colors.length, 1)
  // A view whose resolve paints a diagnostic lays none.
  ;(rt.run as { diagnostic: string }).diagnostic = 'xray'
  assert.equal(encode(), 0)
})
