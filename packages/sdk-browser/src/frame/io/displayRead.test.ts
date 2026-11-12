// A held frame or a read of the image composes again what the canvas alone got (`freshDisplay`), from
// what the view kept of it, its own. On a page with a view beside the main one every held frame does
// (`placedOver`, `../loop/hold.ts`): a view placed on the canvas, a mirrored view, a capture's faces,
// drawn since, light the one lighting with a program, images and words of their own — composed with
// those, the main view's image took the other view's exposure, or its image, or asked its finishing of
// the unlit composer, which has none: a throw in the frame, the loop stopped.
import test from 'node:test'
import assert from 'node:assert/strict'
import { commandArgs } from '../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { floats } from '../../../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { lobelessLighting } from '../../lighting/deferred/recorder.fixture.ts'
import { DIRECT_AT, ZERO_DIRECT } from '../../lighting/deferred/view.ts'
import { viewUniformCopy } from '../../lighting/deferred/viewCopy.ts'
import { VIEW_LAYOUT } from '../../lighting/deferred/worldAtWgsl.ts'
import type { KeptComposition } from '../../lighting/deferred/deferred.ts'
import type { SurfaceBuffer } from '../../materials/surface/surfaceBuffer.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { freshDisplay } from './displayRead.ts'

const view = () => ({}) as GPUTextureView
const surfaceOf = () => {
  const views = [view(), view(), view(), view()]
  return { views: () => views, stores: () => [views[0], views[3]] } as unknown as SurfaceBuffer
}
const clear = [0, 0, 0, 1],
  source = { drawn: [1, 1], shown: [1, 1] }

/** A runtime whose drawn view keeps `kept`, its display texture holding an image. */
function heldRuntime(
  gpu: { device: GPUDevice },
  deferred: unknown,
  kept: KeptComposition | undefined,
  toneDrawn?: object,
) {
  const display = {} as GPUTexture
  return {
    gpu: {
      canvasOnly: kept,
      device: gpu.device,
      deferred,
      displayView: view(),
      displayTexture: display,
      composedDisplay: display,
    },
    run: { lost: false },
    views: { active: { toneDrawn } },
  } as unknown as WebgpuPagesRuntime
}

test('a held frame composes the image the canvas alone got with its finishing, after a view lit the lighting with no program', async () => {
  const { gpu, lighting } = await lobelessLighting()
  lighting.composesFinish(() => assert.fail('compiles'))
  await new Promise((resolve) => setTimeout(resolve))
  // The main view's image, lit and finished, composed onto the canvas alone.
  const composed = { color: view(), finish: {} as GPUBindGroup }
  const encoder = gpu.device.createCommandEncoder()
  const own = viewUniformCopy({}, gpu.device)
  const kept = lighting.compose(encoder, view(), clear, view(), composed, false, source, own)
  assert.ok(kept, 'kept for the canvas alone')
  // The mirrored view drawn after it, lit by no program: the lighting stands on the unlit view's
  // composition.
  lighting.bind(surfaceOf(), view(), view(), false)
  assert.equal(lighting.usesContract, false)
  const rt = heldRuntime(gpu, lighting, kept)
  gpu.passes.length = 0
  assert.equal(freshDisplay(rt), true)
  const [pass] = gpu.passes
  const pipeline = commandArgs(pass.commands, 'setPipeline')[0][0] as GPURenderPipelineDescriptor
  assert.match(pipeline.fragment!.module.label!, /^LIT_COMPOSE_FINISH_FLAGLESS$/, 'its own')
  assert.deepEqual(commandArgs(pass.commands, 'setBindGroup')[1], [1, composed.finish])
  assert.equal(rt.gpu.canvasOnly, undefined, 'composed once')
  lighting.dispose()
})

/** The words of a view's uniform the lighting writes (`update`), its exposure shown at `shown`. */
const wordsShownAt = (shown: number) => {
  const direct: number[] = [...ZERO_DIRECT]
  direct[DIRECT_AT.shown] = shown
  return direct
}

