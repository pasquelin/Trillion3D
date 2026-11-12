// The gauge through a segment: a reading begins between two frames, once its interval passed and
// the last one answered, so no frame's window holds the start of a process, and no two overlap.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { watchGpu } from './gpuBusy.ts'

test('a reading begins between frames once due, never while one is out', () => {
  const answers: ((value: number | null) => void)[] = []
  const gauge = watchGpu(0, (done) => void answers.push(done))
  gauge.between()
  gauge.between()
  assert.equal(answers.length, 1, 'one reading out at a time')
  answers[0](40)
  gauge.between()
  answers[1](null)
  gauge.between()
  answers[2](60)
  assert.deepEqual(
    gauge.stop(),
    { median: 40, max: 60, n: 2 },
    'a reading that says none counts none',
  )
  const spaced = watchGpu(60_000, (done) => done(10))
  spaced.between()
  spaced.between()
  assert.deepEqual(spaced.stop(), { median: 10, max: 10, n: 1 }, 'none before its interval')
})
