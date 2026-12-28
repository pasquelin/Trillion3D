import { test } from 'node:test'
import assert from 'node:assert/strict'
import { expected, told } from './paneSweep.fixture.ts'
import { FAMILIES } from './paneSweepFamilies.fixture.ts'

// Each family: the reads of the mesh's field its rays took under the rule before (half the way the ray went), and the rays the sampling
// decides (`expected`), which the test holds to no answer.
const BEFORE = {
  walls: { plain: 832406, noisy: 762543, undecided: 0 },
  overhangs: { plain: 383050, noisy: 361249, undecided: 2836 },
  floors: { plain: 54660, noisy: 53838, undecided: 360 },
  slabs: { plain: 1134, noisy: 1134, undecided: 18 },
  plates: { plain: 126642, noisy: 126743, undecided: 1148 },
}

for (const [name, rays] of Object.entries(FAMILIES))
  for (const field of ['plain', 'noisy'] as const)
    test(`a pane's ray is told near a mesh as the geometry says: ${name}, ${field} field`, () => {
      const wrong = { near: 0, far: 0 }
      let reads = 0
      let undecided = 0
      let first = ''
      for (const ray of rays()) {
        const answer = expected(ray)
        const { neared, reads: taken } = told(ray, field === 'noisy')
        reads += taken
        if (answer === undefined) undecided++
        if (answer === undefined || neared === answer) continue
        wrong[neared ? 'near' : 'far']++
        first ||= JSON.stringify(ray)
      }
      const before = BEFORE[name as keyof typeof BEFORE]
      assert.equal(undecided, before.undecided)
      assert.deepEqual(wrong, { near: 0, far: 0 }, first)
      assert.ok(reads <= before[field], `${reads} reads`)
    })
