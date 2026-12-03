// The sorted translucency module's word read where an image would sort before its programs follow
// it: a turn off is a write of the world's gate, and the blend programs built without the stage that
// collects land off the frame, a few images later. Meanwhile the row fetches no code for programs that
// still collect (`SORTED_TRANSLUCENCY_SLOT.wanted`), and the object shadow's packed table reserves no
// rows for a depth no pass will fold (`sortsFoldedDepth`) — as while `sortedTranslucentPixels` is off —, nor
// while the sorting's code is absent: no pass collects then. Whether the sorting is asked is one
// reading the sorting's draw and the fold's table share (`oitAsked`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { heldCompiles, pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { sortsFoldedDepth, startDepthFold } from '../../blend/objectShadow/objectShadowDepthFold.ts'
import { SORTED_TRANSLUCENCY_SLOT } from './engine.ts'
import { oitAsked } from './world/engine.ts'
import { sortedTranslucencyArrived } from './kit.fixture.ts'

/** The pass that folds the depth into the packed table, by its label. */
const FOLD = 'Trillion3D translucent object shadow depth fold'

/** A view whose blend programs still collect, its switch on, under the world's word `drawn`. */
const collecting = (drawn: boolean) =>
  ({
    context: { sortedTranslucentPixels: true, sortedTranslucencyGate: { drawn } },
    vis: { blendPipelines: { oit: {} } },
    blendState: { filtersDisplay: false },
  }) as unknown as WebgpuPagesRuntime

test("the row wants the sorting's code only while the module runs and the programs collect", () => {
  assert.equal(SORTED_TRANSLUCENCY_SLOT.wanted(collecting(true)), true, 'on: wanted')
  assert.equal(
    SORTED_TRANSLUCENCY_SLOT.wanted(collecting(false)),
    false,
    'off, the programs not yet built again: no code fetched',
  )
  const blending = { ...collecting(true), vis: { blendPipelines: {} } } as WebgpuPagesRuntime
  assert.equal(SORTED_TRANSLUCENCY_SLOT.wanted(blending), false, 'no stage that collects')
})

test('the packed table reserves the depth’s rows only while the sorting’s code is there and the module runs, the fold compiled', async () => {
  // The code absent — its family on its way, or refused —: no rows, and the fold's program not asked.
  const absent = fakeDevice().device
  assert.equal(sortsFoldedDepth(collecting(true), absent), false, 'no code: no rows reserved')
  assert.deepEqual(
    heldCompiles(absent).filter((label) => label === FOLD),
    [],
    'no code: the fold not asked',
  )
  await sortedTranslucencyArrived()
  const { device } = fakeDevice()
  startDepthFold(device)
  await pipelinesSettled(device)
  assert.equal(sortsFoldedDepth(collecting(true), device), true, 'on: the depth folded')
  assert.equal(
    sortsFoldedDepth(collecting(false), device),
    false,
    'off, the programs not yet built again: no rows reserved',
  )
})

test('the sorting asked is one reading: the module running, both switches on, the separate translucency sorted', () => {
  const asked = (context: object) =>
    oitAsked({
      context: { sortedTranslucentPixels: true, ...context },
    } as unknown as WebgpuPagesRuntime)
  assert.equal(asked({}), true, 'the project switch on, the rest as by default')
  assert.equal(asked({ sortedTranslucencyGate: { drawn: false } }), false, 'the module off')
  assert.equal(asked({ sortedTranslucentPixels: false }), false, 'the project switch off')
  assert.equal(asked({ sortedTranslucentPixelsEnabled: false }), false, 'the run-time switch off')
  assert.equal(asked({ oitPassType: 1 }), false, 'the standard translucency alone sorted')
  assert.equal(asked({ oitPassType: 2 }), true, 'the separate translucency sorted')
})
