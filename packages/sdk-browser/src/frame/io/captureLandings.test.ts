// A capture's image read holds what its images swapped in and no frame waits for — the programs
// built again for a switch written meanwhile, its view's sorted buffers —: it waits for them and
// draws the image again (`drawLanded`), however few images, however close, it drew. On the quad's
// runtime, the kit device's compiles landing when the test says (`gateCompiles`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { gateCompiles } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'
import { captureColorView } from './colorCapture.ts'
import { BLEND_SAMPLED_TEXTURES_ALL } from '../../gpu/core/stageLimits.fixture.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** The kit's device, binding the ten storage buffers a fragment stage the sorting asks. */
const GRANTS = {
  ...BACKEND,
  limits: {
    ...BACKEND.limits,
    maxStorageBuffersPerShaderStage: 10,
    // The blends' sampled textures with every feature, the collect's depth among them (`grantsOit`).
    maxSampledTexturesPerShaderStage: BLEND_SAMPLED_TEXTURES_ALL,
  },
}

test('a capture of one image asked as the sorted switch is written reads the image drawn with the programs built for it, never the blended one', async () => {
  const { rt, gpu } = await drawnQuad({}, undefined, GRANTS)
  // Whether the last image the capture drew read the programs that sort: each image reads them.
  const seen = { sorted: undefined as boolean | undefined }
  let pipelines = rt.vis.blendPipelines
  Object.defineProperty(rt.vis, 'blendPipelines', {
    get() {
      if (rt.capture.capturing) seen.sorted = !!pipelines?.oit
      return pipelines
    },
    set(next: typeof pipelines) {
      pipelines = next
    },
  })
  // One image: no round trip of the device between the capture's images.
  Object.assign(rt.context, { cutViewCaptureDelay: 1 })
  const { land } = gateCompiles(gpu.device)
  Object.assign(rt.context, { sortedTranslucentPixels: true })
  let ended = false
  const capturing = captureColorView(rt, camera(), { width: 16, height: 16 }).then(
    () => void (ended = true),
  )
  for (let tries = 0; tries < 40 && !ended; tries++) {
    await turns(1)
    await land()
  }
  await capturing
  assert.equal(seen.sorted, true, 'its last image drawn once the programs that sort landed')
})
