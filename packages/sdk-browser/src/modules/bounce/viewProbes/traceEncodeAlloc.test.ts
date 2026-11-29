// The second half of an image of the view probes (`encodeProbeTrace`: the near occlusion's pass,
// the trace's and the pixels') creates nothing, its passes those an encoder that records nothing
// hands it: what it encodes is read from the run the placement answered — measured as the
// optimiser compiles it, escape analysis off, on a process of its own (`heapGrowth.fixture.ts`,
// imported first).
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { probesRuntime } from '../../../lighting/deferred/viewProbesRuntime.fixture.ts'
import { encodeProbeTrace } from './encode.ts'
import { placeViewProbes } from './frame.ts'

test('an image of the trace, its occlusion and its pixels, creates nothing', async () => {
  const { h, rt, encode } = await probesRuntime()
  await encode()
  const placed = placeViewProbes(rt, h.encoder)
  assert.ok(placed, 'the probes placed')
  const pass = {
    setPipeline() {},
    setBindGroup() {},
    dispatchWorkgroups() {},
    dispatchWorkgroupsIndirect() {},
    end() {},
  }
  const encoder = {
    beginComputePass: () => pass,
    copyBufferToBuffer() {},
  } as unknown as GPUCommandEncoder
  const { run, cast } = placed
  const image = () => encodeProbeTrace(encoder, run, cast)
  image()
  const bytes = grown(image, [image, encodeProbeTrace]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an image`)
})