test('a held frame composes the main view’s image with its own exposure, image and surfaces, whatever a view placed on the canvas drew and wrote since', async () => {
  const { gpu, lighting } = await lobelessLighting()
  const lit = { lights: {} as GPUBuffer, lobeless: true }
  const matrix = new Float64Array(16),
    eye = [0, 0, 0, 1],
    background = { r: 0, g: 0, b: 0, a: 1 }
  // The main view lit, its exposure shown at 2, composed onto the canvas alone: no composed image,
  // its as-is pixels read from its own surfaces.
  const main = { surface: surfaceOf(), hdr: view() }
  lighting.bind(main.surface, view(), main.hdr, true, lit)
  assert.equal(lighting.usesContract, true)
  lighting.update(matrix, eye, 8, 8, background, false, wordsShownAt(2))
  const own = viewUniformCopy({}, gpu.device)
  const encoder = gpu.device.createCommandEncoder()
  const kept = lighting.compose(encoder, view(), clear, view(), undefined, true, source, own)
  // The eyes view placed over the canvas, drawn after it: its own lit image and surfaces, its own
  // exposure, shown at 3.
  lighting.bind(surfaceOf(), view(), view(), true, lit)
  lighting.update(matrix, eye, 8, 8, background, false, wordsShownAt(3))
  gpu.passes.length = 0
  assert.equal(freshDisplay(heldRuntime(gpu, lighting, kept)), true)
  const [pass] = gpu.passes
  const [, group] = commandArgs(pass.commands, 'setBindGroup')[0] as [number, GPUBindGroup]
  const entries = (group as unknown as GPUBindGroupDescriptor).entries as GPUBindGroupEntry[]
  const [mainBase, , , mainFlags] = main.surface.views()
  assert.equal(entries[0].resource, main.hdr, 'its own lit image')
  assert.equal(entries[2].resource, mainFlags, 'its own surfaces’ flags')
  assert.equal(entries[3].resource, mainBase, 'and base colour')
  const uniform = (entries[1].resource as GPUBufferBinding).buffer
  assert.equal(uniform, own, 'read through its own copy of the view uniform')
  const words = floats((uniform as unknown as { data: Uint8Array }).data)
  assert.equal(words[VIEW_LAYOUT.at.preExposure + 1], 2, 'its own exposure')
  // Its next image writes the display colour beside the canvas: read through the lighting's uniform,
  // the group over its copy not taken for it.
  lighting.bind(main.surface, view(), main.hdr, true, lit)
  gpu.passes.length = 0
  lighting.compose(encoder, view(), clear, view(), undefined, true, source)
  const [shown] = gpu.passes
  const [, both] = commandArgs(shown.commands, 'setBindGroup')[0] as [number, GPUBindGroup]
  const read = ((both as unknown as GPUBindGroupDescriptor).entries as GPUBindGroupEntry[])[1]
  assert.equal((read.resource as GPUBufferBinding).buffer, lighting.uniform, 'the lighting’s')
  lighting.dispose()
})

test('a held frame composes the image again in its view’s own grade, whatever grade another view baked the tone table in since', () => {
  const said: unknown[] = []
  const grade = { values: { whiteTemperature: 5000 }, rank: 1 }
  const kept = {} as KeptComposition
  const deferred = {
    toneLut: { encode: (_: unknown, values: unknown, rank: number) => said.push([values, rank]) },
    recompose: (_: unknown, __: unknown, again: KeptComposition) => said.push(again),
  }
  const device = {
    createCommandEncoder: () => ({ finish: () => ({}) }),
    queue: { submit: () => said.push('submitted') },
  } as unknown as GPUDevice
  assert.equal(freshDisplay(heldRuntime({ device }, deferred, kept, grade)), true)
  assert.deepEqual(said, [[grade.values, grade.rank], kept, 'submitted'], 'baked, then composed')
})
