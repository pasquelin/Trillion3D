// A depth of field's swirl box is one pair (`DepthOfField.petzvalExclusionBox`), its member holding
// it to its rule (`PETZVAL_EXCLUSION_BOX_RULE`): a list that is no pair of the box's own range is
// refused, never read as the default of the number it lacks, and so is none — a written box is a
// box, as a write by name refuses `null`.
import test from 'node:test'
import assert from 'node:assert/strict'
import { EffectChain } from './chain.ts'
import { effect } from './index.ts'
import {
  DEPTH_OF_FIELD_VOLUME_RULES,
  PETZVAL_EXCLUSION_BOX_RULE,
} from '../../contracts/depthOfFieldOptions.ts'

test('the swirl’s box is written whole, a pair each of the box’s own range, nothing written when refused', () => {
  let asked = 0
  const dof = effect.depthOfField()
  new EffectChain(() => void asked++, [dof])
  dof.petzvalExclusionBox = [0.25, 0.5]
  assert.deepEqual(
    [dof.values.petzvalExclusionBoxWidth, dof.values.petzvalExclusionBoxHeight],
    [0.25, 0.5],
  )
  for (const box of [[0.5], 5, [0.5, 2], [0.5, Number.NaN], [0.5, 0.5, 0.5], '01'])
    assert.throws(
      () => (dof.petzvalExclusionBox = box as never),
      /^TypeError: depthOfField\.petzvalExclusionBox: must be (2 finite numbers|an array of 2 finite numbers, each from 0 to 1), got/,
      String(box),
    )
  for (const none of [null, undefined])
    assert.throws(
      () => (dof.petzvalExclusionBox = none as never),
      /^TypeError: depthOfField\.petzvalExclusionBox: is never unset/,
    )
  assert.deepEqual([dof.petzvalExclusionBox, asked], [[0.25, 0.5], 1], 'nothing written, no frame')
  const { petzvalExclusionBoxWidth: width, petzvalExclusionBoxHeight: height } =
    DEPTH_OF_FIELD_VOLUME_RULES
  assert.deepEqual(
    [PETZVAL_EXCLUSION_BOX_RULE.range, PETZVAL_EXCLUSION_BOX_RULE.default],
    [width.range, [width.default, height.default]],
  )
  assert.deepEqual(height.range, width.range, 'one range for both numbers')
})
