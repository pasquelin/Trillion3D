// The calls the sampled lighting's code lends its owners — the strands' draws (`encodeHairSamples`)
// and the translucent light volume's cells (`sampledTranslucencyCells`), each asked every image — pass
// their arguments on by name: where a rest list made an array of them at each call. Asked here while
// the code is absent, the call passing them on to none. Measured as the optimiser compiles it,
// escape analysis off, on a process of its own (`heapGrowth.fixture.ts`, imported first): an array
// made a call weighs sixteen bytes at least.
import { grown, SAMPLES } from '../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { encodeHairSamples, sampledTranslucencyCells } from './sampledOutputs.ts'

test('the lent calls asked each image pass their arguments on, allocating nothing', () => {
  const args = Array.from({ length: 8 }, () => ({})) as unknown as Parameters<
    typeof encodeHairSamples
  >
  const cells = [{}, {}, {}, [], 4] as unknown as Parameters<typeof sampledTranslucencyCells>
  let answered = 0
  const bytes = grown(() => {
    if (encodeHairSamples(args[0], args[1], args[2], args[3], args[4], args[5], args[6], args[7]))
      answered++
    if (sampledTranslucencyCells(cells[0], cells[1], cells[2], cells[3], cells[4])) answered++
  }, [encodeHairSamples, sampledTranslucencyCells])
  assert.equal(answered, 0, 'none while the code is absent')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
