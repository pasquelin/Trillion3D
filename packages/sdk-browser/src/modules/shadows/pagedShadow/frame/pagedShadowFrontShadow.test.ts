// The nearest translucent layer's sun mask is denoised as the opaque suns' mask is (`denoiseFrontSuns`, #1679): the same kernel
// and passes — the tile pass, the filters over the tiles a penumbra reaches, the copy —, on the layer's own depth and normals.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { ComputeRun } from '../../../../gpu/core/lazyComputePass.ts'
import { pipelinesSettled } from '../../../../lighting/deferred/compileLedger.ts'
import { DENOISE_BINDING } from '../denoise/denoiseWgsl.ts'
import { SHADOW_MAP_DEFAULTS_FOR_TEST } from '../denoise/denoise.fixture.ts'
import { denoiseFrontSuns, frontShadowStands } from './pagedShadowFrontShadow.ts'

installGpuGlobals()

test("the front layer's sun mask is filtered by the opaque suns' passes, on the layer's depth and normals", async () => {
  const { device, bindGroups, dispatches } = fakeDevice()
  const texture = (label: string, layers = 1) =>
    device.createTexture({
      label,
      size: [12, 12, layers],
      format: 'r32float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    })
  const mask = texture('front mask', 2)
  const made = { mask, view: mask.createView({ dimension: '2d-array' }) }
  const layer = {
    depth: texture('front depth').createView(),
    normals: texture('front normals').createView(),
  }
  const denoise = { view: SHADOW_MAP_DEFAULTS_FOR_TEST.view, iterations: { suns: 2, locals: 3 } }
  const held = {}
  const run = () => {
    const steps = new ComputeRun().begin(device.createCommandEncoder())
    denoiseFrontSuns(device, held, steps, denoise, layer, made, 2)
    steps.end()
  }
  // The first image asks the kernels; the passes are encoded once they are compiled.
  run()
  await pipelinesSettled(device)
  const before = dispatches.length
  run()
  // The tile pass, then the two filters and the copy, over the listed tiles.
  const entries = dispatches.slice(before).map(({ entryPoint }) => entryPoint)
  assert.equal(
    entries.filter((entry) => entry === 'pagedShadowDenoise').length,
    3,
    'the filter passes',
  )
  const filters = bindGroups.filter(
    (group) =>
      [...group.entries].some(
        ({ binding, resource }) => binding === DENOISE_BINDING.source && resource === made.view,
      ) && [...group.entries].some(({ binding }) => binding === DENOISE_BINDING.result),
  )
  assert.ok(filters.length > 0, 'the front mask filtered')
  for (const group of filters) {
    const bound = (binding: number) =>
      [...group.entries].find((e) => e.binding === binding)?.resource
    assert.equal(bound(DENOISE_BINDING.depth), layer.depth, "the layer's depth")
    assert.equal(bound(DENOISE_BINDING.normals), layer.normals, "the layer's normals")
  }
})

test('suns of no denoise pass leave the front mask as projected', () => {
  const steps = { pass: () => assert.fail('a pass was opened') } as never
  const denoise = { view: SHADOW_MAP_DEFAULTS_FOR_TEST.view, iterations: { suns: 0, locals: 2 } }
  denoiseFrontSuns({} as GPUDevice, {}, steps, denoise, {} as never, {} as never, 1)
})

test("the front layer's shadow is held as the opaque projection is, while its targets are the ones it packed from", () => {
  const like = { width: 12, height: 12, depthOrArrayLayers: 2 } as GPUTexture
  const mask = { ...like } as GPUTexture
  const [traced, flags] = [{}, {}] as GPUTextureView[]
  const held = { mask, traced, flags, row: 12, shaded: true }
  const now = { ...held }
  assert.equal(
    frontShadowStands(true, held, { ...now, shaded: false }, like),
    false,
    'the other stage variant drew the layer',
  )
  assert.equal(
    frontShadowStands(true, held, now, like),
    true,
    'the opaque projection held, nothing made again',
  )
  assert.equal(
    frontShadowStands(false, held, now, like),
    false,
    'the opaque projection runs: so does the layer’s',
  )
  assert.equal(frontShadowStands(true, undefined, now, like), false, 'none packed before')
  assert.equal(
    frontShadowStands(true, { ...held, mask: undefined }, now, like),
    false,
    'the last one packed none',
  )
  assert.equal(
    frontShadowStands(true, held, { ...now, traced: {} as GPUTextureView }, like),
    false,
    'its band made again',
  )
  assert.equal(
    frontShadowStands(true, held, { ...now, flags: {} as GPUTextureView }, like),
    false,
    'the layer made again',
  )
  assert.equal(frontShadowStands(true, held, { ...now, row: 24 }, like), false, 'the band moved')
  const wider = { ...like, depthOrArrayLayers: 4 } as GPUTexture
  assert.equal(frontShadowStands(true, held, now, wider), false, 'a sun more')
})
