// An image's step records (`stepRecords.ts`), kept from image to image: the next image's start lets
// go of the states, pools and sets the last one's named — a pool given back is held by no record.
import test from 'node:test'
import assert from 'node:assert/strict'
import { ParticleEmitter } from '../../../../../sdk-core/src/modules/particles/emitter.ts'
import { createStepRecords } from './stepRecords.ts'
import type { PoolState } from './poolModules.ts'
import type { StepPipelines } from './particleStep.ts'

test('the next image’s start lets go of the states, pools and sets of the last image’s records', () => {
  const records = createStepRecords(),
    { pool } = new ParticleEmitter({ capacity: 8 }),
    kept = { stepKey: 'plain' } as PoolState,
    set = {} as StepPipelines,
    step = { first: 0, count: 1, dt: 0.5, born: 0, clock: 0, from: new Float64Array(3) }
  for (const round of [0, 1]) records.take(kept, pool, set, round, step)
  records.clear()
  assert.equal(records.count, 0)
  assert.deepEqual(
    records.records.map((record) => [record.kept, record.pool, record.set]),
    [
      [undefined, undefined, undefined],
      [undefined, undefined, undefined],
    ],
  )
})
