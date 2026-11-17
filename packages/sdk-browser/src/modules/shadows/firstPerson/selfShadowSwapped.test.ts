// The first-person self shadow's kernels swapped in (`runSelfShadow`): started at the first image
// that runs them, asked for the session's first image, which waits for them; after it no frame does
// — the image drawn without the self shadow until they land —, a page's read waits for them and
// their landing draws the view again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
  type LandingGate,
} from '../../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { ShadowValues } from '../../../../../sdk-core/src/contracts/shadowOptions.ts'
import { DESKTOP } from '../../../session/world/programsAhead.fixture.ts'
import { runSelfShadow } from './selfShadowKit.ts'

/** The settings the kernels are chosen by: the half resolution, the farthest depth, no polyfill. */
const SETTINGS = {
  shadowFirstPersonSelfShadowRawFullResolution: false,
  shadowFirstPersonSelfShadowDownsampleCheckerboardMode: 0,
  shadowFirstPersonSelfShadowMinimumHzbTraceOccupancy: 0,
} as unknown as ShadowValues

/** A runtime that holds what the kernels read before they run, its frame gate keeping what it is
 *  told; whether an image of one sun ran the kernels. */
function runtime(device: GPUDevice) {
  const told: number[] = []
  const gate: LandingGate = { resourcesChanged: (cause) => void told.push(cause) }
  const rt = {
    gpu: { device, deferred: { uniform: {} }, reflection: {}, targetSize: [8, 8] },
    vis: { gpuHiz: { depth: () => ({}) } },
    lights: { buffer: {} },
    run: { frame: 1, gate },
    diag: { engineDiagnostic() {} },
  } as unknown as WebgpuPagesRuntime
  const image = () =>
    runSelfShadow(
      rt,
      {} as GPUCommandEncoder,
      SETTINGS,
      new Float32Array(4),
      1,
      {} as GPUTextureView,
      0,
      undefined,
      [],
    )
  return { image, told }
}

test("the self shadow's kernels made after the session's first image hold no frame: no self shadow until they land, a page's read waiting for them and their landing drawing the view again", async () => {
  const { device, land } = gatedDevice({ limits: DESKTOP })
  const { image, told } = runtime(device)
  noteFirstImage(device)
  // Was: each kernel asked by `get` at every image, the frames held on them.
  assert.equal(image(), false, 'compiling: the image is drawn without the self shadow')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  assert.ok(swapsSettled(device), "a page's read waits for them")
  await land()
  assert.ok(told.length > 0, 'their landing draws the view again')
  assert.ok(
    told.every((cause) => cause === CAUSE.programLanded),
    'told as programs landed',
  )
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
})

test("the session's first image waits for the self shadow's kernels", async () => {
  const { device, land } = gatedDevice({ limits: DESKTOP })
  const { image, told } = runtime(device)
  assert.equal(image(), false)
  assert.equal(pipelinesCompiling(device), true, 'the first image is built with the self shadow')
  await land()
  assert.equal(pipelinesCompiling(device), false)
  assert.equal(told.length, 0, 'no image drew without them: nothing to draw again')
})

// Fails where the kernels' group bound five storage textures: a device granted WebGPU's four (the
// most it guarantees a stage) refused the group's layout, and the image threw.
test("a device granted WebGPU's four storage textures a stage runs the same self shadow", async () => {
  const { device, land } = gatedDevice({ limits: { maxStorageTexturesPerShaderStage: 4 } })
  const layouts: GPUBindGroupLayoutDescriptor[] = []
  const makeLayout = device.createBindGroupLayout.bind(device)
  device.createBindGroupLayout = (descriptor) => (layouts.push(descriptor), makeLayout(descriptor))
  const { image, told } = runtime(device)
  noteFirstImage(device)
  // Was: the group's layout refused, the image threw.
  assert.equal(image(), false, 'drawn without the self shadow while it compiles')
  const own = layouts.find(({ label }) => label === 'Trillion3D first person self shadow')
  assert.ok(own, "the kernels' group is made")
  const storage = [...own.entries].filter((entry) => entry.storageTexture).length
  assert.equal(storage, 4, 'the downsample keeps its two words in one texture')
  await land()
  assert.ok(told.length > 0, 'the same kernels land, and the view is drawn again with them')
  assert.equal(swapsSettled(device), undefined, 'none refused nor left waiting')
})
