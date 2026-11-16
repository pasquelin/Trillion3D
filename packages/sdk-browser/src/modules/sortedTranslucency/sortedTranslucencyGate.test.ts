// The sorted translucency module's word read where an image would sort before its programs follow
// it: a turn off is a write of the world's gate, and the blend programs built without the stage that
// collects land off the frame, a few images later. Meanwhile the row fetches no code for programs that
// still collect (`SORTED_TRANSLUCENCY_SLOT.wanted`), and the object shadow's packed table reserves no
// rows for a depth no pass will fold (`sortsFoldedDepth`) — as while `oitSortedPixels` is off.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  sortsFoldedDepth,
  startDepthFold,
} from '../../blend/objectShadow/objectShadowDepthFold.ts'
import { SORTED_TRANSLUCENCY_SLOT } from './engine.ts'

/** A view whose blend programs still collect, its switch on, under the world's word `drawn`. */
const collecting = (drawn: boolean) =>
  ({
    context: { oitSortedPixels: true, sortedTranslucencyGate: { drawn } },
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

test('the packed table reserves the depth’s rows only while the module runs, the fold compiled', async () => {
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
