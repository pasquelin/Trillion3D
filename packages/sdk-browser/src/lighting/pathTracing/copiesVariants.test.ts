// A path tracer whose hits carry a copy's words is another view and other pipelines: its resources
// are made again where the hits begin or stop carrying them (the key takes `copies`, the hits 16
// bytes a path more), and the shade of the hits runs one of four sets of pipelines, by whether the
// view's pixels hold several closures and whether the hits carry a copy's words.
import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { PATH_TRACING_RULES } from '../../../../sdk-core/src/contracts/pathTracingOptions.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { resourcesOf } from './frameAdmit.ts'
import { ptHitBytes } from './hitRecordWgsl.ts'
import { hitShadePipelinesOf, shadePipelinesFor } from './shadeHitPipelines.ts'

test('the hits that carry a copy’s words make the view again: the key takes them, and their bytes', () => {
  const { device } = fakeDevice()
  const settings = resolveSettings(PATH_TRACING_RULES, {})
  const room = (copies: boolean) =>
    resourcesOf(device, settings, [64, 64], 1, 0, false, false, copies)
  const plain = room(false),
    copies = room(true)
  assert.notEqual(copies.key, plain.key, 'another key: the view made again')
  assert.deepEqual([plain.copies, copies.copies], [false, true])
  assert.equal(room(true).key, copies.key, 'the same hits: the same key')
  assert.equal(ptHitBytes(true) - ptHitBytes(false), 16, 'a vec4u a path more')
})

test('the shade of the hits runs one set of pipelines for each of closures and copies, each made once', () => {
  const { device } = fakeDevice()
  const sets = [false, true].flatMap((weighted) =>
    [false, true].map((copies) => shadePipelinesFor(device, weighted, copies)),
  )
  assert.equal(new Set(sets).size, 4, 'four sets')
  assert.deepEqual(
    sets.map((set) => set.weighted),
    [false, false, true, true],
  )
  assert.equal(sets[0], hitShadePipelinesOf(device), 'a view of neither: the plain set')
  for (const weighted of [false, true])
    for (const copies of [false, true])
      assert.equal(
        shadePipelinesFor(device, weighted, copies),
        sets[2 * Number(weighted) + Number(copies)],
        'asked again: the same set',
      )
})
