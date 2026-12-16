// The views whose kernels append lines keep what each kernel binds from image to image, written in
// place (`heldBindings`, `bindBuffer`, a view's own list): the group a list names is kept with it
// (`runLineKernel`), so an image that binds what the last one bound makes no group, and one where a
// buffer moved makes one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { storageIndirect } from '../../../../../../tests/kit/fakeDevice/fakeStandIns.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { ViewProbeResources } from '../../../modules/bounce/engine.ts'
import type { ViewProbeGeometry } from '../../bounce/screen/viewProbeLayout.ts'
import { createGpuLines } from './gpuLines.ts'
import { encodeTileQuads } from './tileQuads.ts'
import { encodeProbePlacement } from './probePlacement.ts'
import { createMaterialProperties } from './materialProperties.ts'
import { turns } from '../../../../../../tests/kit/turns.ts'

/** A device of the tests, a storage buffer of it and a view of a texture of it. */
function kit() {
  installGpuGlobals()
  const gpu = fakeDevice()
  const buffer = () => storageIndirect(gpu.device)
  const view = () =>
    gpu.device
      .createTexture({
        size: [4, 4],
        format: 'rgba16float',
        usage: GPUTextureUsage.TEXTURE_BINDING,
      })
      .createView()
  return { gpu, buffer, view }
}

/** Runs `image` until its kernel compiled and bound a group, then twice more: the groups made by
 *  those two, and by one more after `move`. */
async function groupsMade(gpu: ReturnType<typeof fakeDevice>, image: () => void, move: () => void) {
  for (let turn = 0; turn < 100 && gpu.bindGroups.length === 0; turn++) {
    image()
    await turns(1)
  }
  assert.ok(gpu.bindGroups.length > 0, 'the kernel compiled and bound its group')
  const first = gpu.bindGroups.length
  image()
  image()
  const kept = gpu.bindGroups.length - first
  move()
  image()
  return { kept, moved: gpu.bindGroups.length - first - kept }
}

test("the lines' finishing kernel binds one group for the lines' life", async () => {
  const { gpu } = kit()
  const lines = createGpuLines(gpu.device, 4)
  const encoder = gpu.device.createCommandEncoder()
  const made = await groupsMade(
    gpu,
    () => lines.end(encoder),
    () => {},
  )
  assert.deepEqual(made, { kept: 0, moved: 0 })
  lines.dispose()
})

test("the integration's tiles keep their group while the lists stand, one more where one moved", async () => {
  const { gpu, buffer } = kit()
  const lines = createGpuLines(gpu.device, 4)
  const encoder = gpu.device.createCommandEncoder()
  const resources = { tileList: buffer(), tileArgs: buffer() } as unknown as ViewProbeResources
  const geometry = { width: 64, height: 32 } as ViewProbeGeometry
  const size = [64, 32] as const
  const made = await groupsMade(
    gpu,
    () => encodeTileQuads(gpu.device, encoder, lines, resources, geometry, 1, size),
    () => ((resources as { tileList: GPUBuffer }).tileList = buffer()),
  )
  assert.deepEqual(made, { kept: 0, moved: 1 })
  lines.dispose()
})

test("the probes' placement keeps its group while the records stand, one more where one moved", async () => {
  const { gpu, buffer, view } = kit()
  const lines = createGpuLines(gpu.device, 4)
  const encoder = gpu.device.createCommandEncoder()
  const info = view()
  const resources = {
    info: [info, info],
    normal: view(),
    pixels: buffer(),
    counts: buffer(),
  } as unknown as ViewProbeResources
  const geometry = {
    width: 64,
    height: 32,
    tilesX: 8,
    uniform: 32,
    maxAdaptive: 8,
  } as ViewProbeGeometry
  const made = await groupsMade(
    gpu,
    () => encodeProbePlacement(gpu.device, encoder, lines, resources, geometry, 0, [64, 32], 1),
    () => ((resources as { counts: GPUBuffer }).counts = buffer()),
  )
  assert.deepEqual(made, { kept: 0, moved: 1 })
  lines.dispose()
})

test('the material read under the cursor keeps its group while the surfaces stand, one more where one moved', async () => {
  const { gpu, view } = kit()
  const encoder = gpu.device.createCommandEncoder()
  const surfaceViews = [view(), view(), view(), view()]
  const rt = {
    run: { frame: 1 },
    gpu: { surfaces: { views: () => surfaceViews, lobesView: view() } },
  } as unknown as WebgpuPagesRuntime
  const properties = createMaterialProperties(gpu.device)
  const made = await groupsMade(
    gpu,
    () => properties.encode(rt, encoder, [1, 1], [4, 4]),
    () => (surfaceViews[0] = view()),
  )
  assert.deepEqual(made, { kept: 0, moved: 1 })
  properties.dispose(gpu.device)
})
