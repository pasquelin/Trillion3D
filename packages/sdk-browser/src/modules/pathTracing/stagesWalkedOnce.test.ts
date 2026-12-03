// A path-traced image walks the stages it runs once, through the mask hold: the hold's test walks
// them for the set it hands and hands back what it found (`HeldKernel.ready`), which the image
// reads; a set the hold falls back on is asked once more, under the image's own test. The stage
// tests, one per device and variant, keep no pipelines: before, the last set walked stayed in that
// table past the image, the module's stop and the session's close.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { NO_GATE } from '../../lighting/deferred/gatedDevice.fixture.ts'
import { createMaskHold } from '../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import type { SceneMaskPrograms } from '../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { stageTestsOf } from './frame.ts'
import type { PathTracingPipelines } from './pipelines.ts'

/** A stage whose readiness is counted at each read (`reads`), compiled where `compiled`. */
const stage = (reads: { n: number }, compiled: boolean) => ({
  get ready() {
    reads.n++
    return compiled
  },
  pending: false,
  label: 'path tracing stage',
  ask() {},
  start() {},
  get() {},
})

/** Pipelines whose stages are compiled, the finish of a payload view (`visualize`) where `payload`. */
const pipelinesOf = (reads: { n: number }, payload: boolean) =>
  ({
    all: [stage(reads, true), stage(reads, true)],
    finish: stage(reads, true),
    visualize: stage(reads, payload),
  }) as unknown as PathTracingPipelines

test("a path-traced image walks its stages once and reads the hold's answer; its tests keep no pipelines", () => {
  const { device } = fakeDevice()
  const reads = { n: 0 }
  const before = [] as unknown as SceneMaskPrograms,
    after = [] as unknown as SceneMaskPrograms
  const made = new Map([
    [before, pipelinesOf(reads, true)],
    [after, pipelinesOf(reads, false)],
  ])
  const make = (programs: SceneMaskPrograms) => made.get(programs)!
  const hold = createMaskHold()
  const lit = stageTestsOf(device, { pathTracingDebugView: 'none' }, false, false),
    payload = stageTestsOf(device, { pathTracingDebugView: 'BaseColor' }, false, false)
  /** One image of the view `tests` stand for, the rasters wanting `wanted`. */
  const image = (frame: number, wanted: SceneMaskPrograms, tests: typeof lit, key: string) => {
    hold.settle(wanted, frame, undefined, NO_GATE)
    return hold.use('path tracing', key, make, tests.compiled, tests.pending)!
  }
  const first = image(1, before, lit, 'variant')
  assert.equal(first.ready, true, 'the held set compiled')
  assert.equal(reads.n, 3, 'each stage the image runs read once')
  for (const tests of [lit, payload])
    assert.deepEqual(Object.keys(tests).sort(), ['compiled', 'pending'], 'no pipelines kept')
  // The rasters want another set, ready under the lit view's stages: the hold swaps to it.
  hold.settle(after, 2, undefined, NO_GATE)
  assert.equal(reads.n, 6, 'the swap walks the new set once')
  // A payload view whose finish that set has not compiled: the set before, walked once more.
  const fallen = image(3, after, payload, 'variant')
  assert.equal(fallen.programs, before, 'fallen back on the set last ready')
  assert.equal(fallen.ready, true, 'ready under the payload view')
  assert.equal(reads.n, 12, 'the held set walked once, the set fallen back on once')
  // A pass with nothing ready yet is handed its kernels, told not ready.
  const none = image(4, after, payload, 'other')
  assert.equal(none.programs, after)
  assert.equal(none.ready, false, 'not ready: no sample traced')
})
