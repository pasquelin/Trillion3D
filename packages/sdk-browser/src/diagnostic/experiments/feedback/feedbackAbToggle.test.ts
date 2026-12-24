import assert from 'node:assert/strict'
import { test } from 'node:test'
import { beginTaaFrame } from '../../../post/taa/frame.ts'
import { createTaaFrameState } from '../../../post/taa/frameState.ts'
import { createScaleControl } from '../../../frame/scale/scaleControl.ts'
import { keepWebgpuFrame } from '../../../frame/loop/hold.ts'
import { setFeedbackTargetAb } from './feedbackAb.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { destroyRetired } from '../../../gpu/core/frameRetire.ts'
import { createCadence } from '../../time/gpu/cadence.ts'
import { IDENTITY_MATRIX4 } from '../../../../../math/src/matrix/matrix4.ts'

test('same-device toggle changes only feedback allocation and selected pipelines', async () => {
  installGpuGlobals()
  let destroyed = 0,
    created = 0
  const made: GPUExtent3D[] = []
  const destroy = () => void destroyed++
  const on = { shadeClasses: { name: 'on' }, blendPipelines: {} }
  const off = { shadeClasses: { name: 'off' }, blendPipelines: {} }
  const device = {
    queue: { onSubmittedWorkDone: async () => {} },
    createTexture: ({ size }: GPUTextureDescriptor) => {
      created++
      made.push(size)
      return { createView: () => ({ name: 'feedback' }), destroy }
    },
  }
  const main = {},
    forced = createCadence()
  const rt = {
    context: { feedbackTargetAB: true },
    timing: { forced },
    feedbackAB: { target: true, force: false, on, off },
    gpu: {
      device,
      hdrTexture: {},
      // The target is the others' size, the one they were made at, below which an image draws.
      targetSize: [10, 5],
      allocatedSize: [20, 10],
      targetBytes: 20_000,
      feedbackTexture: { destroy },
      feedbackView: {},
    },
    vis: {
      writesFeedback: true,
      textures: {
        metrics: () => ({
          textureTilesPending: 0,
          textureMissingLevels: 0,
          textureTilesRequested: 2,
          textureTilesAtLevel: 2,
        }),
        settled: async () => {},
      },
    },
    blendState: {},
    views: { active: main, main },
    capture: { capturing: false },
    run: { frameHeld: true },
  } as unknown as WebgpuPagesRuntime
  await setFeedbackTargetAb(rt, false)
  // The released target is retired, destroyed after the next frame's submit (`frameRetire.ts`).
  assert.equal(destroyed, 0)
  destroyRetired(device as unknown as GPUDevice)
  assert.equal(destroyed, 1)
  assert.equal(rt.gpu.feedbackTexture, undefined)
  assert.equal(rt.gpu.targetBytes, 20_000 - 20 * 10 * 4)
  assert.equal(rt.vis.shadeClasses, off.shadeClasses)
  assert.equal(rt.vis.blendPipelines, off.blendPipelines)
  assert.equal(forced.every, 1, 'the session’s draws forced')
  await setFeedbackTargetAb(rt, true)
  assert.equal(created, 1)
  assert.deepEqual(made, [{ width: 20, height: 10 }], 'at the size of the targets beside it')
  assert.equal(rt.gpu.targetBytes, 20_000)
  assert.equal(rt.vis.shadeClasses, on.shadeClasses)
  assert.equal(rt.vis.blendPipelines, on.blendPipelines)
})

test('forced full renders run the temporal pass and never replace the held frame', () => {
  let kept = 0
  const frame = createTaaFrameState()
  const scale = createScaleControl(undefined)
  const forced = createCadence()
  forced.ask(1)
  const rt = {
    timing: { forced },
    gpu: {
      temporalLevel: 'max',
      targetSize: [20, 10],
      allocatedSize: [20, 10],
      displaySize: [20, 10],
      temporal: { frame, inputs: {} },
    },
    capture: { capturing: false },
    vis: {},
    views: { active: { scale } },
    run: {
      diagnostic: 'beauty',
      textureConverging: false,
      // The image the hold drew for the measurement (`holdWebgpuFrame`).
      drawnBecause: 'forced',
      gate: {
        hold: { keep: () => void kept++ },
        revisions: { scene: 0, view: 0, resources: 0 },
      },
    },
    lights: {},
    context: {},
  } as unknown as WebgpuPagesRuntime
  const camera = {
    viewProjection: Float64Array.from(IDENTITY_MATRIX4),
  } as Parameters<typeof beginTaaFrame>[1]
  beginTaaFrame(rt, camera)
  keepWebgpuFrame(rt)
  assert.equal(frame.active, true)
  assert.equal(kept, 0)
})
