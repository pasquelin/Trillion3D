// The near occlusion alone (`encodeFieldOcclusion`, the diffuse grid's, the reservoirs'
// the same pass) creates nothing at an image once its kernel landed and its resources are made: what
// it needs of the frame, what it reads of the last image, its parameters and its answer are records
// written over — measured as the optimiser compiles it, escape analysis off, on a process of its own
// (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { encodeFieldOcclusion } from './frame.ts'
import { tileRuntime, turn } from './tileRuntime.fixture.ts'
import { idleEncoder } from '../../../../../../tests/kit/fakeDevice/fakeStandIns.ts'
import { stepUntil } from '../../../../../../tests/kit/turns.ts'

test('an image of the occlusion alone creates nothing', async () => {
  const { rt, silence } = tileRuntime({ viewProbes: 'ultra' })
  const encoder = idleEncoder()
  await stepUntil(() => encodeFieldOcclusion(rt, encoder), 50, turn)
  const answer = encodeFieldOcclusion(rt, encoder)
  assert.ok(answer, 'the kernel landed, the occlusion drawn')
  silence()
  const image = () => {
    if (encodeFieldOcclusion(rt, encoder) !== answer) throw new Error('another answer')
  }
  image()
  const bytes = grown(image, [image, encodeFieldOcclusion]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an image`)
})
