import test from 'node:test'
import assert from 'node:assert/strict'
import {
  MARKED_DEPTH_STENCIL_VALUE_RULE,
  markedDepthWord,
  isMarkedDepthStencilWriteMask,
} from './markedDepthAbi.ts'
import { MARKED_DEPTH_RULES } from './markedDepthOptions.ts'
import { resolveSettings, settingFits } from './settingRules.ts'
import { object } from '../world/object/index.ts'
import { geometry } from '../world/geometry/index.ts'
import { offsetSwitchesSet } from '../world/object/offsetSwitches.ts'

const RENDER = 1 << 16

test('the settings default to the reference values', () => {
  const settings = resolveSettings(MARKED_DEPTH_RULES, {})
  assert.equal(settings.markedDepth, 1)
  assert.equal(settings.markedDepthTemporalAAJitter, true)
  // The reference's order and fast clear could change no pixel here: the family has neither.
  assert.equal('markedDepthOrder' in settings, false)
  assert.equal('markedDepthEnableFastClear' in settings, false)
})

test('an object that does not ask has no word; one that asks carries value, mask and request', () => {
  assert.equal(markedDepthWord(false, 7, 255), 0)
  assert.equal(markedDepthWord(true, 0, 'default'), RENDER)
  assert.equal(markedDepthWord(true, 5, 'default'), RENDER | 5)
  assert.equal(markedDepthWord(true, 5, 255), RENDER | (255 << 8) | 5)
  assert.equal(markedDepthWord(true, 255, 4), RENDER | (4 << 8) | 255)
})

test('the stencil value and the mask are checked', () => {
  const fits = (value: unknown) => settingFits(MARKED_DEPTH_STENCIL_VALUE_RULE, value)
  for (const value of [0, 1, 255]) assert.ok(fits(value))
  for (const value of [-1, 256, 1.5, '1']) assert.ok(!fits(value))
  for (const mask of ['default', 255, 1, 128]) assert.ok(isMarkedDepthStencilWriteMask(mask))
  for (const mask of [0, 3, 256, 'all']) assert.ok(!isMarkedDepthStencilWriteMask(mask))
})

test('an object holds the three properties, saved only off their defaults', () => {
  const mesh = object.mesh(geometry.box(1, 1, 1))
  assert.equal(mesh.renderMarkedDepth, false)
  assert.equal(mesh.markedDepthStencilValue, 0)
  assert.equal(mesh.markedDepthStencilWriteMask, 'default')
  assert.deepEqual(offsetSwitchesSet(mesh), {})
  mesh.renderMarkedDepth = true
  mesh.markedDepthStencilValue = 3
  mesh.markedDepthStencilWriteMask = 8
  assert.deepEqual(offsetSwitchesSet(mesh), {
    renderMarkedDepth: true,
    markedDepthStencilValue: 3,
    markedDepthStencilWriteMask: 8,
  })
  assert.throws(() => (mesh.markedDepthStencilValue = 256), TypeError)
  assert.throws(() => (mesh.markedDepthStencilWriteMask = 3 as never), RangeError)
})
