// A GPU timer samples only for a reader: the automatic render scale, `world.diagnostic.time`, the
// stage profile. Once the last one closes it (`sampleEveryFrames` at `NEVER`), every image drawn
// after it carried the last sample, however old, as its own GPU time: a reader of the metrics read
// a time no image of now took. The contract says every `gpu*` field is null with no reader.
import test from 'node:test'
import assert from 'node:assert/strict'
import { NEVER } from '../../diagnostic/time/gpu/cadence.ts'
import { metricsOf } from './metrics.ts'
import { heldFrame } from '../loop/holdMetrics.fixture.ts'
import {
  LIGHT_TILES_PASS,
  PAGED_SHADOW_PASS_PREFIX,
  SURFACE_COLOUR_PASS,
} from '../../diagnostic/time/stage/passLabels.ts'

/** The settled engine, its last image sampled at 9 ms (its light lists 1 ms, its shadows 2, its
 *  lighting 3), its timer sampling one image in `every`. */
function sampled(every: number) {
  const { rt } = heldFrame()
  rt.timing.lastGpuPassMs = {
    frame: 4,
    totalMs: 9,
    passes: [
      { name: LIGHT_TILES_PASS, gpuMs: 1 },
      { name: `${PAGED_SHADOW_PASS_PREFIX}pass`, gpuMs: 2 },
      { name: SURFACE_COLOUR_PASS, gpuMs: 3 },
    ],
  }
  // `as`: the publisher reads the timer's stats alone.
  rt.timing.gpuTiming = { stats: () => ({ sampleEveryFrames: every }) } as never
  return metricsOf(rt)
}

test('an open timer publishes its last sample', () => {
  const metrics = sampled(6)
  assert.equal(metrics.gpuFrameMs, 9)
  assert.equal(metrics.gpuPassMs?.frame, 4)
  assert.equal(metrics.gpuHostGapMs, 2)
  assert.deepEqual(
    [metrics.gpuLightListsMs, metrics.gpuShadowsMs, metrics.gpuLightingMs],
    [1, 2, 3],
  )
})

test('a closed timer publishes no GPU time: its last sample is no image of now', () => {
  const metrics = sampled(NEVER)
  assert.equal(metrics.gpuTimer?.sampleEveryFrames, NEVER)
  assert.deepEqual(
    [metrics.gpuPassMs, metrics.gpuFrameMs, metrics.gpuHostGapMs, metrics.gpuIdleMs],
    [null, null, null, null],
  )
  assert.deepEqual(
    [metrics.gpuLightListsMs, metrics.gpuShadowsMs, metrics.gpuLightingMs],
    [null, null, null],
  )
})
