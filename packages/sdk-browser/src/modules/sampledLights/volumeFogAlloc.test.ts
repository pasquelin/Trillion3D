// The fog's volume an image drew is kept for the passes that read it (`holdVolumeFog`): written in
// place each image, and an image that drew none marks it stale instead of forgetting it, so the
// next image's volume is written into the same record. Measured as the optimiser compiles it,
// escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): a record
// made an image weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { holdVolumeFog, sampledVolumeFog } from './sampledOutputs.ts'
import type { SampledVolumeBinding } from './volume.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

// Mutant: the record forgotten where an image drew none, red — the next image makes another.
test('the fog’s volume, drawn every other image, is kept in one record and read on its images alone', () => {
  const rt = { run: { frame: 0 } } as unknown as WebgpuPagesRuntime
  const binding = { drawn: 1, image: 1 } as unknown as SampledVolumeBinding
  holdVolumeFog(rt, binding)
  assert.equal(sampledVolumeFog(rt), binding, 'the image that drew it reads it')
  holdVolumeFog(rt, undefined)
  assert.equal(sampledVolumeFog(rt), undefined, 'one that drew none reads none')
  let read = 0
  const bytes = grown(
    (i) => {
      rt.run.frame = i
      holdVolumeFog(rt, i % 2 ? binding : undefined)
      if (sampledVolumeFog(rt) === binding) read++
    },
    [holdVolumeFog, sampledVolumeFog],
  )
  assert.ok(read > 0, 'read on the images that drew it')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
