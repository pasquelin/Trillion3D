// A held frame or a read of the image composes again what the canvas alone got (`freshDisplay`), with
// the composer it was composed with. On a page with a mirror every held frame does (a view stands
// beside the main one, `placedOver`, `../loop/hold.ts`), and the mirrored view, drawn since, may
// light the lighting with no program: composed with the composer of that last light, the image's
// finishing was asked of the unlit composer, which has none — a throw in the frame, the loop
// stopped ("the finishing compositions are not compiled").
import test from 'node:test'
import assert from 'node:assert/strict'
import { commandArgs } from '../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { lobelessLighting } from '../../lighting/deferred/recorder.fixture.ts'
import type { SurfaceBuffer } from '../../materials/surface/surfaceBuffer.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { freshDisplay } from './displayRead.ts'

const view = () => ({}) as GPUTextureView

test('a held frame composes the image the canvas alone got with its finishing, after a view lit the lighting with no program', async () => {
  const { gpu, lighting } = await lobelessLighting()
  lighting.composesFinish(() => assert.fail('compiles'))
  await new Promise((resolve) => setTimeout(resolve))
  // The main view's image, lit and finished, composed onto the canvas alone.
  const composed = { color: view(), finish: {} as GPUBindGroup },
    clear = [0, 0, 0, 1],
    source = { drawn: [1, 1], shown: [1, 1] }
  const encoder = gpu.device.createCommandEncoder()
  const composer = lighting.compose(encoder, view(), clear, view(), composed, false, source, false)
  // The mirrored view drawn after it, lit by no program: the lighting stands on the unlit view's
  // composition.
  const surface = { views: () => [view(), view(), view(), view()] } as unknown as SurfaceBuffer
  lighting.bind(surface, view(), view(), false)
  assert.equal(lighting.usesContract, false)
  const display = {} as GPUTexture
  const rt = {
    gpu: {
      canvasOnly: { clear, composed, asIs: false, source, composer },
      device: gpu.device,
      deferred: lighting,
      displayView: view(),
      displayTexture: display,
      composedDisplay: display,
    },
    run: { lost: false },
  } as unknown as WebgpuPagesRuntime
  gpu.passes.length = 0
  assert.equal(freshDisplay(rt), true)
  const [pass] = gpu.passes
  const pipeline = commandArgs(pass.commands, 'setPipeline')[0][0] as GPURenderPipelineDescriptor
  assert.match(pipeline.fragment!.module.label!, /^LIT_COMPOSE_FINISH_FLAGLESS$/, 'its own')
  assert.deepEqual(commandArgs(pass.commands, 'setBindGroup')[1], [1, composed.finish])
  assert.equal(rt.gpu.canvasOnly, undefined, 'composed once')
  lighting.dispose()
})
