// A path-traced image walks the stages it runs once: the mask hold's test walks them for the set it
// holds (`stageTestsOf`), and the image reads that answer (`heldStagesSwapped`); only a set the hold
// fell back on, ready under the stages of another view, is walked by the image. Before, the image
// walked the held set's stages again after the hold's test had.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { NO_GATE } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { heldStagesSwapped, stageTestsOf } from './frame.ts'
import type { PathTracingPipelines } from './pipelines.ts'

/** A compiled stage whose readiness is counted at each read (`reads`). */
const counted = (reads: { n: number }) => ({
  get ready() {
    reads.n++
    return true
  },
  pending: false,
  label: 'path tracing stage',
  ask() {},
  start() {},
  get() {},
})

test("a path-traced image walks its stages once: the hold's test walks them, the image reads its answer", () => {
  const { device } = fakeDevice()
  const reads = { n: 0 }
  const pipelinesOf = () =>
    ({
      all: [counted(reads), counted(reads)],
      finish: counted(reads),
      visualize: counted(reads),
    }) as unknown as PathTracingPipelines
  const held = pipelinesOf(),
    before = pipelinesOf()
  const tests = stageTestsOf(device, { pathTracingVisualize: 'none' }, false, false)
  assert.equal(tests.compiled(held, NO_GATE), true, "the hold's test: compiled")
  const walk = reads.n
  assert.equal(walk, 3, 'each stage the image runs read once')
  assert.equal(heldStagesSwapped(device, tests, held, 'none', false, false, NO_GATE), true)
  assert.equal(reads.n, walk, 'the image reads the answer: no second walk')
  assert.equal(heldStagesSwapped(device, tests, before, 'none', false, false, NO_GATE), true)
  assert.equal(reads.n, 2 * walk, 'a set the hold fell back on walked by the image')
})
