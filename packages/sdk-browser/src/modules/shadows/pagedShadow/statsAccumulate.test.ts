import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PAGED_SHADOW_STAT_NAMES,
  accumulateStep,
  pagedShadowStatsCsv,
  type PagedShadowAccumulation,
} from './statsAccumulate.ts'
import { PAGED_SHADOW_ACCUMULATE_MAX_FRAMES } from './statsAccumulateWgsl.ts'
import { PAGED_SHADOW_STATS_WORDS } from '../../../lighting/shadows/pagedShadow/constants.ts'

const run = (setting: number, frames: number) => {
  const state: PagedShadowAccumulation = { asked: 0, left: 0 }
  let running = false
  const steps: string[] = []
  for (let k = 0; k < frames; k++) {
    const step = accumulateStep(state, setting, running)
    running = step === 'copy' ? true : step === 'finish' ? false : running
    steps.push(step)
  }
  return steps
}

test('a count of N takes N frames, then finishes once', () => {
  assert.deepEqual(run(3, 6), ['copy', 'copy', 'copy', 'finish', 'idle', 'idle'])
})

test('a negative setting goes on, 0 does nothing', () => {
  assert.deepEqual(run(-1, 3), ['copy', 'copy', 'copy'])
  assert.deepEqual(run(0, 2), ['idle', 'idle'])
})

// Each case: the steps of one accumulation, each its setting, whether it was running, and the step.
for (const { name, steps } of [
  {
    name: 'setting back to 0 finishes a running accumulation',
    steps: [
      [-1, false, 'copy'],
      [0, true, 'finish'],
      [0, false, 'idle'],
    ],
  },
  {
    name: 'a new value restarts the count',
    steps: [
      [1, false, 'copy'],
      [1, true, 'finish'],
      [2, false, 'copy'],
      [2, true, 'copy'],
    ],
  },
] as const)
  test(name, () => {
    const state: PagedShadowAccumulation = { asked: 0, left: 0 }
    for (const [setting, running, step] of steps)
      assert.equal(accumulateStep(state, setting, running), step, `${setting} ${running}`)
  })

test('the stats have one name a word, and the CSV holds a line a frame', () => {
  assert.equal(PAGED_SHADOW_STAT_NAMES.length, PAGED_SHADOW_STATS_WORDS)
  assert.ok(PAGED_SHADOW_STAT_NAMES.every((name) => name && name === name.toUpperCase()))
  const words = new Uint32Array(1 + 2 * PAGED_SHADOW_STATS_WORDS)
  words[0] = 2
  words.fill(7, 1, 1 + PAGED_SHADOW_STATS_WORDS)
  words.fill(9, 1 + PAGED_SHADOW_STATS_WORDS)
  const lines = pagedShadowStatsCsv(words).split('\n')
  assert.equal(lines.length, 3)
  assert.equal(lines[0], PAGED_SHADOW_STAT_NAMES.join(','))
  assert.equal(lines[1], new Array(PAGED_SHADOW_STATS_WORDS).fill(7).join(','))
  assert.equal(lines[2], new Array(PAGED_SHADOW_STATS_WORDS).fill(9).join(','))
})

test('rows past the buffer, or past the words read, are not listed', () => {
  const words = new Uint32Array(1 + PAGED_SHADOW_STATS_WORDS)
  words[0] = PAGED_SHADOW_ACCUMULATE_MAX_FRAMES + 5
  assert.equal(pagedShadowStatsCsv(words).split('\n').length, 2)
})
