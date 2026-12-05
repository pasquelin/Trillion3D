// The probes traced a share an image (`viewProbeAmortizedTracing`) and the guided rays (`viewProbeGuidedRays`) add no pass nor dispatch and
// change no grid: off, the image is the one it was (`passSplit.test.ts` pins its keys); on, the same kernels over the same groups and grids —
// the work they spare is the rays the screen stage leaves idle and the scene's list, which its indirect arguments shorten on the device.
import test from 'node:test'
import assert from 'node:assert/strict'
import { imagePasses } from './passSplit.fixture.ts'
import { createViewProbeParams } from './params.ts'
import { viewProbeFlags } from './modeFlags.ts'
import { IMAGE_READS } from './imageReads.fixture.ts'
import {
  VIEW_PROBE_FLAGS as F,
  VIEW_PROBE_PARAMS,
  VIEW_PROBE_PARAMS_BYTES,
  viewProbeGeometry,
} from '../../../lighting/bounce/screen/viewProbeLayout.ts'
import { viewProbeSettings } from '../../../../../sdk-core/src/bounce/viewProbeOptions.fixture.ts'

const keysOf = async (options: Record<string, unknown>) =>
  (await imagePasses(options)).map((pass) => pass.map((dispatch) => dispatch.key))

test('the settings off or on, an image dispatches the same kernels over the same groups and grids', async () => {
  const plain = await keysOf({})
  assert.deepEqual(
    await keysOf({ viewProbeAmortizedTracing: false, viewProbeGuidedRays: false }),
    plain,
  )
  assert.deepEqual(
    await keysOf({ viewProbeAmortizedTracing: true, viewProbeGuidedRays: true }),
    plain,
  )
})

test('their flags rise only where they are on and the image can take them: a history to reuse, the importance sampling to guide', () => {
  const image = IMAGE_READS
  const flags = (options: Record<string, unknown>, at = image) =>
    viewProbeFlags(viewProbeSettings(options), at) & (F.amortizedTracing | F.guidedRays)
  assert.equal(flags({}), 0)
  assert.equal(flags({ viewProbeAmortizedTracing: true }), F.amortizedTracing)
  assert.equal(flags({ viewProbeAmortizedTracing: true }, { ...image, history: false }), 0)
  assert.equal(flags({ viewProbeGuidedRays: true }), F.guidedRays)
  assert.equal(flags({ viewProbeGuidedRays: true, viewProbeImportanceSampling: false }), 0)
})

test('the kernels read the period and the guided rays in the parameters’ shares: one image and none where off', () => {
  const held = new Uint32Array(VIEW_PROBE_PARAMS.words)
  const device = {
    queue: {
      writeBuffer(_: unknown, __: number, words: Uint32Array, first: number, count: number) {
        held.set(words.subarray(first, first + count), first)
      },
    },
  } as unknown as GPUDevice
  const shares = (options: Record<string, unknown>) => {
    const settings = viewProbeSettings(options)
    const write = createViewProbeParams(device, { size: VIEW_PROBE_PARAMS_BYTES } as GPUBuffer)
    write(viewProbeGeometry(1920, 1080, settings), settings, { ...IMAGE_READS, frame: 3 })
    return Array.from(held.subarray(VIEW_PROBE_PARAMS.at.shares, VIEW_PROBE_PARAMS.at.shares + 4))
  }
  assert.deepEqual(shares({}), [1, 0, 0, 0])
  assert.deepEqual(
    shares({ viewProbeAmortizedTracing: true, viewProbeGuidedRays: true }),
    [4, 32, 0, 0],
  )
})
